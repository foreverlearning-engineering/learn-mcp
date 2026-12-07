// Unit tests for the Conversations docs server: every tool answers from the bundled snapshot, with
// no key and no network, and nothing in the copy breaks the public copy rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createConversationsServer, instructions } from '../src/server.ts';
import { loadSnapshot } from '../src/snapshot-file.ts';
import { startDocsHttp } from '../src/http.ts';
import { SERVER_VERSION } from '../src/config.ts';
import { searchDocs } from '../src/search.ts';

const snapshot = loadSnapshot();

async function connect() {
  const server = createConversationsServer({ snapshot });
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

test('the server lists its docs tools and no turn tool', async () => {
  const c = await connect();
  const names = (await c.client.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(names, ['conversations_contract', 'conversations_guide', 'conversations_kit', 'conversations_search', 'conversations_starter_file']);
  await c.close();
});

test('the guide answers whole, by topic, and with an example', async () => {
  const c = await connect();
  const whole = await c.call('conversations_guide');
  assert.match(whole.text, /Build a complete practice conversation\./);
  const setup = await c.call('conversations_guide', { topic: 'setup' });
  assert.match(setup.text, /GET \/v1\/conversation\/catalog/);
  const characters = await c.call('conversations_guide', { topic: 'characters' });
  assert.match(characters.text, /expression_group/);
  const close = await c.call('conversations_guide', { topic: 'turns' });
  assert.match(close.text, /\/v1\/sessions\/SESSION_ID\/end/);
  const example = await c.call('conversations_guide', { example: 'conversation.ts' });
  assert.match(example.text, /parseConversationStream/);
  const missing = await c.call('conversations_guide', { topic: 'zzzz qqqq' });
  assert.equal(missing.isError, true);
  await c.close();
});

test('the contract lists the Conversations operations and fills in references', async () => {
  const c = await connect();
  const list = await c.call('conversations_contract');
  for (const op of ['GET /v1/conversation/catalog', 'POST /v1/conversation/sessions', 'POST /v1/chat', 'GET /v1/conversation/sessions/{session_id}/debrief', 'GET /v1/conversation/insights', 'POST /v1/conversation/voice', 'POST /v1/sessions/{session_id}/end', 'GET /v1/requests/{request_id}']) {
    assert.ok(list.text.includes(op), 'lists ' + op);
  }
  assert.ok(!list.text.includes('/sandbox/'), 'leaves out the console Sandbox routes');
  const prepare = await c.call('conversations_contract', { operation: 'POST /v1/conversation/sessions' });
  assert.match(prepare.text, /"x-from":"CreateSession"/);
  assert.match(prepare.text, /open_practice/);
  const turn = await c.call('conversations_contract', { schema: 'Turn' });
  assert.match(turn.text, /"expression_group"/);
  assert.match(turn.text, /"coach"/);
  const chat = await c.call('conversations_contract', { operation: 'conversationChat' });
  assert.match(chat.text, /POST \/v1\/chat/);
  await c.close();
});

test('kits that are not verified are listed as coming soon, with no prompt to follow', async () => {
  const c = await connect();
  const kits = await c.call('conversations_kit');
  for (const k of snapshot.kits) assert.ok(kits.text.includes(k.id), 'lists ' + k.id);
  if (!snapshot.kits.some((k) => k.state === 'verified')) {
    assert.match(kits.text, /No Build with Conversations kit is verified yet/);
    const one = await c.call('conversations_kit', { kit: '1' });
    assert.match(one.text, /coming soon/);
    assert.doesNotMatch(one.text, /```text/);
    const file = await c.call('conversations_starter_file', { kit: '01-first-room', path: 'server.ts' });
    assert.equal(file.isError, true);
    assert.equal((await c.client.listPrompts()).prompts.length, 0);
  }
  await c.close();
});

test('the server never reads a key and holds none', async () => {
  const before = process.env.FOREVERLEARNING_API_KEY;
  process.env.FOREVERLEARNING_API_KEY = 'fl_test_' + 'a'.repeat(64);
  try {
    const c = await connect();
    const seen = [await c.call('conversations_kit'), await c.call('conversations_guide', { topic: 'privacy' }), await c.call('conversations_contract')];
    for (const r of seen) assert.doesNotMatch(r.text, /fl_test_a{64}/);
    await c.close();
  } finally {
    if (before === undefined) delete process.env.FOREVERLEARNING_API_KEY; else process.env.FOREVERLEARNING_API_KEY = before;
  }
  assert.doesNotMatch(JSON.stringify(snapshot), /fl_(live|stag|test)_[0-9a-f]{16,}/);
});

test('our own words follow the public copy rules', () => {
  const ours = instructions(snapshot) + '\n' + JSON.stringify((Object.values(snapshot.kits)));
  assert.doesNotMatch(ours, /—/, 'no em dash');
  assert.doesNotMatch(ours, /Conversation API\b/, 'the name is plural');
  assert.doesNotMatch(ours, /does not score|doesn't score/i);
  assert.doesNotMatch(ours, /stream(s|ing)? (back|in)/i, 'the reply arrives complete');
  assert.match(instructions(snapshot), /3¢ per text turn/);
});

test('the docs answer over Streamable HTTP too', async () => {
  const http = await startDocsHttp(0, '127.0.0.1', { snapshot });
  const port = (http.address() as { port: number }).port;
  const client = new Client({ name: 'http-test', version: '0' });
  await client.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:' + port + '/mcp')));
  const r = await client.callTool({ name: 'conversations_kit', arguments: {} }) as { content: { text: string }[] };
  assert.match(r.content[0].text, /01-first-room/);
  await client.close();
  await new Promise((resolve) => http.close(resolve));
});

test('the pricing and security pages: conversations_guide with page, and conversations://page/{page}', async () => {
  const c = await connect();
  const pricing = await c.call('conversations_guide', { page: 'pricing' });
  assert.ok(!pricing.isError);
  assert.match(pricing.text, /3¢ per text turn/);
  assert.match(pricing.text, /Conversations API · Available/);
  assert.match(pricing.text, /Source: https:\/\/developers\.foreverlearning\.ai\/pricing\//);
  const security = await c.call('conversations_guide', { page: 'security', topic: 'make-escalation-explicit' });
  assert.ok(security.text.startsWith('## Make escalation explicit'));
  assert.match(security.text, /security\/#make-escalation-explicit/);
  assert.ok((await c.call('conversations_guide', { page: 'performance' })).isError, 'the performance page is Learn\'s');
  const uris = (await c.client.listResources()).resources.map((r) => r.uri);
  assert.ok(uris.includes('conversations://page/pricing') && uris.includes('conversations://page/security'));
  const read = await c.client.readResource({ uri: 'conversations://page/security' });
  assert.match(String((read.contents[0] as { text: string }).text), /Keep secrets on the server/);
  const tools = await c.client.listTools();
  assert.match(tools.tools.find((t) => t.name === 'conversations_guide')!.description ?? '', /pricing.*security/);
  await c.close();
});

test('an older snapshot without pages still serves the guide, and says it carries no pages', async () => {
  const without = { ...snapshot };
  delete (without as { pages?: unknown }).pages;
  const server = createConversationsServer({ snapshot: without });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
  const r = await client.callTool({ name: 'conversations_guide', arguments: { page: 'pricing' } }) as { content: { text: string }[]; isError?: boolean };
  assert.ok(r.isError && /carries no other pages/.test(r.content[0].text));
  assert.ok(!(await client.listResources()).resources.some((x) => x.uri.startsWith('conversations://page/')));
  await client.close(); await server.close();
});

test('the docs tools: one kit tool, search, and the starter file tool; conversations_kits is gone', async () => {
  const c = await connect();
  const tools = (await c.client.listTools()).tools;
  const describe = (n: string) => tools.find((t) => t.name === n)!.description ?? '';
  assert.match(describe('conversations_kit'), /^With no kit, list every Build with Conversations kit; with a kit id, read that kit/);
  assert.match(describe('conversations_guide'), /For exact request and response fields, use conversations_contract\./);
  assert.match(describe('conversations_guide'), /Answer only from what it says/);
  assert.ok(describe('conversations_guide').includes('snapshot of ' + snapshot.taken_at.slice(0, 10) + ', conversations-mcp ' + SERVER_VERSION));
  assert.match(describe('conversations_contract'), /For how and why to use an operation, use conversations_guide\./);
  assert.match(describe('conversations_guide'), /Runnable examples are here; a kit's finished code is in conversations_starter_file\./);
  assert.equal(describe('conversations_search'), "Search the Conversations API docs by plain words. Returns matching guide sections, pages, contract operations, examples and kits, each with the call that reads it. Use it when you don't know where something lives; when you do, call the specific tool directly.");
  assert.equal(describe('conversations_starter_file'), "List or read the files of a kit's finished checkpoint folder in conversations-room-starter (MIT). These are a kit's finished checkpoint files; the guide's standalone runnable examples are in conversations_guide. With only kit, list the folder's files; with path, read one file. The kit itself (prompt, check) is in conversations_kit.");
  for (const t of tools) assert.doesNotMatch(JSON.stringify(t), /conversations_kits/, t.name);
  assert.doesNotMatch(instructions(snapshot), /conversations_kits/);
  const list = await c.call('conversations_kit');
  assert.match(list.text, /Read one with conversations_kit \{"kit":"<id>"\}/);
  const one = await c.call('conversations_kit', { kit: 'interview' });
  assert.ok(one.text.includes(snapshot.kits.find((k) => k.id === 'interview')!.prompt.trim()) || /coming soon/.test(one.text));
  await c.close();
});

test('conversations_starter_file: with only kit it lists the folder and the starter commit', async () => {
  const c = await connect();
  const kit = snapshot.kits.find((k) => k.state === 'verified');
  if (kit) {
    const listed = await c.call('conversations_starter_file', { kit: kit.id });
    assert.ok(!listed.isError && listed.text.includes(snapshot.starter.commit));
    for (const f of kit.starter_files) assert.ok(listed.text.includes('- ' + f), 'lists ' + f);
    const file = await c.call('conversations_starter_file', { kit: kit.id, path: kit.starter_files[0] });
    assert.ok(!file.isError);
  }
  await c.close();
});

test('conversations_search finds by plain words and names the call that reads each match', async () => {
  const calls = (q: string) => searchDocs(snapshot, q).map((m) => m.call);
  assert.equal(calls('conversationChat')[0], 'conversations_contract {"operation":"conversationChat"}');
  assert.equal(calls('interview')[0], 'conversations_kit {"kit":"interview"}');
  assert.equal(calls('what changed')[0], 'conversations_guide {"page":"changelog"}');
  assert.equal(calls('Turn')[0], 'conversations_contract {"schema":"Turn"}');
  assert.ok(calls('app.js')[0].startsWith('conversations_starter_file {"kit":'));
  assert.ok(calls('debrief').includes('conversations_contract {"operation":"conversationDebrief"}'));
  const c = await connect();
  const miss = await c.call('conversations_search', { query: 'zzzz qqqq' });
  assert.ok(!miss.isError);
  assert.match(miss.text, /^Nothing in the Conversations API docs \(snapshot of \d{4}-\d{2}-\d{2}\) matches "zzzz qqqq"\./);
  for (const t of snapshot.guide.sections) assert.ok(miss.text.includes(t.id + ' ('), 'the fallback lists ' + t.id);
  const hit = await c.call('conversations_search', { query: 'what changed' });
  assert.match(hit.text, /Read it: conversations_guide \{"page":"changelog"\}/);
  await c.close();
});

test('conversations_search ranks the newest changelog entry on a subject above the entries it supersedes', () => {
  const calls = (q: string, s = snapshot) => searchDocs(s, q).map((m) => m.call);
  const entry = (id: string) => 'conversations_guide {"page":"changelog","topic":"' + id + '"}';
  const newest = entry('100-free-attempts-with-learn-and-conversations'), fifty = entry('fifty-free-attempts-with-learn-and-conversations');
  for (const q of ['free text attempts', 'free attempts', 'fifty free attempts']) {
    const found = calls(q);
    assert.ok(found.includes(newest) && found.includes(fifty), q + ' finds both entries');
    assert.ok(found.indexOf(newest) < found.indexOf(fifty), q + ': the 100 entry ranks above the Fifty one');
  }
  assert.equal(calls('free text attempts')[0], newest, 'free text attempts: the current fact first');
  // An unrelated newer entry is not lifted: "Failed turns resolve cleanly" still answers "failed turns" first.
  assert.equal(calls('failed turns')[0], entry('failed-turns-resolve-cleanly'));
  // A chain of updates on one subject keeps its order newest first, whatever the words matched.
  const log = snapshot.pages!.find((p) => p.id === 'changelog')!;
  const card = (id: string, title: string, body: string) => ({ id, title, markdown: '## ' + title + '\n\n' + body });
  const chain = { ...snapshot, pages: snapshot.pages!.map((p) => p === log ? { ...log, sections: [
    card('c', '300 free widget passes', 'Every workspace gets 300 passes.'),
    card('b', '200 free widget passes', 'Every workspace gets 200 free widget passes for text and voice.'),
    card('a', 'Free widget passes for text', 'Every workspace gets free widget passes for text, voice and video, free widget passes everywhere.'),
  ] } : p) };
  const order = calls('free widget passes text voice', chain).filter((x) => x.includes('"page":"changelog","topic"'));
  assert.deepEqual(order, [entry('c'), entry('b'), entry('a')]);
});

test('the path to a person is in the bundled guide and found by search', async () => {
  const section = snapshot.guide.sections.find((x) => x.id === 'safety');
  assert.ok(section, 'the guide carries #safety');
  assert.match(section!.markdown, /person/i);
  for (const q of ['ask a person', 'path to a person']) assert.equal(searchDocs(snapshot, q)[0].call, 'conversations_guide {"topic":"safety"}', q);
  // 0.1.19: the section says "Your product owns the human handoff and any human review", so it ranks first.
  assert.match(section!.markdown, /human handoff and any human review/);
  assert.equal(searchDocs(snapshot, 'human review')[0].call, 'conversations_guide {"topic":"safety"}', 'human review');
});

test('the workspace profile section is in the bundled guide and found by search', () => {
  const section = snapshot.guide.sections.find((x) => x.id === 'workspace-profile');
  assert.ok(section, 'the guide carries #workspace-profile');
  assert.match(section!.markdown, /never anyone.s words/);
  assert.equal(searchDocs(snapshot, 'workspace profile')[0].call, 'conversations_guide {"topic":"workspace-profile"}');
});

test('the changelog is a page: conversations_guide with page "changelog"', async () => {
  assert.deepEqual((snapshot.pages ?? []).map((p) => p.id), ['pricing', 'security', 'changelog']);
  const c = await connect();
  const log = await c.call('conversations_guide', { page: 'changelog' });
  assert.ok(!log.isError && log.text.includes('Source: https://developers.foreverlearning.ai/changelog/'));
  assert.ok((await c.client.listResources()).resources.some((r) => r.uri === 'conversations://page/changelog'));
  await c.close();
});
