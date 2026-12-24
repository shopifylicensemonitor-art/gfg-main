/**
 * lib/sendingHours.js — when a campaign may send: its hours, its days, and the
 * time zone they are in. A campaign from before there was a choice of zone goes
 * by the server's clock, every day.
 */
const DAY = 24 * 60;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

/** The zone if the server knows it, else null. */
function validZone(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch (_) {
    return null;
  }
}

/** '1,2,3,4,5' or [1, 2, 3, 4, 5] as sorted day numbers (1 is Monday). Nothing usable means every day. */
function parseDays(value) {
  const list = Array.isArray(value) ? value : String(value || '').split(',');
  const days = EVERY_DAY.filter((d) => list.some((v) => Number(v) === d));
  return days.length > 0 ? days : EVERY_DAY;
}

const clocks = new Map();

/** The day (1 is Monday) and the minute of the day on the clock in a zone. */
function clockIn(zone, at) {
  if (!validZone(zone)) return { day: at.getDay() || 7, minute: at.getHours() * 60 + at.getMinutes() };
  if (!clocks.has(zone)) {
    clocks.set(zone, new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', weekday: 'short', hour: '2-digit', minute: '2-digit' }));
  }
  const part = Object.fromEntries(clocks.get(zone).formatToParts(at).map((p) => [p.type, p.value]));
  return { day: WEEKDAYS.indexOf(part.weekday) + 1, minute: Number(part.hour) * 60 + Number(part.minute) };
}

function hoursOf(campaign) {
  const minutes = (text, usual) => {
    const [h, m = 0] = String(text || usual).split(':').map(Number);
    return h * 60 + m;
  };
  const start = minutes(campaign.start_time, '08:00');
  const end = minutes(campaign.end_time, '22:00');
  return { start, end, allDay: start === end || (start === 0 && end >= DAY - 1), days: parseDays(campaign.send_days) };
}

const dayBefore = (day) => (day === 1 ? 7 : day - 1);

/** True if the campaign may send at this moment (now by default). */
function isWithinSendingWindow(campaign, now = new Date()) {
  const { start, end, allDay, days } = hoursOf(campaign);
  const { day, minute } = clockIn(campaign.time_zone, now);
  if (allDay) return days.includes(day);
  if (start < end) return days.includes(day) && minute >= start && minute <= end;
  // Over midnight (22:00 to 06:00): the early hours belong to the day before.
  if (minute >= start) return days.includes(day);
  return minute <= end && days.includes(dayBefore(day));
}

/** The first moment from `from` on that the campaign may send. */
function nextOpening(campaign, from = new Date()) {
  if (isWithinSendingWindow(campaign, from)) return from;
  const { start, allDay, days } = hoursOf(campaign);
  const opens = allDay ? 0 : start;
  const { day, minute } = clockIn(campaign.time_zone, from);
  for (let ahead = 0; ; ahead += 1) {
    const wait = ahead * DAY + opens - minute;
    if (wait <= 0 || !days.includes(((day - 1 + ahead) % 7) + 1)) continue;
    const at = Math.floor(from.getTime() / 60000) + wait;
    // If the clocks change on the way there, this lands an hour off: move it back to the opening time.
    const off = clockIn(campaign.time_zone, new Date(at * 60000)).minute - opens;
    return new Date((at - (((off + DAY * 1.5) % DAY) - DAY / 2)) * 60000);
  }
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Check the schedule part of a request. Returns { values } with only what was
 * given, ready to store, or { error }.
 */
function cleanSchedule(body) {
  const values = {};
  for (const key of ['start_time', 'end_time']) {
    if (body[key] === undefined) continue;
    if (!TIME.test(body[key])) return { error: 'Sending hours must look like 08:00.' };
    values[key] = body[key];
  }
  if (body.time_zone !== undefined) {
    if (body.time_zone && !validZone(body.time_zone)) return { error: 'That time zone isn’t known.' };
    values.time_zone = body.time_zone || null;
  }
  if (body.send_days !== undefined) {
    if (Array.isArray(body.send_days) && body.send_days.length === 0) return { error: 'Pick at least one day to send on.' };
    const days = parseDays(body.send_days);
    values.send_days = days.length === 7 ? null : days.join(',');
  }
  return { values };
}

module.exports = { validZone, parseDays, isWithinSendingWindow, nextOpening, cleanSchedule };
