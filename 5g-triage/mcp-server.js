import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createTriageServer } from './triage-mcp.js';

await createTriageServer().connect(new StdioServerTransport());
