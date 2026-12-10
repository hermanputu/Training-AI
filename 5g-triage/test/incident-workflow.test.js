import assert from 'node:assert/strict';
import { test } from 'node:test';
import { historicalIncidents } from '../sites.js';
import { initialWorkflow, transitionWorkflow } from '../incident-workflow.js';

const timestamp = '2026-12-10T10:00:00Z';

test('closure requires investigation and performed steps; reopening preserves the original record', () => {
  const open = initialWorkflow();
  const close = { type: 'close', steps: ' Checked both endpoints.\n\n Verified link state. ', outcome: ' Link recovered. ' };
  assert.equal(transitionWorkflow(open, close, timestamp), open);

  const handling = transitionWorkflow(open, { type: 'investigated' }, timestamp);
  assert.equal(handling.status, 'in-progress');
  assert.equal(transitionWorkflow(handling, { ...close, steps: ' \n ' }, timestamp), handling);

  const closed = transitionWorkflow(handling, close, timestamp);
  assert.equal(closed.status, 'closed');
  assert.deepEqual(closed.closures, [{
    steps: ['Checked both endpoints.', 'Verified link state.'],
    outcome: 'Link recovered.',
    closedAt: timestamp,
  }]);
  assert.equal(transitionWorkflow(closed, { type: 'investigated' }, timestamp), closed);

  const reopened = transitionWorkflow(closed, { type: 'reopen' }, timestamp);
  assert.equal(reopened.status, 'open');
  assert.deepEqual(reopened.closures[0], { ...closed.closures[0], reopenedAt: timestamp });
  assert.equal(closed.closures[0].reopenedAt, undefined);

  const investigatedAgain = transitionWorkflow(reopened, { type: 'investigated' }, timestamp);
  const closedAgain = transitionWorkflow(investigatedAgain, { ...close, steps: 'Retested the port.' }, timestamp);
  assert.equal(closedAgain.closures.length, 2);
  assert.deepEqual(closedAgain.closures[0], reopened.closures[0]);
});

test('every seeded history case starts closed with simulated steps performed', () => {
  assert.equal(historicalIncidents.length, 10);
  for (const incident of historicalIncidents) {
    const state = initialWorkflow(incident.performedSteps);
    assert.equal(state.status, 'closed', incident.id);
    assert.equal(state.closures[0].simulated, true);
    assert.ok(state.closures[0].steps.length > 0);
  }
});
