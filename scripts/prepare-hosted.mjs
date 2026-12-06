// Build every product into a new, portable directory; never deploy or overwrite an artifact.
//   node scripts/prepare-hosted.mjs <new output directory> [--dry]
// A dry snapshot (read from a local build of the developer site) is never published. Without --dry, a dry
// Learn or Conversations snapshot stops the build, and a dry Safety or Memory snapshot is left out of the
// artifact (its path then answers 404), so the Learn and Conversations releases are never blocked. With
// --dry, every snapshot is carried and hosted-build.json says "dry": true: for local development only.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const dry = argv.includes('--dry');
const output = resolve(argv.find((a) => !a.startsWith('--')) ?? join(root, 'artifacts', 'hosted-docs'));
if (existsSync(output)) throw new Error('Use a new artifact path: ' + output);
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const writeJson = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
const SNAPSHOTS = [
  ['learn', 'snapshot/learn-docs.json'],
  ['conversations', 'packages/conversations-mcp/snapshot/conversations-docs.json'],
  ['safety', 'packages/safety-mcp/snapshot/safety-docs.json'],
  ['memory', 'packages/memory-mcp/snapshot/memory-docs.json'],
];
// Refuse a dry snapshot before building anything, unless this is a dry artifact on purpose.
const OPTIONAL = new Set(['safety', 'memory']);
const drySnapshots = SNAPSHOTS.filter(([, path]) => JSON.parse(readFileSync(join(root, path), 'utf8')).dry === true).map(([product]) => product);
const required = drySnapshots.filter((product) => !OPTIONAL.has(product));
if (required.length && !dry) {
  throw new Error('REFUSED: dry snapshot' + (required.length > 1 ? 's' : '') + ' for ' + required.join(', ') + ' (read from a local build of the developer site). '
    + 'Take a real snapshot from the developer site, or build a dry artifact on purpose with --dry (never published).');
}
const leftOut = dry ? [] : drySnapshots.filter((product) => OPTIONAL.has(product));
for (const product of leftOut) console.error('REFUSED for publishing: the ' + product + ' snapshot is dry; it is left out of this artifact, so /mcp/' + product + ' answers 404. Take a real snapshot to carry it.');
const carried = SNAPSHOTS.filter(([product]) => !leftOut.includes(product));
const paths = ['dist', 'snapshot', 'hosted', 'LICENSE',
  'packages/conversations-mcp/dist', 'packages/conversations-mcp/snapshot',
  'packages/safety-mcp/dist', 'packages/safety-mcp/snapshot',
  'packages/memory-mcp/dist', 'packages/memory-mcp/snapshot'];
for (const project of ['tsconfig.json', 'packages/conversations-mcp/tsconfig.json', 'packages/safety-mcp/tsconfig.json', 'packages/memory-mcp/tsconfig.json']) {
  execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', project], { cwd: root, stdio: 'inherit', windowsHide: true });
}
mkdirSync(output, { recursive: true });
for (const path of paths) {
  if (leftOut.some((product) => path === 'packages/' + product + '-mcp/snapshot')) continue;
  cpSync(join(root, path), join(output, path), { recursive: true });
}
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
const artifactPackage = {
  name: '@foreverlearning/hosted-docs', version: pkg.version, private: true,
  type: 'module', engines: pkg.engines, dependencies: pkg.dependencies,
};
lock.name = artifactPackage.name;
lock.packages[''] = { ...artifactPackage };
delete lock.packages[''].private;
delete lock.packages[''].type;
writeJson(join(output, 'package.json'), artifactPackage);
writeJson(join(output, 'package-lock.json'), lock);
const snapshots = {};
for (const [product, path] of carried) {
  const bytes = readFileSync(join(output, path));
  const snapshot = JSON.parse(bytes);
  snapshots[product] = { sha256: sha(bytes), takenAt: snapshot.taken_at, warnings: snapshot.warnings,
    verifiedKits: snapshot.kits.filter((k) => k.state === 'verified').map((k) => k.id), ...(snapshot.dry ? { dry: true } : {}) };
}
const files = {};
function inventory(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) inventory(path);
    else files[relative(output, path).replaceAll('\\', '/')] = sha(readFileSync(path));
  }
}
inventory(output);
const contentSha256 = sha(JSON.stringify(files));
const manifest = { schema: 'foreverlearning.hosted-mcp.v1', sourceCommit: git('rev-parse', 'HEAD'),
  sourceDirty: Boolean(git('status', '--porcelain', '--untracked-files=normal')), contentSha256,
  builtAt: new Date().toISOString(), ...(dry ? { dry: true } : {}), snapshots, files };
writeJson(join(output, 'hosted-build.json'), manifest);
console.log(JSON.stringify({ output, sourceCommit: manifest.sourceCommit, sourceDirty: manifest.sourceDirty, dry, leftOut, contentSha256, snapshots }, null, 2));
