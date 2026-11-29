// The drift check's engine (scripts/drift-core.mjs), offline: a fake site stands in for the developer
// site, so these run without a network. The live comparison itself is `npm run drift`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error plain JavaScript module without type declarations
import { driftCheck, checkClaims, pageWords } from '../scripts/drift-core.mjs';

const PROMPT = 'Build a tutor.\nUse the Learn API.\n';
const CHECK = '# What you should see\n\nRun `npm start`, open http://localhost:3000.\n\n| Choose | Reply |\n| --- | --- |\n| **Guided** | a question |\n\nAfter about 10 to 20 seconds the reply appears.\n';
const PAGE = '<main><pre><code>Build a tutor.\nUse the Learn API.\n</code></pre><h2>Check it works</h2><p>Run <code>npm start</code> , open http://localhost:3000 .</p>'
  + '<table><tr><th>Choose</th><th>Reply</th></tr><tr><td><strong>Guided</strong></td><td>a question</td></tr></table><p>After about 10 to 20 seconds the reply appears.</p></main>';
const INDEX = '<a class="lb-step" href="/build/1/">Step 1</a><div class="lb-step soon">Step 2 Coming soon</div>';
const GUIDE = { url: 'https://example.test/docs/', title: 'Guide', lead: 'Lead', intro: '', sections: [{ id: 'a', title: 'A', markdown: '## A\n\nText.' }] };

function snapshotFile(overrides: Record<string, unknown> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'drift-'));
  const file = join(dir, 'snapshot.json');
  writeFileSync(file, JSON.stringify({
    schema: 'test', taken_at: '2026-11-28T00:00:00Z', guide: GUIDE, contract: [{ name: 'c.json', sha256: 'abc' }], examples: [{ name: 'e.md', text: 'example' }],
    kits: [{ id: 'one', state: 'verified', page: 'https://example.test/build/1/', prompt: PROMPT, check: CHECK }],
    starter: {}, ...overrides,
  }));
  return file;
}
function fakeSite(over: { index?: string; page?: string; guide?: typeof GUIDE; offline?: boolean } = {}) {
  const get = async (path: string) => {
    if (over.offline) throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } });
    if (path === '/build/') return over.index ?? INDEX;
    if (path === '/build/1/') return over.page ?? PAGE;
    throw new Error('GET ' + path + ' answered 404');
  };
  return {
    DOCS: 'https://example.test', get,
    readGuide: async () => { await get('/build/'); return structuredClone(over.guide ?? GUIDE); },
    readContract: async () => [{ name: 'c.json', sha256: 'abc' }],
    readExamples: async () => [{ name: 'e.md', text: 'example' }],
  };
}
const run = (site: ReturnType<typeof fakeSite>, snapshotPath = snapshotFile(), manifest = [{ id: 'one', page: '/build/1/' }]) =>
  driftCheck({ label: 'test', snapshotPath, site, manifest, kitsIndex: '/build/', kitLink: /<a class="lb-step" href="(\/build\/[^"]+\/)"/g, starterPublic: 'https://example.test/starter' });

test('a check text is read as the lines a reader is told: no headings, a table cell by cell, no Markdown marks', () => {
  assert.deepEqual(checkClaims(CHECK), ['Run npm start, open http://localhost:3000.', 'Choose', 'Reply', 'Guided', 'a question', 'After about 10 to 20 seconds the reply appears.']);
  assert.ok(pageWords(PAGE).includes('Run npm start, open http://localhost:3000.'));
});

test('in sync: exit 0', async () => {
  assert.equal(await run(fakeSite()), 0);
});

test('offline: skipped with exit 0', async () => {
  assert.equal(await run(fakeSite({ offline: true })), 0);
});

test('a changed guide section, a new section, or a changed check line on the kit page: exit 1', async () => {
  assert.equal(await run(fakeSite({ guide: { ...GUIDE, sections: [{ id: 'a', title: 'A', markdown: '## A\n\nNew text.' }] } })), 1);
  assert.equal(await run(fakeSite({ guide: { ...GUIDE, sections: [...GUIDE.sections, { id: 'b', title: 'B', markdown: '## B' }] } })), 1);
  assert.equal(await run(fakeSite({ page: PAGE.replace('10 to 20', '8 to 15') })), 1);
  assert.equal(await run(fakeSite({ page: PAGE.replace('Use the Learn API.', 'Use Learn.') })), 1);
});

test('with the page\'s Markdown copy: a paragraph the page has and the snapshot lacks is a difference', async () => {
  const md = '# One\n\n## Check it works\n\nRun `npm start`, open http://localhost:3000.\n\n### The reply\n\nAfter about 10 to 20 seconds the reply appears.\n\nAn extra paragraph.\n\n## Next\n';
  const site = fakeSite();
  const get = site.get;
  site.get = async (path: string) => (path === '/build/1.md' ? md : get(path));
  const pageCheck = {
    markdownCopy: (page: string) => page.replace(/\/$/, '') + '.md',
    fromMarkdown: (text: string) => '# One: what you should see\n\n' + /## Check it works\n([\s\S]*?)\n## /.exec(text)![1].replace(/^### /gm, '## ').trim() + '\n',
  };
  const check = '# One: what you should see\n\nRun `npm start`, open http://localhost:3000.\n\n## The reply\n\nAfter about 10 to 20 seconds the reply appears.\n';
  const run2 = (snapshotPath: string) => driftCheck({ label: 'test', snapshotPath, site, manifest: [{ id: 'one', page: '/build/1/' }], kitsIndex: '/build/', kitLink: /<a class="lb-step" href="(\/build\/[^"]+\/)"/g, starterPublic: 'x', pageCheck });
  const kit = (c: string) => snapshotFile({ kits: [{ id: 'one', state: 'verified', page: 'https://example.test/build/1/', prompt: PROMPT, check: c }] });
  assert.equal(await run2(kit(check)), 1);
  site.get = async (path: string) => (path === '/build/1.md' ? md : path === '/build/1/' ? PAGE + '<p>An extra paragraph.</p>' : get(path));
  assert.equal(await run2(kit(check + '\nAn extra paragraph.\n')), 0);
});

test('a kit the site publishes but the snapshot calls coming soon, or one the manifest does not know: exit 1', async () => {
  const held = snapshotFile({ kits: [{ id: 'one', state: 'coming_soon', page: 'https://example.test/build/1/', prompt: '', check: '' }] });
  assert.equal(await run(fakeSite(), held, [{ id: 'one', page: '/build/1/', hold: 'held' } as { id: string; page: string }]), 1);
  assert.equal(await run(fakeSite({ index: INDEX + '<a class="lb-step" href="/build/class/">Class</a>' })), 1);
});

test('other guide pages: a page the site serves that the snapshot lacks or words differently is a difference', async () => {
  const perf = { id: 'performance', url: 'https://example.test/docs/performance/', title: 'Fast', lead: '', intro: '', sections: [{ id: 'expect', title: 'What to expect', markdown: '## What to expect\n\nAbout N to M seconds.' }] };
  const go = (snapshotPath: string, live: typeof perf) => driftCheck({ label: 'test', snapshotPath, site: fakeSite(), manifest: [{ id: 'one', page: '/build/1/' }], kitsIndex: '/build/', kitLink: /<a class="lb-step" href="(\/build\/[^"]+\/)"/g, starterPublic: 'x', pages: [{ id: 'performance', read: async () => structuredClone(live) }] });
  assert.equal(await go(snapshotFile({ pages: [perf] }), perf), 0);
  assert.equal(await go(snapshotFile(), perf), 1);
  assert.equal(await go(snapshotFile({ pages: [perf] }), { ...perf, sections: [{ ...perf.sections[0], markdown: '## What to expect\n\nAbout X to Y seconds.' }] }), 1);
});
