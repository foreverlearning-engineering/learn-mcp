// Plain-words search over the bundled snapshot (derived from the Conversations package's search): the guide's topics, the other guide pages and their
// sections (pricing, security, changelog), the contract's operations and schema definitions, the runnable
// examples, the kits and the kits' checkpoint files. Each match names the exact call that reads it.
// No dependency and no Node module: ranking is word matching, with headings weighed above body text.
import { productOperations, docPages, guideTopics, schemaNames, verifiedKits, type Snapshot } from './snapshot.ts';
import { PRODUCT } from './product.ts';

export interface SearchMatch { kind: string; title: string; excerpt: string; call: string }

interface Doc {
  kind: string;
  title: string;
  ids: string[]; // exact names a query may give: a topic id, an operationId, a kit id, a file path
  head: string; // the title and any headings inside
  body: string;
  note?: string; // shown as the excerpt when nothing in the body matches; not searched
  call: string;
  order: number; // a tie-break: guide first, then pages, contract, kits, examples, files
  logAt?: number; // a changelog entry's place on the page, newest first (0 is the newest entry)
}

const STOP = new Set(('a an and are as at be by can do does for from get how i if in into is it its me my of on or our so that the '
  + 'their them then there this to use using was we what when where which who why will with you your about ' + PRODUCT.stopWords).split(' '));

function stem(w: string): string {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}
function tokens(text: string): string[] {
  return text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().replace(/[’']/g, '').split(/[^a-z0-9¢]+/).filter(Boolean).map(stem);
}
const hits = (term: string, tok: string) => tok === term || (term.length >= 4 && tok.startsWith(term));
const call = (tool: string, args: Record<string, string>) => tool + ' ' + JSON.stringify(args);
const plain = (line: string) => line
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*]/g, '').replace(/^\s*(#+|[-*]|\d+\.|>|\|)\s*/, '').replace(/\s*\|\s*/g, ' | ').replace(/\s+/g, ' ').trim();
const PAGE_NAMES: Record<string, string> = { performance: 'Performance', pricing: 'Pricing', security: 'Security', changelog: 'Changelog', service: 'Service description' };
// A question about what changed, what is new or which version belongs to the changelog: query terms that
// start with one of these lift the changelog page and its entries above pages that merely use the word.
const CHANGELOG_WORDS = ['chang', 'new', 'updat', 'histor', 'releas', 'version', 'latest'];
// A newer changelog entry on the same subject as an older one (their titles share at least two words and
// two thirds of the shorter title's words, as "100 free attempts ..." and "Fifty free attempts ...") supersedes
// it: when a query finds both, the newer one ranks just above the older, so the current fact comes first.
function supersedes(newer: string[], older: string[]): boolean {
  const a = new Set(newer.filter((w) => !STOP.has(w))), b = new Set(older.filter((w) => !STOP.has(w)));
  const shared = [...a].filter((w) => b.has(w)).length;
  return shared >= 2 && shared * 3 >= Math.min(a.size, b.size) * 2;
}
// A query that names a code or field as one identifier with an underscore (SESSION_BUSY, concurrent_streams)
// lifts the guide sections whose tables list it as a code of its own (`SESSION_BUSY`), such as the error codes,
// above sections that only mention it. Contract, examples and kits are not lifted.
const IDENT = /[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+/g;
const tableLines = (body: string) => body.split('\n').filter((l) => /^\s*\|/.test(l)).join('\n');
const namesIdent = (table: string, id: string) => table.toLowerCase().includes('`' + id.toLowerCase() + '`');
const T = { guide: PRODUCT.id + '_guide', contract: PRODUCT.id + '_contract', kit: PRODUCT.id + '_kit', starter: PRODUCT.id + '_starter_file' };
const pageName = (id: string) => PAGE_NAMES[id] ?? id.charAt(0).toUpperCase() + id.slice(1);

// A section's ### headings count as headings; everything else is body.
function split(markdown: string): { headings: string; body: string } {
  const lines = markdown.split('\n');
  return {
    headings: lines.filter((l) => /^#{3,6} /.test(l)).join('\n'),
    body: lines.filter((l) => !/^#{1,6} /.test(l)).join('\n'),
  };
}

const cache = new WeakMap<Snapshot, (Doc & { headTok: string[]; bodyTok: string[]; titleTok: string[]; table: string })[]>();
function index(s: Snapshot) {
  let docs = cache.get(s);
  if (docs) return docs;
  const list: Doc[] = [];
  for (const x of s.guide.sections) {
    const { headings, body } = split(x.markdown);
    list.push({ kind: 'guide topic', title: x.title, ids: [x.id], head: x.title + '\n' + headings, body, call: call(T.guide, { topic: x.id }), order: 0 });
  }
  for (const p of docPages(s)) {
    const contents = p.sections.map((x) => x.title + (p.id === 'changelog' ? ' (' + (split(x.markdown).body.trim().split('\n')[0] ?? '') + ')' : '')).join('; ');
    list.push({ kind: 'guide page', title: pageName(p.id) + ': ' + p.title, ids: [p.id], head: pageName(p.id) + ' ' + p.title, body: [p.lead, p.intro].filter(Boolean).join('\n'), note: 'Sections: ' + contents, call: call(T.guide, { page: p.id }), order: 1 });
    p.sections.forEach((x, i) => {
      const { headings, body } = split(x.markdown);
      list.push({ kind: pageName(p.id).toLowerCase() + ' page section', title: pageName(p.id) + ': ' + x.title, ids: [x.id], head: pageName(p.id) + ' ' + x.title + '\n' + headings, body, call: call(T.guide, { page: p.id, topic: x.id }), order: 1.5, ...(p.id === 'changelog' ? { logAt: i } : {}) });
    });
  }
  for (const r of productOperations(s)) {
    const name = r.operationId || r.method + ' ' + r.path;
    list.push({ kind: 'contract operation', title: r.method + ' ' + r.path + (r.operationId ? ' (' + r.operationId + ')' : ''), ids: [r.operationId, r.method + ' ' + r.path].filter(Boolean), head: r.operationId + ' ' + r.method + ' ' + r.path, body: r.summary, call: call(T.contract, { operation: name }), order: 2 });
  }
  for (const name of schemaNames(s)) {
    list.push({ kind: 'contract schema', title: 'Schema ' + name, ids: [name], head: name, body: '', note: 'The schema definition ' + name + ', with each reference filled in.', call: call(T.contract, { schema: name }), order: 2 });
  }
  // Only a verified kit is ever named.
  for (const k of verifiedKits(s)) {
    const summary = k.prompt.split(/\n\s*\n/)[0] ?? '';
    list.push({ kind: 'kit', title: k.title + ' (' + k.id + ', ' + k.step + ')', ids: [k.id], head: k.id + ' ' + k.title + ' ' + k.step, body: summary || k.title, call: call(T.kit, { kit: k.id }), order: 3 });
  }
  for (const e of s.examples) {
    list.push({ kind: 'runnable example', title: e.name, ids: [e.name], head: e.name, body: e.text, call: call(T.guide, { example: e.name }), order: 4 });
  }
  // The kits' checkpoint files, one match per path, naming the folders that carry it.
  const byPath = new Map<string, string[]>();
  for (const k of verifiedKits(s)) for (const f of k.starter_files ?? []) byPath.set(f, [...(byPath.get(f) ?? []), k.id]);
  for (const [path, kits] of byPath) {
    list.push({ kind: 'checkpoint file', title: path, ids: [path, path.split('/').pop() as string], head: path, body: '', note: 'In the finished checkpoint folder of ' + (kits.length === 1 ? 'kit ' : 'kits ') + kits.join(', ') + '.', call: call(T.starter, { kit: kits[0], path }), order: 5 });
  }
  docs = list.map((d) => ({ ...d, headTok: tokens(d.head), bodyTok: tokens(d.body), titleTok: tokens(d.title.replace(/^[^:]*: /, '')), table: tableLines(d.body) }));
  cache.set(s, docs);
  return docs;
}

function excerpt(d: Doc, terms: string[]): string {
  const lines = d.body.split('\n').map(plain).filter((l) => l.length > 2 && !/^[-| ]+$/.test(l) && !/^```/.test(l));
  let best = '', bestN = 0;
  for (const l of lines) {
    const t = tokens(l);
    const n = terms.filter((term) => t.some((tok) => hits(term, tok))).length;
    if (n > bestN) { best = l; bestN = n; }
  }
  // With no body match: the note, or the first line (a short first line, such as a changelog entry's
  // date, is joined to the next one).
  const first = lines[0] && lines[0].length < 40 && lines[1] ? lines[0] + ': ' + lines[1] : lines[0];
  let line = best || d.note || first || plain(d.head.split('\n')[1] ?? '') || d.title;
  if (line.length > 180) {
    const lower = line.toLowerCase();
    const at = Math.max(0, Math.min(...terms.map((t) => lower.indexOf(t)).filter((i) => i >= 0), line.length));
    const start = at > 70 ? at - 50 : 0;
    line = (start ? '…' : '') + line.slice(start, start + 170).trim() + '…';
  }
  return line;
}

export function searchDocs(s: Snapshot, query: string, limit = 8): SearchMatch[] {
  const q = query.trim().toLowerCase();
  const terms = [...new Set(tokens(query).filter((t) => !STOP.has(t)))];
  if (!terms.length && !q) return [];
  const phrase = terms.join(' ');
  const idents = [...new Set(query.match(IDENT) ?? [])];
  const scored = [];
  for (const d of index(s)) {
    let score = 0, matched = 0;
    for (const term of terms) {
      const inHead = d.headTok.some((tok) => hits(term, tok));
      const inBody = Math.min(3, d.bodyTok.filter((tok) => hits(term, tok)).length);
      if (inHead || inBody) matched++;
      score += (inHead ? 4 : 0) + inBody;
    }
    if (terms.length > 1) {
      if (d.headTok.join(' ').includes(phrase)) score += 6;
      else if (d.bodyTok.join(' ').includes(phrase)) score += 2;
    }
    if (idents.length && d.table && d.order <= 1.5) score += 10 * idents.filter((id) => namesIdent(d.table, id)).length;
    if (d.ids.some((id) => { const i = id.toLowerCase(); return i === q || i === q.replace(/\s+/g, '-'); })) { score += 20; matched = Math.max(matched, terms.length, 1); }
    if (score > 0 && d.call.includes('{"page":"changelog"')) {
      const asked = terms.filter((t) => CHANGELOG_WORDS.some((w) => t.startsWith(w))).length;
      score += asked * (d.kind === 'guide page' ? 9 : 6); // the whole changelog first, then its entries
    }
    if (score > 0) scored.push({ d, score, matched });
  }
  // The newest changelog entry on a subject ranks just above the older entries it supersedes. Oldest first,
  // so a chain of updates on one subject keeps its order newest first.
  const log = scored.filter((x) => x.d.logAt !== undefined).sort((a, b) => (b.d.logAt as number) - (a.d.logAt as number));
  for (const old of log) {
    for (const newer of log) {
      if ((newer.d.logAt as number) >= (old.d.logAt as number) || !supersedes(newer.d.titleTok, old.d.titleTok)) continue;
      newer.matched = Math.max(newer.matched, old.matched);
      newer.score = Math.max(newer.score, old.score + 1);
    }
  }
  scored.sort((a, b) => b.matched - a.matched || b.score - a.score || a.d.order - b.d.order);
  return scored.slice(0, limit).map(({ d }) => ({ kind: d.kind, title: d.title, excerpt: excerpt(d, terms), call: d.call }));
}

export function searchText(s: Snapshot, query: string, date: string): string {
  const found = searchDocs(s, query);
  if (!found.length) {
    return 'Nothing in the ' + PRODUCT.name + ' docs (snapshot of ' + date + ') matches "' + query.trim() + '". '
      + 'Guide topics, read with ' + T.guide + ' {"topic":"<id>"}: ' + guideTopics(s).map((t) => t.id + ' (' + t.title + ')').join('; ') + '. '
      + 'Or browse: ' + T.contract + ' with no arguments lists every operation, ' + T.kit + ' with no kit lists the kits'
      + (docPages(s).length ? ', and ' + T.guide + ' with page reads ' + docPages(s).map((p) => p.id).join(', ') : '') + '.';
  }
  return 'Matches for "' + query.trim() + '" in the ' + PRODUCT.name + ' docs (snapshot of ' + date + '), best first. Read each with the call shown.\n\n'
    + found.map((m, i) => (i + 1) + '. ' + m.title + ' [' + m.kind + ']\n   ' + m.excerpt + '\n   Read it: ' + m.call).join('\n\n');
}
