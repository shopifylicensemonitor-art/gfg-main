/**
 * An incoming (IMAP) mail server on this computer only. Resolves to
 * { port, folders, commands, password, close }. folders: { INBOX: [{ uid, text }] },
 * where text is a whole email. commands has every line the app sent.
 */
const net = require('node:net');

const header = (text) => `${text.split('\r\n\r\n')[0]}\r\n\r\n`;
const body = (text) => text.slice(header(text).length);
const field = (text, name) => (new RegExp(`^${name}: (.*)$`, 'im').exec(header(text)) || [])[1] || '';
const quoted = (value) => (value ? `"${value.replace(/(["\\])/g, '\\$1')}"` : 'NIL');
const literal = (value) => `{${Buffer.byteLength(value)}}\r\n${value}`;
function person(value) {
  const m = /^(?:"?([^"<]*?)"?\s*)?<?([^\s<>@]+)@([^\s<>]+?)>?$/.exec(value);
  return m ? `((${quoted(m[1])} NIL ${quoted(m[2])} ${quoted(m[3])}))` : 'NIL';
}
/** Text only, or a report: the text and the machine-readable part. */
function parts(text) {
  const boundary = (/boundary="([^"]+)"/.exec(field(text, 'Content-Type')) || [])[1];
  if (!boundary) return null;
  return body(text).split(`--${boundary}`).slice(1, -1).map((p) => p.replace(/^\r\n/, '').replace(/\r\n$/, ''));
}
const single = (text) => {
  const [type, sub] = (field(text, 'Content-Type').split(';')[0] || 'text/plain').split('/');
  return `(${quoted(type)} ${quoted(sub)} NIL NIL NIL ${quoted(field(text, 'Content-Transfer-Encoding') || '7bit')} ${body(text).length}${type === 'text' ? ' 1' : ''})`;
};

module.exports = function pretendInbox({ password = 'test', folders = { INBOX: [] } } = {}) {
  const server = { folders, commands: [], password };
  const sockets = new Set();
  const tcp = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    let open = [];
    let waiting = '';
    const say = (line) => socket.write(`${line}\r\n`);
    say('* OK [CAPABILITY IMAP4rev1 SPECIAL-USE] ready');
    const answer = (line) => {
      server.commands.push(line);
      const [, tag, rest] = /^(\S+) (.*)$/.exec(line);
      const done = (words = 'OK done') => say(`${tag} ${words}`);
      if (/^CAPABILITY/i.test(rest)) { say('* CAPABILITY IMAP4rev1 SPECIAL-USE'); return done(); }
      if (/^LOGIN/i.test(rest)) return done(rest.endsWith(` ${server.password}`) || rest.endsWith(`"${server.password}"`) ? 'OK welcome' : 'NO [AUTHENTICATIONFAILED] Invalid credentials');
      if (/^(LIST|LSUB)/i.test(rest)) {
        if (/^LIST "" ""$/i.test(rest)) say('* LIST (\\Noselect) "/" ""');
        else if (/^LIST/i.test(rest)) for (const name of Object.keys(server.folders)) say(`* LIST (\\HasNoChildren${name === 'INBOX' ? '' : ' \\Junk'}) "/" ${quoted(name)}`);
        return done();
      }
      if (/^(EXAMINE|SELECT)/i.test(rest)) {
        open = server.folders[rest.split(' ')[1].replace(/"/g, '')] || [];
        say(`* ${open.length} EXISTS`);
        say('* FLAGS (\\Seen)');
        say('* OK [UIDVALIDITY 7] ok');
        say(`* OK [UIDNEXT ${(open.at(-1)?.uid || 0) + 1}] ok`);
        return done('OK [READ-ONLY] done');
      }
      if (/^UID SEARCH/i.test(rest)) {
        const from = Number((/UID (\d+):\*/i.exec(rest.slice(4)) || [])[1] || 0);
        // As real servers do: "9:*" gives the last message, also when its number is lower.
        const found = open.filter((m, i) => m.uid >= from || i === open.length - 1);
        say(`* SEARCH ${found.map((m) => m.uid).join(' ')}`);
        return done();
      }
      if (/^UID FETCH/i.test(rest)) {
        const wanted = rest.split(' ')[2].split(',').flatMap((r) => { const [a, b = a] = r.split(':').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); });
        open.forEach((m, i) => {
          if (!wanted.includes(m.uid)) return;
          const out = [`UID ${m.uid}`];
          const inside = parts(m.text);
          if (/ENVELOPE/i.test(rest)) {
            const from = person(field(m.text, 'From'));
            out.push(`ENVELOPE (${quoted(field(m.text, 'Date'))} ${quoted(field(m.text, 'Subject'))} ${from} ${from} ${from} ${person(field(m.text, 'To'))} NIL NIL ${quoted(field(m.text, 'In-Reply-To'))} ${quoted(field(m.text, 'Message-ID'))})`);
          }
          if (/INTERNALDATE/i.test(rest)) out.push('INTERNALDATE "20-Dec-2026 10:00:00 +0000"');
          if (/RFC822\.SIZE/i.test(rest)) out.push(`RFC822.SIZE ${m.text.length}`);
          if (/BODYSTRUCTURE/i.test(rest)) out.push(`BODYSTRUCTURE ${inside ? `(${inside.map(single).join('')} "report")` : single(m.text)}`);
          for (const [, section, start] of rest.matchAll(/BODY\.PEEK\[([^\]]*)\](?:<(\d+)\.\d+>)?/gi)) {
            const n = (/^(\d+)/.exec(section) || [])[1];
            const value = /^HEADER$/i.test(section) ? header(m.text) : /^TEXT$/i.test(section) ? body(m.text)
              : n && inside ? (/MIME$/i.test(section) ? header(inside[n - 1]) : body(inside[n - 1])) : m.text;
            out.push(`BODY[${section}]${start === undefined ? '' : `<${start}>`} ${literal(value.slice(Number(start) || 0))}`);
          }
          say(`* ${i + 1} FETCH (${out.join(' ')})`);
        });
        return done();
      }
      if (/^LOGOUT/i.test(rest)) { say('* BYE'); done(); return socket.end(); }
      return done(/^(NOOP|CLOSE|ID|NAMESPACE|ENABLE)/i.test(rest) ? 'OK done' : 'BAD unknown');
    };
    socket.on('data', (chunk) => {
      waiting += chunk;
      for (let end = waiting.indexOf('\r\n'); end >= 0; end = waiting.indexOf('\r\n')) {
        const line = waiting.slice(0, end);
        waiting = waiting.slice(end + 2);
        if (line) answer(line);
      }
    });
  });
  server.close = () => new Promise((ok) => { sockets.forEach((s) => s.destroy()); tcp.close(ok); });
  return new Promise((ok) => tcp.listen(0, '127.0.0.1', () => ok(Object.assign(server, { port: tcp.address().port }))));
};
