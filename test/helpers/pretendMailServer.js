/**
 * A mail server on this computer only, so tests can send for real without
 * contacting anyone. Accepts every email except to an address starting with
 * "nobody" (no such address) or "busy" (try again later). Resolves to { port, received, messages, logins, close }: received
 * has the addresses, messages the emails as they came in.
 * Set beforeAccept to run something while an email is on its way.
 */
const net = require('node:net');

module.exports = function pretendMailServer() {
  const received = [];
  const messages = [];
  const logins = [];
  const mail = { received, messages, logins, beforeAccept: null };
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    let text = '';
    let inMessage = false;
    let lines = [];
    const say = (line) => socket.write(`${line}\r\n`);
    say('220 pretend ESMTP');
    socket.on('data', (chunk) => {
      text += chunk;
      for (let end = text.indexOf('\r\n'); end >= 0; end = text.indexOf('\r\n')) {
        const line = text.slice(0, end);
        text = text.slice(end + 2);
        if (inMessage) {
          if (line === '.') {
            inMessage = false;
            messages.push(lines.join('\n'));
            lines = [];
            Promise.resolve(mail.beforeAccept && mail.beforeAccept()).then(() => say('250 Accepted'));
          } else lines.push(line);
        } else if (/^EHLO/i.test(line)) say('250-pretend\r\n250 AUTH PLAIN');
        else if (/^AUTH/i.test(line)) {
          const [, user, pass] = Buffer.from(line.split(' ')[2] || '', 'base64').toString('utf8').split('\0');
          logins.push({ user, pass });
          say('235 Welcome');
        }
        else if (/^RCPT TO:<nobody/i.test(line)) say('550 5.1.1 No such user');
        else if (/^RCPT TO:<busy/i.test(line)) say('451 4.3.2 Please try again later');
        else if (/^RCPT TO/i.test(line)) { received.push(line.match(/<(.+?)>/)[1]); say('250 OK'); }
        else if (/^DATA/i.test(line)) { inMessage = true; say('354 Go ahead'); }
        else if (/^QUIT/i.test(line)) { say('221 Bye'); socket.end(); }
        else say('250 OK');
      }
    });
  });
  mail.close = () => new Promise((ok) => { sockets.forEach((s) => s.destroy()); server.close(ok); });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(Object.assign(mail, { port: server.address().port }))));
};
