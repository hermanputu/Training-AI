import { z } from 'zod';
import { metrics } from './cases.js';

export const snapshot = z.strictObject(Object.fromEntries(
  Object.entries(metrics).map(([key, { label, states, unit }]) => [
    key,
    (states ? z.boolean() : z.number()).nullable().optional().describe(
      states ? `${label} (true: ${states.true}, false: ${states.false})` : `${label} (${unit})`,
    ),
  ]),
)).describe('Synthetic network telemetry snapshot. Supply the readings relevant to the incident.');
