import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
const modelDirectory = 'models/flan-t5-small';
const modelRevision = '311454e83bc784267fd7eef5940ee854144abbec';

const modelFiles = {
  'config.json': null,
  'generation_config.json': null,
  'tokenizer.json': null,
  'tokenizer_config.json': null,
  'onnx/encoder_model_quantized.onnx': '968ce399b8dcdfd4c36833db51e9f78f327f7272ee9e2777fc2b3c8693208e90',
  'onnx/decoder_model_merged_quantized.onnx': '73e2e942503221d7844715a8d824f68d8a2e878483f1c923849c177f0c441df1',
};

const upstream = `https://huggingface.co/Xenova/flan-t5-small/resolve/${modelRevision}/`;

async function checksum(file, expected) {
  if (!expected) return false;
  const hash = createHash('sha256');
  try {
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    return hash.digest('hex') === expected;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function download(output, file, expected) {
  const target = new URL(`${modelDirectory}/${file}`, output);
  const partial = new URL(`${modelDirectory}/${file}.partial`, output);
  if (await checksum(target, expected)) return;
  await mkdir(new URL('.', target), { recursive: true });
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await fetch(new URL(file, upstream), { signal: AbortSignal.timeout(120000) });
      if (!response.ok || !response.body) throw new Error(`Model download returned HTTP ${response.status}`);
      await pipeline(Readable.fromWeb(response.body), createWriteStream(partial));
      if (expected && !await checksum(partial, expected)) throw new Error(`Model checksum failed for ${file}`);
      await rename(partial, target);
      return;
    } catch (error) {
      await rm(partial, { force: true });
      if (attempt === 2) throw error;
    }
  }
}

export async function buildBrowserModel(output) {
  console.log('Preparing FLAN-T5 Small weights for browser inference');
  await Promise.all(Object.entries(modelFiles).map(([file, hash]) => download(output, file, hash)));
}
