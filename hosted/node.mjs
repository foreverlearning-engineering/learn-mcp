// Node convenience for the hosted docs endpoint: read the packaged snapshots and the build identity
// from this artifact and build the handler. handler.mjs itself never touches the file system; a
// Workers host imports the same JSON files as modules and calls createHostedDocsHandler directly.
import { existsSync, readFileSync } from 'node:fs';
import { createHostedDocsHandler } from './handler.mjs';

export const PACKAGED_INPUTS = {
  learnSnapshot: 'snapshot/learn-docs.json',
  conversationsSnapshot: 'packages/conversations-mcp/snapshot/conversations-docs.json',
  safetySnapshot: 'packages/safety-mcp/snapshot/safety-docs.json',
  memorySnapshot: 'packages/memory-mcp/snapshot/memory-docs.json',
  identity: 'hosted-build.json',
};
// An artifact built before the Safety and Memory docs carries only the first two snapshots.
const OPTIONAL = new Set(['safetySnapshot', 'memorySnapshot']);

export function readPackagedInputs(root = new URL('../', import.meta.url)) {
  const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
  return Object.fromEntries(Object.entries(PACKAGED_INPUTS)
    .filter(([name, path]) => !OPTIONAL.has(name) || existsSync(new URL(path, root)))
    .map(([name, path]) => [name, read(path)]));
}

export function createHostedDocsHandlerFromFiles(options = {}, root) {
  return createHostedDocsHandler({ ...readPackagedInputs(root), ...options });
}
