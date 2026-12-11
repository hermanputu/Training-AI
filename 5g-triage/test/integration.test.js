import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { incidents } from '../cases.js';
import { historicalIncidents, sites } from '../sites.js';

const modelRequests = [];
let app;
let appUrl;

// The app and MCP subprocess are real. Only the model's HTTP endpoint is emulated.
const model = createServer(async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  const requestBody = JSON.parse(body);
  modelRequests.push({ path: request.url, ...requestBody });
  const { sources: [source] } = JSON.parse(requestBody.messages.at(-1).content);
  if (source?.id === 'RB-02') {
    response.writeHead(503, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ error: { message: 'Test provider unavailable' } }));
    return;
  }
  const citationId = source?.id === 'RB-03' ? 'RB-99' : source?.id;
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify({
    id: 'fixture-completion',
    object: 'chat.completion',
    created: 1,
    model: requestBody.model,
    choices: [{
      index: 0,
      finish_reason: 'stop',
      message: {
        role: 'assistant',
        content: JSON.stringify({
          summary: !source ? 'No training runbook matched.' : source.missingKpis
            ? `The ${source.missingKpis[0]} reading is missing.`
            : `${source.workingHypothesis} is a working hypothesis.`,
          citationIds: citationId ? [citationId] : [],
        }),
      },
    }],
    usage: { prompt_tokens: 30, completion_tokens: 20, total_tokens: 50 },
  }));
});

before(async () => {
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');
  app = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
    env: {
      ...process.env,
      PORT: '0',
      LLM_API_KEY: '',
      LLM_BASE_URL: `http://127.0.0.1:${model.address().port}/v1`,
      LLM_MODEL: 'fixture-model',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const [output] = await once(app.stdout, 'data', { signal: AbortSignal.timeout(5000) });
  appUrl = String(output).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(appUrl, String(output));
});

after(async () => {
  if (app && app.exitCode === null && app.signalCode === null) {
    app.kill();
    await once(app, 'exit');
  }
  if (model.listening) {
    model.close();
    await once(model, 'close');
  }
});

function investigate(incidentId, hideUtilization = false) {
  return postInvestigation({ incidentId, hideUtilization });
}

function postInvestigation(input) {
  return fetch(`${appUrl}/api/investigate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

function postChat(input) {
  return fetch(`${appUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

test('MCP advertises triage_incident and returns structured runbooks and missing evidence', async () => {
  const client = new Client({ name: 'integration-test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('../mcp-server.js', import.meta.url))],
  });
  try {
    await client.connect(transport);
    assert.deepEqual((await client.listTools()).tools.map(tool => tool.name), ['triage_incident']);
    const baseline = { throughput: 82, utilization: 61, rsrp: -89, handover: 98 };
    async function call(current) {
      return client.callTool({ name: 'triage_incident', arguments: { current, baseline } });
    }

    const supported = (await call({ throughput: 24, utilization: 94, rsrp: -90 })).structuredContent;
    assert.equal(supported.status, 'supported');
    assert.equal(supported.candidates[0].runbook.id, 'RB-01');
    assert.match(supported.candidates[0].runbook.passage, /Compare active users/);
    const incomplete = (await call({ throughput: 24, utilization: null, rsrp: -90 })).structuredContent;
    assert.equal(incomplete.status, 'incomplete');
    assert.deepEqual(incomplete.candidates[0].missing, ['utilization']);
    assert.deepEqual(incomplete.candidates[0].runbook.actions, []);
    assert.equal((await call(baseline)).structuredContent.status, 'unmatched');
    assert.equal((await call({ ...baseline, throughput: '24' })).isError, true);
    const carrierOnly = await client.callTool({
      name: 'triage_incident',
      arguments: {
        baseline: { carrierUp: true, opticalLoss: false },
        current: { carrierUp: false, opticalLoss: false },
      },
    });
    assert.equal(carrierOnly.structuredContent.status, 'unmatched');
    const rttOnly = await client.callTool({
      name: 'triage_incident',
      arguments: {
        baseline: { rtt: 8, transportUtilization: 47 },
        current: { rtt: 41, transportUtilization: 49 },
      },
    });
    assert.equal(rttOnly.structuredContent.status, 'unmatched');
  } finally {
    await transport.close();
  }
});

test('web API sends the live skill and tool evidence to the model and returns validated citations', async () => {
  assert.equal((await fetch(appUrl)).status, 200);
  assert.equal((await fetch(`${appUrl}/.env`)).status, 404);
  const response = await investigate('INC-1042');
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.status, 'supported');
  assert.deepEqual(result.synthesis, { summary: 'Busy-hour congestion is a working hypothesis.', citationIds: ['RB-01'] });
  assert.deepEqual(result.trace, {
    tool: 'triage_incident',
    transport: process.env.VERCEL === '1' ? 'in-memory' : 'stdio',
    skill: '5g-incident-triage',
    model: 'fixture-model',
  });
  const request = modelRequests.at(-1);
  assert.equal(request.path, '/v1/chat/completions');
  assert.match(request.messages[0].content, /description: Triage synthetic network incidents/);
  assert.equal(request.response_format.type, 'json_schema');
  const [source] = JSON.parse(request.messages.at(-1).content).sources;
  assert.equal(source.id, result.candidates[0].runbook.id);
  assert.equal(source.sourceSection, result.candidates[0].runbook.section);
  assert.deepEqual(source.observedKpis, [
    'DL throughput fell', 'DL PRB utilization rose', 'Median RSRP stayed close to baseline',
  ]);
});

test('web API preserves missing PRB throughout the pipeline', async () => {
  const result = await (await investigate('INC-1042', true)).json();
  assert.equal(result.status, 'incomplete');
  assert.equal(result.synthesis.summary, 'The DL PRB utilization reading is missing.');
  assert.deepEqual(result.candidates[0].missing, ['utilization']);
  assert.deepEqual(JSON.parse(modelRequests.at(-1).messages.at(-1).content).sources, [
    { id: 'RB-01', missingKpis: ['DL PRB utilization'] },
  ]);
});

test('provider outage retains MCP source and suppresses the LLM label', async () => {
  const result = await (await investigate('INC-1043')).json();
  assert.equal(result.status, 'supported');
  assert.equal(result.candidates[0].runbook.id, 'RB-02');
  assert.equal(result.synthesis, null);
  assert.equal(result.trace.model, null);
});

test('invented citations are discarded while genuine MCP evidence is returned', async () => {
  const result = await (await investigate('INC-1044')).json();
  assert.equal(result.candidates[0].runbook.id, 'RB-03');
  assert.equal(result.synthesis, null);
});

test('invalid input is rejected before the model is called', async () => {
  const count = modelRequests.length;
  assert.equal((await investigate('unknown')).status, 404);
  assert.equal((await investigate('INC-1042', 'true')).status, 400);
  assert.equal(modelRequests.length, count);
});

test('fiber and latency incidents retrieve distinct sources and request domain-specific missing evidence', async () => {
  const cases = [
    {
      incidentId: 'INC-1045',
      citation: 'RB-04',
      observations: ['Fiber link state changed from Up to Down', 'Loss of signal alarm changed from Clear to Active'],
      missing: 'opticalLoss',
    },
    {
      incidentId: 'INC-1046',
      citation: 'RB-05',
      observations: ['Transport RTT rose', 'Transport utilization rose'],
      missing: 'transportUtilization',
    },
  ];
  for (const { incidentId, citation, observations, missing } of cases) {
    const complete = await (await postInvestigation({ incidentId })).json();
    assert.equal(complete.status, 'supported');
    assert.deepEqual(complete.candidates.map(({ runbook }) => runbook.id), [citation]);
    assert.deepEqual(complete.synthesis.citationIds, [citation]);
    const context = JSON.parse(modelRequests.at(-1).messages.at(-1).content);
    assert.deepEqual(context.sources[0].observedKpis, observations);

    const incomplete = await (await postInvestigation({ incidentId, simulateMissing: true })).json();
    assert.equal(incomplete.status, 'incomplete');
    assert.deepEqual(incomplete.candidates[0].missing, [missing]);
    assert.deepEqual(incomplete.candidates[0].runbook.actions, []);
    assert.deepEqual(incomplete.synthesis.citationIds, [citation]);
  }
});

test('every seeded incident has a catalog site and actionable handbook guidance', async () => {
  const seeded = [...incidents, ...historicalIncidents];
  const citations = [
    'RB-01', 'RB-02', 'RB-03', 'RB-04', 'RB-05',
    'RB-04', 'RB-02', 'RB-05', 'RB-01', 'RB-04', 'RB-05', 'RB-03', 'RB-02', 'RB-05', 'RB-02',
  ];
  assert.equal(historicalIncidents.length, 10);
  assert.equal(Object.keys(sites).length, 74);
  assert.equal(seeded.length, citations.length);
  for (const [index, incident] of seeded.entries()) {
    const [siteId, siteName] = incident.site.split(' / ');
    assert.match(siteId, /^\d{2}[A-Z]{3}\d{4}$/);
    assert.equal(siteName, sites[siteId]);
    assert.notEqual(siteName, 'undefined');

    const response = await postInvestigation({ incidentId: incident.id });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.status, 'supported', incident.id);
    assert.deepEqual(result.candidates.map(({ runbook }) => runbook.id), [citations[index]]);
    assert.ok(result.candidates[0].runbook.actions.length, incident.id);
  }
});

test('manual snapshots use the same MCP and LLM pipeline and reject invalid telemetry types', async () => {
  const baseline = { carrierUp: true, opticalLoss: false };
  const response = await postInvestigation({ baseline, current: { carrierUp: false, opticalLoss: true } });
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.status, 'supported');
  assert.deepEqual(result.synthesis.citationIds, ['RB-04']);
  const invalid = await postInvestigation({ baseline, current: { carrierUp: 'down' } });
  assert.equal(invalid.status, 400);
});

test('browser runbook knowledge matches telemetry and is cited through MCP and the LLM', async () => {
  const runbook = {
    id: 'RB-06',
    title: 'Low optical receive power',
    hypothesis: 'Optical path attenuation',
    section: 'Optical training SOP · Power checks',
    passage: 'Compare receive power at both endpoints.',
    actions: ['Inspect the optical power readings at both endpoints.'],
    metric: 'receivePower',
    operator: 'atMost',
    value: -18,
  };
  const input = { baseline: { receivePower: -11 }, current: { receivePower: -22 } };
  const response = await postInvestigation({ ...input, knowledge: [runbook] });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.status, 'supported');
  assert.equal(result.trace.tool, 'triage_incident');
  assert.equal(result.candidates[0].runbook.custom, true);
  assert.equal(result.candidates[0].runbook.section, runbook.section);
  assert.deepEqual(result.candidates[0].runbook.actions, runbook.actions);
  assert.deepEqual(result.synthesis.citationIds, ['RB-06']);

  const otherBrowser = await postInvestigation(input);
  assert.equal((await otherBrowser.json()).status, 'unmatched');

  const outsideThreshold = await postInvestigation({ ...input, current: { receivePower: -17 }, knowledge: [runbook] });
  assert.equal((await outsideThreshold.json()).status, 'unmatched');

  for (const knowledge of [[{ ...runbook, id: 'RB-04' }], [runbook, runbook], [{ ...runbook, operator: 'state' }]]) {
    assert.equal((await postInvestigation({ ...input, knowledge })).status, 400);
  }
});

test('triage chat endpoint answers follow-up questions grounded in MCP runbooks', async () => {
  const res = await postChat({ incidentId: 'INC-1045', question: 'What checks should I perform next?' });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.status, 'supported');
  assert.ok(data.citationIds.includes('RB-04'));
  assert.match(data.reply, /RB-04|optical/i);

  const missingRes = await postChat({
    incidentId: 'INC-1045',
    simulateMissing: true,
    question: 'What is the probable cause?',
  });
  assert.equal(missingRes.status, 200);
  const missingData = await missingRes.json();
  assert.equal(missingData.status, 'incomplete');
  assert.match(missingData.reply, /missing/i);

  const badRes = await postChat({ incidentId: 'INC-1045', question: '   ' });
  assert.equal(badRes.status, 400);
});
