// The Safety and Memory docs servers share every file except their product facts: this keeps the two
// from drifting apart. This file is the same in both packages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const here = new URL('../', import.meta.url);
const other = new URL(here.pathname.includes('/safety-mcp/') ? '../memory-mcp/' : '../safety-mcp/', here);
const OWN = new Set(['src/product.ts', 'scripts/product.mjs', 'scripts/kits.manifest.json']);

test('every shared file is the same in packages/safety-mcp and packages/memory-mcp', () => {
  for (const dir of ['src', 'scripts', 'test']) {
    const mine = readdirSync(new URL(dir + '/', here)).sort();
    const theirs = readdirSync(new URL(dir + '/', other)).sort();
    assert.deepEqual(mine, theirs, dir + ' holds the same files');
    for (const name of mine) {
      const path = dir + '/' + name;
      if (OWN.has(path)) continue;
      assert.equal(readFileSync(new URL(path, here), 'utf8'), readFileSync(new URL(path, other), 'utf8'), path + ' differs between the two packages');
    }
  }
});
