/**
 * lib/ownership.js — solo accounts: every row of customer data has an owner.
 *
 * Peak Xender is a SaaS: each person who signs in gets a private account.
 * Every table that holds customer data carries `user_id`, and every query
 * filters on it. This file holds:
 *   - the schema for owners (added columns, per-user tables, indexes)
 *   - the one-time move of data created before accounts existed
 *   - small helpers routes use so they cannot forget the owner check
 */

const { parseAllowed } = require('./adminAccess');

/** Tables whose rows belong to one user (the owner is `user_id`). */
const OWNED_TABLES = [
  'accounts', 'contacts', 'campaigns', 'queue', 'logs', 'templates',
  'inbox_messages', 'ai_config', 'device_states',
];

/** New tables; the same SQL works on SQLite and PostgreSQL. */
function newTablesSql(isPg) {
  const id = isPg ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
  const now = isPg ? 'NOW()' : "(datetime('now'))";
  return `
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    user_agent TEXT,
    ip_address TEXT,
    created_at TEXT DEFAULT ${now},
    last_seen_at TEXT DEFAULT ${now},
    revoked_at TEXT
  );
  CREATE TABLE IF NOT EXISTS user_settings (
    user_id INTEGER NOT NULL,
    key TEXT NOT NULL,
    value TEXT,
    PRIMARY KEY (user_id, key)
  );
  CREATE TABLE IF NOT EXISTS user_ai_rules (
    user_id INTEGER NOT NULL,
    rule_type TEXT NOT NULL,
    content TEXT NOT NULL,
    updated_at TEXT DEFAULT ${now},
    PRIMARY KEY (user_id, rule_type)
  );
  CREATE TABLE IF NOT EXISTS suppressions (
    user_id INTEGER NOT NULL,
    email TEXT NOT NULL,
    source TEXT,
    created_at TEXT DEFAULT ${now},
    PRIMARY KEY (user_id, email)
  );
  CREATE TABLE IF NOT EXISTS bounces (
    user_id INTEGER NOT NULL,
    email TEXT NOT NULL,
    message_id TEXT,
    created_at TEXT,
    PRIMARY KEY (user_id, email)
  );
  CREATE TABLE IF NOT EXISTS manual_sends (
    id ${id},
    user_id INTEGER NOT NULL,
    client_id TEXT,
    method TEXT,
    recipient_count INTEGER DEFAULT 0,
    subject TEXT,
    detail TEXT,
    sent_at TEXT DEFAULT ${now},
    UNIQUE (user_id, client_id)
  );
  CREATE TABLE IF NOT EXISTS account_events (
    id ${id},
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    detail TEXT,
    created_at TEXT DEFAULT ${now}
  );
  `;
}

const USER_COLUMNS = [
  ['status', "TEXT DEFAULT 'active'"],
  ['suspended_reason', 'TEXT'],
  ['max_mailboxes', 'INTEGER'],
  ['max_contacts', 'INTEGER'],
  ['max_daily_sends', 'INTEGER'],
];

const INDEXES_SQL = `
  CREATE INDEX IF NOT EXISTS idx_accounts_user ON accounts(user_id);
  CREATE INDEX IF NOT EXISTS idx_contacts_user_list ON contacts(user_id, list_name);
  CREATE INDEX IF NOT EXISTS idx_campaigns_user ON campaigns(user_id);
  CREATE INDEX IF NOT EXISTS idx_queue_user ON queue(user_id);
  CREATE INDEX IF NOT EXISTS idx_queue_campaign_person ON queue(campaign_id, recipient_email);
  CREATE INDEX IF NOT EXISTS idx_logs_user_created ON logs(user_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_logs_campaign ON logs(campaign_id, id);
  CREATE INDEX IF NOT EXISTS idx_templates_user ON templates(user_id);
  CREATE INDEX IF NOT EXISTS idx_inbox_user ON inbox_messages(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_events_user ON account_events(user_id, created_at);
`;

/** Add owner columns and per-user tables. Safe to run on every start. */
async function applyOwnershipSchema(db, isPg) {
  const addColumn = async (table, col, type) => {
    const sql = isPg
      ? `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${col} ${type};`
      : `ALTER TABLE ${table} ADD COLUMN ${col} ${type};`;
    try { await db.exec(sql); } catch (_) { /* already there */ }
  };
  for (const table of OWNED_TABLES) await addColumn(table, 'user_id', 'INTEGER');
  for (const [col, type] of USER_COLUMNS) await addColumn('users', col, type);
  // When the worker claimed an email: lets a stuck "sending" email be retried
  // without touching one another server instance is sending right now.
  await addColumn('queue', 'claimed_at', 'TEXT');
  // Verification result kept on each contact (valid / risky / invalid).
  await addColumn('contacts', 'verify_status', 'TEXT');
  await addColumn('contacts', 'verify_reason', 'TEXT');
  await addColumn('contacts', 'verified_at', 'TEXT');
  // The mailbox's other addresses in Gmail, the one it sends from, where answers go,
  // and how the last check of its connection went (lib/mailbox.js).
  for (const col of ['aliases', 'send_as', 'reply_to', 'checked_at', 'check_problem']) await addColumn('accounts', col, 'TEXT');
  await addColumn('accounts', 'check_failures', 'INTEGER DEFAULT 0');
  // Where replies come in for mailboxes that aren't Gmail, how far we've read, and how that goes (lib/incoming.js).
  for (const col of ['imap_host', 'imap_user', 'imap_pass', 'imap_state', 'imap_checked_at', 'imap_problem']) await addColumn('accounts', col, 'TEXT');
  for (const col of ['imap_port', 'imap_failures']) await addColumn('accounts', col, 'INTEGER');
  await db.exec(newTablesSql(isPg));
  try { await db.exec(INDEXES_SQL); } catch (_) { /* indexes are an optimisation */ }
}

/**
 * Data from before accounts existed belongs to the first platform admin
 * (the first address in ADMIN_EMAIL). Runs once; afterwards a row without an
 * owner is a bug and stays invisible rather than being handed to anyone.
 */
async function claimLegacyData(db, adminEmailValue = process.env.ADMIN_EMAIL) {
  const done = await db.prepare("SELECT value FROM settings WHERE key = 'ownership_migrated'").get();
  if (done) return { migrated: false, reason: 'already done' };

  let adminList = adminEmailValue;
  if (!adminList) {
    const row = await db.prepare("SELECT value FROM settings WHERE key = 'ADMIN_EMAIL'").get();
    adminList = row && row.value;
  }
  const ownerEmail = [...parseAllowed(adminList)][0];
  if (!ownerEmail) return { migrated: false, reason: 'no ADMIN_EMAIL yet' };

  let owner = await db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(ownerEmail);
  if (!owner) {
    await db.prepare("INSERT INTO users (email, name, role) VALUES (?, ?, 'admin')").run(ownerEmail, ownerEmail.split('@')[0]);
    owner = await db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(ownerEmail);
  }
  const ownerId = owner.id;

  const moved = {};
  for (const table of OWNED_TABLES) {
    const r = await db.prepare(`UPDATE ${table} SET user_id = ? WHERE user_id IS NULL`).run(ownerId);
    moved[table] = r.changes || 0;
  }

  // Global rules, opt-outs and the default limit become the owner's.
  const rules = await db.prepare('SELECT rule_type, content FROM ai_rules').all();
  for (const r of rules) {
    await db.prepare(`INSERT INTO user_ai_rules (user_id, rule_type, content) VALUES (?, ?, ?)
      ON CONFLICT (user_id, rule_type) DO NOTHING`).run(ownerId, r.rule_type, r.content);
  }
  const optOuts = await db.prepare('SELECT email, source FROM unsubscribes').all();
  for (const u of optOuts) {
    await db.prepare(`INSERT INTO suppressions (user_id, email, source) VALUES (?, ?, ?)
      ON CONFLICT (user_id, email) DO NOTHING`).run(ownerId, String(u.email).toLowerCase(), u.source || 'legacy');
  }
  const limit = await db.prepare("SELECT value FROM settings WHERE key = 'DAILY_LIMIT_DEFAULT'").get();
  if (limit && limit.value) {
    await db.prepare(`INSERT INTO user_settings (user_id, key, value) VALUES (?, 'DAILY_LIMIT_DEFAULT', ?)
      ON CONFLICT (user_id, key) DO NOTHING`).run(ownerId, limit.value);
  }

  // Everyone used to be created as 'admin'. Only ADMIN_EMAIL addresses are now.
  const admins = parseAllowed(adminList);
  const users = await db.prepare('SELECT id, email FROM users').all();
  for (const u of users) {
    await db.prepare('UPDATE users SET role = ? WHERE id = ?')
      .run(admins.has(String(u.email).toLowerCase()) ? 'admin' : 'user', u.id);
  }

  await db.prepare("INSERT INTO settings (key, value) VALUES ('ownership_migrated', ?)").run(new Date().toISOString());
  return { migrated: true, ownerId, moved };
}

// ---------------------------------------------------------------------------
// Route helpers
// ---------------------------------------------------------------------------

/** The signed-in user's id. requireAuth guarantees it on protected routes. */
function ownerId(req) {
  const id = req.user && req.user.id;
  if (!Number.isInteger(id)) {
    const err = new Error('Signed-in user missing.');
    err.status = 401;
    throw err;
  }
  return id;
}

/**
 * router.param handler: any route with :param must name a row the signed-in
 * user owns, or it answers 404 (never 403, so ids of other accounts are not
 * confirmed to exist). Put it on a router once and no route can skip it.
 */
function requireOwned(table, { column = 'id', notFound = 'Not found.' } = {}) {
  return async (req, res, next, value) => {
    try {
      const { getDb } = require('../db');
      const db = await getDb();
      const row = await db.prepare(`SELECT ${column} FROM ${table} WHERE ${column} = ? AND user_id = ?`).get(value, ownerId(req));
      if (!row) return res.status(404).json({ error: notFound });
      next();
    } catch (err) {
      next(err);
    }
  };
}

module.exports = {
  OWNED_TABLES,
  applyOwnershipSchema,
  claimLegacyData,
  ownerId,
  requireOwned,
};
