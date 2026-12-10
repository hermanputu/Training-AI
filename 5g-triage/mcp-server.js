import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { triage } from './triage.js';
import { snapshot } from './telemetry-schema.js';

const server = new McpServer({ name: '5g-triage-runbooks', version: '1.0.0' });
server.registerTool('triage_incident', {
  description: 'Compare synthetic radio, optical, or IP transport snapshots and retrieve matching training runbooks.',
  inputSchema: { current: snapshot, baseline: snapshot },
  annotations: { readOnlyHint: true, idempotentHint: true },
}, ({ current, baseline }) => {
  const { status, candidates } = triage(current, baseline);
  const result = {
    status,
    candidates: candidates.map(({ runbook, missing }) => ({
      runbook: {
        id: runbook.id,
        title: runbook.title,
        section: runbook.section,
        hypothesis: runbook.hypothesis,
        passage: runbook.passage,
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

await server.connect(new StdioServerTransport());
