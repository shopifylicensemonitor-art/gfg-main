/**
 * "Try now" on the Dashboard: sends what one campaign has due and reports what
 * really happened. Emails go to a pretend mail server on this computer.
 */
process.env.USE_SQLITE = 'true';
process.env.DATABASE_URL = '';
process.env.ENABLE_SCHEDULER = 'false';
process.env.JWT_SECRET = 'try-now-test-secret';

const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { getDb } = require('../db');
const { startSession } = require('../lib/sessions');

let db;
let server;
let base;
let mail;
let user;

/** Accepts every email except to an address starting with "nobody". */
function pretendMailServer() {
  const received = [];
  const sockets = new Set();
  const srv = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    let text = '';
    let inMessage = false;
    const say = (line) => socket.write(`${line}\r\n`);
    say('220 pretend ESMTP');
    socket.on('data', (chunk) => {
      text += chunk;
      for (let end = text.indexOf('\r\n'); end >= 0; end = text.indexOf('\r\n')) {
        const line = text.slice(0, end);
        text = text.slice(end + 2);
        if (inMessage) {
          if (line === '.') { inMessage = false; say('250 Accepted'); }
        } else if (/^EHLO/i.test(line)) say('250-pretend\r\n250 AUTH PLAIN');
        else if (/^AUTH/i.test(line)) say('235 Welcome');
        else if (/^RCPT TO:<nobody/i.test(line)) say('550 5.1.1 No such user');
        else if (/^RCPT TO/i.test(line)) { received.push(line.match(/<(.+?)>/)[1]); say('250 OK'); }
        else if (/^DATA/i.test(line)) { inMessage = true; say('354 Go ahead'); }
        else if (/^QUIT/i.test(line)) { say('221 Bye'); socket.end(); }
        else say('250 OK');
      }
    });
  });
  const close = () => new Promise((ok) => { sockets.forEach((s) => s.destroy()); srv.close(ok); });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ port: srv.address().port, received, close })));
}

/** A sending campaign with its own mailbox and one email that is due. */
async function campaignWith(name, recipient, { port = mail.port, hours = ['00:00', '23:59'], minutesAgo = 60 } = {}) {
  await db.prepare("INSERT INTO accounts (email, type, status, daily_limit, ramp_enabled, smtp_host, smtp_port, smtp_secure, smtp_user, smtp_pass, user_id) VALUES (?, 'smtp', 'active', 50, 0, '127.0.0.1', ?, 0, 'test', 'test', ?)")
    .run(`${name}@sender.example`, port, user.id);
  const mailbox = await db.prepare('SELECT id FROM accounts WHERE email = ?').get(`${name}@sender.example`);
  await db.prepare("INSERT INTO campaigns (name, subject, body_html, contact_list, status, start_time, end_time, user_id) VALUES (?, 'Hello', '<p>Hello</p>', 'leads', 'sending', ?, ?, ?)")
    .run(name, hours[0], hours[1], user.id);
  const campaign = await db.prepare('SELECT id FROM campaigns WHERE name = ?').get(name);
  await db.prepare("INSERT INTO queue (campaign_id, recipient_email, account_id, status, scheduled_at, user_id) VALUES (?, ?, ?, 'pending', ?, ?)")
    .run(campaign.id, recipient, mailbox.id, new Date(Date.now() - minutesAgo * 60000).toISOString(), user.id);
  return { id: campaign.id, mailboxId: mailbox.id };
}

async function tryNow(campaign) {
  const res = await fetch(`${base}/api/campaigns/${campaign.id}/retry-processing`, { method: 'POST', headers: { Authorization: `Bearer ${user.token}` } });
  assert.equal(res.status, 200);
  return res.json();
}

const statusOf = async (campaign) => (await db.prepare('SELECT status FROM queue WHERE campaign_id = ?').get(campaign.id)).status;

test.before(async () => {
  db = await getDb();
  mail = await pretendMailServer();
  await db.prepare("INSERT INTO users (email, name, role) VALUES ('try@example.com', 'Try', 'user')").run();
  user = await db.prepare("SELECT id, email FROM users WHERE email = 'try@example.com'").get();
  user.token = (await startSession(db, user, { headers: {} })).token;
  const app = require('../app');
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (mail) await mail.close();
});

test('it sends that campaign’s email, leaves the others alone, and counts it', async () => {
  const other = await campaignWith('older', 'older@lead.example', { minutesAgo: 300 });
  const mine = await campaignWith('mine', 'mine@lead.example');

  const r = await tryNow(mine);
  assert.deepEqual([r.sent, r.failed, r.send_error], [1, 0, null]);
  assert.deepEqual(mail.received, ['mine@lead.example']);
  assert.deepEqual([await statusOf(mine), await statusOf(other)], ['sent', 'pending']);
});

test('it says why when the email could not go out', async () => {
  const refused = await campaignWith('refused', 'nobody@lead.example');
  const r = await tryNow(refused);
  assert.deepEqual([r.sent, r.failed], [0, 1]);
  assert.match(r.send_error, /No such user/);
  assert.equal(await statusOf(refused), 'pending', 'it is tried again later');

  // A mail server that isn't there (a port that was just closed).
  const gone = await pretendMailServer();
  await gone.close();
  const unreachable = await tryNow(await campaignWith('unreachable', 'lead@lead.example', { port: gone.port }));
  assert.deepEqual([unreachable.sent, unreachable.failed], [0, 1]);
  assert.match(unreachable.send_error, /Could not reach the SMTP server/);
});

test('it reports nothing sent when the campaign is outside its sending hours', async () => {
  const hour = new Date().getHours();
  const at = (h) => `${String((h + 24) % 24).padStart(2, '0')}:00`;
  const closed = await campaignWith('closed', 'later@lead.example', { hours: [at(hour + 2), at(hour + 3)] });
  const r = await tryNow(closed);
  assert.deepEqual([r.sent, r.failed, r.send_error], [0, 0, null]);
  assert.equal(await statusOf(closed), 'pending');
});
