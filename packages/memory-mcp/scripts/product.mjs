// The developer-site addresses this package reads. Every other script in scripts/ is the same in
// packages/safety-mcp and packages/memory-mcp; only this file and kits.manifest.json differ.

export const PRODUCT = {
  id: 'memory',
  schema: 'memory-mcp.snapshot.v1',
  snapshotFile: 'memory-docs.json',
  guideUrl: '/docs/memory/',
  // The guide's anchors, pinned by the developer site (scripts/developers-site/llms-check.mjs,
  // MEMORY_GUIDE_ANCHORS): the topic names this server answers to.
  anchors: ['access', 'context', 'turns', 'endless', 'classes', 'writes', 'patterns', 'scrubbing', 'attention', 'search', 'safety', 'retention', 'webhooks',
    'errors', 'price', 'service'],
  // The contract at its public addresses: the product's own OpenAPI and JSON Schema, the core schema
  // shared with the Safety API, and the shared runtime contract both reference.
  contract: [
    { name: 'memory.openapi.json', path: '/openapi/memory.openapi.json', title: 'Memory API OpenAPI' },
    { name: 'memory-v1.schema.json', path: '/openapi/schemas/memory-v1.schema.json', title: 'Memory API JSON Schema' },
    { name: 'core-v1.schema.json', path: '/openapi/schemas/core-v1.schema.json', title: 'Core JSON Schema (shared with the Safety API)' },
    { name: 'developer-runtime.openapi.json', path: '/openapi/developer-runtime.openapi.json', title: 'Shared runtime OpenAPI' },
    { name: 'developer-runtime.schema.json', path: '/openapi/schemas/developer-runtime.schema.json', title: 'Shared runtime JSON Schema' },
  ],
  // Where the contract is published, said while the snapshot carries none.
  contractHome: '/openapi/memory.openapi.json',
  // Other developer-site pages carried beside the guide. The service description is read at its
  // current dated revision, which its index page names.
  pages: [
    { id: 'pricing', path: '/pricing/' },
    { id: 'security', path: '/security/' },
    { id: 'changelog', path: '/changelog/' },
    { id: 'service', index: '/legal/memory-service/', current: /<a href="(\/legal\/memory-service\/[0-9-]+\/)">[^<]*<\/a>\s*\(current\)/ },
  ],
  // The guide's runnable example files (none for this API).
  examples: [],
  examplesPath: '/examples/memory/',
  kitsIndex: '/build/memory/',
  kitLink: /<a href="(\/build\/memory\/[^"]+\/)"><span class="lb-eyebrow">/g,
  starterPublic: 'https://github.com/foreverlearning-engineering/memory-starter',
};
