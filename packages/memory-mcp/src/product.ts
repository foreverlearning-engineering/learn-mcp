// The facts about this product that the shared docs-server files use. Every other file in src/ is the
// same in packages/safety-mcp and packages/memory-mcp (test/shared.test.ts checks it); only this
// file, scripts/product.mjs and the tests differ.

export const PRODUCT = {
  // Tool and resource prefix: memory_guide, memory://guide/{topic}.
  id: 'memory',
  // The product's name in running text: "the Memory API".
  name: 'Memory API',
  title: 'Memory API',
  family: 'Build with Memory',
  schema: 'memory-mcp.snapshot.v1',
  // The contract files: the product's own OpenAPI and JSON Schema, the core schema they share with the
  // Safety API, and the shared runtime contract they reference.
  ownOpenapi: 'memory.openapi.json',
  ownSchema: 'memory-v1.schema.json',
  starterName: 'memory-starter',
  // What the guide tool is for, in one sentence of plain words.
  guideAbout: 'Use it for any question about memory with the Memory API: access, getting context every turn, recording turns, endless sessions, what memory keeps, '
    + 'writing memory yourself, patterns, scrubbing before anything is stored, your app\'s events, reading and searching, the Memory API with the Safety API, '
    + 'clocks, deletion and export, webhooks, refusals, what counts as a turn and the service description.',
  // When an assistant should start with the kit tool.
  startHere: 'when the developer wants their own model to remember each user across sessions, keep one conversation going past the context window, or turn their app\'s events into memory',
  // The guide's own order, for building without a kit.
  buildOrder: 'get access, get context with POST /v1/memory/context before each call to your model, record the exchange after it with POST /v1/memory/sessions/{session_ref}/turns, then add profile writes, events and search as the guide describes',
  // Example schema names and operations, for the contract tool's description.
  schemaExamples: '"Context", "Block" or "UserMemory"',
  operationExample: '"memoryContext", or "POST /v1/memory/context"',
  // Example guide topics and searches, for the input descriptions.
  topicExamples: '"context", "turns", "patterns"',
  searchExamples: '"session record", "what changed" or "memoryContext"',
  // The words a search ignores because every page carries them.
  stopWords: 'api memory docs',
} as const;

export const SERVER_VERSION = '0.1.20';
