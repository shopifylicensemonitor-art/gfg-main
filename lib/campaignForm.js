/**
 * lib/campaignForm.js — what a campaign is made of, as the composer sends and
 * gets it. The first email is the campaign's own subject and text (or several
 * versions that take turns); follow-ups are its campaign_steps, counted from 2.
 */
const { cleanSchedule, parseDays } = require('./sendingHours');

const MAX_FOLLOW_UPS = 20;
const EDITABLE = ['draft', 'paused'];
const text = (v) => (typeof v === 'string' ? v : '');

function parseJson(value) {
  if (typeof value !== 'string') return value ?? null;
  try {
    return JSON.parse(value);
  } catch (_) {
    return null;
  }
}

/** The mailboxes a campaign may use: a list of ids, or null for all active ones. */
function senderIds(campaign) {
  const ids = parseJson(campaign.sender_ids);
  return Array.isArray(ids) && ids.length > 0 ? ids.map(Number) : null;
}

/** The versions of the first email that take turns, or null when everyone gets the same one. */
function versionsOf(campaign) {
  if (campaign.content_mode !== 'rotation') return null;
  const list = parseJson(campaign.content_variations);
  return Array.isArray(list) && list.length > 0 ? list : null;
}

/** Follow-ups in order, counted from 2, each with a wait in seconds (one day if none is given). */
function cleanSteps(steps) {
  return steps
    .filter((s) => s && typeof s === 'object')
    .sort((a, b) => (Number(a.step_number) || 0) - (Number(b.step_number) || 0))
    .slice(0, MAX_FOLLOW_UPS)
    .map((s, i) => {
      const delay = parseInt(s.delay_seconds, 10);
      return {
        id: Number(s.id) || null,
        step_number: i + 2,
        subject: text(s.subject),
        body_html: text(s.body_html),
        body_plain: text(s.body_plain),
        delay_seconds: Number.isInteger(delay) && delay >= 0 ? delay : 86400,
      };
    });
}

/**
 * Check what someone wants to save. Returns { values, steps }, with only the
 * parts that were given (steps is null when follow-ups stay as they are), or
 * { error }.
 */
function cleanCampaign(body = {}) {
  const { values, error } = cleanSchedule(body);
  if (error) return { error };

  if (body.name !== undefined) {
    values.name = text(body.name).trim().slice(0, 200);
    if (!values.name) return { error: 'Give the campaign a name.' };
  }
  for (const key of ['subject', 'body_html', 'body_plain', 'contact_list']) {
    if (body[key] !== undefined) values[key] = text(body[key]);
  }
  if (body.delay_seconds !== undefined) values.delay_seconds = Math.max(0, parseInt(body.delay_seconds, 10) || 0);
  if (body.send_order !== undefined) values.send_order = body.send_order === 'random' ? 'random' : 'series';
  if (body.content_mode !== undefined) values.content_mode = body.content_mode === 'rotation' ? 'rotation' : 'single';
  if (body.content_variations !== undefined) {
    const list = parseJson(body.content_variations);
    values.content_variations = Array.isArray(list) && list.length > 0
      ? JSON.stringify(list.slice(0, 26).map((v) => ({ subject: text(v && v.subject), body_html: text(v && v.body_html) })))
      : null;
  }
  if (body.sender_ids !== undefined) {
    const ids = Array.isArray(body.sender_ids) ? [...new Set(body.sender_ids.map(Number))].filter(Number.isInteger) : null;
    if (ids && ids.length === 0) return { error: 'Choose at least one mailbox to send from.' };
    values.sender_ids = ids ? JSON.stringify(ids) : null;
  }

  let steps = null;
  if (Array.isArray(body.steps)) {
    // A list that starts with "step 1" describes the first email too.
    const first = body.steps.find((s) => s && Number(s.step_number) === 1);
    if (first && text(first.body_html).trim()) {
      values.body_html = first.body_html;
      if (text(first.subject).trim()) values.subject = first.subject;
    }
    steps = cleanSteps(body.steps.filter((s) => s !== first));
  }
  return { values, steps };
}

/**
 * Store a campaign's follow-ups. One that was there before keeps its row, so an
 * email already waiting for it goes out with the new text. People waiting for a
 * removed follow-up get the one after it; if there is none, they are done.
 */
async function saveSteps(tx, campaignId, steps) {
  const before = await tx.prepare('SELECT id, step_number FROM campaign_steps WHERE campaign_id = ? ORDER BY step_number').all(campaignId);
  const taken = new Set();
  const rowFor = (step) => {
    const row = before.find((b) => !taken.has(b.id) && (step.id ? Number(b.id) === step.id : Number(b.step_number) === step.step_number));
    if (row) taken.add(row.id);
    return row;
  };
  const kept = steps.map((step) => ({ step, row: rowFor(step) }));

  for (const gone of before.filter((b) => !taken.has(b.id))) {
    const after = kept.find(({ row }) => row && Number(row.step_number) > Number(gone.step_number));
    if (Number(gone.step_number) === 1) {
      await tx.prepare('UPDATE queue SET campaign_step_id = NULL WHERE campaign_step_id = ?').run(gone.id);
    } else if (after) {
      await tx.prepare("UPDATE queue SET campaign_step_id = ? WHERE campaign_step_id = ? AND status = 'pending'").run(after.row.id, gone.id);
    } else {
      await tx.prepare(`UPDATE campaign_recipients SET status = 'completed' WHERE campaign_id = ? AND status = 'active'
        AND recipient_email IN (SELECT recipient_email FROM queue WHERE campaign_step_id = ? AND status = 'pending')`).run(campaignId, gone.id);
      await tx.prepare("DELETE FROM queue WHERE campaign_step_id = ? AND status = 'pending'").run(gone.id);
    }
    await tx.prepare('DELETE FROM campaign_steps WHERE id = ?').run(gone.id);
  }

  for (const { step, row } of kept) {
    if (row) {
      await tx.prepare('UPDATE campaign_steps SET step_number = ?, subject = ?, body_html = ?, body_plain = ?, delay_seconds = ? WHERE id = ?')
        .run(step.step_number, step.subject, step.body_html, step.body_plain, step.delay_seconds, row.id);
      await tx.prepare("UPDATE queue SET step_number = ? WHERE campaign_step_id = ? AND status = 'pending'").run(step.step_number, row.id);
    } else {
      await tx.prepare('INSERT INTO campaign_steps (campaign_id, step_number, subject, body_html, body_plain, delay_seconds) VALUES (?, ?, ?, ?, ?, ?)')
        .run(campaignId, step.step_number, step.subject, step.body_html, step.body_plain, step.delay_seconds);
    }
  }
}

/**
 * Share some of a campaign's emails out between mailboxes; `which` is the SQL
 * that picks them. A Gmail conversation belongs to one mailbox, so it is let go.
 */
async function shareOut(tx, campaignId, mailboxIds, which) {
  const ids = mailboxIds.map(Number).filter(Number.isInteger);
  if (ids.length === 0) return;
  await tx.prepare(`
    UPDATE queue SET thread_id = NULL, account_id = CASE id % ${ids.length} ${ids.map((id, i) => `WHEN ${i} THEN ${id}`).join(' ')} END
    WHERE campaign_id = ? AND ${which}
  `).run(campaignId);
}

/** A campaign and its steps in the shape the composer edits and sends back. */
function campaignFormOf(c, steps) {
  const first = steps.find((s) => Number(s.step_number) === 1);
  return {
    id: c.id,
    status: c.status,
    editable: EDITABLE.includes(c.status),
    name: c.name,
    subject: (first && first.subject) || c.subject || '',
    body_html: (first && first.body_html) || c.body_html || '',
    contact_list: c.contact_list || '',
    people: Number(c.total_contacts) || 0,
    start_time: c.start_time || '08:00',
    end_time: c.end_time || '22:00',
    time_zone: c.time_zone || null,
    send_days: parseDays(c.send_days),
    sender_ids: senderIds(c),
    content_mode: c.content_mode || 'single',
    content_variations: parseJson(c.content_variations),
    send_order: c.send_order || 'series',
    steps: steps.filter((s) => s !== first),
  };
}

module.exports = { cleanCampaign, cleanSteps, saveSteps, shareOut, campaignFormOf, senderIds, versionsOf, EDITABLE };
