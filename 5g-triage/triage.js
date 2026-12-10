import { metrics, runbooks } from './cases.js';

function hasReading(metric, value) {
  return metrics[metric].states ? typeof value === 'boolean' : Number.isFinite(value);
}

function evaluate(runbook, current, baseline) {
  const evidence = runbook.checks.map(({ metric, test }) => ({
    metric,
    state: !hasReading(metric, current[metric]) || !hasReading(metric, baseline[metric])
      ? 'missing'
      : test(current[metric], baseline[metric]) ? 'match' : 'contradiction',
  }));
  if (evidence.some(({ state }) => state === 'contradiction')) return null;
  const missing = evidence.filter(({ state }) => state === 'missing').map(({ metric }) => metric);
  const matches = evidence.length - missing.length;
  return matches ? { runbook, missing, matches } : null;
}

export function triage(current, baseline, knowledge = []) {
  const candidates = [...runbooks, ...knowledge].map(book => evaluate(book, current, baseline)).filter(Boolean);
  const complete = candidates.filter(candidate => candidate.missing.length === 0);

  if (complete.length) {
    return { status: complete.length === 1 ? 'supported' : 'multiple', candidates: complete };
  }
  if (candidates.length) {
    return {
      status: 'incomplete',
      candidates: candidates.sort((a, b) => b.matches - a.matches),
    };
  }
  return { status: 'unmatched', candidates: [] };
}

export function formatReading(metric, value) {
  if (!hasReading(metric, value)) return 'Unavailable';
  const { unit, states } = metrics[metric];
  if (states) return states[value];
  return unit === '%' ? `${value}%` : `${value} ${unit}`;
}

export function describeReadingChange(metric, current, baseline) {
  const { label, states } = metrics[metric];
  if (states) return `${label} changed from ${states[baseline]} to ${states[current]}`;
  if (metric === 'rsrp' && Math.abs(current - baseline) <= 5) {
    return `${label} stayed close to baseline`;
  }
  const change = Math.sign(current - baseline);
  return `${label} ${change > 0 ? 'rose' : change < 0 ? 'fell' : 'held steady'}`;
}
