import {
  env, LogitsProcessor, LogitsProcessorList, pipeline,
} from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js';

env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = new URL('./models/', self.location.href).href;
env.backends.onnx.wasm.numThreads = 1;

const fetchResource = self.fetch.bind(self);
const partSize = 6 * 1024 * 1024;

async function downloadPart(url, start, end) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetchResource(url, {
        headers: { Range: `bytes=${start}-${end}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(20000),
      });
      if (start === 0 && response.status === 200) return { response };
      const range = response.headers.get('Content-Range')?.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
      if (response.status !== 206 || !range || Number(range[1]) !== start) {
        throw new Error('Unexpected model download range');
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length !== Number(range[2]) - start + 1) throw new Error('Incomplete model download range');
      return { bytes, total: Number(range[3]) };
    } catch (error) {
      if (attempt === 2) throw error;
    }
  }
}

// Transformers.js caches the assembled response. Range requests let individual
// parts retry without restarting the whole model download on a slow connection.
self.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, self.location.href);
  if (!url.href.startsWith(env.localModelPath) || !url.pathname.endsWith('.onnx')) {
    return fetchResource(input, init);
  }
  const first = await downloadPart(url, 0, partSize - 1);
  if (first.response) return first.response;

  let offset = first.bytes.length;
  const stream = new ReadableStream({
    start(controller) { controller.enqueue(first.bytes); },
    async pull(controller) {
      if (offset >= first.total) {
        controller.close();
        return;
      }
      const part = await downloadPart(url, offset, Math.min(offset + partSize, first.total) - 1);
      offset += part.bytes.length;
      controller.enqueue(part.bytes);
    },
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(first.total) },
  });
};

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
