#!/usr/bin/env node
// Builds the dated docs snapshot the server bundles: snapshot/conversations-docs.json.
//
// It fetches the developer site's Conversations API integration guide, the Conversations contract
// (OpenAPI and JSON Schema, with the shared lifecycle contract it uses) and the runnable examples,
// and reads the Build with Conversations kits' verified files and the starter repository's committed
// files. Nothing is invented: every word the server serves comes from one of these sources.
//
//   node scripts/snapshot.mjs --kits <kits folder> [--starter <conversations-room-starter>] [--docs <site>]
//
// --docs is the developer site to read (default: production, which serves the Conversations docs).
// Links are rewritten to the public developer site. Needs no key. Fetches public pages only.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteReader, pagePrompts, STARTER_PUBLIC, pageReaders } from './site.mjs';
import { checkClaims, pageWords } from '../../../scripts/drift-core.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, a, i, all) => {
  if (a.startsWith('--')) pairs.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
  return pairs;
}, []));

const PUBLIC_ARG = (args.public ?? 'https://developers.foreverlearning.ai').replace(/\/+$/, '');
const site = siteReader({
  docs: args.docs ?? 'https://developers.foreverlearning.ai',
  pub: PUBLIC_ARG,
  guideUrl: args['guide-url'] ?? '/docs/conversation-practice/',
  ua: 'conversations-mcp-snapshot/0.1 (+' + PUBLIC_ARG + ')',
});
const { DOCS, PUBLIC, get } = site;
const KITS = args.kits ?? process.env.CONVERSATIONS_KITS_DIR;
const STARTER = args.starter ?? process.env.CONVERSATIONS_STARTER_DIR ?? join(ROOT, '..', '..', '..', 'conversations-room-starter');
const OUT = args.out ?? join(ROOT, 'snapshot', 'conversations-docs.json');

if (!KITS) {
  console.error('Give the kits folder: --kits <folder> (or CONVERSATIONS_KITS_DIR).');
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
  const m = /^Open (.+?) in your coding assistant/.exec(where);
  return m ? m[1] : where;
}
// The public prompt and check, without the lane's own notes and draft banners.
function publicPart(markdown) {
  return markdown.replace(/\r\n/g, '\n').split(/\n---\n\n## Notes for the lane/)[0].replace(/^> \*\*DRAFT[^\n]*\n+/m, '').trim() + '\n';
}

async function readKits() {
  const manifest = JSON.parse(await readFile(join(ROOT, 'scripts', 'kits.manifest.json'), 'utf8')).kits;
  const status = existsSync(join(KITS, 'STATUS.md')) ? await readFile(join(KITS, 'STATUS.md'), 'utf8') : '';
  const kits = [];
  for (const k of manifest) {
    const folder = join(KITS, k.id);
    const row = status.split('\n').find((line) => line.includes('`' + k.id + '`') && line.trim().startsWith('|'));
    const verified = Boolean(row && /\*\*VERIFIED\*\*/.test(row));
    let prompt = '', where = '', check = '', onPage = false, offPage = [];
    if (verified) {
      const plain = publicPart(await readFile(join(folder, 'PROMPT_PLAIN.md'), 'utf8'));
      prompt = promptBlock(plain);
      where = whereToRun(plain);
      check = publicPart(await readFile(join(folder, 'CHECK.md'), 'utf8'));
      try {
        const html = await get(k.page);
        onPage = pagePrompts(html).some((block) => block.trim() === prompt.trim());
        const seen = pageWords(html);
        offPage = checkClaims(check).filter((claim) => !seen.includes(claim));
      } catch (error) {
        warnings.push(k.id + ': could not read its page ' + k.page + ' (' + error.message + ')');
      }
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
      title: k.title,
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

// ---------- The starter repository: committed files of verified kits only ----------
function git(...a) {
  return execFileSync('git', ['-C', STARTER, ...a], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
}
function readStarter(folders) {
  if (!existsSync(join(STARTER, '.git'))) throw new Error('Starter repository not found at ' + STARTER);
  const commit = git('rev-parse', 'HEAD').trim();
  const files = {};
  if (folders.length) {
    for (const path of git('ls-files', '-z', ...folders).split('\0').filter(Boolean)) {
      if (/(^|\/)package-lock\.json$/.test(path)) continue;
      files[path] = git('show', 'HEAD:' + path).replace(/\r\n/g, '\n');
    }
    for (const top of ['README.md', 'LICENSE']) files[top] = git('show', 'HEAD:' + top).replace(/\r\n/g, '\n');
  }
  return { repository: STARTER_PUBLIC, commit, files };
}

// ---------- Run ----------
const started = new Date();
const guide = await site.readGuide();
const contract = await site.readContract();
const examples = await site.readExamples();
// Other pages (pricing, security), each read with its own anchors.
const pages = [];
for (const p of pageReaders({ docs: DOCS, pub: PUBLIC, ua: 'conversations-mcp-snapshot/0.1 (+' + PUBLIC + ')' })) pages.push(await p.read());
if (/unpublished candidate|Public access is closed/i.test(examples.find((e) => e.name === 'README.md')?.text ?? '')) {
  warnings.push('examples/README.md still calls itself an unpublished candidate with public access closed (developer lane request D1)');
}

const kits = await readKits();
const starter = readStarter(kits.filter((k) => k.state === 'verified').map((k) => k.starter_folder));
for (const k of kits) k.starter_files = Object.keys(starter.files).filter((p) => p.startsWith(k.starter_folder + '/')).map((p) => p.slice(k.starter_folder.length + 1));

const snapshot = {
  schema: 'conversations-mcp.snapshot.v1',
  taken_at: started.toISOString(),
  sources: { docs_read_from: DOCS, links_point_to: PUBLIC, kits: 'Build with Conversations kits (verified prompts and checks only)', starter_commit: starter.commit },
  guide,
  contract,
  examples,
  kits,
  starter,
  warnings,
  pages,
};
// Guard: links point to the public site; the host the docs were read from must not appear in the served text.
if (DOCS !== PUBLIC && JSON.stringify({ ...snapshot, sources: null }).includes(DOCS)) {
  console.error('REFUSED: the docs host read from still appears in the served text. Nothing written.');
  process.exit(1);
}
const json = JSON.stringify(snapshot, null, 1) + '\n';

// Guard: no key, ever. A server key looks like fl_live_, fl_stag_ or fl_test_ followed by hex.
if (/fl_(live|stag|test)_[0-9a-f]{16,}/.test(json)) {
  console.error('REFUSED: the snapshot contains something shaped like a server key. Nothing written.');
  process.exit(1);
}

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, json);
console.log(JSON.stringify({
  out: OUT,
  taken_at: snapshot.taken_at,
  guide_sections: guide.sections.map((s) => s.id),
  contract: contract.map((c) => c.name + ' ' + c.sha256.slice(0, 12)),
  examples: examples.length,
  pages: pages.map((p) => p.id + ' ' + p.sections.map((x) => x.id).join(',')),
  kits: kits.map((k) => k.id + ':' + k.state),
  starter_files: Object.keys(starter.files).length,
  starter_commit: starter.commit.slice(0, 7),
  warnings,
}, null, 1));
