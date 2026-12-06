#!/usr/bin/env node
// Is the bundled docs snapshot still what the developer site says? Compares snapshot/<product>-docs.json
// with the site (guide, other pages, contract, the kits index and each published kit page, the starter
// repository's main) and exits 1 on any difference. Skips, with a message and exit 0, when the site
// cannot be reached or MCP_DRIFT_CHECK=skip. The engine is shared: ../../../scripts/drift-core.mjs.
//
//   node scripts/drift-check.mjs [--docs <site>] [--snapshot <file>] [--json <result file>]
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRODUCT } from './product.mjs';
import { productSite, markdownCopy, checkFromMarkdown, STARTER_PUBLIC, KITS_INDEX, KIT_LINK } from './site.mjs';
import { driftCheck } from '../../../scripts/drift-core.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, a, i, all) => {
  if (a.startsWith('--')) pairs.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : 'true']);
  return pairs;
}, []));

const snapshotPath = args.snapshot ?? join(ROOT, 'snapshot', PRODUCT.snapshotFile);
const sources = JSON.parse(readFileSync(snapshotPath, 'utf8')).sources ?? {};
const PUBLIC = sources.links_point_to ?? 'https://developers.foreverlearning.ai';
const site = productSite({ docs: args.docs ?? PUBLIC, pub: PUBLIC, ua: PRODUCT.id + '-mcp-drift-check/0.1 (+' + PUBLIC + ')' });

process.exitCode = await driftCheck({
  label: PRODUCT.id + '-mcp',
  snapshotPath,
  site,
  manifest: JSON.parse(readFileSync(join(ROOT, 'scripts', 'kits.manifest.json'), 'utf8')).kits,
  kitsIndex: KITS_INDEX,
  // The kits index exists only once a kit is published.
  kitsIndexOptional: true,
  kitLink: KIT_LINK,
  starterPublic: STARTER_PUBLIC,
  pages: site.pageReaders(),
  pageCheck: { markdownCopy, fromMarkdown: (md) => checkFromMarkdown(md) },
  jsonOut: args.json,
});
