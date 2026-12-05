// The reader for pages that are not laid out as guides (pricing, security), offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error plain JavaScript module without type declarations
import { pageFromHtml, slug } from '../scripts/page-reader.mjs';
// @ts-expect-error plain JavaScript module without type declarations
import { siteReader } from '../scripts/site.mjs';

const inline = (h: string) => h.replace(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, '[$2]($1)').replace(/<[^>]+>/g, '');
const blocks = (h: string) => [...h.matchAll(/<p[^>]*>([\s\S]*?)<\/p>|<h3[^>]*>([\s\S]*?)<\/h3>/g)].map((m) => (m[2] !== undefined ? '### ' + inline(m[2]) : inline(m[1]))).join('\n\n');

test('a card keeps its label and its button; the note after the cards is the page\'s; ids come from the headings', () => {
  const html = '<header>site</header><main><p class="eyebrow">Pricing</p><h1>Pay only for what you use.</h1><p>No fees.</p>'
    + '<article class="api-card"><span class="kicker">Learn API · <!-- -->Available</span><h2>5¢ per turn</h2><p class="note">All of it included.</p><div class="go"><a class="api-btn gold" href="/apis/learn/">View pricing <svg><path/></svg></a></div></article>'
    + '<p>Prices are in USD.</p>'
    + '<section><p class="eyebrow">Custom</p><h2 id=":Re:">An API built for you.</h2><p>We build private APIs.</p></section>'
    + '<section><h2>An API built for you.</h2><p>Again.</p></section></main><footer>f</footer>';
  const p = pageFromHtml(html, { inline, blocks });
  assert.equal(p.title, 'Pay only for what you use.');
  assert.equal(p.intro, 'No fees.\n\nPrices are in USD.');
  assert.deepEqual(p.sections.map((s: { id: string }) => s.id), ['5-per-turn', 'an-api-built-for-you', 'an-api-built-for-you-2']);
  assert.equal(p.sections[0].markdown, '## 5¢ per turn\n\nLearn API · Available\n\nAll of it included.\n\n[View pricing ](/apis/learn/)');
  assert.equal(p.sections[1].markdown, '## An API built for you.\n\nCustom\n\nWe build private APIs.');
  assert.equal(slug('Understand what you\u2019ll pay.'), 'understand-what-youll-pay');
  assert.throws(() => pageFromHtml('<main><p>no title</p></main>', { inline, blocks }));
});

test('a changelog entry keeps its date label under its heading, and its closing link as its own line', () => {
  const html = '<main><article class="prose"><p class="eyebrow">Changelog</p><h1>Know what the contract says.</h1>'
    + '<section class="card"><span class="tag">November 29, 2026 · update</span><h2>Replies arrive sooner</h2><p>They arrive as soon as they are checked.</p><a href="/docs/learn/#timing">Design the wait <svg><path/></svg></a></section>'
    + '<section class="card"><span class="tag">November 24, 2026 · update</span><h2>Fifty free attempts</h2><p>Up from twenty.</p><p><a href="/a">A</a> · <a href="/b">B</a></p></section></article></main>';
  const p = pageFromHtml(html, { inline, blocks });
  assert.equal(p.title, 'Know what the contract says.');
  assert.equal(p.intro, '');
  assert.deepEqual(p.sections.map((s: { id: string }) => s.id), ['replies-arrive-sooner', 'fifty-free-attempts']);
  assert.equal(p.sections[0].markdown, '## Replies arrive sooner\n\nNovember 29, 2026 · update\n\nThey arrive as soon as they are checked.\n\n[Design the wait ](/docs/learn/#timing)');
  assert.equal(p.sections[1].markdown, '## Fifty free attempts\n\nNovember 24, 2026 · update\n\nUp from twenty.\n\n[A](/a) · [B](/b)');
});

test('a guide page: a notice between two sections is carried at the end of the section before it', async () => {
  const html = '<main><article><h1>Fast today.</h1><p class="lead">Lead.</p>'
    + '<section id="expect"><h2>What to expect</h2><ul><li>Most turns are quick.</li></ul></section>'
    + '<div class="notice performance-banner" role="note"><p><strong>Fast and safe, on every turn.</strong> Only Learn checks every word.</p></div>'
    + '<section id="by-turn-type"><h2>By turn type</h2><p>A table.</p></section></article></main>';
  const saved = globalThis.fetch;
  globalThis.fetch = (async () => new Response(html, { status: 200 })) as typeof fetch;
  try {
    const page = await siteReader({ docs: 'https://site.invalid', pub: 'https://site.invalid', guideUrl: '/docs/performance/', ua: 'test' }).readGuide();
    assert.deepEqual(page.sections.map((s: { id: string }) => s.id), ['expect', 'by-turn-type']);
    assert.equal(page.sections[0].markdown, '## What to expect\n\n- Most turns are quick.\n\n**Fast and safe, on every turn.** Only Learn checks every word.');
    assert.equal(page.sections[1].markdown, '## By turn type\n\nA table.');
  } finally { globalThis.fetch = saved; }
});

test('a table keeps rows that carry an id, and a list inside a cell keeps its items apart', async () => {
  const html = '<main><article><h1>Guide.</h1>'
    + '<section id="controls"><h2>Four kinds of help</h2><table><thead><tr><th>Kind</th><th>How</th></tr></thead><tbody>'
    + '<tr id="guided"><td><code>guided</code></td><td>Leave it out.</td></tr><tr><td><code>diagnostic</code></td><td>Setup.</td></tr></tbody></table></section>'
    + '<section id="price"><h2>Price</h2><table><thead><tr><th>Paid</th><th>Free</th></tr></thead><tbody>'
    + '<tr><td><ul><li>A reply.</li><li>An opening.</li></ul></td><td><ul><li>A failed turn.</li></ul></td></tr></tbody></table></section></article></main>';
  const saved = globalThis.fetch;
  globalThis.fetch = (async () => new Response(html, { status: 200 })) as typeof fetch;
  try {
    const page = await siteReader({ docs: 'https://site.invalid', pub: 'https://site.invalid', guideUrl: '/docs/learn/', ua: 'test' }).readGuide();
    assert.match(page.sections[0].markdown, /\| `guided` \| Leave it out\. \|\n\| `diagnostic` \| Setup\. \|/);
    assert.match(page.sections[1].markdown, /\| - A reply\.<br>- An opening\. \| - A failed turn\. \|/);
  } finally { globalThis.fetch = saved; }
});
