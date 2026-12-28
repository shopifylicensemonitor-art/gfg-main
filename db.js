/**
 * db.js — Dual-mode database connector (SQLite + PostgreSQL).
 *
 * If DATABASE_URL is set in .env, connects to PostgreSQL (e.g. Supabase).
 * Otherwise, uses sql.js (pure JS/WASM) for local SQLite storage.
 *
 * Both adapters expose the same async API:
 *   db.prepare(sql).all(...params)   → Promise<[{ col: val, … }, …]>
 *   db.prepare(sql).get(...params)   → Promise<{ col: val, … } | undefined>
 *   db.prepare(sql).run(...params)   → Promise<{ changes, lastInsertRowid }>
 *   db.exec(sql)                     → Promise<void>
 *   db.transaction(fn)               → async callable wrapper
 */

require('dotenv').config();
const crypto = require('node:crypto');

let ready = null; // Promise that resolves to the wrapped db

// ============================================================================
// PostgreSQL Adapter
// ============================================================================

function createPgAdapter() {
  const { Pool } = require('pg');
  const dbUrl = process.env.DATABASE_URL || '';
  const isSupabase = dbUrl.includes('supabase') || dbUrl.includes('pooler');
  
  const pool = new Pool({
    connectionString: dbUrl,
    ssl: isSupabase || dbUrl.includes('sslmode=') ? { rejectUnauthorized: false } : undefined,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
    max: 10,
  });
  // A dropped idle connection is replaced on the next query; without a
  // listener it would stop the whole process.
  pool.on('error', (err) => console.warn('Idle PostgreSQL connection lost:', err.message));

  /** Convert SQLite-style `?` placeholders to PG-style `$1, $2, ...` */
  function convertPlaceholders(sql) {
    let idx = 0;
    return sql.replace(/\?/g, () => `$${++idx}`);
  }

  /** Convert SQLite datetime('now') to PG NOW() */
  function convertDatetime(sql) {
    return sql.replace(/datetime\('now'\)/gi, 'NOW()');
  }

  /** Append RETURNING id to INSERT statements so lastInsertRowid works */
  function appendReturning(sql) {
    const trimmed = sql.trim();
    // Do NOT append RETURNING id to tables that do not have an `id` column
    if (
      /^INSERT\s/i.test(trimmed) &&
      !/RETURNING\s/i.test(trimmed) &&
      !/INSERT\s+INTO\s+(campaign_recipients|settings|device_states|user_settings|user_ai_rules|suppressions|bounces)\b/i.test(trimmed)
    ) {
      return trimmed.replace(/;?\s*$/, ' RETURNING id');
    }
    return sql;
  }

  /** Full SQL conversion pipeline */
  function convertSql(sql) {
    return appendReturning(convertDatetime(convertPlaceholders(sql)));
  }

  const wrapped = {
    _isPg: true,

    async close() {
      await pool.end();
    },

    async exec(sql) {
      // PG exec: run raw SQL (for DDL)
      await pool.query(sql);
    },

    prepare(sql) {
      const pgSql = convertSql(sql);
      return {
        async all(...params) {
          const flat = flattenParams(params);
          const result = await pool.query(pgSql, flat);
          return result.rows;
        },
        async get(...params) {
          const flat = flattenParams(params);
          const result = await pool.query(pgSql, flat);
          return result.rows[0] || undefined;
        },
        async run(...params) {
          const flat = flattenParams(params);
          let result;
          try {
            result = await pool.query(pgSql, flat);
          } catch (err) {
            if (err.message && err.message.includes('column "id" does not exist')) {
              const fallbackSql = pgSql.replace(/\s+RETURNING\s+id/gi, '');
              result = await pool.query(fallbackSql, flat);
            } else {
              throw err;
            }
          }
          // Try to extract lastInsertRowid from RETURNING clause
          let lastId = 0;
          if (result.rows && result.rows[0] && result.rows[0].id) {
            lastId = result.rows[0].id;
          }
          return { changes: result.rowCount || 0, lastInsertRowid: lastId };
        },
      };
    },

    transaction(fn) {
      return async (...args) => {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          // Replace pool with client for the duration of the transaction
          const txDb = { ...wrapped };
          txDb.prepare = (sql) => {
            const pgSql = convertSql(sql);
            return {
              async all(...params) {
                const flat = flattenParams(params);
                const result = await client.query(pgSql, flat);
                return result.rows;
              },
              async get(...params) {
                const flat = flattenParams(params);
                const result = await client.query(pgSql, flat);
                return result.rows[0] || undefined;
              },
              async run(...params) {
                const flat = flattenParams(params);
                let result;
                try {
                  result = await client.query(pgSql, flat);
                } catch (err) {
                  if (err.message && err.message.includes('column "id" does not exist')) {
                    const fallbackSql = pgSql.replace(/\s+RETURNING\s+id/gi, '');
                    result = await client.query(fallbackSql, flat);
                  } else {
                    throw err;
                  }
                }
                let lastId = 0;
                if (result.rows && result.rows[0] && result.rows[0].id) {
                  lastId = result.rows[0].id;
                }
                return { changes: result.rowCount || 0, lastInsertRowid: lastId };
              },
            };
          };
          const result = await fn(txDb, ...args);
          await client.query('COMMIT');
          return result;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      };
    },
  };

  return wrapped;
}

// ============================================================================
// SQLite Adapter (wrapped in Promises for API compatibility)
// ============================================================================

function createSqliteAdapter() {
  const initSqlJs = require('sql.js');
  const fs = require('fs');
  const path = require('path');
  const os = require('os');

  const isServerless = !!(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.VERCEL);
  // Tests get their own file: they must never open the database a running
  // server is using (that once emptied it). SQLITE_PATH overrides both.
  const underTest = !!process.env.NODE_TEST_CONTEXT;
  const DB_PATH = process.env.SQLITE_PATH
    ? path.resolve(process.env.SQLITE_PATH)
    : underTest
      ? path.join(os.tmpdir(), `peakx-test-${process.pid}.db`)
      : isServerless
        ? path.join(os.tmpdir(), 'mailflow.db')
        : path.join(__dirname, 'mailflow.db');
  let rawDb = null;

  // Debounced async save to avoid blocking the event loop on every write.
  let saveTimer = null;
  let lastSave = Promise.resolve();

  // Saves take turns: on a slow disk the next one used to start while this one
  // was still writing the same temp file.
  function doSave() {
    lastSave = lastSave.then(async () => {
      if (!rawDb) return;
      try {
        // Write a temp file, then swap it in. Writing in place empties the file
        // first, so a crash or kill mid-save used to leave a 0-byte database.
        const tmpPath = `${DB_PATH}.tmp`;
        await fs.promises.writeFile(tmpPath, Buffer.from(rawDb.export()));
        await fs.promises.rename(tmpPath, DB_PATH);
      } catch (err) {
        console.warn('SQLite disk save skipped (read-only filesystem or serverless context):', err.message);
      }
    });
    return lastSave;
  }

  function scheduleSave(delay = 1000) {
    if (!rawDb) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      // fire and forget, errors logged
      doSave().catch((err) => console.error('SQLite async save error', err));
      saveTimer = null;
    }, delay);
  }

  async function flushSave() {
    if (!rawDb) return;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
      // ensure one final save
      doSave();
    }
    await lastSave;
  }

  return (async () => {
    const SQL = await initSqlJs({
      locateFile: file => {
        const candidatePaths = [
          path.join(__dirname, file),
          path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', file),
          path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', file),
          path.join(process.cwd(), 'gfg-main', 'node_modules', 'sql.js', 'dist', file)
        ];
        for (const p of candidatePaths) {
          if (fs.existsSync(p)) return p;
        }
        return file;
      }
    });

    const backupPath = `${DB_PATH}.bak`;
    const sizeOf = (p) => (fs.existsSync(p) ? fs.statSync(p).size : -1);

    // An empty file is a damaged database, not a new one: keep it aside and
    // fall back to the last good copy instead of starting over silently.
    if (sizeOf(DB_PATH) === 0) {
      const aside = `${DB_PATH}.empty-${Date.now()}`;
      fs.renameSync(DB_PATH, aside);
      console.warn(`SQLite file was empty; moved it to ${aside}.`);
      if (sizeOf(backupPath) > 0) {
        fs.copyFileSync(backupPath, DB_PATH);
        console.warn(`Restored the database from ${backupPath}.`);
      }
    }

    if (sizeOf(DB_PATH) > 0) {
      const fileBuffer = fs.readFileSync(DB_PATH);
      rawDb = new SQL.Database(fileBuffer);
      // Last good copy from this start, used if the main file is ever damaged.
      try { fs.copyFileSync(DB_PATH, backupPath); } catch (err) { console.warn('SQLite backup skipped:', err.message); }
      console.log('SQLite database loaded from disk.');
    } else {
      rawDb = new SQL.Database();
      console.log('New SQLite database created.');
    }

    let lastTransaction = Promise.resolve();

    const wrapped = {
      _isPg: false,

        async close() {
          await flushSave();
          if (rawDb) {
            rawDb.close();
          }
        },

      async exec(sql) {
        rawDb.run(sql);
        scheduleSave();
      },

      prepare(sql) {
        return {
          async all(...params) {
            const flat = flattenParams(params);
            try {
              const stmt = rawDb.prepare(sql);
              if (flat.length) stmt.bind(flat);
              const rows = [];
              while (stmt.step()) {
                rows.push(stmt.getAsObject());
              }
              stmt.free();
              return rows;
            } catch (err) {
              throw err;
            }
          },

          async get(...params) {
            const flat = flattenParams(params);
            try {
              const stmt = rawDb.prepare(sql);
              if (flat.length) stmt.bind(flat);
              let row;
              if (stmt.step()) {
                row = stmt.getAsObject();
              }
              stmt.free();
              return row;
            } catch (err) {
              throw err;
            }
          },

          async run(...params) {
            const flat = flattenParams(params);
            try {
              rawDb.run(sql, flat);
              scheduleSave();
              const info = rawDb.getRowsModified
                ? rawDb.getRowsModified()
                : 0;
              let lastId = 0;
              try {
                const idStmt = rawDb.prepare('SELECT last_insert_rowid() as id');
                if (idStmt.step()) {
                  lastId = idStmt.getAsObject().id;
                }
                idStmt.free();
              } catch (_) { /* ignore */ }
              return { changes: info, lastInsertRowid: lastId };
            } catch (err) {
              throw err;
            }
          },
        };
      },

      // There is one connection, so transactions take turns (a second BEGIN is
      // an error). Never start one inside another: it would wait for itself.
      transaction(fn) {
        return (...args) => {
          const run = lastTransaction.then(async () => {
            rawDb.run('BEGIN TRANSACTION');
            try {
              const result = await fn(wrapped, ...args);
              rawDb.run('COMMIT');
              scheduleSave();
              return result;
            } catch (err) {
              rawDb.run('ROLLBACK');
              throw err;
            }
          });
          lastTransaction = run.catch(() => {});
          return run;
        };
      },
    };

    /** Save now, and make that the last good copy too. */
    async function saveWithBackup() {
      scheduleSave();
      await flushSave();
      try { fs.copyFileSync(DB_PATH, backupPath); } catch (err) { console.warn('SQLite backup skipped:', err.message); }
    }

    // Expose flushSave as `save` for compatibility (returns a Promise)
    return { rawDb, wrapped, save: flushSave, saveWithBackup };
  })();
}

// ============================================================================
// Shared Helpers
// ============================================================================

/** Flatten params so callers can do .run(a, b, c) or .run([a, b, c]). */
function flattenParams(params) {
  if (params.length === 0) return [];
  if (params.length === 1 && Array.isArray(params[0])) return params[0];
  return params;
}

// ============================================================================
// DDL — Table creation
// ============================================================================

const SQLITE_DDL = `
  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    access_token TEXT,
    refresh_token TEXT,
    token_expiry INTEGER,
    daily_sent INTEGER DEFAULT 0,
    daily_limit INTEGER DEFAULT 450,
    last_reset TEXT,
    status TEXT DEFAULT 'active',
    display_name TEXT DEFAULT '',
    type TEXT DEFAULT 'oauth',
    smtp_host TEXT,
    smtp_port INTEGER,
    smtp_user TEXT,
    smtp_pass TEXT,
    smtp_secure INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    list_name TEXT NOT NULL,
    email TEXT NOT NULL,
    fields TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS campaigns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    subject TEXT NOT NULL,
    body_html TEXT,
    body_plain TEXT,
    contact_list TEXT NOT NULL,
    delay_seconds INTEGER DEFAULT 30,
    start_time TEXT DEFAULT '08:00',
    end_time TEXT DEFAULT '22:00',
    status TEXT DEFAULT 'draft',
    total_contacts INTEGER DEFAULT 0,
    sent_count INTEGER DEFAULT 0,
    failed_count INTEGER DEFAULT 0,
    content_variations TEXT,
    content_mode TEXT DEFAULT 'single',
    send_order TEXT DEFAULT 'series',
    time_zone TEXT,
    send_days TEXT,
    sender_ids TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id INTEGER NOT NULL,
    recipient_email TEXT NOT NULL,
    account_id INTEGER,
    status TEXT DEFAULT 'pending',
    retry_count INTEGER DEFAULT 0,
    scheduled_at TEXT,
    sent_at TEXT,
    error TEXT,
    fields TEXT,
    final_subject TEXT,
    final_body TEXT,
    opens_count INTEGER DEFAULT 0,
    clicks_count INTEGER DEFAULT 0,
    FOREIGN KEY (campaign_id) REFERENCES campaigns(id),
    FOREIGN KEY (account_id) REFERENCES accounts(id)
  );

  CREATE TABLE IF NOT EXISTS logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id INTEGER,
    account_id INTEGER,
    recipient_email TEXT,
    status TEXT,
    message TEXT,
    queue_id INTEGER,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    subject TEXT NOT NULL,
    body_html TEXT,
    body_plain TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    name TEXT DEFAULT '',
    picture TEXT DEFAULT '',
    role TEXT DEFAULT 'admin',
    last_login TEXT DEFAULT (datetime('now')),
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE IF NOT EXISTS campaign_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id INTEGER NOT NULL,
    step_number INTEGER NOT NULL,
    subject TEXT NOT NULL,
    body_html TEXT,
    body_plain TEXT,
    delay_seconds INTEGER DEFAULT 86400,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS campaign_recipients (
    campaign_id INTEGER NOT NULL,
    recipient_email TEXT NOT NULL,
    status TEXT DEFAULT 'active',
    current_step INTEGER DEFAULT 1,
    last_sent_at TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    PRIMARY KEY (campaign_id, recipient_email),
    FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS device_states (
    device_id TEXT PRIMARY KEY,
    ip_address TEXT,
    state_data TEXT NOT NULL,
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS ai_config (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider TEXT NOT NULL DEFAULT 'openrouter',
    api_key_encrypted TEXT NOT NULL,
    base_url TEXT NOT NULL DEFAULT 'https://openrouter.ai/api/v1',
    model TEXT NOT NULL DEFAULT 'openai/gpt-4o-mini',
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS ai_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    rule_type TEXT NOT NULL UNIQUE,
    content TEXT NOT NULL,
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS inbox_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER,
    sender_email TEXT NOT NULL,
    recipient_email TEXT NOT NULL,
    subject TEXT,
    body_text TEXT,
    body_html TEXT,
    sentiment TEXT DEFAULT 'neutral',
    is_read INTEGER DEFAULT 0,
    message_id TEXT UNIQUE,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS unsubscribes (
    email TEXT PRIMARY KEY,
    source TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );
`;

const PG_DDL = `
  CREATE TABLE IF NOT EXISTS accounts (
    id SERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    access_token TEXT,
    refresh_token TEXT,
    token_expiry BIGINT,
    daily_sent INTEGER DEFAULT 0,
    daily_limit INTEGER DEFAULT 450,
    last_reset TIMESTAMPTZ,
    status TEXT DEFAULT 'active',
    display_name TEXT DEFAULT '',
    type TEXT DEFAULT 'oauth',
    smtp_host TEXT,
    smtp_port INTEGER,
    smtp_user TEXT,
    smtp_pass TEXT,
    smtp_secure INTEGER DEFAULT 1,
    imap_host TEXT,
    imap_port INTEGER,
    imap_user TEXT,
    imap_pass TEXT,
    imap_secure INTEGER DEFAULT 1,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS contacts (
    id SERIAL PRIMARY KEY,
    list_name TEXT NOT NULL,
    email TEXT NOT NULL,
    fields TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS campaigns (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    subject TEXT NOT NULL,
    body_html TEXT,
    body_plain TEXT,
    contact_list TEXT NOT NULL,
    delay_seconds INTEGER DEFAULT 30,
    start_time TEXT DEFAULT '08:00',
    end_time TEXT DEFAULT '22:00',
    status TEXT DEFAULT 'draft',
    total_contacts INTEGER DEFAULT 0,
    sent_count INTEGER DEFAULT 0,
    failed_count INTEGER DEFAULT 0,
    content_variations TEXT,
    content_mode TEXT DEFAULT 'single',
    send_order TEXT DEFAULT 'series',
    time_zone TEXT,
    send_days TEXT,
    sender_ids TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS queue (
    id SERIAL PRIMARY KEY,
    campaign_id INTEGER NOT NULL REFERENCES campaigns(id),
    recipient_email TEXT NOT NULL,
    account_id INTEGER REFERENCES accounts(id),
    status TEXT DEFAULT 'pending',
    retry_count INTEGER DEFAULT 0,
    scheduled_at TIMESTAMPTZ,
    sent_at TIMESTAMPTZ,
    error TEXT,
    fields TEXT,
    final_subject TEXT,
    final_body TEXT,
    opens_count INTEGER DEFAULT 0,
    clicks_count INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS logs (
    id SERIAL PRIMARY KEY,
    campaign_id INTEGER,
    account_id INTEGER,
    recipient_email TEXT,
    status TEXT,
    message TEXT,
    queue_id INTEGER,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS templates (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    subject TEXT NOT NULL,
    body_html TEXT,
    body_plain TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT DEFAULT '',
    picture TEXT DEFAULT '',
    role TEXT DEFAULT 'admin',
    last_login TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE IF NOT EXISTS campaign_steps (
    id SERIAL PRIMARY KEY,
    campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    step_number INTEGER NOT NULL,
    subject TEXT NOT NULL,
    body_html TEXT,
    body_plain TEXT,
    delay_seconds INTEGER DEFAULT 86400,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS campaign_recipients (
    campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    recipient_email TEXT NOT NULL,
    status TEXT DEFAULT 'active',
    current_step INTEGER DEFAULT 1,
    last_sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (campaign_id, recipient_email)
  );

  CREATE TABLE IF NOT EXISTS device_states (
    device_id TEXT PRIMARY KEY,
    ip_address TEXT,
    state_data TEXT NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS ai_config (
    id SERIAL PRIMARY KEY,
    provider TEXT NOT NULL DEFAULT 'openrouter',
    api_key_encrypted TEXT NOT NULL,
    base_url TEXT NOT NULL DEFAULT 'https://openrouter.ai/api/v1',
    model TEXT NOT NULL DEFAULT 'openai/gpt-4o-mini',
    updated_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS ai_rules (
    id SERIAL PRIMARY KEY,
    rule_type TEXT NOT NULL UNIQUE,
    content TEXT NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS inbox_messages (
    id SERIAL PRIMARY KEY,
    account_id INTEGER,
    sender_email TEXT NOT NULL,
    recipient_email TEXT NOT NULL,
    subject TEXT,
    body_text TEXT,
    body_html TEXT,
    sentiment TEXT DEFAULT 'neutral',
    is_read INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS unsubscribes (
    email TEXT PRIMARY KEY,
    source TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );
`;

// ============================================================================
// Initialisation
// ============================================================================

const { applyOwnershipSchema, claimLegacyData } = require('./lib/ownership');
const { encryptSavedSecrets, encryptionKeyId } = require('./lib/secrets');

/** Give data from before accounts existed to the first admin (runs once). */
async function runLegacyClaim(db) {
  try {
    const result = await claimLegacyData(db);
    if (result.migrated) console.log('Existing data moved into the admin account', JSON.stringify(result.moved));
  } catch (err) {
    console.error('Moving existing data into the admin account failed:', err.message);
  }
}

/** Encrypt passwords and keys that aren't yet. Returns how many changed, or null if it failed. */
async function runEncryption(db) {
  try {
    return await encryptSavedSecrets(db);
  } catch (err) {
    console.error('Encrypting saved passwords and keys failed:', err.message);
    return null; // they still work as they are; the next start tries again
  }
}

// Performance indexes (idempotent — safe to run on every startup)
const INDEX_DDL = `
  CREATE INDEX IF NOT EXISTS idx_queue_status_campaign ON queue(status, campaign_id);
  CREATE INDEX IF NOT EXISTS idx_queue_scheduled_at ON queue(scheduled_at);
  CREATE INDEX IF NOT EXISTS idx_contacts_list_name ON contacts(list_name);
  CREATE INDEX IF NOT EXISTS idx_logs_created_at ON logs(created_at);
  CREATE INDEX IF NOT EXISTS idx_inbox_recipient ON inbox_messages(recipient_email);
  CREATE INDEX IF NOT EXISTS idx_inbox_created_at ON inbox_messages(created_at);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_inbox_message_id ON inbox_messages(message_id);
`;

/** Every table, column and index Postgres needs. Safe to run again. */
async function setUpPg(adapter) {
  await adapter.exec(PG_DDL);
  try {
    await adapter.exec("ALTER TABLE accounts ADD COLUMN IF NOT EXISTS daily_limit INTEGER DEFAULT 450;");
  } catch (_) {}
  try {
    await adapter.exec("ALTER TABLE accounts ADD COLUMN IF NOT EXISTS imap_host TEXT;");
    await adapter.exec("ALTER TABLE accounts ADD COLUMN IF NOT EXISTS imap_port INTEGER;");
    await adapter.exec("ALTER TABLE accounts ADD COLUMN IF NOT EXISTS imap_user TEXT;");
    await adapter.exec("ALTER TABLE accounts ADD COLUMN IF NOT EXISTS imap_pass TEXT;");
    await adapter.exec("ALTER TABLE accounts ADD COLUMN IF NOT EXISTS imap_secure INTEGER DEFAULT 1;");
  } catch (_) {}
  try {
    await adapter.exec("ALTER TABLE queue ADD COLUMN IF NOT EXISTS retry_count INTEGER DEFAULT 0;");
  } catch (_) {}
  try {
    await adapter.exec("ALTER TABLE queue ADD COLUMN IF NOT EXISTS step_number INTEGER DEFAULT 1;");
  } catch (_) {}
  try {
    await adapter.exec("ALTER TABLE queue ADD COLUMN IF NOT EXISTS campaign_step_id INTEGER;");
  } catch (_) {}
  try {
    await adapter.exec("ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS send_order TEXT DEFAULT 'series';");
    // Sending days and their time zone, and the mailboxes a campaign may use
    for (const col of ['time_zone', 'send_days', 'sender_ids']) {
      await adapter.exec(`ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS ${col} TEXT;`);
    }
  } catch (_) {}
  try {
    // Follow-up threading: our Message-ID for each send, the Gmail thread, and what it replies to
    await adapter.exec("ALTER TABLE queue ADD COLUMN IF NOT EXISTS sent_message_id TEXT;");
    // Sending pace per mailbox: ramp-up and random gaps between sends
    for (const [col, type] of [['ramp_enabled', 'INTEGER DEFAULT 1'], ['ramp_start', 'INTEGER DEFAULT 20'], ['ramp_days', 'INTEGER DEFAULT 21'], ['ramp_started_at', 'TEXT'], ['min_gap_seconds', 'INTEGER DEFAULT 60'], ['max_gap_seconds', 'INTEGER DEFAULT 180'], ['next_send_at', 'TEXT']]) {
      await adapter.exec(`ALTER TABLE accounts ADD COLUMN IF NOT EXISTS ${col} ${type};`);
    }
    await adapter.exec("ALTER TABLE queue ADD COLUMN IF NOT EXISTS thread_id TEXT;");
    await adapter.exec("ALTER TABLE queue ADD COLUMN IF NOT EXISTS in_reply_to TEXT;");
  } catch (_) {}
  try {
    await adapter.exec("ALTER TABLE inbox_messages ADD COLUMN IF NOT EXISTS message_id TEXT;");
  } catch (_) {}
  try {
    await adapter.exec("ALTER TABLE inbox_messages ADD COLUMN IF NOT EXISTS thread_id TEXT;");
    await adapter.exec("ALTER TABLE inbox_messages ADD COLUMN IF NOT EXISTS rfc_message_id TEXT;");
    // Your answer to it, and which way of telling replies apart gave it its label
    await adapter.exec("ALTER TABLE inbox_messages ADD COLUMN IF NOT EXISTS replied_at TEXT;");
    await adapter.exec("ALTER TABLE inbox_messages ADD COLUMN IF NOT EXISTS reply_text TEXT;");
    await adapter.exec("ALTER TABLE inbox_messages ADD COLUMN IF NOT EXISTS label_version INTEGER;");
  } catch (_) {}
  try {
    await adapter.exec("DELETE FROM inbox_messages WHERE id NOT IN (SELECT MIN(id) FROM inbox_messages GROUP BY message_id) AND message_id IS NOT NULL;");
  } catch (_) {}
  try {
    await adapter.exec(INDEX_DDL);
  } catch (_) {}
  await applyOwnershipSchema(adapter, true);
}

/** Changes when the setup above does, or the key that locks saved passwords. */
async function pgSetupVersion() {
  const statements = [];
  await setUpPg({ exec: async (sql) => { statements.push(sql); } });
  return crypto.createHash('sha256').update(JSON.stringify([statements, encryptionKeyId()])).digest('hex').slice(0, 16);
}

/**
 * Sets the database up, unless it is already on this version. The setup is
 * about 50 round trips, and every new server instance on the live site used
 * to make them all before its first answer.
 */
async function preparePg(adapter) {
  const version = await pgSetupVersion();
  let done = {};
  try {
    const rows = await adapter.prepare("SELECT key, value FROM settings WHERE key IN ('db_setup_version', 'ownership_migrated')").all();
    done = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  } catch (err) {
    if (err.code !== '42P01') throw err; // 42P01: no such table, so a new database
  }
  if (done.db_setup_version === version) {
    if (!done.ownership_migrated) await runLegacyClaim(adapter); // waits for an ADMIN_EMAIL
    return;
  }

  // Setup steps ignore their own errors, so count them here: after a failed
  // one the next start has to try again.
  let failed = 0;
  await setUpPg({
    exec: async (sql) => {
      try {
        await adapter.exec(sql);
      } catch (err) {
        failed += 1;
        console.warn('Database setup step failed:', err.message);
        throw err;
      }
    },
  });
  await runLegacyClaim(adapter);
  const encrypted = await runEncryption(adapter);
  if (failed || encrypted === null) return;
  await adapter.prepare("INSERT INTO settings (key, value) VALUES ('db_setup_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(version);
}

async function openDb() {
  const forceSqlite = process.env.USE_SQLITE === 'true';
  const hasPgUrl = !!process.env.DATABASE_URL;
  const usePg = !forceSqlite && hasPgUrl;

  const isLiveHost = process.env.NODE_ENV === 'production'
    || !!(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.VERCEL);
  let pgError = null;

  // A live host has nothing to fall back to, so one slow connection gets a
  // second try before the request fails.
  for (let tries = usePg ? (isLiveHost ? 2 : 1) : 0; tries > 0; tries--) {
    console.log('Connecting to PostgreSQL (Supabase)...');
    const adapter = createPgAdapter();
    try {
      await preparePg(adapter);
      console.log('PostgreSQL database initialised successfully.');
      return adapter;
    } catch (err) {
      pgError = err;
      console.warn('PostgreSQL unavailable:', err.message);
      adapter.close().catch(() => {});
    }
  }

  // A SaaS keeps every customer's data in one shared Postgres database. On a
  // live host a SQLite file is private to one server instance and is lost on
  // restart, so refuse to run there instead of quietly losing data.
  if (isLiveHost && process.env.ALLOW_SQLITE_IN_PRODUCTION !== 'true') {
    if (pgError) throw new Error(`The database could not be reached: ${pgError.message}`);
    throw new Error('DATABASE_URL (PostgreSQL) is required on a live host. Set DATABASE_URL, or ALLOW_SQLITE_IN_PRODUCTION=true for a single-server test.');
  }

  // Fallback to SQLite if Postgres is disabled, unavailable, or misconfigured.
  {
    console.log('Using local SQLite database...');
    const { wrapped, saveWithBackup } = await createSqliteAdapter();
    await wrapped.exec(SQLITE_DDL);
    try {
      await wrapped.exec("ALTER TABLE accounts ADD COLUMN daily_limit INTEGER DEFAULT 450;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE contacts ADD COLUMN fields TEXT;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE campaign_recipients ADD COLUMN status TEXT DEFAULT 'active';");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE campaign_recipients ADD COLUMN current_step INTEGER DEFAULT 1;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE campaign_recipients ADD COLUMN last_sent_at TEXT;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE campaigns ADD COLUMN total_contacts INTEGER DEFAULT 0;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE campaigns ADD COLUMN sent_count INTEGER DEFAULT 0;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE campaigns ADD COLUMN failed_count INTEGER DEFAULT 0;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE campaigns ADD COLUMN content_variations TEXT;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE campaigns ADD COLUMN content_mode TEXT DEFAULT 'single';");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE campaigns ADD COLUMN send_order TEXT DEFAULT 'series';");
    } catch (_) {}
    // Sending days and their time zone, and the mailboxes a campaign may use
    for (const col of ['time_zone', 'send_days', 'sender_ids']) {
      try {
        await wrapped.exec(`ALTER TABLE campaigns ADD COLUMN ${col} TEXT;`);
      } catch (_) {}
    }
    try {
      await wrapped.exec("ALTER TABLE inbox_messages ADD COLUMN IF NOT EXISTS message_id TEXT;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE inbox_messages ADD COLUMN thread_id TEXT;");
    } catch (_) {}
    // Sending pace per mailbox: ramp-up and random gaps between sends
    for (const [col, type] of [['ramp_enabled', 'INTEGER DEFAULT 1'], ['ramp_start', 'INTEGER DEFAULT 20'], ['ramp_days', 'INTEGER DEFAULT 21'], ['ramp_started_at', 'TEXT'], ['min_gap_seconds', 'INTEGER DEFAULT 60'], ['max_gap_seconds', 'INTEGER DEFAULT 180'], ['next_send_at', 'TEXT']]) {
      try {
        await wrapped.exec(`ALTER TABLE accounts ADD COLUMN ${col} ${type};`);
      } catch (_) {}
    }
    for (const col of ['sent_message_id', 'thread_id', 'in_reply_to']) {
      try {
        await wrapped.exec(`ALTER TABLE queue ADD COLUMN ${col} TEXT;`);
      } catch (_) {}
    }
    try {
      await wrapped.exec("ALTER TABLE inbox_messages ADD COLUMN rfc_message_id TEXT;");
    } catch (_) {}
    // Your answer to it, and which way of telling replies apart gave it its label
    for (const col of ['replied_at TEXT', 'reply_text TEXT', 'label_version INTEGER']) {
      try {
        await wrapped.exec(`ALTER TABLE inbox_messages ADD COLUMN ${col};`);
      } catch (_) {}
    }
    try {
      await wrapped.exec("DELETE FROM inbox_messages WHERE rowid NOT IN (SELECT MIN(rowid) FROM inbox_messages GROUP BY message_id) AND message_id IS NOT NULL;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE campaigns ADD COLUMN body_plain TEXT;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE queue ADD COLUMN fields TEXT;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE queue ADD COLUMN final_subject TEXT;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE queue ADD COLUMN final_body TEXT;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE queue ADD COLUMN retry_count INTEGER DEFAULT 0;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE queue ADD COLUMN step_number INTEGER DEFAULT 1;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE queue ADD COLUMN campaign_step_id INTEGER;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE queue ADD COLUMN opens_count INTEGER DEFAULT 0;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE queue ADD COLUMN clicks_count INTEGER DEFAULT 0;");
    } catch (_) {}
    try {
      await wrapped.exec("ALTER TABLE logs ADD COLUMN queue_id INTEGER;");
    } catch (_) {}
    try {
      await wrapped.exec(INDEX_DDL);
    } catch (_) {}
    await applyOwnershipSchema(wrapped, false);
    await runLegacyClaim(wrapped);
    if (await runEncryption(wrapped)) {
      // A SQLite file keeps overwritten text until it is rebuilt.
      await wrapped.exec('VACUUM');
      await saveWithBackup();
    }
    console.log('SQLite database initialised successfully.');
    return wrapped;
  }
}

/**
 * The open database, shared by everyone. If opening it failed, the next call
 * tries again: a server instance used to stay broken until it was shut down.
 */
function getDb() {
  if (!ready) {
    const opening = openDb();
    ready = opening;
    opening.catch(() => { if (ready === opening) ready = null; });
  }
  return ready;
}
getDb();

// Export
module.exports = {
  /** Resolves once the DB is ready. Returns the wrapped db object. */
  getDb,
};
