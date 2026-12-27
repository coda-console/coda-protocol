// @coda-console/protocol/capabilities: the older keys and `capabilities` are one thing, held to vectors/capabilities.json; what is
// refused before anything is normalized; and what leaves for an older Coda, held to the very package it checks with (6.104.0).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv/dist/2020.js';
import * as baseline from '@coda-console/protocol-baseline/protocol';
import * as exported from '../capabilities.mjs';
import { capabilitiesFor, capabilityFor, capabilityFormProblem, capabilityRow, loadDefinition, normalizeCapabilities, olderDefinition } from '../capabilities.mjs';
import pkg from '../package.json' with { type: 'json' };
import * as protocol from '../protocol.mjs';
import { manifestProblem } from '../validate.mjs';

const { PROTOCOL_DEFINITION, compileFriendConditions, definitionProblem, ownedProtocolsProblem } = protocol;
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const vectors = JSON.parse(read('vectors/capabilities.json'));
const OLDER = ['permissions', 'resourceCapabilities', 'friendCapabilities'];
const shaped = new Ajv({ strict: false }).compile(PROTOCOL_DEFINITION);
const isDeepFrozen = value => value === null || typeof value !== 'object' || (Object.isFrozen(value) && Object.values(value).every(isDeepFrozen));
const base = { name: 'observe/inbox@1', spec: {}, status: {}, operations: { look: { input: {}, result: {} }, stop: { input: {}, result: {} } }, streams: { log: { input: {} } } };
const manifest = definition => ({ name: 'observe', version: '1.0.0', displayName: '观测', contributes: { protocols: [definition] } });

// What an older Coda is sent: it has no key that Coda does not know, its own check takes it, and it says the same.
function holdsInOlder(definition, name) {
  const sent = olderDefinition(definition);
  assert.ok(!('capabilities' in sent) && !('capabilityRows' in sent), name);
  assert.equal(baseline.definitionProblem(sent), null, name);
  assert.deepEqual(normalizeCapabilities(sent), normalizeCapabilities(definition), name);
}

test('the types name the same exports and hold up under strict TypeScript, and the package ships the module', () => {
  const names = Object.keys(exported).sort();
  assert.deepEqual([...read('capabilities.d.mts').matchAll(/^export (?:function|const) (\w+)/gm)].map(([, name]) => name).sort(), names);
  for (const name of names) assert.equal(protocol[name], exported[name], name);
  assert.deepEqual(pkg.exports['./capabilities'], { types: './capabilities.d.mts', default: './capabilities.mjs' });
  for (const file of ['capabilities.mjs', 'capabilities.d.mts', 'vectors']) assert.ok(pkg.files.includes(file), file);
  execFileSync(process.execPath, [fileURLToPath(import.meta.resolve('typescript/bin/tsc')), '--strict', '--noEmit', '--module', 'nodenext',
    fileURLToPath(new URL('../capabilities.d.mts', import.meta.url))], { stdio: 'inherit' });
});

test('one definition written either way is the same rows, and is sent to an older Coda with nothing lost', () => {
  for (const { name, older, unified, rows } of vectors.same) for (const definition of [older, unified]) {
    assert.equal(definitionProblem(definition), null, name);
    assert.equal(manifestProblem(manifest(definition)), null, name);
    assert.deepEqual(normalizeCapabilities(definition), rows, name);
    assert.ok(isDeepFrozen(normalizeCapabilities(definition)), name);
    for (const each of [definition, loadDefinition(definition)]) holdsInOlder(each, name);
  }
});

test('one name for a plugin and another audience stays two rows, neither with anything of the other', () => {
  for (const { name, definition, rows } of vectors.older) {
    assert.equal(definitionProblem(definition), null, name);
    const got = normalizeCapabilities(definition);
    assert.deepEqual(got, rows, name);
    for (const row of rows) {
      assert.deepEqual(capabilityFor(got, row.audience, row.name), row, name);
      assert.deepEqual(capabilitiesFor(got, row.audience), [row], name);
    }
    for (const each of [definition, loadDefinition(definition)]) holdsInOlder(each, name);
  }
  const { rows: [plugin, friend] } = vectors.older.find(({ definition }) => definition.friendCapabilities);
  assert.deepEqual(plugin.operations.filter(operation => friend.operations.includes(operation)), []);
  // a permission group alone gives friends and the owner nothing
  const grouped = normalizeCapabilities({ ...base, permissions: { share: { title: '管理', operations: ['stop'] } } });
  for (const audience of ['owner', 'friend']) assert.equal(capabilityFor(grouped, audience, 'share'), null);
  for (const ask of [() => capabilityFor(grouped, undefined, 'share'), () => capabilitiesFor(grouped, 'uses'), () => capabilityRow('uses', 'share', { title: '管理' })])
    assert.throws(ask, { name: 'TypeError', message: /^没有这个受众/ });
  assert.deepEqual(capabilityRow('plugin', 'share', { title: '管理', operations: ['stop'] }), grouped[0]);
});

test('each audience has fifty at most, so that what is taken fits the older keys', () => {
  for (const { name, problem, ...counts } of vectors.limits) {
    const definition = { ...base, capabilities: Object.fromEntries(Object.entries(counts).flatMap(([audience, count]) => Array.from({ length: count }, (_, index) =>
      [`${audience}-${index}`, { title: '项', ...(audience === 'plugin' ? { read: true } : { operations: ['look'] }), audiences: { [audience]: {} } }]))) };
    assert.equal(definitionProblem(definition), problem, name);
    assert.equal(manifestProblem(manifest(definition)), null, name);
    assert.equal(ownedProtocolsProblem(manifest(definition)), problem && problem.replace('协议定义', 'contributes.protocols[0]'), name);
    if (problem === null) holdsInOlder(definition, name);
  }
});

test('what is wrong is said of what was written, where it was written', () => {
  for (const { name, definition, problem } of vectors.refused) {
    const said = definitionProblem(definition);
    assert.ok(said?.startsWith(problem), `${name}: ${said}`);
    assert.ok(ownedProtocolsProblem(manifest(definition)).startsWith(problem.replace('协议定义', 'contributes.protocols[0]')), name);
  }
});

test('capabilities with an older key is refused by the schema, the check, the manifest and wherever it is taken in', () => {
  const capabilities = { look: { title: '查看', operations: ['look'], audiences: { plugin: {} } } };
  for (const key of OLDER) for (const [name, definition] of Object.entries({
    plain: { ...base, capabilities, [key]: {} },
    forged: { ...base, capabilities, [key]: {}, capabilityRows: [capabilityRow('friend', 'stop', { title: '停', operations: ['stop'] })] },
    frozen: Object.freeze({ ...base, capabilities, [key]: {}, capabilityRows: Object.freeze([]) }),
    copied: { ...loadDefinition({ ...base, capabilities }), capabilities, [key]: {} },
  })) {
    const message = `协议定义：capabilities 不能与 ${key} 同时写，只能用一种写法`;
    assert.equal(shaped(definition), false, `${key} ${name}`);
    assert.equal(definitionProblem(definition), message, `${key} ${name}`);
    assert.equal(capabilityFormProblem(definition), message, `${key} ${name}`);
    assert.equal(typeof manifestProblem(manifest(definition)), 'string', `${key} ${name}`);
    for (const take of [loadDefinition, normalizeCapabilities, olderDefinition])
      assert.throws(() => take(definition), { name: 'TypeError', message: message.replace('协议定义', base.name) }, `${key} ${name}`);
  }
  assert.match(manifestProblem(manifest({ ...base, capabilities, permissions: {} })), /^contributes\.protocols\[0\]\.permissions：不能与 capabilities 同时写/);
});

test('a loaded definition has its rows and no key they were read from; rows of anyone else\'s are refused', () => {
  for (const { name, older, unified, rows } of vectors.same) for (const definition of [older, unified]) {
    const loaded = loadDefinition(definition);
    assert.ok(Object.isFrozen(loaded), name);
    assert.deepEqual(loaded.capabilityRows, rows, name);
    for (const key of ['capabilities', ...OLDER]) assert.ok(!(key in loaded), name);
    assert.equal(loadDefinition(loaded), loaded, name);
    assert.equal(normalizeCapabilities(loaded), loaded.capabilityRows, name);
  }
  const loaded = loadDefinition(vectors.same[0].older);
  for (const forged of [{ ...loaded }, { ...base, capabilityRows: [] }, { ...base, permissions: {}, capabilityRows: loaded.capabilityRows }]) {
    for (const take of [loadDefinition, normalizeCapabilities, olderDefinition]) assert.throws(() => take(forged), { name: 'TypeError', message: /capabilityRows 只由 loadDefinition 给出/ });
    assert.match(definitionProblem(forged), /^协议定义：capabilityRows 只由 loadDefinition 给出/);
  }
});

test('conditions are compiled as they were written, kept through both ways; of false, no grant holds', () => {
  for (const { name, conditions, accepts, refuses } of vectors.conditions) {
    const definition = { ...base, capabilities: { look: { title: '查看', operations: ['look'], audiences: { friend: { conditions } } } } };
    assert.equal(definitionProblem(definition), null, name);
    const sent = olderDefinition(definition).friendCapabilities.look;
    assert.ok(Object.hasOwn(sent, 'conditions'), name);
    for (const kept of [sent.conditions, capabilityFor(normalizeCapabilities(definition), 'friend', 'look').conditions]) {
      assert.deepEqual(kept, conditions, name);
      const check = compileFriendConditions(kept);
      for (const value of accepts) assert.equal(check(value), true, name);
      for (const value of refuses) assert.equal(check(value), false, name);
    }
    holdsInOlder(definition, name);
  }
});

test('conditions with an annotation nested thousands deep are checked, normalized and sent alike either way', () => {
  // measured by a loop: assert.deepEqual would run out of calls itself
  const nested = depth => { let value = 'x'; for (let at = 0; at < depth; at++) value = at % 2 ? [value] : { v: value }; return value; };
  const depthOf = (value, frozen) => {
    let depth = 0;
    for (; typeof value === 'object'; depth++) {
      assert.equal(Object.isFrozen(value), frozen);
      value = Array.isArray(value) ? value[0] : value.v;
    }
    assert.equal(value, 'x');
    return depth;
  };
  for (const depth of [3000, 6000]) {
    const conditions = { type: 'object', default: nested(depth) }, look = { title: '查看', operations: ['look'] };
    for (const definition of [{ ...base, friendCapabilities: { look: { ...look, conditions } } }, { ...base, capabilities: { look: { ...look, audiences: { friend: { conditions } } } } }]) {
      assert.equal(definitionProblem(definition), null);
      assert.equal(ownedProtocolsProblem(manifest(definition)), null);
      assert.equal(depthOf(capabilityFor(normalizeCapabilities(definition), 'friend', 'look').conditions.default, true), depth);
      const sent = olderDefinition(loadDefinition(definition));
      assert.equal(depthOf(sent.friendCapabilities.look.conditions.default, false), depth);
      assert.equal(baseline.definitionProblem(sent), null);
      assert.equal(depthOf(capabilityFor(normalizeCapabilities(sent), 'friend', 'look').conditions.default, true), depth);
    }
  }
});

test('conditions that hold themselves are refused at once, not copied for ever; one value held twice is no such thing', () => {
  const written = conditions => [{ ...base, friendCapabilities: { look: { title: '查看', operations: ['look'], conditions } } },
    { ...base, capabilities: { look: { title: '查看', operations: ['look'], audiences: { friend: { conditions } } } } }];
  const itself = { type: 'object' }, below = { type: 'object', default: { list: [{}] } };
  itself.default = itself;
  below.default.list[0].back = below.default;
  for (const definition of [itself, below].flatMap(written)) for (const take of [normalizeCapabilities, loadDefinition])
    assert.throws(() => take(definition), { name: 'TypeError', message: /循环引用/ });
  // forty levels, each held twice by the one above: copied once each, or never done
  let shared = {};
  for (let at = 0; at < 40; at++) shared = { a: shared, b: shared };
  for (const definition of written({ type: 'object', default: shared })) {
    const { default: kept } = capabilityFor(normalizeCapabilities(definition), 'friend', 'look').conditions;
    assert.notEqual(kept, shared);
    assert.equal(kept.a, kept.b);
    assert.ok(Object.isFrozen(kept.a.b.a));
    assert.ok(!Object.isFrozen(olderDefinition(loadDefinition(definition)).friendCapabilities.look.conditions.default));
  }
});

test('Coda\'s own definitions stay in the older keys, hold, and are the same loaded and sent', () => {
  const own = Object.values(protocol).filter(value => typeof value?.name === 'string' && value.spec !== undefined);
  for (const definition of Object.values(protocol.CORE_PROTOCOLS)) assert.ok(own.includes(definition), definition.name);
  for (const definition of own) {
    assert.ok(!Object.hasOwn(definition, 'capabilities'), definition.name);
    assert.equal(definitionProblem(definition), null, definition.name);
    assert.equal(olderDefinition(definition), definition, definition.name);
    holdsInOlder(loadDefinition(definition), definition.name);
  }
});
