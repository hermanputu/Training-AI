import { metrics } from './cases.js';
import { describeReadingChange } from './triage.js';

let worker;
let nextRequest = 0;

export async function summarizeInBrowser(result, current, baseline, onGenerating, signal) {
  const [candidate] = result.candidates;
  const missing = candidate.missing.map(metric => metrics[metric].label);
  const { runbook } = candidate;
  let context;
  let options;
  if (missing.length) {
    const readings = missing.join(', ');
    context = `The runbook partially matched. Missing telemetry: ${readings}.`;
    options = [
      `Evidence is insufficient. Collect the missing reading for ${readings} and rerun triage.`,
      `Retrieve the missing reading for ${readings} before prioritizing ${runbook.hypothesis.toLowerCase()}.`,
    ];
  } else {
    const evidence = runbook.checks.map(({ metric }) =>
      describeReadingChange(metric, current[metric], baseline[metric])).join('; ');
    const hypothesis = `${runbook.hypothesis} is a working hypothesis.`;
    context = `Observed telemetry: ${evidence}. Runbook guidance: ${runbook.passage}`;
    options = [
      `${hypothesis} Observed pattern: ${evidence}.`,
      `${hypothesis} ${runbook.actions[0]}`,
    ];
  }

  const selected = await runModel(context, options, onGenerating, signal);
  return { summary: options[selected], citationIds: [runbook.id] };
}

function runModel(context, options, onGenerating, signal) {
  signal.throwIfAborted();
  worker ??= new Worker(new URL('./browser-summary-worker.js', import.meta.url), { type: 'module' });
  const requestId = ++nextRequest;
  const activeWorker = worker;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error('Browser model timed out')), 150000);
    function finish(error, selected) {
      clearTimeout(timeout);
      activeWorker.removeEventListener('message', receive);
      activeWorker.removeEventListener('error', fail);
      signal.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve(selected);
    }
    function receive({ data }) {
      if (data.requestId !== requestId) return;
      if (data.state === 'generating') onGenerating();
      else if (data.state === 'complete' && options[data.selected]) finish(null, data.selected);
      else finish(new Error('Browser model unavailable'));
    }
    function fail() {
      activeWorker.terminate();
      if (worker === activeWorker) worker = undefined;
      finish(new Error('Browser model failed to load'));
    }
    function abort() {
      finish(signal.reason);
    }
    activeWorker.addEventListener('message', receive);
    activeWorker.addEventListener('error', fail);
    signal.addEventListener('abort', abort, { once: true });
    activeWorker.postMessage({ requestId, context, options });
  });
}
