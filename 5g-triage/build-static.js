import { copyFile, mkdir } from 'node:fs/promises';
import { assets } from './static-assets.js';

const output = new URL('./dist/', import.meta.url);
for (const file of new Set([...assets.values()].map(([path]) => path))) {
  const target = new URL(file, output);
  await mkdir(new URL('.', target), { recursive: true });
  await copyFile(new URL(file, import.meta.url), target);
}
