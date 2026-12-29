/**
 * lib/secrets.js — encrypts what opens someone's mailbox or AI service before
 * it is saved: mailbox passwords, the keys Google gives us and AI keys.
 *
 * They are locked with AI_ENCRYPTION_KEY, or with JWT_SECRET while that isn't
 * set. Whoever loses that secret has to connect every mailbox again.
 *
 * Moving from JWT_SECRET to an AI_ENCRYPTION_KEY of its own: set it, keep
 * JWT_SECRET for one more start (what it locked is locked again with the new
 * one), and from then on JWT_SECRET can change too.
 *
 * Saved as ENC:<secret id>:<iv>:<tag>:<data> (AES-256-GCM). AI keys saved by
 * older versions have no secret id.
 */
const crypto = require('crypto');
const logger = require('../logger');

const sha256 = (data) => crypto.createHash('sha256').update(data).digest();

/** The secrets we can read with. New values are locked with the first. */
function secrets() {
  return [process.env.AI_ENCRYPTION_KEY, process.env.JWT_SECRET].filter(Boolean).map((text) => {
    const key = sha256(String(text));
    return { key, id: sha256(key).toString('hex').slice(0, 8) };
  });
}

/** A password or key, locked for saving. Nothing gives null. */
function encrypt(text) {
  if (!text) return null;
  const [secret] = secrets();
  if (!secret) throw new Error('AI_ENCRYPTION_KEY is not set, so passwords and keys can’t be saved safely.');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', secret.key, iv);
  const data = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return ['ENC', secret.id, ...[iv, cipher.getAuthTag(), data].map((part) => part.toString('hex'))].join(':');
}

/** The password or key itself. Throws if it was locked with a secret we don't have. */
function decrypt(saved) {
  if (!saved || !String(saved).startsWith('ENC:')) return saved || null; // saved before encryption
  const parts = String(saved).split(':');
  const id = parts.length === 5 ? parts[1] : null;
  const [iv, tag, data] = parts.slice(-3).map((hex) => Buffer.from(hex, 'hex'));
  for (const secret of secrets()) {
    if (id && secret.id !== id) continue;
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', secret.key, iv, { authTagLength: 16 });
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    } catch (_) { /* locked with the other secret */ }
  }
  throw new Error('Locked with a different AI_ENCRYPTION_KEY or JWT_SECRET.');
}

const SAVED = { accounts: ['access_token', 'refresh_token', 'smtp_pass', 'imap_pass'], ai_config: ['api_key_encrypted'] };

/**
 * Lock everything that isn't locked with today's secret yet: values from
 * before encryption, and those locked with an older secret. Runs when the
 * database is set up or the secret changes; returns how many values changed.
 */
async function encryptSavedSecrets(db) {
  const [secret] = secrets();
  if (!secret) return 0;
  let changed = 0;
  let unreadable = 0;
  for (const [table, columns] of Object.entries(SAVED)) {
    for (const column of columns) {
      const rows = await db.prepare(`SELECT id, ${column} AS saved FROM ${table} WHERE ${column} <> '' AND ${column} NOT LIKE ?`)
        .all(`ENC:${secret.id}:%`);
      for (const row of rows) {
        let locked;
        try {
          locked = encrypt(decrypt(row.saved));
        } catch (_) {
          unreadable += 1;
          continue;
        }
        // Only if nobody changed it since we read it: another server may just have renewed a key.
        const done = await db.prepare(`UPDATE ${table} SET ${column} = ? WHERE id = ? AND ${column} = ?`).run(locked, row.id, row.saved);
        changed += done.changes || 0;
      }
    }
  }
  if (changed) logger.info({ changed }, 'Encrypted saved mailbox passwords and keys');
  if (unreadable) logger.error({ unreadable }, 'Some saved passwords and keys were locked with a different AI_ENCRYPTION_KEY or JWT_SECRET. Put the old one back, or connect those mailboxes again.');
  return changed;
}

/** Names the key new secrets are locked with, without giving it away. */
function encryptionKeyId() {
  const [secret] = secrets();
  return secret ? secret.id : null;
}

module.exports = { encrypt, decrypt, encryptSavedSecrets, encryptionKeyId };
