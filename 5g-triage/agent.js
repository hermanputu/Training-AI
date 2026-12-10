import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { generateText, Output } from 'ai';
import { z } from 'zod';
import { metrics } from './cases.js';
import { createTriageServer } from './triage-mcp.js';
import { describeReadingChange } from './triage.js';

const skillName = '5g-incident-triage';
const skillFile = new URL('./skills/5g-incident-triage/SKILL.md', import.meta.url);
const mcpEntry = fileURLToPath(new URL('./mcp-server.js', import.meta.url));
const hosted = process.env.VERCEL === '1';
const outputSchema = z.object({
  summary: z.string().trim().min(1).max(350),
  citationIds: z.array(z.string()),
});
const sentenceSegmenter = new Intl.Segmenter('en', { granularity: 'sentence' });

function summaryContext(result, current, baseline) {
  const sources = result.candidates.map(({ runbook, missing }) => ({
    id: runbook.id,
    ...(missing.length ? {
      missingKpis: missing.map(key => metrics[key].label),
    } : {
      workingHypothesis: runbook.hypothesis,
      observedKpis: runbook.checks.map(({ metric }) =>
        describeReadingChange(metric, current[metric], baseline[metric])),
      sourceSection: runbook.section,
    }),
  }));
  const instructions = {
    supported: 'Use this sentence pattern: "<workingHypothesis> is a working hypothesis because <observed KPI pattern>." Describe observedKpis in words and leave numeric detail to the UI. Return the source ID.',
    multiple: 'Name every workingHypothesis as a possibility and supply the source IDs.',
    incomplete: 'Use one sentence with this pattern: "The evidence is insufficient because the following readings are missing: <missingKpis>." Put the source ID only in citationIds.',
    unmatched: 'State that no training runbook matched. Return no citation IDs.',
  };
  return { status: result.status, sources, instruction: instructions[result.status] };
}

export async function retrieveTriage(current, baseline, knowledge) {
  const client = new Client({ name: '5g-triage-web', version: '1.0.0' });
  const pair = hosted ? InMemoryTransport.createLinkedPair() : null;
  const transport = pair?.[0] ?? new StdioClientTransport({ command: process.execPath, args: [mcpEntry] });
  const server = pair ? createTriageServer() : null;
  try {
    if (server) await server.connect(pair[1]);
    await client.connect(transport, { timeout: 5000 });
    const result = await client.callTool({
      name: 'triage_incident',
      arguments: { current, baseline, ...(knowledge?.length ? { knowledge } : {}) },
    }, undefined, { timeout: 5000 });
    if (result.isError || !result.structuredContent) throw new Error('MCP tool did not return a triage result');
    return result.structuredContent;
  } finally {
    // Closing the transport also shuts down the stdio child process.
    await transport.close();
    if (server) await server.close();
  }
}

export async function investigateIncident(current, baseline, knowledge) {
  const result = await retrieveTriage(current, baseline, knowledge);
  const trace = { tool: 'triage_incident', transport: hosted ? 'in-memory' : 'stdio', skill: null, model: null };
  if (hosted && !process.env.LLM_BASE_URL && !process.env.AI_GATEWAY_MODEL) {
    if (result.candidates.length) {
      try {
        const { summarizeLocally } = await import('./local-summary.js');
        const synthesis = await summarizeLocally(result, current, baseline);
        trace.model = 'FLAN-T5 Small (Vercel CPU, extractive)';
        return { ...result, synthesis, trace };
      } catch (error) {
        console.warn('Packaged LLM summary unavailable:', error.name, error.message.slice(0, 250));
      }
    }
    return { ...result, synthesis: null, trace };
  }
  const requiredLabels = result.candidates.flatMap(({ runbook, missing }) =>
    missing.length ? missing.map(metric => metrics[metric].label) : [runbook.hypothesis],
  );
  try {
    const skill = await readFile(skillFile, 'utf8');
    const useGateway = hosted && !process.env.LLM_BASE_URL;
    const modelId = useGateway
      ? process.env.AI_GATEWAY_MODEL
      : process.env.LLM_MODEL || 'qwen2.5:1.5b';
    const model = useGateway ? modelId : createOpenAICompatible({
      name: 'triage-model',
      baseURL: process.env.LLM_BASE_URL || 'http://127.0.0.1:11434/v1',
      apiKey: process.env.LLM_API_KEY || undefined,
      supportsStructuredOutputs: true,
    }).chatModel(modelId);

    trace.skill = skillName;
    const { output } = await generateText({
      model,
      system: skill,
      prompt: JSON.stringify(summaryContext(result, current, baseline)),
      output: Output.object({ schema: outputSchema }),
      maxOutputTokens: 400,
      temperature: 0,
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(25000),
    });

    const knownIds = new Set(result.candidates.map(({ runbook }) => runbook.id));
    const summary = sentenceSegmenter.segment(output.summary).containing(0).segment.trim();
    const embeddedIds = summary.match(/\bRB-\d+\b/gi) ?? [];
    const citedIds = [...new Set([...output.citationIds, ...embeddedIds].map(id => id.toUpperCase()))];
    const normalizedSummary = summary.toLowerCase();
    const statusPattern = {
      supported: /\bworking hypothesis\b/,
      multiple: /\b(possible|possibilities|hypotheses)\b/,
      incomplete: /\b(missing|unavailable|insufficient)\b/,
      unmatched: /\bno (training )?runbooks? matched\b/,
    };
    if (citedIds.length !== knownIds.size
      || !statusPattern[result.status].test(normalizedSummary)
      || /\d/.test(summary.replace(/\bRB-\d+\b/gi, ''))
      || !requiredLabels.every(label => normalizedSummary.includes(label.toLowerCase()))
      || citedIds.some(id => !knownIds.has(id))) {
      throw new Error('Model summary did not match the retrieved evidence');
    }
    trace.model = modelId;
    return { ...result, synthesis: { summary, citationIds: citedIds }, trace };
  } catch (error) {
    console.warn('LLM summary unavailable:', error.name);
    return { ...result, synthesis: null, trace };
  }
}
