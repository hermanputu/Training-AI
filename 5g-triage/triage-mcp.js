import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { triage } from './triage.js';
import { compileRunbook } from './runbook-rules.js';
import { customRunbooks, snapshot } from './telemetry-schema.js';

export function createTriageServer() {
  const server = new McpServer({ name: '5g-triage-runbooks', version: '1.0.0' });
  server.registerTool('triage_incident', {
    description: 'Compare synthetic radio, optical, or IP transport snapshots and retrieve matching training runbooks.',
    inputSchema: { current: snapshot, baseline: snapshot, knowledge: customRunbooks.optional() },
    annotations: { readOnlyHint: true, idempotentHint: true },
  }, ({ current, baseline, knowledge = [] }) => {
    const { status, candidates } = triage(current, baseline, knowledge.map(compileRunbook));
    const result = {
      status,
      candidates: candidates.map(({ runbook, missing }) => ({
        runbook: {
          id: runbook.id,
          ...(runbook.custom ? { custom: true } : {}),
          title: runbook.title,
          section: runbook.section,
          hypothesis: runbook.hypothesis,
          passage: runbook.passage,
          ...(runbook.reference ? { reference: runbook.reference } : {}),
          ...(runbook.verification && !missing.length ? {
            verification: runbook.verification, escalation: runbook.escalation,
          } : {}),
          actions: missing.length ? [] : runbook.actions,
          checks: runbook.checks.map(({ metric }) => ({ metric })),
        },
        missing,
      })),
    };
    return {
      content: [{ type: 'text', text: JSON.stringify(result) }],
      structuredContent: result,
    };
  });
  return server;
}
