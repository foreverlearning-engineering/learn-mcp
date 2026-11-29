#!/usr/bin/env node
// Builds the dated docs snapshot the server bundles: snapshot/learn-docs.json.
//
// It fetches the developer site's Learn integration guide, the Learn contract (OpenAPI and
// JSON Schema, with the shared lifecycle contract it references) and the runnable examples,
// and reads the Build with Learn kits' verified files and the starter repository's committed
// files. Nothing is invented: every word the server serves comes from one of these sources.
//
//   node scripts/snapshot.mjs --kits <kits folder> [--starter <learn-tutor-starter>] [--docs <site>]
//
// Sources are swappable:
//   --docs          the developer site to read (default: the staging site until production serves the docs)
//   --guide-format  html (the guide page, default) or markdown (a Markdown page, once the site serves one)
//   --guide-url     the guide's address on that site (default /docs/learn/)
// Links are rewritten to the public developer site (--public, default https://developers.foreverlearning.ai).
// Needs no key. Fetches public pages only.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteReader, pagePrompts, kitCheckFromMarkdown, STARTER_PUBLIC, PAGES } from './site.mjs';
import { checkClaims, pageWords } from './drift-core.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, a, i, all) => {
  if (a.startsWith('--')) pairs.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
  return pairs;
}, []));

const GUIDE_URL = args['guide-url'] ?? '/docs/learn/';
const GUIDE_FORMAT = args['guide-format'] ?? 'html';
const PUBLIC_ARG = (args.public ?? 'https://developers.foreverlearning.ai').replace(/\/+$/, '');
const site = siteReader({
  docs: args.docs ?? process.env.LEARN_DOCS_BASE ?? 'https://foreverlearning-developers-staging.netlify.app',
  pub: PUBLIC_ARG,
  guideUrl: GUIDE_URL,
  guideFormat: GUIDE_FORMAT,
  ua: 'learn-mcp-snapshot/0.1 (+' + PUBLIC_ARG + ')',
});
const { DOCS, PUBLIC, get } = site;
const KITS = args.kits ?? process.env.LEARN_KITS_DIR;
const STARTER = args.starter ?? process.env.LEARN_STARTER_DIR ?? join(ROOT, '..', 'learn-tutor-starter');
const OUT = args.out ?? join(ROOT, 'snapshot', 'learn-docs.json');

if (!KITS) {
  console.error('Give the kits folder: --kits <folder> (or LEARN_KITS_DIR).');
  process.exit(2);
}

const warnings = [];

// ---------- The kits ----------
function promptBlock(markdown) {
  const m = /```text\r?\n([\s\S]*?)```/.exec(markdown);
  if (!m) throw new Error('No ```text block');
  return m[1].replace(/\r\n/g, '\n');
}
function whereToRun(markdown) {
  return (/\*\*Where to run it\.\*\*\s*([^\n]+)/.exec(markdown)?.[1] ?? '').trim();
}
function startFrom(where) {
  // "Open a new, empty folder in your coding assistant, ..." -> "a new, empty folder"
  const m = /^Open (.+?) in your coding assistant/.exec(where);
  return m ? m[1] : where;
}

async function readKits() {
  const manifest = JSON.parse(await readFile(join(ROOT, 'scripts', 'kits.manifest.json'), 'utf8')).kits;
  const status = await readFile(join(KITS, 'STATUS.md'), 'utf8');
  const kits = [];
  for (const k of manifest) {
    const folder = join(KITS, k.id);
    const plain = await readFile(join(folder, 'PROMPT_PLAIN.md'), 'utf8');
    const guide = await readFile(join(folder, 'GUIDE.md'), 'utf8');
    const prompt = promptBlock(plain);
    const where = whereToRun(plain);
    const title = (/^# (.+)$/m.exec(guide)?.[1] ?? k.id).trim();
    // The check as the page publishes it (GUIDE.md's "Check it works", which carries the wait and the
    // math-rendering paragraphs too); CHECK.md only when the guide has no such section.
    const fromGuide = kitCheckFromMarkdown(guide, title);
    if (!fromGuide) warnings.push(k.id + ': GUIDE.md has no "## Check it works" section; the check comes from CHECK.md');
    const check = fromGuide ?? (await readFile(join(folder, 'CHECK.md'), 'utf8')).replace(/\r\n/g, '\n');
    const byline = (/^\*\*Build with Learn[^\n]*$/m.exec(guide)?.[0] ?? '').replace(/\*\*/g, '').trim();
    const what = (/\*\*What you'll build\.\*\*\s*([^\n]+)/.exec(guide)?.[1] ?? '').trim();
    const row = status.split('\n').find((line) => line.includes('`' + k.id + '`') && line.trim().startsWith('|'));
    const verified = Boolean(row && /\*\*VERIFIED\*\*/.test(row));
    let onPage = false, offPage = [];
    try {
      const html = await get(k.page);
      onPage = pagePrompts(html).some((block) => block.trim() === prompt.trim());
      const seen = pageWords(html);
      offPage = checkClaims(check).filter((claim) => !seen.includes(claim));
    } catch (error) {
      warnings.push(k.id + ': could not read its page ' + k.page + ' (' + error.message + ')');
    }
    const available = verified && onPage && !k.hold;
    if (k.hold) warnings.push(k.id + ': ' + k.hold + '; listed as coming soon');
    else if (!verified) warnings.push(k.id + ': not marked VERIFIED in the kits record; listed as coming soon');
    else if (!onPage) warnings.push(k.id + ': VERIFIED, but its developer-site page ' + k.page + ' does not carry the same prompt word for word; listed as coming soon');
    // The kits record can run ahead of the site (a wording change not yet published): say so, since the
    // snapshot would then tell assistants something the page does not. The drift check fails on it.
    if (available && offPage.length) warnings.push(k.id + ': ' + offPage.length + ' line(s) of CHECK.md are not on its page ' + k.page + ' (first: "' + offPage[0].slice(0, 120) + '"); the kits record is ahead of the site');
    kits.push({
      id: k.id,
      step: k.step,
      title,
      byline,
      what_you_build: what,
      page: PUBLIC + k.page,
      state: available ? 'verified' : 'coming_soon',
      mcp_prompt: available ? (k.prompt ?? null) : null,
      where_to_run: available ? where : '',
      start_from: available ? startFrom(where) : '',
      prompt: available ? prompt : '',
      check: available ? check : '',
      starter_folder: k.id,
      starter_url: STARTER_PUBLIC + '/tree/main/' + k.id,
    });
  }
  return kits;
}

// ---------- The starter repository: committed files only ----------
function git(...a) {
  return execFileSync('git', ['-C', STARTER, ...a], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
}
function readStarter(folders) {
  if (!existsSync(join(STARTER, '.git'))) throw new Error('Starter repository not found at ' + STARTER);
  const commit = git('rev-parse', 'HEAD').trim();
  const files = {};
  for (const path of git('ls-files', '-z', ...folders).split('\0').filter(Boolean)) {
    if (/(^|\/)package-lock\.json$/.test(path)) continue; // regenerated by npm install
    files[path] = git('show', 'HEAD:' + path).replace(/\r\n/g, '\n');
  }
  for (const top of ['README.md', 'LICENSE']) files[top] = git('show', 'HEAD:' + top).replace(/\r\n/g, '\n');
  return { repository: STARTER_PUBLIC, commit, files };
}

// ---------- Run ----------
const started = new Date();
const guide = await site.readGuide();
const contract = await site.readContract();
const examples = await site.readExamples();
// Other guide pages (the performance page), each read like the guide, with its own anchors.
const pages = [];
for (const p of PAGES) {
  const reader = siteReader({ docs: DOCS, pub: PUBLIC, guideUrl: p.path, guideFormat: 'html', ua: 'learn-mcp-snapshot/0.1 (+' + PUBLIC + ')' });
  pages.push({ id: p.id, ...(await reader.readGuide()) });
}

const kits = await readKits();
const starter = readStarter(kits.filter((k) => k.state === 'verified').map((k) => k.starter_folder));
for (const k of kits) k.starter_files = Object.keys(starter.files).filter((p) => p.startsWith(k.starter_folder + '/')).map((p) => p.slice(k.starter_folder.length + 1));

const snapshot = {
  schema: 'learn-mcp.snapshot.v1',
  taken_at: started.toISOString(),
  sources: { docs_read_from: DOCS, links_point_to: PUBLIC, guide_format: GUIDE_FORMAT, kits: 'Build with Learn kits (verified prompts and checks)', starter_commit: starter.commit },
  guide,
  contract,
  examples,
  kits,
  starter,
  warnings,
  pages,
};
const json = JSON.stringify(snapshot, null, 1) + '\n';

// Guard: no key, ever. A server key looks like fl_live_, fl_stag_ or fl_test_ followed by hex.
const leak = /fl_(live|stag|test)_[0-9a-f]{16,}/.exec(json);
if (leak) {
  console.error('REFUSED: the snapshot contains something shaped like a server key. Nothing written.');
  process.exit(1);
}
if (DOCS !== PUBLIC && JSON.stringify({ ...snapshot, sources: null }).includes(DOCS)) {
  console.error('REFUSED: the docs host read from still appears in the served text. Nothing written.');
  process.exit(1);
}

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify({ ...snapshot, warnings }, null, 1) + '\n');
console.log(JSON.stringify({
  out: OUT,
  taken_at: snapshot.taken_at,
  guide_sections: guide.sections.length,
  contract: contract.map((c) => c.name + ' ' + c.sha256.slice(0, 12)),
  examples: examples.length,
  pages: pages.map((p) => p.id + ' ' + p.sections.map((x) => x.id).join(',')),
  kits: kits.map((k) => k.id + ':' + k.state),
  starter_files: Object.keys(starter.files).length,
  starter_commit: starter.commit.slice(0, 7),
  warnings,
}, null, 1));
