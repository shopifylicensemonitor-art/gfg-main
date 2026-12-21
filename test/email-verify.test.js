const test = require('node:test');
const assert = require('node:assert/strict');
const { verifyEmails } = require('../lib/emailVerify');

// Fake DNS so the tests never touch the network.
const fakeResolver = {
  async resolveMx(domain) {
    if (domain === 'gmail.com' || domain === 'acme.com' || domain === 'gmial.com') return [{ exchange: 'mx.' + domain, priority: 10 }];
    if (domain === 'nullmx.com') return [{ exchange: '', priority: 0 }];
    if (domain === 'slowdns.com') throw Object.assign(new Error('timeout'), { code: 'ETIMEOUT' });
    throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' });
  },
  async resolve4() {
    throw Object.assign(new Error('no data'), { code: 'ENODATA' });
  },
};

const statusOf = async (emails) => {
  const { results, summary } = await verifyEmails(emails, { resolver: fakeResolver });
  return { map: Object.fromEntries(results.map((r) => [r.input, r])), summary };
};

test('classifies syntax, disposable, role, typo and DNS outcomes', async () => {
  const { map } = await statusOf([
    'jane@acme.com', 'bad@@acme.com', 'x@mailinator.com', 'info@acme.com',
    'bob@gmial.com', 'ann@nowhere.example', 'z@nullmx.com', 'q@slowdns.com', 'no-reply@acme.com',
  ]);
  assert.equal(map['jane@acme.com'].status, 'valid');
  assert.equal(map['bad@@acme.com'].status, 'invalid');
  assert.equal(map['x@mailinator.com'].status, 'invalid');
  assert.equal(map['info@acme.com'].status, 'risky');
  assert.equal(map['no-reply@acme.com'].status, 'risky');
  assert.equal(map['bob@gmial.com'].status, 'risky');
  assert.equal(map['bob@gmial.com'].suggestion, 'bob@gmail.com');
  assert.equal(map['ann@nowhere.example'].status, 'invalid');
  assert.equal(map['z@nullmx.com'].status, 'invalid');
  assert.equal(map['q@slowdns.com'].status, 'risky');
});

test('normalises case and whitespace and counts duplicates', async () => {
  const { map, summary } = await statusOf(['Jane@Acme.com', ' jane@acme.com ']);
  assert.equal(map['Jane@Acme.com'].email, 'jane@acme.com');
  assert.equal(map[' jane@acme.com '].duplicate, true);
  assert.equal(summary.duplicates, 1);
});
