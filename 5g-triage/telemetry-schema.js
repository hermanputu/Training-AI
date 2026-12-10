import { z } from 'zod';
import { metrics } from './cases.js';
import { firstCustomRunbook, maxCustomRunbooks, numericRules } from './runbook-rules.js';

export const snapshot = z.strictObject(Object.fromEntries(
  Object.entries(metrics).map(([key, { label, states, unit }]) => [
    key,
    (states ? z.boolean() : z.number()).nullable().optional().describe(
      states ? `${label} (true: ${states.true}, false: ${states.false})` : `${label} (${unit})`,
    ),
  ]),
)).describe('Synthetic network telemetry snapshot. Supply the readings relevant to the incident.');

const text = max => z.string().trim().min(1).max(max);
const customRunbook = z.strictObject({
  id: z.string().regex(/^RB-\d{2,4}$/).refine(id => Number(id.slice(3)) >= firstCustomRunbook),
  title: text(80),
  section: text(120),
  hypothesis: text(90),
  passage: text(600),
  actions: z.array(text(160)).min(1).max(5),
  metric: z.enum(Object.keys(metrics)),
  operator: z.enum(['state', ...Object.keys(numericRules)]),
  value: z.union([z.boolean(), z.number()]),
}).refine(({ metric, operator, value }) => {
  if (metrics[metric].states) return operator === 'state' && typeof value === 'boolean';
  return operator !== 'state' && typeof value === 'number'
    && (!['risesBy', 'fallsBy'].includes(operator) || value > 0);
}, 'The comparison must match the selected metric.');

export const customRunbooks = z.array(customRunbook).max(maxCustomRunbooks).refine(
  books => new Set(books.map(({ id }) => Number(id.slice(3)))).size === books.length,
  'Runbook IDs must be unique.',
);
