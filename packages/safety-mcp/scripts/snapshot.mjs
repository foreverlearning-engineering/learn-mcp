#!/usr/bin/env node
// Builds the dated docs snapshot the server bundles: snapshot/<product>-docs.json.
//
// It reads this API's integration guide, its other pages (pricing, security, changelog and, for the
// Safety API, the current service description), the contract files the developer site serves, the kit
// pages the site publishes, and the starter repository's committed files for those kits. Nothing is
// invented: every word the server serves comes from one of these sources. Needs no key.
//
//   node scripts/snapshot.mjs [--docs <site>] [--public <site>] [--starter <repo folder>] [--out <file>] [--dry]
//
// --docs is the developer site to read (default: production). Links are rewritten to --public
// (default: production). A site on this machine (localhost or 127.0.0.1), such as a local build of the
// developer site, makes a DRY snapshot: it needs --dry, it is marked "dry": true, and the hosted artifact
// refuses it unless that artifact is built as a dry artifact on purpose.
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRODUCT } from './product.mjs';
import { productSite, STARTER_PUBLIC } from './site.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, a, i, all) => {
  if (a.startsWith('--')) pairs.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
  return pairs;
}, []));

const PUBLIC_ARG = (args.public ?? 'https://developers.foreverlearning.ai').replace(/\/+$/, '');
const DOCS_ARG = (args.docs ?? 'https://developers.foreverlearning.ai').replace(/\/+$/, '');
const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(DOCS_ARG);
const dry = args.dry === 'true';
if (local && !dry) {
  console.error('REFUSED: ' + DOCS_ARG + ' is a site on this machine. A snapshot read from a local build is a dry snapshot: add --dry. Nothing written.');
  process.exit(2);
}
const ua = PRODUCT.id + '-mcp-snapshot/0.1 (+' + PUBLIC_ARG + ')';
const site = productSite({ docs: DOCS_ARG, pub: PUBLIC_ARG, ua });
const STARTER = args.starter ?? join(ROOT, '..', '..', '..', PRODUCT.starterPublic.split('/').pop());
const OUT = args.out ?? join(ROOT, 'snapshot', PRODUCT.snapshotFile);

const warnings = [];

// ---------- The starter repository: committed files of published kits only ----------
function git(...a) {
  return execFileSync('git', ['-C', STARTER, ...a], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
}
function readStarter(folders) {
  if (!existsSync(join(STARTER, '.git'))) throw new Error('Starter repository not found at ' + STARTER + ' (give --starter)');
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
const ids = guide.sections.map((s) => s.id);
if (ids.join() !== PRODUCT.anchors.join()) {
  warnings.push('guide topics differ from the anchors the developer site pins: snapshot ' + ids.join(',') + '; pinned ' + PRODUCT.anchors.join(','));
}
const contract = await site.readContract(warnings);
const examples = await site.readExamples();
const pages = [];
for (const p of site.pageReaders()) pages.push(await p.read());
const manifest = JSON.parse(await readFile(join(ROOT, 'scripts', 'kits.manifest.json'), 'utf8')).kits;
const kits = await site.readKits(manifest, warnings);
const starter = readStarter(kits.filter((k) => k.state === 'verified').map((k) => k.starter_folder));
for (const k of kits) k.starter_files = Object.keys(starter.files).filter((p) => p.startsWith(k.starter_folder + '/')).map((p) => p.slice(k.starter_folder.length + 1));

const snapshot = {
  schema: PRODUCT.schema,
  taken_at: started.toISOString(),
  ...(dry ? { dry: true } : {}),
  sources: {
    docs_read_from: DOCS_ARG,
    links_point_to: PUBLIC_ARG,
    ...(dry ? { dry: 'Read from a local build of the developer site, for development only. Never publish an artifact built from it.' } : {}),
    ...(args['source-note'] ? { note: args['source-note'] } : {}),
    kits: 'The kit pages the developer site publishes (verified kits only)',
    starter_commit: starter.commit,
  },
  guide,
  contract,
  contract_home: PUBLIC_ARG + PRODUCT.contractHome,
  examples,
  kits,
  starter,
  warnings,
  pages,
};
// Guard: links point to the public site; the host the docs were read from must not appear in the served text.
if (DOCS_ARG !== PUBLIC_ARG && JSON.stringify({ ...snapshot, sources: null }).includes(DOCS_ARG)) {
  console.error('REFUSED: the docs host read from still appears in the served text. Nothing written.');
  process.exit(1);
}
const json = JSON.stringify(snapshot, null, 1) + '\n';
// Guard: no key, ever. A server key looks like fl_live_, fl_stag_ or fl_test_ followed by hex.
if (/fl_(live|stag|test)_[0-9a-f]{16,}/.test(json)) {
  console.error('REFUSED: the snapshot contains something shaped like a server key. Nothing written.');
  process.exit(1);
}
// Guard: this server never announces anything unpublished (DEV-735). Each source that says "coming soon" is named.
for (const [where, value] of [['guide', guide], ['pages', pages], ['published kits', kits.filter((k) => k.state === 'verified')], ...contract.map((c) => ['contract ' + c.name, c.text])]) {
  if (/coming soon/i.test(typeof value === 'string' ? value : JSON.stringify(value))) warnings.push(where + ' says "coming soon"; this server must not (DEV-735)');
}
await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify(snapshot, null, 1) + '\n');
console.log(JSON.stringify({
  out: OUT,
  dry,
  taken_at: snapshot.taken_at,
  guide_sections: ids,
  contract: contract.map((c) => c.name + ' ' + c.sha256.slice(0, 12)),
  examples: examples.length,
  pages: pages.map((p) => p.id + ' ' + p.url + ' ' + p.sections.map((x) => x.id).join(',')),
  kits: kits.map((k) => k.id + ':' + k.state),
  starter_files: Object.keys(starter.files).length,
  starter_commit: starter.commit.slice(0, 7),
  warnings,
}, null, 1));
