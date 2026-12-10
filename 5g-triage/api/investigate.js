import { z } from 'zod';
import { investigateIncident } from '../agent.js';
import { incidents } from '../cases.js';
import { historicalIncidents } from '../sites.js';
import { customRunbooks, snapshot } from '../telemetry-schema.js';

const requestLimit = 64 * 1024;
const runbookInput = { knowledge: customRunbooks.optional() };

const requestSchema = z.union([
  z.strictObject({
    incidentId: z.string(),
    ...runbookInput,
    simulateMissing: z.boolean().optional(),
    hideUtilization: z.boolean().optional(),
  }),
  z.strictObject({ current: snapshot, baseline: snapshot, ...runbookInput }),
]);

export function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

async function readInvestigation(request) {
  if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    return null;
  }
  if (request.body !== undefined) {
    const body = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
    return Buffer.byteLength(body) <= requestLimit ? requestSchema.parse(JSON.parse(body)) : null;
  }
  let size = 0;
  let body = '';
  request.setEncoding('utf8');
  for await (const chunk of request) {
    size += Buffer.byteLength(chunk);
    if (size <= requestLimit) body += chunk;
  }
  if (size > requestLimit) return null;
  return requestSchema.parse(JSON.parse(body));
}

export default async function handleInvestigation(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return sendJson(response, 405, { error: 'Method not allowed.' });
  }

  let input;
  try {
    input = await readInvestigation(request);
  } catch {
    // Invalid JSON or invalid input shape is handled below.
  }
  if (!input) return sendJson(response, 400, { error: 'Expected an incident ID or valid telemetry snapshots and runbook knowledge.' });
  let { current, baseline } = input;
  if (input.incidentId !== undefined) {
    const incident = [...incidents, ...historicalIncidents].find(({ id }) => input.incidentId === id);
    if (!incident) return sendJson(response, 404, { error: 'Unknown demo incident.' });
    current = { ...incident.current };
    baseline = incident.baseline;
    if (input.simulateMissing) current[incident.missingMetric] = null;
    if (input.hideUtilization && Object.hasOwn(current, 'utilization')) current.utilization = null;
  }
  try {
    const result = await investigateIncident(current, baseline, input.knowledge);
    return sendJson(response, 200, result);
  } catch (error) {
    console.error('MCP triage failed:', error.name);
    return sendJson(response, 502, { error: 'The MCP triage tool could not complete the investigation.' });
  }
}
