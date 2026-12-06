// Unit tests for this API's docs server: every tool answers from the bundled snapshot, with no key and
// no network; unpublished kits are never named; nothing says "coming soon". This file is the same in
// packages/safety-mcp and packages/memory-mcp: the expectations come from the product files and the
// snapshot itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createDocsServer, instructions } from '../src/docs-server.ts';
import { createDocsFetchHandler } from '../src/hosted.ts';
import { PRODUCT, SERVER_VERSION } from '../src/product.ts';
import { productOperations, type Snapshot } from '../src/snapshot.ts';
import { searchDocs } from '../src/search.ts';
import { PRODUCT as SITE } from '../scripts/product.mjs';
import { kitFromMarkdown, startFrom } from '../scripts/site.mjs';

const P = PRODUCT.id;
const snapshot = JSON.parse(readFileSync(new URL('../snapshot/' + SITE.snapshotFile, import.meta.url), 'utf8')) as Snapshot;
const clone = (): Snapshot => JSON.parse(JSON.stringify(snapshot));

async function connect(s: Snapshot = snapshot) {
  const server = createDocsServer(s);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args }) as { content: { type: string; text: string }[]; isError?: boolean };
    return { ...r, text: r.content.map((c) => c.text).join('\n') };
  };
  return { client, call, close: async () => { await client.close(); await server.close(); } };
}

// A snapshot with one kit published, to exercise the verified-kit path the real snapshot cannot yet.
function withPublishedKit(): Snapshot {
  const s = clone();
  const k = s.kits[0];
  Object.assign(k, {
    state: 'verified', mcp_prompt: 'first-kit', where_to_run: 'Open an empty folder in your coding assistant, with your test key in the environment.',
    start_from: 'an empty folder', prompt: 'Goal: a synthetic prompt for this test.\n\nDone when:\n- it runs\n', check: '**How to check it.** Open the page and see the result.\n',
    starter_files: ['README.md'],
  });
  s.starter.files[k.starter_folder + '/README.md'] = '# Synthetic checkpoint';
  return s;
}

test('the snapshot is this product\'s, with the guide topics the developer site pins', () => {
  assert.equal(snapshot.schema, PRODUCT.schema);
  assert.deepEqual(snapshot.guide.sections.map((x) => x.id), SITE.anchors);
  assert.equal(SERVER_VERSION, JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
});

test('the server lists its five docs tools and nothing that sends a request', async () => {
  const c = await connect();
  const names = (await c.client.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(names, ['contract', 'guide', 'kit', 'search', 'starter_file'].map((n) => P + '_' + n).sort());
  for (const name of ['test_turn', 'test_check', 'lookup_request']) {
    const r = await c.client.callTool({ name: P + '_' + name, arguments: {} }).catch(() => ({ isError: true }));
    assert.equal((r as { isError?: boolean }).isError, true, name + ' must not exist');
  }
  assert.equal(c.client.getServerVersion()?.name, P);
  await c.close();
});

test('the guide answers whole and by every pinned topic', async () => {
  const c = await connect();
  const whole = await c.call(P + '_guide');
  assert.ok(whole.text.startsWith('# ' + snapshot.guide.title));
  for (const id of SITE.anchors) {
    const r = await c.call(P + '_guide', { topic: id });
    assert.ok(!r.isError, id);
    assert.ok(r.text.includes('#' + id + ' (snapshot of'), id + ' names its source anchor');
  }
  const missing = await c.call(P + '_guide', { topic: 'zzzz qqqq' });
  assert.equal(missing.isError, true);
  const noExample = await c.call(P + '_guide', { example: 'missing.ts' });
  assert.equal(noExample.isError, true);
  await c.close();
});

test('the other pages read whole and by section', async () => {
  const c = await connect();
  for (const p of SITE.pages) {
    const r = await c.call(P + '_guide', { page: p.id });
    assert.ok(!r.isError, p.id);
    const page = snapshot.pages.find((x) => x.id === p.id);
    assert.ok(page, p.id + ' is in the snapshot');
    const one = await c.call(P + '_guide', { page: p.id, topic: page.sections[0].id });
    assert.ok(!one.isError && one.text.includes(page.sections[0].title), p.id + ' section');
  }
  await c.close();
});

test('the contract lists this product\'s operations and fills in references', async () => {
  const c = await connect();
  const rows = productOperations(snapshot);
  assert.ok(rows.length > 5, 'the snapshot carries the product OpenAPI');
  const list = await c.call(P + '_contract');
  for (const r of rows) assert.ok(list.text.includes(r.method + ' ' + r.path), 'lists ' + r.method + ' ' + r.path);
  const first = rows.find((r) => r.method === 'POST') ?? rows[0];
  const op = await c.call(P + '_contract', { operation: first.operationId });
  assert.ok(!op.isError);
  assert.match(op.text, /"x-from":/, 'references are filled in');
  const byPath = await c.call(P + '_contract', { operation: first.method + ' ' + first.path });
  assert.ok(!byPath.isError);
  const name = PRODUCT.schemaExamples.match(/"([^"]+)"/)?.[1] as string;
  const schema = await c.call(P + '_contract', { schema: name });
  assert.ok(!schema.isError, name);
  const file = await c.call(P + '_contract', { file: PRODUCT.ownOpenapi });
  assert.ok(!file.isError && file.text.includes('"openapi"'));
  const bad = await c.call(P + '_contract', { operation: 'noSuchOperation' });
  assert.equal(bad.isError, true);
  await c.close();
});

test('without contract files the contract tool says where the contract is published', async () => {
  const s = clone();
  s.contract = [];
  const c = await connect(s);
  const r = await c.call(P + '_contract');
  assert.ok(!r.isError);
  assert.ok(r.text.includes(s.contract_home));
  assert.doesNotMatch(r.text, /coming soon/i);
  await c.close();
});

test('unpublished kits are never named, and nothing says coming soon', async () => {
  assert.ok(snapshot.kits.length > 0 && snapshot.kits.every((k) => k.state === 'unpublished'), 'no kit is published in this snapshot');
  const c = await connect();
  const list = await c.call(P + '_kit');
  assert.ok(!list.isError);
  assert.match(list.text, new RegExp('No ' + PRODUCT.family + ' kit is in this snapshot'));
  for (const k of snapshot.kits) {
    assert.ok(!list.text.includes(k.id), 'the list does not name ' + k.id);
    const one = await c.call(P + '_kit', { kit: k.id });
    assert.equal(one.isError, true, k.id);
    assert.ok(!one.text.includes(k.title), 'no title for ' + k.id);
    const files = await c.call(P + '_starter_file', { kit: k.id });
    assert.equal(files.isError, true);
  }
  const everything = [
    instructions(snapshot), JSON.stringify((await c.client.listTools()).tools), list.text, (await c.call(P + '_guide')).text,
    JSON.stringify((await c.client.listResources()).resources), JSON.stringify(await c.client.readResource({ uri: P + '://snapshot' })),
  ].join('\n');
  assert.doesNotMatch(everything, /coming soon/i);
  assert.equal((await c.client.listPrompts()).prompts.length, 0);
  await c.close();
});

test('a published kit is offered with its prompt, check, checkpoint files and MCP prompt', async () => {
  const s = withPublishedKit();
  const k = s.kits[0];
  const c = await connect(s);
  const list = await c.call(P + '_kit');
  assert.ok(list.text.includes(k.id));
  for (const other of s.kits.slice(1)) assert.ok(!list.text.includes(other.id));
  const one = await c.call(P + '_kit', { kit: k.id });
  assert.ok(!one.isError);
  assert.ok(one.text.includes('```text\n' + k.prompt.trimEnd() + '\n```'));
  assert.ok(one.text.includes('How to check it'));
  const files = await c.call(P + '_starter_file', { kit: k.id });
  assert.ok(files.text.includes('README.md'));
  const file = await c.call(P + '_starter_file', { kit: k.id, path: 'README.md' });
  assert.ok(file.text.includes('# Synthetic checkpoint'));
  const prompts = (await c.client.listPrompts()).prompts.map((p) => p.name);
  assert.deepEqual(prompts, ['first-kit']);
  assert.match(instructions(s), new RegExp(P + '_kit'));
  await c.close();
});

test('search finds guide sections and operations, and names the call that reads each', () => {
  const section = snapshot.guide.sections[1];
  const found = searchDocs(snapshot, section.title);
  assert.ok(found.length);
  assert.ok(found.some((m) => m.call === P + '_guide ' + JSON.stringify({ topic: section.id })), 'finds ' + section.id);
  const op = productOperations(snapshot)[0];
  const byId = searchDocs(snapshot, op.operationId);
  assert.ok(byId[0].call.startsWith(P + '_contract'), op.operationId + ' first');
  assert.deepEqual(searchDocs(snapshot, 'the a of'), []);
});

test('the hosted handler serves only its path and refuses another product\'s snapshot', async () => {
  assert.throws(() => createDocsFetchHandler({ snapshot: { ...snapshot, schema: 'learn-mcp.snapshot.v1' }, allowedHosts: ['127.0.0.1'] }), /snapshot must be/);
  assert.throws(() => createDocsFetchHandler({ snapshot, allowedHosts: ['*'] }), /allowedHosts/);
  const h = createDocsFetchHandler({ snapshot, allowedHosts: ['127.0.0.1'], path: '/mcp/' + P });
  assert.equal((await h.fetch(new Request('http://127.0.0.1/mcp/other'))).status, 404);
  await h.mcp.close();
});

test('a kit page\'s Markdown copy gives its prompt, where to run it and its check', () => {
  const md = '# A kit: the prompt for any AI coding assistant\n\n**Where to run it.** Open an empty folder, or your own chat app in your coding assistant, with your test key.\n\n'
    + '```text\nGoal: something.\n\nDone when:\n- it runs\n```\n\n**How to check it.** Open the page and send a few synthetic messages.\n\n## The kit\n\nMore.\n';
  const kit = kitFromMarkdown(md);
  assert.ok(kit);
  assert.equal(kit.prompt, 'Goal: something.\n\nDone when:\n- it runs\n');
  assert.match(kit.where, /^Open an empty folder/);
  assert.equal(kit.check, '**How to check it.** Open the page and send a few synthetic messages.\n');
  assert.equal(startFrom(kit.where), 'an empty folder');
  assert.equal(kitFromMarkdown('# No prompt here'), null);
});
