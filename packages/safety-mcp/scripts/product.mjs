// The developer-site addresses this package reads. Every other script in scripts/ is the same in
// packages/safety-mcp and packages/memory-mcp; only this file and kits.manifest.json differ.

export const PRODUCT = {
  id: 'safety',
  schema: 'safety-mcp.snapshot.v1',
  snapshotFile: 'safety-docs.json',
  guideUrl: '/docs/safety/',
  // The guide's anchors, pinned by the developer site (scripts/developers-site/llms-check.mjs,
  // SAFETY_GUIDE_ANCHORS): the topic names this server answers to.
  anchors: ['access', 'check', 'levels', 'categories', 'evidence', 'sessions', 'reads', 'across', 'crisis', 'webhook', 'outcomes', 'responsibilities',
    'memory', 'retention', 'errors', 'price', 'service'],
  // The contract at its public addresses: the product's own OpenAPI and JSON Schema, the core schema
  // shared with the Memory API, and the shared runtime contract both reference.
  contract: [
    { name: 'safety.openapi.json', path: '/openapi/safety.openapi.json', title: 'Safety API OpenAPI' },
    { name: 'safety-v1.schema.json', path: '/openapi/schemas/safety-v1.schema.json', title: 'Safety API JSON Schema' },
    { name: 'core-v1.schema.json', path: '/openapi/schemas/core-v1.schema.json', title: 'Core JSON Schema (shared with the Memory API)' },
    { name: 'developer-runtime.openapi.json', path: '/openapi/developer-runtime.openapi.json', title: 'Shared runtime OpenAPI' },
    { name: 'developer-runtime.schema.json', path: '/openapi/schemas/developer-runtime.schema.json', title: 'Shared runtime JSON Schema' },
  ],
  // Where the contract is published, said while the snapshot carries none.
  contractHome: '/openapi/safety.openapi.json',
  // Other developer-site pages carried beside the guide. The service description is read at its
  // current dated revision, which its index page names.
  pages: [
    { id: 'pricing', path: '/pricing/' },
    { id: 'security', path: '/security/' },
    { id: 'changelog', path: '/changelog/' },
    { id: 'service', index: '/legal/safety-service/', current: /<a href="(\/legal\/safety-service\/[0-9-]+\/)">[^<]*<\/a>\s*\(current\)/ },
  ],
  // The guide's runnable example files (none for this API).
  examples: [],
  examplesPath: '/examples/safety/',
  kitsIndex: '/build/safety/',
  kitLink: /<a href="(\/build\/safety\/[^"]+\/)"><span class="lb-eyebrow">/g,
  starterPublic: 'https://github.com/foreverlearning-engineering/safety-starter',
};
