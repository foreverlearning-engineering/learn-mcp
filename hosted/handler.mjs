// The hosted docs endpoint: one web-standard fetch handler serving each product's documentation, with
// no Node module anywhere in its import graph (no node:*, no @modelcontextprotocol/node, no Buffer).
// The host passes the snapshots and the build identity in as parsed objects (JSON modules, or files it
// read itself); this file reads nothing from disk and nothing from the environment. hosted/node.mjs is
// the Node convenience that reads the packaged files.
//
// Learn and Conversations are always served. The Safety and Memory docs are served when the host
// passes their snapshots (safetySnapshot, memorySnapshot), so a host that passes only the first two
// keeps working unchanged. A dry snapshot (read from a local build of the developer site) is refused
// unless the artifact's identity says it was built as a dry artifact.
import { createDocsFetchHandler as learnHandler } from '../dist/hosted.js';
import { createDocsFetchHandler as conversationsHandler } from '../packages/conversations-mcp/dist/hosted.js';
import { createDocsFetchHandler as safetyHandler } from '../packages/safety-mcp/dist/hosted.js';
import { createDocsFetchHandler as memoryHandler } from '../packages/memory-mcp/dist/hosted.js';

const PATH = /^\/[a-zA-Z0-9/_-]+$/;

export function createHostedDocsHandler({
  learnSnapshot,
  conversationsSnapshot,
  safetySnapshot,
  memorySnapshot,
  identity,
  allowedHosts,
  allowedOrigins = [],
  learnPath = '/mcp/learn',
  conversationsPath = '/mcp/conversations',
  safetyPath = '/mcp/safety',
  memoryPath = '/mcp/memory',
  healthPath = '/mcp/healthz',
  maxRequestBytes = 65536,
} = {}) {
  if (!Array.isArray(allowedHosts) || !allowedHosts.length || allowedHosts.includes('*')) {
    throw new Error('Explicit allowedHosts are required');
  }
  if (!learnSnapshot || learnSnapshot.schema !== 'learn-mcp.snapshot.v1') throw new Error('learnSnapshot must be a parsed learn-mcp.snapshot.v1 object');
  if (!conversationsSnapshot || conversationsSnapshot.schema !== 'conversations-mcp.snapshot.v1') throw new Error('conversationsSnapshot must be a parsed conversations-mcp.snapshot.v1 object');
  if (safetySnapshot !== undefined && (!safetySnapshot || safetySnapshot.schema !== 'safety-mcp.snapshot.v1')) throw new Error('safetySnapshot must be a parsed safety-mcp.snapshot.v1 object');
  if (memorySnapshot !== undefined && (!memorySnapshot || memorySnapshot.schema !== 'memory-mcp.snapshot.v1')) throw new Error('memorySnapshot must be a parsed memory-mcp.snapshot.v1 object');
  if (!identity || typeof identity !== 'object' || typeof identity.contentSha256 !== 'string') throw new Error('identity must be the parsed hosted-build.json of this artifact');
  for (const [name, snapshot] of [['learnSnapshot', learnSnapshot], ['conversationsSnapshot', conversationsSnapshot], ['safetySnapshot', safetySnapshot], ['memorySnapshot', memorySnapshot]]) {
    if (snapshot?.dry && identity.dry !== true) throw new Error(name + ' is a dry snapshot (read from a local build of the developer site); only a dry artifact may serve it');
  }
  if (!Number.isSafeInteger(maxRequestBytes) || maxRequestBytes < 1) throw new Error('Invalid request limit');
  const healthPaths = Array.isArray(healthPath) ? healthPath : [healthPath];
  const products = [
    ['learn', learnPath, learnSnapshot, learnHandler],
    ['conversations', conversationsPath, conversationsSnapshot, conversationsHandler],
    ['safety', safetyPath, safetySnapshot, safetyHandler],
    ['memory', memoryPath, memorySnapshot, memoryHandler],
  ].filter(([, , snapshot]) => snapshot !== undefined);
  const mcpPaths = products.map(([, path]) => path);
  for (const path of [...mcpPaths, ...healthPaths]) {
    if (typeof path !== 'string' || !PATH.test(path)) throw new Error('Invalid route path: ' + path);
  }
  if (new Set([...mcpPaths, ...healthPaths]).size !== mcpPaths.length + healthPaths.length) throw new Error('Routes must be distinct');
  const origins = new Set(allowedOrigins.map((origin) => {
    const parsed = new URL(origin);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== origin) throw new Error('Use exact HTTP origins');
    return origin;
  }));
  // The same cap inside the SDK as around it, so no layer accepts more than the host intends.
  const handlers = products.map(([product, path, snapshot, create]) => [product, path, create({ allowedHosts, path, snapshot, maxRequestBodySize: maxRequestBytes })]);
  const routes = new Map(handlers.map(([, path, handler]) => [path, handler]));
  const health = { mode: 'docs-only', ...identity };
  return {
    routes: { ...Object.fromEntries(handlers.map(([product, path]) => [product, path])), health: healthPaths },
    async fetch(request) {
      const url = new URL(request.url);
      if (!allowedHosts.includes(url.hostname)) return new Response('Unrecognized host', { status: 421 });
      const origin = request.headers.get('origin');
      if (origin && !origins.has(origin)) return new Response('Origin not allowed', { status: 403 });
      if (healthPaths.includes(url.pathname)) {
        if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
        return Response.json(health, { headers: { 'Cache-Control': 'no-store' } });
      }
      const handler = routes.get(url.pathname);
      if (!handler) return new Response('Not found', { status: 404 });
      if (!['GET', 'POST', 'DELETE'].includes(request.method)) return new Response('Method not allowed', { status: 405 });
      const declaredSize = request.headers.get('content-length');
      if (declaredSize && (!/^\d+$/.test(declaredSize) || Number(declaredSize) > maxRequestBytes)) {
        return new Response('Request too large', { status: 413 });
      }
      if (request.body) {
        const reader = request.body.getReader();
        const chunks = [];
        let size = 0;
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > maxRequestBytes) {
              await reader.cancel();
              return new Response('Request too large', { status: 413 });
            }
            chunks.push(value);
          }
        } finally { reader.releaseLock(); }
        const body = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
        request = new Request(request.url, { method: request.method, headers: request.headers, body, signal: request.signal });
      }
      return handler.fetch(request);
    },
    async close() { await Promise.all(handlers.map(([, , handler]) => handler.mcp.close())); },
  };
}
