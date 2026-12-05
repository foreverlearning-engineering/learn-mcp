// Reading the developer site's Conversations API pages: the guide, the contract, the examples and the
// kit pages. Shared by scripts/snapshot.mjs (which builds the bundled snapshot) and
// scripts/drift-check.mjs (which compares the bundled snapshot with the live site).
import { createHash } from 'node:crypto';
import { pageFromHtml } from '../../../scripts/page-reader.mjs';

export const sha = (text) => createHash('sha256').update(text).digest('hex');

// The Conversations contract at its public addresses (the OpenAPI references the schema by its
// absolute address, /schemas/conversation-v1.json), and the shared lifecycle contract that holds
// the closeout and the request lookup.
export const CONTRACT = [
  { name: 'conversation.openapi.json', path: '/openapi/conversation.openapi.json', title: 'Conversations API OpenAPI' },
  { name: 'conversation-v1.json', path: '/schemas/conversation-v1.json', title: 'Conversations API JSON Schema' },
  { name: 'developer-runtime.openapi.json', path: '/openapi/developer-runtime.openapi.json', title: 'Shared lifecycle OpenAPI' },
  { name: 'developer-runtime.schema.json', path: '/openapi/schemas/developer-runtime.schema.json', title: 'Shared runtime JSON Schema' },
];
// Other developer-site pages the server carries beside the guide: pricing (both APIs) and integration security.
export const PAGES = [
  { id: 'pricing', path: '/pricing/', kind: 'page' },
  { id: 'security', path: '/security/', kind: 'page' },
  { id: 'changelog', path: '/changelog/', kind: 'page' },
];
export const EXAMPLES = ['README.md', 'conversation.ts', 'conversation.py', 'conversation.sh'];
export const STARTER_PUBLIC = 'https://github.com/foreverlearning-engineering/conversations-room-starter';
// The Build with Conversations index: every kit with a page is a link of this class; coming-soon cards have none.
export const KITS_INDEX = '/build/conversations/';
export const KIT_LINK = /<a class="lb-step" href="(\/build\/conversations\/[^"]+\/)"/g;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decode(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

// Every fenced block of a page (a kit page's prompt is one of them), as plain text.
export function pagePrompts(html) {
  return [...html.matchAll(/<pre[^>]*><code[^>]*>([\s\S]*?)<\/code><\/pre>/g)].map((m) => decode(m[1].replace(/<[^>]+>/g, '')).replace(/\r\n/g, '\n'));
}

// A kit's "what you should see" text as its page's Markdown copy publishes it: the section headed
// "## <title>: what you should see", up to the next ## heading. Returns null when there is none.
export function kitCheckFromMarkdown(md, title) {
  const text = md.replace(/\r\n/g, '\n');
  const start = text.indexOf('\n## ' + title + ': what you should see\n');
  if (start < 0) return null;
  const body = text.slice(text.indexOf('\n', start + 1) + 1);
  const end = body.search(/^## /m);
  return '# ' + title + ': what you should see\n\n' + (end < 0 ? body : body.slice(0, end)).replace(/^### /gm, '## ').trim() + '\n';
}
// The address of a kit page's Markdown copy: /build/conversations/1/ -> /build/conversations/1.md
export const markdownCopy = (page) => page.replace(/\/$/, '') + '.md';

export function siteReader({ docs, pub, guideUrl = '/docs/conversation-practice/', ua }) {
  const DOCS = docs.replace(/\/+$/, '');
  const PUBLIC = pub.replace(/\/+$/, '');
  // Every rendered address of the site read from (the guide's MCP line, absolute links in Markdown copies)
  // becomes the public site's. The site host never appears on purpose; the API hosts are not touched.
  const publicise = (t) => (DOCS === PUBLIC || typeof t !== 'string' ? t : t.split(DOCS).join(PUBLIC));

  async function get(path) {
    const url = path.startsWith('http') ? path : DOCS + path;
    const response = await fetch(url, { headers: { 'User-Agent': ua }, signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error('GET ' + url + ' answered ' + response.status);
    return await response.text();
  }

  // ---------- HTML to Markdown, for the small tag set the guide uses ----------
  function absolute(href) {
    if (href.startsWith('#')) return PUBLIC + guideUrl + href;
    if (href.startsWith('/')) return PUBLIC + href;
    return href.split(DOCS).join(PUBLIC);
  }
  function inline(html) {
    return decode(html
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<code>([\s\S]*?)<\/code>/g, (_, c) => '`' + c.replace(/<[^>]+>/g, '') + '`')
      .replace(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (_, href, text) => '[' + text.replace(/<[^>]+>/g, '') + '](' + absolute(decode(href)) + ')')
      .replace(/<(strong|b)>([\s\S]*?)<\/\1>/g, '**$2**')
      .replace(/<(em|i)>([\s\S]*?)<\/\1>/g, '*$2*')
      .replace(/<br\s*\/?>/g, '\n')
      .replace(/<[^>]+>/g, ''))
      .replace(/[ \t]+\n/g, '\n');
  }
  function table(html) {
    // A row may carry attributes (the guide's <tr id="guided"> anchors); read it like any other row.
    // A list inside a cell keeps its items apart, as the site's Markdown copy writes it: "- one<br>- two".
    const text = (h) => inline(h).replace(/\|/g, '\\|').replace(/\n/g, ' ').trim();
    const cell = (h) => /<li[\s>]/.test(h) ? [...h.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((li) => '- ' + text(li[1])).join('<br>') : text(h);
    const rows = [...html.matchAll(/<tr(?:\s[^>]*)?>([\s\S]*?)<\/tr>/g)].map((r) => [...r[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => cell(c[1])));
    if (!rows.length) return '';
    const lines = ['| ' + rows[0].join(' | ') + ' |', '| ' + rows[0].map(() => '---').join(' | ') + ' |'];
    for (const row of rows.slice(1)) lines.push('| ' + row.join(' | ') + ' |');
    return lines.join('\n');
  }
  function blocks(html) {
    const out = [];
    const re = /<pre[^>]*><code[^>]*>([\s\S]*?)<\/code><\/pre>|<table[^>]*>([\s\S]*?)<\/table>|<(ul|ol)>([\s\S]*?)<\/\3>|<h([1-6])[^>]*>([\s\S]*?)<\/h\5>|<p[^>]*>([\s\S]*?)<\/p>/g;
    for (const m of html.matchAll(re)) {
      if (m[1] !== undefined) {
        const code = decode(m[1].replace(/<[^>]+>/g, ''));
        const lang = /^\s*[{[]/.test(code) ? 'json' : /^\s*(curl|[A-Z]+=|#)/m.test(code) ? 'sh' : /\b(const|await|fetch)\b/.test(code) ? 'ts' : '';
        out.push('```' + lang + '\n' + code.replace(/\n+$/, '') + '\n```');
      } else if (m[2] !== undefined) out.push(table(m[2]));
      else if (m[3] !== undefined) {
        const items = [...m[4].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((li, i) => (m[3] === 'ol' ? (i + 1) + '. ' : '- ') + inline(li[1]).trim());
        out.push(items.join('\n'));
      } else if (m[5] !== undefined) out.push('#'.repeat(Number(m[5])) + ' ' + inline(m[6]).trim());
      else if (m[7] !== undefined) {
        const text = inline(m[7]).trim();
        if (text) out.push(text);
      }
    }
    return out.join('\n\n');
  }

  // The guide's article: an intro, then one <section> per topic (some carry a class; one, the
  // contract downloads, has no id and gets "downloads").
  function guideFromHtml(html) {
    const article = /<article[^>]*>([\s\S]*?)<\/article>/.exec(html)?.[1];
    if (!article) throw new Error('No <article> in the guide page');
    const first = article.indexOf('<section');
    const intro = article.slice(0, first < 0 ? article.length : first);
    const title = inline(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(intro)?.[1] ?? '').trim();
    const lead = inline(/<p class="lead">([\s\S]*?)<\/p>/.exec(intro)?.[1] ?? '').trim();
    const notice = /<div class="notice">([\s\S]*?)<\/div>/.exec(intro)?.[1];
    const introMd = notice ? inline(notice.replace(/<\/strong>/, '</strong> ')).trim() : '';
    const sections = [];
    for (const s of article.matchAll(/<section(?:\s+id="([^"]+)")?[^>]*>([\s\S]*?)<\/section>/g)) {
      const id = s[1] ?? 'downloads';
      const heading = inline(/<h2[^>]*>([\s\S]*?)<\/h2>/.exec(s[2])?.[1] ?? id).trim();
      sections.push({ id, title: heading, markdown: blocks(s[2]) });
    }
    if (!sections.length) throw new Error('No sections in the guide page');
    return { title, lead, intro: introMd, sections };
  }

  async function readGuide() {
    const guide = { url: PUBLIC + guideUrl, ...guideFromHtml(await get(guideUrl)) };
    for (const key of ['title', 'lead', 'intro']) guide[key] = publicise(guide[key]);
    for (const s of guide.sections) { s.title = publicise(s.title); s.markdown = publicise(s.markdown); }
    return guide;
  }

  async function readContract() {
    const contract = [];
    for (const c of CONTRACT) {
      const text = (await get(c.path)).replace(/\r\n/g, '\n');
      JSON.parse(text);
      const served = publicise(text);
      contract.push({ ...c, url: PUBLIC + c.path, sha256: sha(served), text: served });
    }
    return contract;
  }

  async function readExamples() {
    const examples = [];
    for (const name of EXAMPLES) {
      const text = (await get('/examples/conversation/' + name)).replace(/\r\n/g, '\n');
      examples.push({ name, url: PUBLIC + '/examples/conversation/' + name, text: publicise(text) });
    }
    return examples;
  }

  // A page that is not laid out as a guide (pricing, security): one section per <h2> of its <main>.
  async function readPage() {
    const page = { url: PUBLIC + guideUrl, ...pageFromHtml(await get(guideUrl), { inline, blocks }) };
    for (const key of ['title', 'lead', 'intro']) page[key] = publicise(page[key]);
    for (const s of page.sections) { s.title = publicise(s.title); s.markdown = publicise(s.markdown); }
    return page;
  }

  return { DOCS, PUBLIC, publicise, get, readGuide, readPage, readContract, readExamples };
}

// The other pages, each with its reader.
// "guide" pages are read with the guide's rules; "page" pages (bands, cards) one section per <h2>.
export function pageReaders({ docs, pub, ua }) {
  return PAGES.map((p) => ({
    id: p.id,
    read: async () => {
      const reader = siteReader({ docs, pub, guideUrl: p.path, ua });
      return { id: p.id, ...(await (p.kind === 'guide' ? reader.readGuide() : reader.readPage())) };
    },
  }));
}
