import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const sw = readFileSync(new URL('sw.js', root), 'utf8');
const shell = [...sw.match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

test('every file the service worker caches exists', () => {
  for (const f of shell) {
    if (f === './') continue;
    assert.ok(existsSync(new URL(f, root)), f);
  }
});

test('every script is in the offline shell', () => {
  const files = readdirSync(new URL('assets/js/', root), { recursive: true }).map((f) => f.replaceAll('\\', '/')).filter((f) => f.endsWith('.js'));
  assert.ok(files.length > 10);
  for (const f of files) {
    assert.ok(shell.includes(`assets/js/${f}`), `assets/js/${f} is missing from SHELL in sw.js`);
  }
});

test('the cache version matches the latest release in CHANGELOG.md', () => {
  const version = sw.match(/const VERSION = 'sunseat-v([\d.]+)'/)[1];
  const changelog = readFileSync(new URL('CHANGELOG.md', root), 'utf8');
  const latest = changelog.match(/^## \[(\d+\.\d+\.\d+)\]/m)[1];
  assert.equal(version, latest, 'bump VERSION in sw.js when releasing');
});
