/**
 * lib/replies.js — reading an answer: what they wrote themselves, what is only
 * the earlier emails repeated under it, and what kind of answer it is.
 */
const { htmlToText } = require('./plainText');

const MOST = 200000;

/** Where mail apps start repeating the earlier emails. */
const QUOTE_STARTS = [
  /^[ \t]*(?:On|Le|Am|El|Il|Op|Em)\b[^\n]{5,250}(?:\n[^\n]{0,200})?\b(?:wrote|a écrit|schrieb|escribió|ha scritto|schreef|escreveu)\b[^\n]{0,120}:[ \t]*$/m,
  /^[ \t]*-{2,}[ \t]*(?:Original Message|Forwarded message)\b[^\n]*$/im,
  /^[ \t]*_{8,}[ \t]*$/m,
  /^[ \t]*\*?From:\*?[ \t][^\n]+\n(?:[ \t]*\n)?[ \t]*\*?(?:Sent|Date|To):/im,
  /^[ \t]*>/m,
];

/** Their own words, and the earlier emails under them. */
function splitReply(message) {
  const text = String(message || '').slice(0, MOST).replace(/\r\n?/g, '\n').trim();
  const starts = QUOTE_STARTS.map((re) => text.search(re)).filter((at) => at >= 0);
  if (starts.length === 0) return { text, quoted: '' };
  const at = Math.min(...starts);
  const own = text.slice(0, at).trim();
  const rest = text.slice(at).trim();
  // Some people answer between the lines. Then nothing is folded away.
  const lines = rest.split('\n');
  const firstQuoted = lines.findIndex((line) => /^\s*>/.test(line));
  const between = firstQuoted >= 0 && lines.slice(firstQuoted).some((line) => line.trim() && !/^\s*>/.test(line));
  if (!own || between) return { text, quoted: '' };
  return { text: own, quoted: rest };
}

/** A saved message as text. An email that only has a design is turned into text. */
const readReply = ({ body_text, body_html }) => splitReply(String(body_text || '').trim() ? body_text : htmlToText(String(body_html || '').slice(0, MOST)));

const AUTOMATIC_SUBJECT = /^\s*(?:(?:re|aw):\s*)?(?:automatic reply|auto(?:matic)?[- ]?(?:reply|response)|out of (?:the )?office|ooo\b|on (?:vacation|holiday|annual leave)|abwesen|réponse automatique|respuesta automática)/i;

/** Sent by a mail program, such as an out-of-office note. `header` reads one of its headers. */
function isAutoReply(subject, header = () => '') {
  const auto = header('Auto-Submitted').trim().toLowerCase();
  return (Boolean(auto) && auto !== 'no') || Boolean(header('X-Autoreply') || header('X-Autorespond'))
    || /auto_reply/i.test(header('Precedence')) || AUTOMATIC_SUBJECT.test(String(subject || ''));
}

const NO = /\b(?:unsubscribe|not interested|no,? thank(?:s| you)|remove me|take me off|stop (?:e-?mailing|writing|contacting|sending)|(?:do not|don['’]?t) (?:e-?mail|contact|write|message)|leave me alone)\b/i;
const YES = /\b(?:interested|sounds (?:good|great|interesting)|tell me more|more (?:info|information|details)|send (?:it|them|me|that|those|over)|let['’]?s (?:talk|chat|meet|do)|(?:a|quick|give me a|have a|jump on a) call|call me|meeting|schedule|pricing|prices?|quote|how much|demo|yes,? please|happy to (?:talk|chat|hear))\b/i;

/** 'unsubscribe' (no), 'hot_lead' (interested), 'question', 'out_of_office' or 'neutral', from their own words only. */
function kindOfReply(words, { subject = '', automatic = false } = {}) {
  if (automatic) return 'out_of_office';
  if (NO.test(words) || /^\s*unsubscribe\s*$/i.test(subject)) return 'unsubscribe';
  if (YES.test(words)) return 'hot_lead';
  return words.includes('?') ? 'question' : 'neutral';
}

/** The first words, for a list. */
function firstWords(words, most = 160) {
  const line = words.replace(/\s+/g, ' ').trim();
  return line.length > most ? `${line.slice(0, most).trimEnd()}…` : line;
}

module.exports = { splitReply, readReply, isAutoReply, kindOfReply, firstWords };
