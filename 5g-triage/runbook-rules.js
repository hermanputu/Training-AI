import { metrics, runbooks } from './cases.js';

export const firstCustomRunbook = Math.max(...runbooks.map(({ id }) => Number(id.slice(3)))) + 1;
export const maxCustomRunbooks = 8;

export const numericRules = {
  atLeast: { label: 'Current reading is at least', test: (now, _before, value) => now >= value },
  atMost: { label: 'Current reading is at most', test: (now, _before, value) => now <= value },
  risesBy: { label: 'Reading rises from baseline by at least', test: (now, before, value) => now - before >= value },
  fallsBy: { label: 'Reading falls from baseline by at least', test: (now, before, value) => before - now >= value },
};

export function compileRunbook({ metric, operator, value, ...runbook }) {
  const test = metrics[metric].states
    ? now => now === value
    : (now, before) => numericRules[operator].test(now, before, value);
  return { ...runbook, custom: true, checks: [{ metric, test }] };
}
