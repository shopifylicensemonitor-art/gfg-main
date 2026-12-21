/**
 * lib/schedulerFlag.js — Single source of truth for whether the background
 * email scheduler should run.
 *
 * On by default. Turned off by DISABLE_SCHEDULER=true or ENABLE_SCHEDULER=false.
 */
function isSchedulerEnabled(env = process.env) {
  if (String(env.DISABLE_SCHEDULER).toLowerCase() === 'true') return false;
  if (String(env.ENABLE_SCHEDULER).toLowerCase() === 'false') return false;
  return true;
}

module.exports = { isSchedulerEnabled };
