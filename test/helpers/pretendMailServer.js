/**
 * A mail server on this computer only, so tests can send for real without
 * contacting anyone. Accepts every email except to an address starting with
 * "nobody". Resolves to { port, received, close }.
 */
const net = require('node:net');

module.exports = function pretendMailServer() {
  const received = [];
  const sockets = new Set();
  const server = net.createServer((socket) => {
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
  const close = () => new Promise((ok) => { sockets.forEach((s) => s.destroy()); server.close(ok); });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ port: server.address().port, received, close })));
};
