// Checks the release build's third-party licence notice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bundledLicenses } from '../../licenses.mjs';

const root = new URL('../..', import.meta.url);

test('release build lists the licence of every bundled package, including dependencies of dependencies', () => {
  execFileSync(process.execPath, ['build.mjs'], { cwd: root, stdio: 'pipe' });
  const notice = readFileSync(new URL('dist/devtoolbox/THIRD_PARTY_LICENSES.txt', root), 'utf8');
  const { dependencies } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  for (const name of [...Object.keys(dependencies), 'nearley']) {
    assert.ok(notice.split('\n').some((line) => line.startsWith(`${name} `)), `${name} is missing`);
  }
});

test('release build is only .js files, with libxml2 bundled in and no worker or .mjs to fetch', () => {
  // Studio Pro 11.12.6 failed to load xmllint's .mjs module and blocks workers.
  const files = readdirSync(new URL('dist/devtoolbox/', root));
  assert.deepEqual(files.filter((f) => !/\.(js|json|txt)$/.test(f)), []);
  const chunk = files.find((f) => f.startsWith('xmllint-'));
  assert.ok(chunk, 'xmllint chunk is missing');
  const source = readFileSync(new URL(`dist/devtoolbox/${chunk}`, root), 'utf8');
  assert.doesNotMatch(source, /new Worker\(|\.mjs['"]/);
});

test('a bundled package without any licence stops the release', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dtb-'));
  mkdirSync(join(dir, 'node_modules', 'nolicense'), { recursive: true });
  writeFileSync(join(dir, 'node_modules', 'nolicense', 'package.json'), '{"name":"nolicense","version":"1.0.0"}');
  assert.throws(() => bundledLicenses({ inputs: { 'node_modules/nolicense/index.js': {} } }, dir), /no licence file/);
});
