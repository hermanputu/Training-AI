export const workflowLabels = {
  open: 'Open',
  'in-progress': 'In Progress',
  closed: 'Closed',
};

export function initialWorkflow(performedSteps) {
  return performedSteps?.length
    ? { status: 'closed', closures: [{ steps: performedSteps, simulated: true }] }
    : { status: 'open', closures: [] };
}

export function transitionWorkflow(workflow, event, now) {
  const { status, closures } = workflow;
  if (event.type === 'investigated' && status === 'open') {
    return { ...workflow, status: 'in-progress' };
  }
  if (event.type === 'close' && status === 'in-progress') {
    const steps = event.steps.split(/\r?\n/).map(step => step.trim()).filter(Boolean);
    if (!steps.length) return workflow;
    return {
      status: 'closed',
      closures: [...closures, { steps, outcome: event.outcome.trim(), closedAt: now }],
    };
  }
  if (event.type === 'reopen' && status === 'closed') {
    return {
      status: 'open',
      closures: closures.map((entry, index) =>
        index === closures.length - 1 ? { ...entry, reopenedAt: now } : entry),
    };
  }
  return workflow;
}
