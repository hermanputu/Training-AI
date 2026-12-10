import {
  env, LogitsProcessor, LogitsProcessorList, pipeline,
} from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js';

env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = new URL('./models/', self.location.href).href;
env.backends.onnx.wasm.numThreads = 1;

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

async function pickSummary({ requestId, context, options }) {
  try {
    model ??= pipeline('text2text-generation', 'flan-t5-small', { dtype: 'q8', device: 'wasm' })
      .catch(error => {
        model = undefined;
        throw error;
      });
    const generate = await model;
    self.postMessage({ requestId, state: 'generating' });
    const labels = ['A', 'B'];
    const tokenIds = labels.map(label => {
      const ids = generate.tokenizer.encode(label, { add_special_tokens: false });
      if (ids.length !== 1) throw new Error('Expected one token per answer');
      return ids[0];
    });
    const processors = new LogitsProcessorList();
    processors.push(new EvidenceChoice(tokenIds));
    const prompt = `${context}\n\nWhich note best summarizes the evidence for the operator?\nA. ${options[0]}\nB. ${options[1]}\nAnswer:`;
    const [result] = await generate(prompt, {
      max_new_tokens: 1,
      do_sample: false,
      logits_processor: processors,
    });
    const selected = labels.indexOf(result.generated_text.trim());
    if (selected < 0) throw new Error('Expected a grounded summary choice');
    self.postMessage({ requestId, state: 'complete', selected });
  } catch (error) {
    console.warn('On-device model unavailable:', error.message);
    self.postMessage({ requestId, state: 'failed' });
  }
}

self.onmessage = ({ data }) => {
  queue = queue.then(() => pickSummary(data));
};
