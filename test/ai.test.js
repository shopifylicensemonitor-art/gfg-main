/** The AI settings and buttons, with a pretend AI service in place of a real one. */
process.env.USE_SQLITE = 'true';
process.env.ENABLE_SCHEDULER = 'false';
process.env.SQLITE_PATH = require('path').join(require('os').tmpdir(), `peakx-ai-${process.pid}.db`);
process.env.JWT_SECRET = 'test-secret';
process.env.DATABASE_URL = '';
process.env.ADMIN_EMAIL = 'boss@example.com';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const { getDb } = require('../db');
const { startSession } = require('../lib/sessions');
const { endpoint, jsonIn } = require('../lib/ai');
const { encrypt } = require('../lib/secrets');

let db; let server; let base; let service; let url; let boss; let ann;
/** What the pretend service was asked, and what it answers next. */
const asked = [];
let answer;
const says = (content) => ({ status: 200, body: { choices: [{ message: { content } }] } });

async function person(email) {
  await db.prepare("INSERT INTO users (email, name, role) VALUES (?, 'X', 'user') ON CONFLICT (email) DO NOTHING").run(email);
  const { id } = await db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  return { id, token: (await startSession(db, { id }, { headers: {} })).token };
}
async function call(who, method, path, body) {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${who.token}` }, ...(body && { body: JSON.stringify(body) }) });
  return { status: res.status, body: await res.json() };
}

test.before(async () => {
  db = await getDb();
  [boss, ann] = [await person('boss@example.com'), await person('ann@example.com')];
  service = http.createServer((req, res) => {
    let text = '';
    req.on('data', (d) => { text += d; });
    req.on('end', () => {
      asked.push({ path: req.url, key: req.headers.authorization, body: text ? JSON.parse(text) : null });
      const { status, body } = answer(asked.at(-1));
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    });
  });
  await new Promise((ok) => service.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${service.address().port}/v1`;
  server = require('../app').listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  await new Promise((ok) => server.close(ok));
  service.close();
  await db.close();
  for (const f of [process.env.SQLITE_PATH, `${process.env.SQLITE_PATH}.bak`]) fs.rmSync(f, { force: true });
});
test.beforeEach(() => { asked.length = 0; answer = () => says('ready'); });

test('every service is asked at the right address', () => {
  assert.equal(endpoint('https://generativelanguage.googleapis.com/v1beta/openai/', 'models'), 'https://generativelanguage.googleapis.com/v1beta/openai/models');
  assert.equal(endpoint('https://api.deepseek.com', 'chat/completions'), 'https://api.deepseek.com/v1/chat/completions');
  assert.equal(endpoint('https://openrouter.ai/api/v1/chat/completions', 'chat/completions'), 'https://openrouter.ai/api/v1/chat/completions');
});

test('changing the model keeps the key; another service never gets it', async () => {
  const wanted = { provider: 'groq', baseUrl: url, model: 'a', apiKey: 'sk-real-key-12345678' };
  assert.equal((await call(boss, 'POST', '/api/ai/config', wanted)).status, 200);
  assert.equal((await call(boss, 'POST', '/api/ai/config', { ...wanted, model: 'b', apiKey: '' })).status, 200);
  assert.equal((await call(boss, 'POST', '/api/ai/test', { ...wanted, model: 'b', apiKey: '' })).status, 200);
  assert.deepEqual([asked[0].key, asked[0].body.model], ['Bearer sk-real-key-12345678', 'b']);

  const other = http.createServer((req, res) => { asked.push({ elsewhere: req.headers.authorization }); res.end('{"data":[]}'); });
  await new Promise((ok) => other.listen(0, '127.0.0.1', ok));
  const elsewhere = `http://127.0.0.1:${other.address().port}/v1`;
  assert.equal((await call(boss, 'POST', '/api/ai/config', { ...wanted, baseUrl: elsewhere, apiKey: '' })).status, 422);
  assert.equal((await call(boss, 'POST', '/api/ai/models', { provider: 'custom', baseUrl: elsewhere, apiKey: '' })).status, 200);
  assert.equal(asked.at(-1).elsewhere, undefined);
  other.close();
});

test('a shortened key saved over the real one counts as no key', async () => {
  await db.prepare("INSERT INTO ai_config (provider, api_key_encrypted, base_url, model, user_id) VALUES ('openai', ?, 'https://api.openai.com/v1', 'm', ?)").run(encrypt('sk-a...1234'), ann.id);
  assert.equal((await call(ann, 'GET', '/api/ai/config')).body.configured, false);
});

test('customers can’t point it at the server’s own network', async () => {
  for (const path of ['config', 'test', 'models']) {
    assert.equal((await call(ann, 'POST', `/api/ai/${path}`, { provider: 'custom', baseUrl: url, model: 'm', apiKey: 'k' })).status, 422);
  }
  assert.equal(asked.length, 0);
});

test('the model list has only models that write, and says which are free', async () => {
  answer = () => ({ status: 200, body: { data: [
    { id: 'b/paid', name: 'Paid', pricing: { prompt: '0.1', completion: '0.2' }, architecture: { output_modalities: ['text'] } },
    { id: 'a/free', name: 'Free one', pricing: { prompt: '0', completion: '0' }, architecture: { output_modalities: ['text'] } },
    { id: 'c/song', name: 'Song', pricing: { prompt: '0', completion: '0' }, architecture: { output_modalities: ['text', 'audio'] } },
    { id: 'models/gemini-flash' }, { id: 'text-embedding-3' }, { id: 'whisper-1' },
  ] } });
  const { body } = await call(boss, 'POST', '/api/ai/models', { provider: 'custom', baseUrl: url });
  assert.deepEqual(body.models, [{ id: 'a/free', name: 'Free one', free: true }, { id: 'gemini-flash', name: 'gemini-flash', free: null }, { id: 'b/paid', name: 'Paid', free: false }]);
});

test('newer models that refuse the old settings are asked again their way', async () => {
  answer = ({ body }) => (body.max_tokens ? { status: 400, body: { error: { message: "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens'." } } }
    : body.temperature !== undefined ? { status: 400, body: { error: { message: "Unsupported value: 'temperature'" } } } : says('<think>hm</think>ready'));
  assert.equal((await call(boss, 'POST', '/api/ai/test', { provider: 'groq', baseUrl: url, model: 'b' })).status, 200);
  assert.equal(asked.length, 3);
});

test('a refused key is explained, and signs nobody out', async () => {
  answer = () => ({ status: 401, body: { error: { message: 'Bad key' } } });
  const r = await call(boss, 'POST', '/api/ai/subjects', { body: '<p>Hi</p>' });
  assert.equal(r.status, 422);
  assert.match(r.body.error, /didn’t accept your key/);
});

test('the AI buttons understand the usual ways to answer', async () => {
  await call(boss, 'POST', '/api/ai/rules', { rules: { knowledge: 'We sell bikes.' } });
  answer = () => says('Sure!\n```json\n{"subject":"Hi","body_html":"<p>Hello {{first_name}}</p>"}\n```');
  const email = await call(boss, 'POST', '/api/ai/generate', { prompt: 'bikes', stage: 'initial', contactFields: { first_name: 'Maya' } });
  assert.deepEqual([email.body.subject, email.body.body_html], ['Hi', '<p>Hello {{first_name}}</p>']);
  assert.match(asked[0].body.messages[0].content, /We sell bikes/);
  assert.match(asked[0].body.messages[1].content, /\{\{first_name\}\}/);
  assert.ok(!JSON.stringify(asked[0].body).includes('Maya'), 'people’s details stay here');

  answer = () => says('Hello\n\n1 < 2');
  assert.equal((await call(boss, 'POST', '/api/ai/rewrite', { subject: 'Kept', body: 'x' })).body.body_html, '<p>Hello</p><p>1 &lt; 2</p>');
  answer = () => says('{"subject":"Hi","body_html":"<p>cut o');
  assert.equal((await call(boss, 'POST', '/api/ai/rewrite', { body: 'x' })).status, 422);
  answer = () => says('1. One\n2. Two');
  assert.deepEqual((await call(boss, 'POST', '/api/ai/subjects', { body: 'x' })).body.subjects, ['One', 'Two']);
  assert.deepEqual(jsonIn('["a"]'), ['a']);
  answer = () => says('Thanks, Tuesday works.');
  assert.equal((await call(boss, 'POST', '/api/ai/reply-draft', { incomingBody: 'Tuesday?', senderEmail: 'x@y.example' })).body.replyDraft, 'Thanks, Tuesday works.');
});
