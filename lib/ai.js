/**
 * lib/ai.js — talks to the AI service each account brings: OpenRouter, OpenAI,
 * Gemini, Groq, DeepSeek, Nvidia, or any other that speaks the same language
 * (…/chat/completions and …/models).
 */
const { getDb } = require('../db');
const logger = require('../logger');
const { encrypt, decrypt } = require('./secrets');
const { assertPublicUrl } = require('./safeUrl');

/** A problem to show as it is. */
class AIError extends Error {}

const DEFAULT_URL = 'https://openrouter.ai/api/v1';
const DEFAULT_MODEL = 'openai/gpt-4o-mini';
const cleanUrl = (url) => String(url || DEFAULT_URL).trim().replace(/\/+$/, '').replace(/\/(chat\/completions|models)$/, '');
const hostOf = (url) => { try { return new URL(url).host; } catch (_) { return ''; } };

/** Where to ask. An address without its version gets /v1; Gemini's (/v1beta/openai) has one. */
function endpoint(baseUrl, what) {
  const base = cleanUrl(baseUrl);
  return `${/\/v\d/.test(base) ? base : `${base}/v1`}/${what}`;
}

const maskKey = (key) => (!key ? '' : key.length <= 8 ? '********' : `${key.slice(0, 4)}...${key.slice(-4)}`);
/** The settings page once saved the shortened key over the real one; such a key opens nothing. */
const isMasked = (key) => /^(\*{8}|.{4}\.{3}.{4})$/.test(key);

/** The saved AI key, or '' when it can't be used any more (AI settings then asks for it again). */
function savedKey(row) {
  try {
    const key = decrypt(row.api_key_encrypted) || '';
    return isMasked(key) ? '' : key;
  } catch (err) {
    logger.error({ err, userId: row.user_id }, 'The saved AI key could not be read');
    return '';
  }
}

async function getConfig(userId) {
  const db = await getDb();
  const row = await db.prepare('SELECT * FROM ai_config WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(userId);
  if (!row) return null;
  const apiKey = savedKey(row);
  // A server of your own may need no key.
  return { id: row.id, provider: row.provider, apiKey, baseUrl: cleanUrl(row.base_url), model: row.model, ready: Boolean(apiKey) || row.provider === 'custom' };
}

/**
 * What to use for what's on the settings page now. The saved key only ever
 * goes to the service it was saved for.
 */
async function wantedConfig(who, { provider, baseUrl, model, apiKey } = {}) {
  const saved = await getConfig(who.id);
  const url = cleanUrl(baseUrl || saved?.baseUrl);
  try {
    await assertPublicUrl(url, { allowPrivate: who.isAdmin });
  } catch (err) {
    throw new AIError(err.message);
  }
  const typed = String(apiKey || '').trim();
  const key = typed || (saved && hostOf(saved.baseUrl) === hostOf(url) ? saved.apiKey : '');
  return { id: saved?.id, provider: String(provider || 'custom').slice(0, 40), baseUrl: url, model: String(model || '').trim().slice(0, 200), apiKey: key };
}

async function saveConfig(who, wanted) {
  const c = await wantedConfig(who, wanted);
  if (!c.apiKey && c.provider !== 'custom') throw new AIError('Paste your API key for this service.');
  if (!c.model) throw new AIError('Choose a model.');
  const db = await getDb();
  const key = encrypt(c.apiKey) || '';
  if (c.id) {
    await db.prepare("UPDATE ai_config SET provider = ?, api_key_encrypted = ?, base_url = ?, model = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
      .run(c.provider, key, c.baseUrl, c.model, c.id, who.id);
  } else {
    await db.prepare('INSERT INTO ai_config (provider, api_key_encrypted, base_url, model, user_id) VALUES (?, ?, ?, ?, ?)')
      .run(c.provider, key, c.baseUrl, c.model, who.id);
  }
}

/** What went wrong, in words that say what to do. */
function whyNot(status, said) {
  const text = said ? ` It said: “${said.slice(0, 200)}”` : '';
  if (status === 401 || status === 403 || /api.?key.*(invalid|not valid)|(invalid|incorrect).*api.?key/i.test(said)) return `The AI service didn’t accept your key. Check it under Settings, AI & rules.${text}`;
  if (status === 402 || /insufficient.*(balance|quota|credit)/i.test(said)) return `Your account at the AI service has no credit left. Add some there, or choose a free model.${text}`;
  if (status === 429) return `The AI service is busy, or you reached its limit. Wait a minute, or choose another model.${text}`;
  if (status === 404) return `The AI service doesn’t have this model. Choose another under Settings, AI & rules.${text}`;
  if (status >= 500) return 'The AI service has a problem right now. Try again in a minute, or choose another model.';
  return `The AI service refused the request.${text}`;
}

async function ask(url, config, who, { body, seconds }) {
  // Checked at every call: a name can start pointing somewhere private later.
  try {
    await assertPublicUrl(url, { allowPrivate: who.isAdmin });
  } catch (err) {
    throw new AIError(err.message);
  }
  let res;
  let text;
  try {
    res = await fetch(url, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(seconds * 1000),
      headers: {
        ...(body && { 'Content-Type': 'application/json' }),
        ...(config.apiKey && { Authorization: `Bearer ${config.apiKey}` }),
        ...(hostOf(url) === 'openrouter.ai' && { 'X-Title': 'Peak Xender', ...(process.env.FRONTEND_ORIGIN && { 'HTTP-Referer': process.env.FRONTEND_ORIGIN }) }),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    text = await res.text();
  } catch (err) {
    if (err.name === 'TimeoutError') throw new AIError('The AI service took too long to answer. Try again, or choose a faster model.');
    throw new AIError(`Couldn’t reach the AI service at ${hostOf(url)}.`);
  }
  let data = null;
  try { data = JSON.parse(text); } catch (_) { /* not JSON */ }
  // Gemini puts its error in a list.
  const problem = [data].flat()[0]?.error;
  if (!res.ok || problem) {
    const said = String(problem?.message || (typeof problem === 'string' ? problem : '') || data?.message || '');
    const status = res.ok ? Number(problem?.code) || 400 : res.status;
    throw Object.assign(new AIError(whyNot(status, said)), { said, status });
  }
  if (!data) throw new AIError(`${hostOf(url)} didn’t answer like an AI service. Check the server address.`);
  return data;
}

/** One question, one answer in text. */
async function chat(who, messages, { config, system = '', maxTokens = 4000 } = {}) {
  const c = config || await getConfig(who.id);
  if (!c || (!c.apiKey && c.provider !== 'custom')) throw new AIError('Add your AI key first, under Settings, AI & rules.');
  const url = endpoint(c.baseUrl, 'chat/completions');
  // Reasoning models think inside this limit too, so it is roomy.
  let body = { model: c.model || DEFAULT_MODEL, messages: [...(system ? [{ role: 'system', content: system }] : []), ...messages], temperature: 0.7, max_tokens: maxTokens };
  const until = Date.now() + 50_000;
  let data;
  for (let tries = 0; ; tries += 1) {
    try {
      data = await ask(url, c, who, { body, seconds: Math.max(5, (until - Date.now()) / 1000) });
      break;
    } catch (err) {
      // Newer models refuse one of these two; ask again the way they want it.
      const { temperature, max_tokens: limit, ...rest } = body;
      if (tries < 2 && err.status === 400 && limit && /max_tokens/.test(err.said)) body = { ...rest, ...(temperature !== undefined && { temperature }), max_completion_tokens: limit };
      else if (tries < 2 && err.status === 400 && temperature !== undefined && /temperature/i.test(err.said)) { body = { ...body }; delete body.temperature; }
      else throw err;
    }
  }
  const answer = String(data.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?(<\/think>|$)/gi, '').trim();
  if (!answer) throw new AIError('The AI gave an empty answer. Try again, or choose another model.');
  return answer;
}

/** Models that don't write text: they make pictures or sound, or only sort and compare. */
const NOT_WRITERS = /embed|whisper|\btts\b|-tts|transcribe|realtime|audio|\bimage|-image|dall-e|imagen|veo|lyria|sora|moderation|guard|safety|rerank|nvclip|detector|translate|starcoder|gliner|\baqa\b|bge-|arctic|computer-use|robotics|cosmos|calibration/i;

/** What the chosen service offers for writing. free is true or false where the service gives prices, else null. */
async function listModels(who, wanted) {
  const c = await wantedConfig(who, wanted);
  const data = await ask(endpoint(c.baseUrl, 'models'), c, who, { seconds: 20 });
  const rows = Array.isArray(data) ? data : data.data || data.models || [];
  const seen = new Set();
  return rows.map((m) => {
    const id = String(m.id || m.name || '').replace(/^models\//, '');
    const makes = m.architecture?.output_modalities;
    const prices = m.pricing && [m.pricing.prompt, m.pricing.completion].map(Number);
    return {
      id,
      name: String(m.display_name || (m.id && m.name) || id).slice(0, 120),
      free: prices && prices.every(Number.isFinite) ? prices.every((p) => p === 0) : null,
      writes: makes ? makes.length === 1 && makes[0] === 'text' : !NOT_WRITERS.test(id),
    };
  }).filter((m) => m.id && m.writes && !seen.has(m.id) && seen.add(m.id))
    .map(({ writes: _writes, ...m }) => m)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The JSON in an answer, also when the AI wrapped it in a code block or some words. */
function jsonIn(text) {
  for (const [open, close] of [['{', '}'], ['[', ']']]) {
    const from = text.indexOf(open);
    const to = text.lastIndexOf(close);
    if (from === -1 || to <= from) continue;
    try { return JSON.parse(text.slice(from, to + 1)); } catch (_) { /* try the next */ }
  }
  return null;
}

module.exports = { AIError, chat, endpoint, getConfig, jsonIn, listModels, maskKey, saveConfig, wantedConfig };
