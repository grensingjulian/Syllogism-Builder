import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const json = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, '..', name), 'utf8'));

test('the version number is the same everywhere, otherwise Obsidian offers the wrong one', () => {
  const { version, minAppVersion } = json('manifest.json');
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(json('package.json').version, version);
  assert.equal(json('package-lock.json').version, version);
  assert.equal(json('versions.json')[version], minAppVersion);
});
