/**
 * routes/ai.js â€” Universal OpenAI-compatible AI API router for Peak Xender.
 *
 * Supports 10+ providers (OpenRouter, Nvidia NIM, OpenAI, Gemini, Groq, DeepSeek, Together, Ollama, etc.)
 * by communicating with standard OpenAI-compatible `/v1/chat/completions` endpoints.
 */

const express = require('express');
const router = express.Router();
const { getDb } = require('../db');
const logger = require('../logger');

// Secure AES-256-GCM encryption helpers for API keys stored in DB
const crypto = require('crypto');
// Use an explicit env var for the encryption key if provided, otherwise fall back to JWT_SECRET for compatibility.
// In production, set AI_ENCRYPTION_KEY (a strong secret) to avoid relying on JWT_SECRET.
const KEY_SOURCE = process.env.AI_ENCRYPTION_KEY || process.env.JWT_SECRET || 'dev-fallback-ai-encryption-key';
const MASTER_KEY = crypto.createHash('sha256').update(String(KEY_SOURCE)).digest(); // 32 bytes

function encryptKey(key) {
  if (!key) return '';
  try {
    const iv = crypto.randomBytes(12); // 96-bit nonce for GCM
    const cipher = crypto.createCipheriv('aes-256-gcm', MASTER_KEY, iv);
    const encrypted = Buffer.concat([cipher.update(Buffer.from(key, 'utf-8')), cipher.final()]);
    const tag = cipher.getAuthTag();
    // Store as: ENC:<ivHex>:<tagHex>:<cipherHex>
    return `ENC:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
  } catch (err) {
    logger.error({ err }, 'encryptKey failed');
    return '';
  }
}

function decryptKey(encKey) {
  if (!encKey) return '';
  if (!encKey.startsWith('ENC:')) return encKey; // legacy plain text
  try {
    const parts = encKey.split(':');
    if (parts.length !== 4) return '';
    const iv = Buffer.from(parts[1], 'hex');
    const tag = Buffer.from(parts[2], 'hex');
    const cipherText = Buffer.from(parts[3], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', MASTER_KEY, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(cipherText), decipher.final()]);
    return decrypted.toString('utf-8');
  } catch (err) {
    logger.error({ err }, 'decryptKey failed');
    return '';
  }
}

function maskKey(key) {
  if (!key) return '';
  if (key.length <= 8) return '********';
  return key.slice(0, 4) + '...' + key.slice(-4);
}

const { ownerId } = require('../lib/ownership');
const { assertPublicUrl } = require('../lib/safeUrl');

/** Helper: this account's AI configuration (each account brings its own key). */
async function getActiveAIConfig(userId) {
  const db = await getDb();
  const row = await db.prepare('SELECT * FROM ai_config WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(userId);
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    provider: row.provider,
    apiKey: decryptKey(row.api_key_encrypted),
    baseUrl: row.base_url.replace(/\/+$/, ''), // strip trailing slash
    model: row.model,
  };
}

/** Helper: Call the configured AI completions endpoint */
/** who: the signed-in user (req.user). Admins may use a local AI server. */
async function callAI(who, messages, systemOverride = null) {
  const userId = who && who.id;
  const allowPrivate = !!(who && who.isAdmin);
  const config = await getActiveAIConfig(userId);
  if (!config || !config.apiKey) {
    throw new Error('AI Provider is not configured yet. Please configure your API key in AI Settings.');
  }

  // Fetch AI Rules & Knowledge Base context to append to system instructions
  const db = await getDb();
  const rulesRows = await db.prepare('SELECT rule_type, content FROM user_ai_rules WHERE user_id = ?').all(userId);
  let rulesContext = '';
  if (rulesRows && rulesRows.length > 0) {
    rulesContext = '\n\n=== BRAND KNOWLEDGE BASE & OUTREACH RULES ===\n' +
      rulesRows.map(r => `[${r.rule_type.toUpperCase()}]: ${r.content}`).join('\n');
  }

  const defaultSystem = 'You are Peak Xender AI, an elite cold email outreach assistant and high-converting copywriter.' + rulesContext;
  const systemPrompt = systemOverride ? systemOverride + rulesContext : defaultSystem;

  let baseUrl = (config.baseUrl || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
  if (!baseUrl.endsWith('/v1') && !baseUrl.includes('/v1/') && !baseUrl.endsWith('/chat/completions')) {
    baseUrl = `${baseUrl}/v1`;
  }
  const endpointUrl = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
  // Checked again on every call: a name can start pointing somewhere private later.
  await assertPublicUrl(endpointUrl, { allowPrivate });
  const fullMessages = [{ role: 'system', content: systemPrompt }, ...messages];

  

    // Build headers explicitly and safely
  const headers = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${config.apiKey}`,
    ...(config.provider === 'openrouter' ? { 'HTTP-Referer': 'https://send.peakconix.site', 'X-Title': 'Peak Xender' } : {})
  };

  const res = await fetch(endpointUrl, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
    headers,
    body: JSON.stringify({
      model: config.model || 'openai/gpt-4o-mini',
      messages: fullMessages,
      temperature: 0.7,
      max_tokens: 1500,
    })
  });

  if (!res.ok) {
    let errText = await res.text();
    try {
      const parsed = JSON.parse(errText);
      errText = parsed.error?.message || parsed.message || errText;
    } catch (_) {}
    throw new Error(`AI API Error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('AI returned an empty response.');
  }
  return content.trim();
}

// ---------------------------------------------------------------------------
// Configuration Routes
// ---------------------------------------------------------------------------

/** GET /api/ai/config â€” Retrieve current AI config (masked key) */
router.get('/config', async (req, res) => {
  try {
    const config = await getActiveAIConfig(ownerId(req));
    if (!config) {
      return res.json({ configured: false });
    }
    res.json({
      configured: true,
      provider: config.provider,
      baseUrl: config.baseUrl,
      model: config.model,
      maskedApiKey: maskKey(config.apiKey),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/ai/config â€” Save/update AI provider config */
router.post('/config', async (req, res) => {
  const { provider, apiKey, baseUrl, model } = req.body;
  if (!apiKey) {
    return res.status(400).json({ error: 'API Key is required.' });
  }

  try {
    const db = await getDb();
    const userId = ownerId(req);
    const cleanBaseUrl = (baseUrl || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
    const cleanModel = model || 'openai/gpt-4o-mini';
    try {
      await assertPublicUrl(cleanBaseUrl, { allowPrivate: req.user.isAdmin });
    } catch (urlErr) {
      return res.status(400).json({ error: urlErr.message });
    }
    const encKey = encryptKey(apiKey.trim());

    const existing = await db.prepare('SELECT id FROM ai_config WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(userId);
    if (existing) {
      await db.prepare('UPDATE ai_config SET provider = ?, api_key_encrypted = ?, base_url = ?, model = ?, updated_at = datetime(\'now\') WHERE id = ? AND user_id = ?')
        .run(provider || 'custom', encKey, cleanBaseUrl, cleanModel, existing.id, userId);
    } else {
      await db.prepare('INSERT INTO ai_config (provider, api_key_encrypted, base_url, model, user_id) VALUES (?, ?, ?, ?, ?)')
        .run(provider || 'custom', encKey, cleanBaseUrl, cleanModel, userId);
    }

    res.json({ success: true, message: 'AI Provider settings saved successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/ai/test â€” Test the AI connection */
router.post('/test', async (req, res) => {
  try {
    const response = await callAI(req.user, [
      { role: 'user', content: 'Say "Peak Xender AI connection test successful!"' }
    ]);
    res.json({ success: true, response });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------------------
// AI Stage Rules & Knowledge Base Routes
// ---------------------------------------------------------------------------

/** GET /api/ai/rules â€” Get all AI stage rules */
router.get('/rules', async (req, res) => {
  try {
    const db = await getDb();
    const rules = await db.prepare('SELECT rule_type, content FROM user_ai_rules WHERE user_id = ?').all(ownerId(req));
    const rulesMap = {};
    rules.forEach(r => { rulesMap[r.rule_type] = r.content; });
    res.json(rulesMap);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/ai/rules â€” Save or update AI stage rules */
router.post('/rules', async (req, res) => {
  const { rules } = req.body;
  if (!rules || typeof rules !== 'object') {
    return res.status(400).json({ error: 'Rules object is required.' });
  }

  try {
    const db = await getDb();
    const userId = ownerId(req);
    for (const [ruleType, content] of Object.entries(rules).slice(0, 20)) {
      await db.prepare(`INSERT INTO user_ai_rules (user_id, rule_type, content, updated_at) VALUES (?, ?, ?, datetime('now'))
        ON CONFLICT (user_id, rule_type) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at`)
        .run(userId, String(ruleType).slice(0, 60), String(content || '').slice(0, 20000));
    }
    res.json({ success: true, message: 'AI Rules updated successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// AI Features (Generator, Rewriter, Spintax, Subjects, Reply Draft)
// ---------------------------------------------------------------------------

/** POST /api/ai/generate â€” Generate email content from a prompt */
router.post('/generate', async (req, res) => {
  const { prompt, stage = 'initial', contactFields = {} } = req.body;
  if (!prompt) return res.status(400).json({ error: 'Prompt is required.' });

  try {
    const contextStr = Object.keys(contactFields).length > 0 
      ? `\nProspect Variables available: ${Object.keys(contactFields).map(k => `{${k}}`).join(', ')}` 
      : '';

    const text = await callAI(req.user, [
      { 
        role: 'user', 
        content: `Write a high-converting cold email for stage "${stage}".\nPrompt/Goal: ${prompt}${contextStr}\nFormat the output as JSON with keys "subject" and "body_html". Do not include markdown code block backticks.` 
      }
    ]);

    let result = { subject: 'Outreach Request', body_html: text };
    try {
      const cleanJsonStr = text.replace(/```json/gi, '').replace(/```/g, '').trim();
      result = JSON.parse(cleanJsonStr);
    } catch (_) {}

    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/ai/rewrite â€” Rewrite or improve existing email copy */
router.post('/rewrite', async (req, res) => {
  const { subject, body, instruction = 'Improve readability, deliverability, and urgency' } = req.body;
  if (!body) return res.status(400).json({ error: 'Email body is required.' });

  try {
    const text = await callAI(req.user, [
      {
        role: 'user',
        content: `Rewrite and polish this cold email copy to maximize response rates.\nInstruction: ${instruction}\nOriginal Subject: ${subject || ''}\nOriginal Body:\n${body}\n\nReturn JSON with keys "subject" and "body_html". Do not use code block formatting.`
      }
    ]);

    let result = { subject: subject || 'Polished Outreach', body_html: text };
    try {
      const cleanJsonStr = text.replace(/```json/gi, '').replace(/```/g, '').trim();
      result = JSON.parse(cleanJsonStr);
    } catch (_) {}

    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/ai/spintax â€” Convert flat text to spintax format {hi|hello|hey} */
router.post('/spintax', async (req, res) => {
  const { text } = req.body;
  if (!text) return res.status(400).json({ error: 'Text is required.' });

  try {
    const spintaxText = await callAI(req.user, [
      {
        role: 'user',
        content: `Convert the following email copy into high-deliverability Spintax format using {option1|option2|option3} syntax for key greetings, phrases, and verbs. Preserve any variable tags like {store_name} or {first_name}.\n\nOriginal Text:\n${text}`
      }
    ]);
    res.json({ success: true, spintax: spintaxText });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/ai/subjects â€” Generate subject line variants for A/B testing */
router.post('/subjects', async (req, res) => {
  const { body, count = 5 } = req.body;
  if (!body) return res.status(400).json({ error: 'Email body context is required.' });

  try {
    const text = await callAI(req.user, [
      {
        role: 'user',
        content: `Generate ${count} punchy, high-open-rate cold email subject lines based on this email body:\n${body}\n\nReturn JSON as an array of strings under key "subjects".`
      }
    ]);

    let subjects = [];
    try {
      const cleanJsonStr = text.replace(/```json/gi, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(cleanJsonStr);
      subjects = parsed.subjects || parsed;
    } catch (_) {
      subjects = text.split('\n').filter(Boolean).map(s => s.replace(/^\d+\.\s*/, '').trim());
    }

    res.json({ success: true, subjects });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** POST /api/ai/reply-draft â€” Generate AI response to an incoming prospect reply */
router.post('/reply-draft', async (req, res) => {
  const { incomingSubject, incomingBody, senderEmail, contactFields = {} } = req.body;
  if (!incomingBody) return res.status(400).json({ error: 'Incoming email body is required.' });

  try {
    const dossierStr = Object.entries(contactFields).map(([k, v]) => `${k}: ${v}`).join(', ');

    const draft = await callAI(req.user, [
      {
        role: 'user',
        content: `A prospect (${senderEmail}) replied to your email campaign.\nProspect Details: ${dossierStr}\nSubject: ${incomingSubject || ''}\nMessage Body:\n${incomingBody}\n\nWrite a friendly, professional, and conversion-focused reply addressing their message according to our AI Stage Rules.`
      }
    ]);

    res.json({ success: true, replyDraft: draft });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;


