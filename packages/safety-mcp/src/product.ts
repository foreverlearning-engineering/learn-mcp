// The facts about this product that the shared docs-server files use. Every other file in src/ is the
// same in packages/safety-mcp and packages/memory-mcp (test/shared.test.ts checks it); only this
// file, scripts/product.mjs and the tests differ.

export const PRODUCT = {
  // Tool and resource prefix: safety_guide, safety://guide/{topic}.
  id: 'safety',
  // The product's name in running text: "the Safety API".
  name: 'Safety API',
  title: 'Safety API',
  family: 'Build with Safety',
  schema: 'safety-mcp.snapshot.v1',
  // The contract files: the product's own OpenAPI and JSON Schema, the core schema they share with the
  // Memory API, and the shared runtime contract they reference.
  ownOpenapi: 'safety.openapi.json',
  ownSchema: 'safety-v1.schema.json',
  starterName: 'safety-starter',
  // What the guide tool is for, in one sentence of plain words.
  guideAbout: 'Use it for any question about checking a conversation with the Safety API: access, checking a turn with everything before it, levels and actions, categories, '
    + 'what a reading says and its evidence, sessions, the three reads, reads across a user\'s sessions, crisis resources, the urgent webhook, outcomes and annual counts, '
    + 'who does what, the Safety API with the Memory API, retention, refusals, what counts as a turn and the service description.',
  // When an assistant should start with the kit tool.
  startHere: 'when the developer wants to check messages in a chat app for safety, read where a conversation is going, show crisis resources, or alert a person when a conversation turns',
  // The guide's own order, for building without a kit.
  buildOrder: 'get access, check each turn with POST /v1/safety/check and its session_ref, show the level and act on its guidance, then add the reads, the webhook and outcomes as the guide describes',
  // Example schema names and operations, for the contract tool's description.
  schemaExamples: '"Reading", "CheckRequest" or "Level"',
  operationExample: '"safetyCheck", or "POST /v1/safety/check"',
  // Example guide topics and searches, for the input descriptions.
  topicExamples: '"check", "levels", "webhook"',
  searchExamples: '"evidence", "what changed" or "safetyCheck"',
  // The words a search ignores because every page carries them.
  stopWords: 'api safety docs',
} as const;

export const SERVER_VERSION = '0.1.19';
