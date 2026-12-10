import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { investigateIncident } from './agent.js';
import { incidents } from './cases.js';
import { historicalIncidents } from './sites.js';
import { snapshot } from './telemetry-schema.js';

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/styles.css', ['styles.css', 'text/css']],
  ['/assets/indosat-ooredoo-hutchison.svg', ['assets/indosat-ooredoo-hutchison.svg', 'image/svg+xml']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/cases.js', ['cases.js', 'text/javascript']],
  ['/sites.js', ['sites.js', 'text/javascript']],
  ['/triage.js', ['triage.js', 'text/javascript']],
]);
const requestSchema = z.union([
  z.strictObject({
    incidentId: z.string(),
    simulateMissing: z.boolean().optional(),
    hideUtilization: z.boolean().optional(),
  }),
  z.strictObject({ current: snapshot, baseline: snapshot }),
]);

function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

async function readInvestigation(request) {
  if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    return null;
  }
  let size = 0;
  let body = '';
  request.setEncoding('utf8');
  for await (const chunk of request) {
    size += Buffer.byteLength(chunk);
    if (size <= 2048) body += chunk;
  }
  if (size > 2048) return null;
  return requestSchema.parse(JSON.parse(body));
}

const server = createServer(async (request, response) => {
  const pathname = request.url?.split('?')[0];
  if (pathname === '/api/investigate' && request.method === 'POST') {
    let input;
    try {
      input = await readInvestigation(request);
    } catch {
      // Invalid JSON or invalid input shape is handled below.
    }
    if (!input) return sendJson(response, 400, { error: 'Expected an incident ID or valid telemetry snapshots.' });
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
      const result = await investigateIncident(current, baseline);
      return sendJson(response, 200, result);
    } catch (error) {
      console.error('MCP triage failed:', error.name);
      return sendJson(response, 502, { error: 'The MCP triage tool could not complete the investigation.' });
    }
  }

  const asset = assets.get(pathname);
  if (!asset || request.method !== 'GET') return sendJson(response, 404, { error: 'Not found.' });
  const [file, contentType] = asset;
  try {
    const body = await readFile(new URL(file, import.meta.url));
    response.writeHead(200, { 'Content-Type': `${contentType}; charset=utf-8`, 'Cache-Control': 'no-cache' });
    response.end(body);
  } catch {
    sendJson(response, 500, { error: 'Unable to load the requested file.' });
  }
});

server.listen(Number(process.env.PORT || 8060), '127.0.0.1', () => {
  console.log(`Network Operations Copilot listening at http://127.0.0.1:${server.address().port}/`);
});
