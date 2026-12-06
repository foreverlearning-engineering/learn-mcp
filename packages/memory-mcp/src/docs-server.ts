// The docs-only server: this API's documentation and nothing else. This file and everything it imports
// is web-standard (no Node module anywhere in the graph), and there is no turn, lookup, client or
// state module in this package at all: the server sends no request to the API.
import { McpServer } from '@modelcontextprotocol/server';
import { PRODUCT, SERVER_VERSION } from './product.ts';
import { registerDocs, noKits, TOOLS } from './docs.ts';
import { snapshotDate, verifiedKits, type Snapshot } from './snapshot.ts';

// The docs never change within a deployment, so the server advertises no list-changed notifications
// and no resource subscriptions: a client then has no reason to hold a stream open through a proxy.
export const DOCS_CAPABILITIES = {
  tools: { listChanged: false },
  resources: { listChanged: false, subscribe: false },
  prompts: { listChanged: false },
} as const;

export function serverInfo() {
  return { name: PRODUCT.id, title: PRODUCT.title, version: SERVER_VERSION, websiteUrl: 'https://developers.foreverlearning.ai/' };
}

// The opening words are the guide's own heading and lead, so the server describes the API exactly as
// the developer site does.
export function instructions(s: Snapshot): string {
  const verified = verifiedKits(s);
  const lines = [
    'This server carries the ' + PRODUCT.name + '\'s own developer documentation (snapshot of ' + snapshotDate(s) + '), so you can build with the ' + PRODUCT.name + ' without guessing. '
      + s.guide.title + ' ' + s.guide.lead,
    '- ' + TOOLS.kit + ': the ' + PRODUCT.family + ' kits. ' + (verified.length
      ? 'With no kit it lists them; with a kit id it reads one. When the developer wants to build with the ' + PRODUCT.name + ', start with ' + TOOLS.kit + ' and no kit, and follow the matching kit\'s verified prompt as written. ' + TOOLS.starter + ' lists and reads each kit\'s finished checkpoint files.'
      : noKits()),
    '- ' + TOOLS.guide + ' and ' + TOOLS.contract + ': the integration guide and the OpenAPI contract. Use only what they describe. If they do not answer something, say so; never invent an endpoint, field or behaviour.',
    '- ' + TOOLS.search + ': plain-words search across all of these when you do not know the topic id or operation name. Each match names the call that reads it.',
    '- Read ' + TOOLS.guide + ' with topic price for what counts as a turn, and with page pricing for the current price and test allowance. Tell the developer the applicable cost before their app sends requests.',
  ];
  if (s.pages.length) lines.push('- ' + TOOLS.guide + ' with page also reads ' + s.pages.map((p) => 'the ' + p.id + ' page (' + p.url + ')').join(', ') + '.');
  lines.push('- This hosted connection provides documentation without a local installation or API key. It sends no requests to the API. Use the developer console Sandbox to try the API.');
  lines.push('- The developer\'s key stays on their server, in their environment. Never ask them to paste it into the conversation, and never write it into a file, a page or a command.');
  return lines.join('\n');
}

export function createDocsServer(snapshot: Snapshot): McpServer {
  const server = new McpServer(serverInfo(), {
    instructions: instructions(snapshot),
    capabilities: DOCS_CAPABILITIES,
    maxToolInputElements: 1000,
  });
  registerDocs(server, snapshot);
  return server;
}
