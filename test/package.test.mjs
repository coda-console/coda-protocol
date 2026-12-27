// What the package ships is what the repository has. A module left out of `files` passes every other test here, which reads
// the sources, and fails only once installed.
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import pkg from '../package.json' with { type: 'json' };

const root = new URL('../', import.meta.url);
const shipped = /\.(?:mjs|d\.mts)$/;
// Published under another name than their file's.
const renamed = { './types': './plugin.d.mts', './types/work-environment-v4': './work-environment-v4.d.mts' };

test('files lists every root module and declaration; each export names what is shipped under its own name', () => {
  const sources = readdirSync(root).filter(file => shipped.test(file));
  assert.deepEqual(pkg.files.filter(file => shipped.test(file)).sort(), sources.sort());
  const targets = Object.values(pkg.exports).flatMap(target => typeof target === 'string' ? target : Object.values(target));
  for (const target of targets) {
    const path = target.slice(2).replace(/\/\*$/, '');
    assert.ok(existsSync(new URL(path, root)), target);
    assert.ok(path === 'package.json' || pkg.files.includes(path.split('/')[0]), target);
  }
  for (const declaration of sources.filter(file => file.endsWith('.d.mts'))) assert.ok(targets.includes(`./${declaration}`), declaration);
  // A path or a pattern is exported as it is; a bare name is its module, with the declaration beside it where there is one.
  for (const [name, target] of Object.entries(pkg.exports))
    assert.deepEqual(target, renamed[name] ?? (typeof target !== 'string' ? { types: `${name}.d.mts`, default: `${name}.mjs` }
      : /[.*]/.test(name.slice(1)) ? name : `${name}.mjs`), name);
});
