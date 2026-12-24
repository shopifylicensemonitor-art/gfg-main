const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveLaunchRecipientPlan } = require('../lib/campaignLaunch');

test('reuses existing queue rows when launching a campaign that already has queued recipients', () => {
  const result = resolveLaunchRecipientPlan({
    existingQueueRows: [
      { recipient_email: 'first@example.com', account_id: 7, fields: '{"first_name":"Ada"}' },
    ],
    recipients: [],
    contacts: [],
  });

  assert.equal(result.useExistingQueue, true);
  assert.deepEqual(result.recipients, [
    { recipient_email: 'first@example.com', account_id: 7, fields: '{"first_name":"Ada"}' },
  ]);
});
