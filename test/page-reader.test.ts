// The reader for pages that are not laid out as guides (pricing, security), offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error plain JavaScript module without type declarations
import { pageFromHtml, slug } from '../scripts/page-reader.mjs';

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
