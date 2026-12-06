// The drift check's engine, shared by the Learn package (scripts/drift-check.mjs) and the
// Conversations package (packages/conversations-mcp/scripts/drift-check.mjs).
//
// It compares a bundled docs snapshot with what the developer site serves now: the guide section by
// section, every contract file, every example, the kits index, each kit's page (its prompt word for
// word, and every line of the snapshot's "what you should see" text), and the starter repository's
// main commit. Any difference means the package would tell a coding assistant something the site no
// longer says, or leave out something the site now offers, so the check fails.
//
// Offline (the site cannot be reached at all), it skips with a clear message and exits 0, so tests
// and packing still work without a network. MCP_DRIFT_CHECK=skip skips on purpose, also loudly.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const sha = (text) => createHash('sha256').update(text).digest('hex');
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (text) => text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return ENTITIES[e.toLowerCase()] ?? m;
});

// Words only: typographic quotes made plain, whitespace collapsed, no space before punctuation or
// inside brackets (a page's tags leave "npm start ," where the Markdown has "`npm start`,").
const tidy = (t) => t.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ')
  .replace(/\s+([,.;:!?)\]])/g, '$1').replace(/([(\[])\s+/g, '$1').trim();
export const pageWords = (html) => tidy(decode(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')));
const words = (t) => tidy(t.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`]/g, '').replace(/^\s*(?:[-+]|\d+\.)\s+/gm, ''));
export const pagePrompts = (html) => [...html.matchAll(/<pre[^>]*><code[^>]*>([\s\S]*?)<\/code><\/pre>/g)].map((m) => decode(m[1].replace(/<[^>]+>/g, '')).replace(/\r\n/g, '\n'));

// The lines of a kit's "what you should see" text that a reader is told, each of which the kit page
// must carry: headings are skipped (the page titles its own sections), a table is checked cell by cell.
export function checkClaims(check) {
  const out = [];
  for (let line of check.replace(/\r\n/g, '\n').split('\n')) {
    line = line.replace(/^>\s?/, '');
    if (/^\s*#/.test(line) || /^\s*\|?\s*:?-{3,}/.test(line)) continue;
    if (/^\s*\|/.test(line)) { for (const cell of line.split('|')) { const w = words(cell); if (w) out.push(w); } continue; }
    const w = words(line);
    if (w) out.push(w);
  }
  return out;
}

// A check text as its lines, for an exact comparison that ignores the title line, heading depth and blank lines.
const checkLines = (t) => t.replace(/\r\n/g, '\n').replace(/^# [^\n]*\n/, '').split('\n').map((l) => l.replace(/^#{2,6} /, '## ').trimEnd()).filter((l) => l.trim()).join('\n');

function firstDifference(a, b) {
  const la = String(a ?? '').split('\n'), lb = String(b ?? '').split('\n');
  for (let i = 0; i < Math.max(la.length, lb.length); i++) {
    if (la[i] !== lb[i]) {
      // Show the first line with words on each side, so an added paragraph is not shown as a blank line.
      const shown = (lines) => (lines.slice(i).find((l) => l.trim()) ?? '(nothing more)').slice(0, 300);
      return { line: i + 1, snapshot: shown(la), live: shown(lb) };
    }
  }
  return null;
}

function isNetworkError(error) {
  const code = error?.cause?.code ?? error?.code ?? '';
  return error?.name === 'TimeoutError' || error?.name === 'AbortError'
    || (error?.name === 'TypeError' && /fetch failed/i.test(error.message))
    || /^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ENETUNREACH|EHOSTUNREACH|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET)$/.test(code);
}
class Offline extends Error {}

/**
 * @param {object} o
 * @param {string} o.label             "learn-mcp" or "conversations-mcp"
 * @param {string} o.snapshotPath      the bundled snapshot file
 * @param {object} o.site              a siteReader: { DOCS, get, readGuide, readContract, readExamples }
 * @param {Array}  o.manifest          the kits manifest's kits
 * @param {string} o.kitsIndex         the kits index page, e.g. /build/
 * @param {boolean} [o.kitsIndexOptional] a 404 for the kits index means no kit is published (not a difference)
 * @param {RegExp} o.kitLink           matches each linked kit page on the index (group 1: its path)
 * @param {string} o.starterPublic     the starter repository's public address
 * @param {Array}  [o.pages]           other guide pages: [{ id, read() }], compared like the guide
 * @param {object} [o.pageCheck]       { markdownCopy(page), fromMarkdown(md, snapshotKit) }: each kit page's
 *                                     Markdown copy and its "what you should see" section (null if none)
 * @param {string} [o.jsonOut]         write the full result here
 */
export async function driftCheck(o) {
  const say = (line) => console.log(o.label + ' drift check: ' + line);
  if (/^(skip|off|0|false)$/i.test(process.env.MCP_DRIFT_CHECK ?? '')) {
    say('SKIPPED on purpose (MCP_DRIFT_CHECK=' + process.env.MCP_DRIFT_CHECK + '). Nothing was compared; do not publish on this alone.');
    return 0;
  }
  const snapshot = JSON.parse(readFileSync(o.snapshotPath, 'utf8'));
  const differences = [];
  const differ = (area, key, detail) => differences.push({ area, key, ...detail });
  const get = async (path) => {
    try { return await o.site.get(path); } catch (error) { if (isNetworkError(error)) throw new Offline(error.cause?.code ?? error.name); throw error; }
  };

  try {
    // Reachability first: no network at all means skip, not fail.
    let index;
    try { index = await get(o.kitsIndex); } catch (error) {
      if (error instanceof Offline) throw error;
      // A family whose kits index appears only once a kit is published (the Safety and Memory kits): no
      // index means no published kit, which the kit comparison below then checks against the snapshot.
      if (!(o.kitsIndexOptional && / answered 404$/.test(error.message))) differ('kits index', o.kitsIndex, { problem: error.message });
      index = '';
    }

    // ---------- The guide ----------
    const wrap = async (fn) => { try { return await fn(); } catch (error) { if (isNetworkError(error) || error instanceof Offline) throw new Offline(error.cause?.code ?? error.name); throw error; } };
    const guide = await wrap(() => o.site.readGuide());
    for (const key of ['title', 'lead', 'intro']) if (snapshot.guide[key] !== guide[key]) differ('guide', key, firstDifference(snapshot.guide[key], guide[key]));
    const liveIds = guide.sections.map((s) => s.id), snapIds = snapshot.guide.sections.map((s) => s.id);
    for (const id of liveIds) if (!snapIds.includes(id)) differ('guide', id, { problem: 'section on the site, missing from the snapshot', live: guide.sections.find((s) => s.id === id).title });
    for (const id of snapIds) if (!liveIds.includes(id)) differ('guide', id, { problem: 'section in the snapshot, no longer on the site' });
    if (liveIds.filter((id) => snapIds.includes(id)).join() !== snapIds.filter((id) => liveIds.includes(id)).join()) differ('guide', 'order', { problem: 'sections in a different order', snapshot: snapIds.join(', '), live: liveIds.join(', ') });
    for (const s of guide.sections) {
      const t = snapshot.guide.sections.find((x) => x.id === s.id);
      if (t && (t.title !== s.title || t.markdown !== s.markdown)) differ('guide', s.id, firstDifference(t.title + '\n' + t.markdown, s.title + '\n' + s.markdown));
    }

    // ---------- Other guide pages (the performance page) ----------
    for (const p of o.pages ?? []) {
      const live = await wrap(() => p.read());
      const t = (snapshot.pages ?? []).find((x) => x.id === p.id);
      if (!t) { differ('pages', p.id, { problem: 'the site serves ' + live.url + '; the snapshot does not carry it' }); continue; }
      for (const key of ['url', 'title', 'lead', 'intro']) if (t[key] !== live[key]) differ('pages', p.id + ' ' + key, firstDifference(t[key], live[key]));
      const ids = (g) => g.sections.map((x) => x.id).join(', ');
      if (ids(t) !== ids(live)) differ('pages', p.id, { problem: 'sections differ', snapshot: ids(t), live: ids(live) });
      for (const x of live.sections) {
        const y = t.sections.find((z) => z.id === x.id);
        if (y && (y.title !== x.title || y.markdown !== x.markdown)) differ('pages', p.id + '#' + x.id, firstDifference(y.title + '\n' + y.markdown, x.title + '\n' + x.markdown));
      }
    }
    for (const t of snapshot.pages ?? []) if (!(o.pages ?? []).some((p) => p.id === t.id)) differ('pages', t.id, { problem: 'in the snapshot, not a page this check knows (re-snapshot)' });

    // ---------- The contract and the examples ----------
    const contract = await wrap(() => o.site.readContract());
    for (const c of contract) {
      const t = (snapshot.contract ?? []).find((x) => x.name === c.name);
      if (!t) differ('contract', c.name, { problem: 'served, missing from the snapshot' });
      else if (t.sha256 !== c.sha256) differ('contract', c.name, { problem: 'changed', snapshot: t.sha256.slice(0, 12), live: c.sha256.slice(0, 12) });
    }
    const examples = await wrap(() => o.site.readExamples());
    for (const e of examples) {
      const t = (snapshot.examples ?? []).find((x) => x.name === e.name);
      if (!t) differ('examples', e.name, { problem: 'served, missing from the snapshot' });
      else if (t.text !== e.text) differ('examples', e.name, firstDifference(t.text, e.text));
    }

    // ---------- The kits ----------
    const linked = [...new Set([...index.matchAll(o.kitLink)].map((m) => m[1]))];
    const manifestPages = o.manifest.map((k) => k.page);
    for (const page of linked) if (!manifestPages.includes(page)) differ('kits', page, { problem: 'the site publishes this kit page; the kits manifest does not know it, so the package cannot offer it' });
    for (const k of o.manifest) {
      const s = snapshot.kits.find((x) => x.id === k.id);
      if (!s) { differ('kits', k.id, { problem: 'in the kits manifest, missing from the snapshot (re-snapshot)' }); continue; }
      const published = linked.includes(k.page);
      if (s.state !== 'verified') {
        if (published) differ('kits', k.id, { problem: 'the site publishes this kit (' + k.page + '); the snapshot says coming soon' + (k.hold ? ' because of the manifest hold: "' + k.hold + '"' : '') });
        continue;
      }
      if (index && !published) differ('kits', k.id, { problem: 'the snapshot offers this kit; the kits index no longer links ' + k.page });
      let html;
      try { html = await get(k.page); } catch (error) { if (error instanceof Offline) throw error; differ('kits', k.id, { problem: error.message }); continue; }
      if (!pagePrompts(html).some((block) => block.trim() === s.prompt.trim())) differ('kits', k.id, { problem: 'the page no longer carries the snapshot\'s prompt word for word' });
      const page = pageWords(html);
      for (const claim of checkClaims(s.check ?? '')) if (!page.includes(claim)) differ('kits', k.id, { problem: 'a "what you should see" line in the snapshot is not on the page', snapshot: claim.slice(0, 300) });
      // Both ways, when the page has a Markdown copy: the page's check section, line for line, so a
      // paragraph the page has and the snapshot lacks is caught too.
      if (o.pageCheck) {
        let md;
        try { md = await get(o.pageCheck.markdownCopy(k.page)); } catch (error) { if (error instanceof Offline) throw error; differ('kits', k.id, { problem: 'its Markdown copy: ' + error.message }); continue; }
        const expected = o.pageCheck.fromMarkdown(md, s);
        if (expected === null) differ('kits', k.id, { problem: 'the page\'s Markdown copy has no "what you should see" section' });
        else if (checkLines(expected) !== checkLines(s.check ?? '')) differ('kits', k.id, { problem: 'the "what you should see" text differs from the page\'s Markdown copy', ...firstDifference(checkLines(s.check ?? ''), checkLines(expected)) });
      }
    }
    for (const s of snapshot.kits) if (!o.manifest.some((k) => k.id === s.id)) differ('kits', s.id, { problem: 'in the snapshot, no longer in the kits manifest (re-snapshot)' });

    // ---------- The starter repository ----------
    if (snapshot.starter?.commit && snapshot.kits.some((k) => k.state === 'verified')) {
      let head = '';
      try {
        head = execFileSync('git', ['ls-remote', o.starterPublic, 'refs/heads/main'], { encoding: 'utf8', windowsHide: true, timeout: 30000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).split(/\s/)[0];
      } catch (error) {
        differ('starter', o.starterPublic, { problem: 'could not read main: ' + String(error.message).split('\n')[0] });
      }
      if (head && head !== snapshot.starter.commit) differ('starter', o.starterPublic, { problem: 'main moved', snapshot: snapshot.starter.commit.slice(0, 7), live: head.slice(0, 7) });
    }
  } catch (error) {
    if (error instanceof Offline) {
      say('SKIPPED: cannot reach ' + o.site.DOCS + ' (' + error.message + '). Nothing was compared. Run it again online before publishing.');
      return 0;
    }
    throw error;
  }

  const result = {
    checked_at: new Date().toISOString(),
    site: o.site.DOCS,
    snapshot: { path: o.snapshotPath, taken_at: snapshot.taken_at, kits: snapshot.kits.map((k) => k.id + ':' + k.state), starter_commit: snapshot.starter?.commit, digest: sha(readFileSync(o.snapshotPath, 'utf8')).slice(0, 12) },
    differences,
  };
  if (o.jsonOut) writeFileSync(o.jsonOut, JSON.stringify(result, null, 2) + '\n');
  if (!differences.length) {
    say('IN SYNC with ' + o.site.DOCS + ' (snapshot of ' + snapshot.taken_at + '; ' + result.snapshot.kits.join(', ') + ').');
    return 0;
  }
  say(differences.length + ' DIFFERENCE' + (differences.length === 1 ? '' : 'S') + ' from ' + o.site.DOCS + ' (snapshot of ' + snapshot.taken_at + '):');
  for (const d of differences) {
    console.log('- [' + d.area + '] ' + d.key + ': ' + (d.problem ?? 'text differs' + (d.line ? ' at line ' + d.line : '')));
    if (d.snapshot !== undefined) console.log('    snapshot: ' + d.snapshot);
    if (d.live !== undefined) console.log('    live:     ' + d.live);
  }
  console.log('Re-take the snapshot (npm run snapshot -- --docs ' + o.site.DOCS + ' --kits <kits folder>) and release a new version, or set MCP_DRIFT_CHECK=skip to publish knowingly.');
  return 1;
}
