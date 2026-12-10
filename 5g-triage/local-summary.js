import { fileURLToPath } from 'node:url';
import { env, LogitsProcessor, LogitsProcessorList, pipeline } from '@huggingface/transformers';
import { metrics } from './cases.js';
import { describeReadingChange } from './triage.js';

env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = fileURLToPath(new URL('./model-cache/', import.meta.url));

const labels = ['A', 'B'];
let model;
let queue = Promise.resolve();

class EvidenceChoice extends LogitsProcessor {
  constructor(tokenIds) {
    super();
    this.tokenIds = tokenIds;
  }

  _call(_inputIds, logits) {
    const scores = logits[0].data;
    const allowed = this.tokenIds.map(tokenId => scores[tokenId]);
    scores.fill(-Infinity);
    this.tokenIds.forEach((tokenId, index) => { scores[tokenId] = allowed[index]; });
    return logits;
  }
}

function summaryOptions(candidate, current, baseline) {
  const { runbook, missing } = candidate;
  if (missing.length) {
    const readings = missing.map(key => metrics[key].label).join(', ');
    return {
      context: `The runbook partially matched. Missing telemetry: ${readings}.`,
      options: [
        `Evidence is insufficient. Collect the missing reading for ${readings} and rerun triage.`,
        `Retrieve the missing reading for ${readings} before prioritizing ${runbook.hypothesis.toLowerCase()}.`,
      ],
    };
  }
  const evidence = runbook.checks.map(({ metric }) =>
    describeReadingChange(metric, current[metric], baseline[metric])).join('; ');
  const hypothesis = `${runbook.hypothesis} is a working hypothesis.`;
  return {
    context: `Observed telemetry: ${evidence}. Runbook guidance: ${runbook.passage}`,
    options: [
      `${hypothesis} Observed pattern: ${evidence}.`,
      `${hypothesis} ${runbook.actions[0]}`,
    ],
  };
}

export function summarizeLocally(result, current, baseline) {
  const run = queue.then(async () => {
    model ??= pipeline('text2text-generation', 'flan-t5-small', {
      dtype: 'q8',
      device: 'cpu',
      session_options: { intraOpNumThreads: 1, interOpNumThreads: 1 },
    }).catch(error => {
      model = undefined;
      throw error;
    });
    const generate = await model;
    const tokenIds = labels.map(label => {
      const ids = generate.tokenizer.encode(label, { add_special_tokens: false });
      if (ids.length !== 1) throw new Error('Expected one token per answer');
      return ids[0];
    });
    const processors = new LogitsProcessorList();
    processors.push(new EvidenceChoice(tokenIds));
    const notes = [];
    for (const candidate of result.candidates) {
      const { context, options } = summaryOptions(candidate, current, baseline);
      const prompt = `${context}\n\nWhich note best summarizes the evidence for the operator?\nA. ${options[0]}\nB. ${options[1]}\nAnswer:`;
      const [output] = await generate(prompt, { max_new_tokens: 1, do_sample: false, logits_processor: processors });
      const selected = labels.indexOf(output.generated_text.trim());
      if (selected < 0) throw new Error('Expected a grounded summary choice');
      notes.push(options[selected]);
    }
    return { summary: notes.join(' '), citationIds: result.candidates.map(({ runbook }) => runbook.id) };
  });
  queue = run.catch(() => {});
  return run;
}
