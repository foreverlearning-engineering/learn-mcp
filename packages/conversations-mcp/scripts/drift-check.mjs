#!/usr/bin/env node
// Is the bundled Conversations docs snapshot still what the developer site says? Compares
// snapshot/conversations-docs.json with the live site (guide, contract, examples, the Build with
// Conversations index and each kit page, the starter repository's main) and exits 1 on any
// difference. Skips, with a message and exit 0, when the site cannot be reached or
// MCP_DRIFT_CHECK=skip. The engine is shared with the Learn package: ../../../scripts/drift-core.mjs.
//
//   node scripts/drift-check.mjs [--docs <site>] [--snapshot <file>] [--json <result file>]
//
// Needs no key and no kits folder: it reads public pages only.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteReader, kitCheckFromMarkdown, markdownCopy, STARTER_PUBLIC, KITS_INDEX, KIT_LINK, pageReaders } from './site.mjs';
import { driftCheck } from '../../../scripts/drift-core.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, a, i, all) => {
  if (a.startsWith('--')) pairs.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
  return pairs;
}, []));

const snapshotPath = args.snapshot ?? join(ROOT, 'snapshot', 'conversations-docs.json');
const sources = JSON.parse(readFileSync(snapshotPath, 'utf8')).sources ?? {};
const PUBLIC = sources.links_point_to ?? 'https://developers.foreverlearning.ai';
const site = siteReader({
  docs: args.docs ?? PUBLIC,
  pub: PUBLIC,
  ua: 'conversations-mcp-drift-check/0.1 (+' + PUBLIC + ')',
});

process.exitCode = await driftCheck({
  label: 'conversations-mcp',
  snapshotPath,
  site,
  manifest: JSON.parse(readFileSync(join(ROOT, 'scripts', 'kits.manifest.json'), 'utf8')).kits,
  kitsIndex: KITS_INDEX,
  kitLink: KIT_LINK,
  starterPublic: STARTER_PUBLIC,
  pages: pageReaders({ docs: args.docs ?? PUBLIC, pub: PUBLIC, ua: 'conversations-mcp-drift-check/0.1 (+' + PUBLIC + ')' }),
  pageCheck: { markdownCopy, fromMarkdown: (md, kit) => kitCheckFromMarkdown(md, kit.title) },
  jsonOut: args.json,
});
