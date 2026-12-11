import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import handleChat from './api/chat.js';
import handleInvestigation, { sendJson } from './api/investigate.js';
import { assets } from './static-assets.js';

const server = createServer(async (request, response) => {
  const pathname = request.url?.split('?')[0];
  if (pathname === '/api/investigate') {
    return handleInvestigation(request, response);
  }
  if (pathname === '/api/chat') {
    return handleChat(request, response);
  }

  const asset = assets.get(pathname);
  if (!asset || request.method !== 'GET') return sendJson(response, 404, { error: 'Not found.' });
  const [file, contentType] = asset;
  try {
    const body = await readFile(new URL(file, import.meta.url));
    response.writeHead(200, { 'Content-Type': `${contentType}; charset=utf-8`, 'Cache-Control': 'no-cache' });
    response.end(body);
  } catch {
    sendJson(response, 500, { error: 'Unable to load the requested file.' });
  }
});

server.listen(Number(process.env.PORT || 8060), '127.0.0.1', () => {
  console.log(`Network Operations Copilot listening at http://127.0.0.1:${server.address().port}/`);
});
