// @coda-console/protocol/capabilities: the older keys and both ways of `capabilities` are read as one thing, held to vectors/capabilities.json; what is
// refused before anything is normalized; and what leaves for an older Coda, held to the very package it checks with (6.104.0).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv/dist/2020.js';
import * as baseline from '@coda-console/protocol-baseline/protocol';
import * as exported from '../capabilities.mjs';
import { CAPABILITY_CARRIERS, capabilitiesFor, capabilitiesOpening, capabilityFor, capabilityFormProblem, capabilityRow, grantedCapability, loadDefinition, normalizeCapabilities,
  olderDefinition } from '../capabilities.mjs';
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

// What rows open, one by one: each thing, by each carrier, and whether it may be granted.
const KINDS = { operations: 'operation', streams: 'stream', events: 'event' };
const opened = rows => new Set(rows.flatMap(row => row.carriers.flatMap(carrier =>
  [...Object.entries(KINDS).flatMap(([key, kind]) => row[key].map(each => ({ [kind]: each }))), ...(row.read ? [{ read: true }] : [])]
    .filter(asked => capabilitiesOpening([row], { carrier, ...asked }).length).map(asked => `${row.name} ${carrier} ${row.grantable !== null} ${JSON.stringify(asked)}`))));
// What a Coda that knows no `carriers` opens by the three older keys (6.104.0 to 6.116.0, as its backend reads them), said here on its own and
// not by what this version normalizes them to, which opens more: a permission group to plugins and the host, and to sessions only with
// `sessions: true`, which makes tools of its operations and streams; an owner's to the client, and a grant may be made of it; a friend's to all.
const openedByOlder = ({ permissions = {}, resourceCapabilities = {}, friendCapabilities = {} }) => {
  const opens = (keys, carriers, granted) => Object.entries(keys).flatMap(([name, entry]) => carriers(entry).flatMap(([carrier, records]) =>
    [...Object.entries(KINDS).flatMap(([key, kind]) => key === 'events' && !records ? [] : (entry[key] ?? []).map(each => ({ [kind]: each }))), ...(entry.read && records ? [{ read: true }] : [])]
      .map(asked => `${name} ${carrier} ${granted} ${JSON.stringify(asked)}`)));
  return new Set([...opens(permissions, ({ sessions }) => [['plugin', true], ['host', true], ...(sessions ? [['session', false]] : [])], false),
    ...opens(resourceCapabilities, () => [['client', false]], true), ...opens(friendCapabilities, () => CAPABILITY_CARRIERS.map(carrier => [carrier, false]), true)]);
};
// What an older Coda lets a grant be made of (its backend's `declared`, assembly/friends.mjs): a friend's capability, or the owner's.
const grantedByOlder = (definition, name) => definition.friendCapabilities?.[name] ?? definition.resourceCapabilities?.[name] ?? null;
const given = { agents: false, install: { label: '安装' } };

test('written with carriers, a capability is one row, and is sent to an older Coda only as far as its keys say the same', () => {
  for (const { name, definition, rows, older } of vectors.carried) {
    assert.equal(definitionProblem(definition), null, name);
    assert.equal(shaped(definition), true, name);
    assert.equal(manifestProblem(manifest(definition)), null, name);
    // `coda/…` is the host's own, in no plugin's manifest
    if (definition.name.startsWith('observe/')) assert.equal(ownedProtocolsProblem(manifest(definition)), null, name);
    assert.deepEqual(normalizeCapabilities(definition), rows, name);
    assert.ok(isDeepFrozen(normalizeCapabilities(definition)), name);
    const loaded = loadDefinition(definition);
    assert.ok(Object.isFrozen(loaded) && !('capabilities' in loaded), name);
    assert.equal(loadDefinition(loaded), loaded, name);
    assert.throws(() => loadDefinition({ ...loaded }), /capabilityRows 只由 loadDefinition 给出/, name);
    for (const each of [definition, loaded]) assert.deepEqual(olderDefinition(each), older, name);
    assert.equal(baseline.definitionProblem(older), null, name);
    // whoever asks by audience, as a Coda that knows no carriers does, is told of none
    for (const audience of ['plugin', 'owner', 'friend']) assert.deepEqual(capabilitiesFor(rows, audience), [], name);
  }
});

test('of every set of carriers, an older Coda opens nothing to a carrier it was not written for, nor grants what may not be', () => {
  const all = { ...base, events: { 'inbox.closed': { payload: {} } } };
  const does = [{ operations: ['look'] }, { operations: ['look', 'stop'] }, { streams: ['log'] }, { operations: ['look'], streams: ['log'] }, { read: true },
    { operations: ['look'], read: true }, { events: ['inbox.closed'] }];
  const terms = [{}, { trial: true }, { grantable: {} }, { grantable: { conditions: false } }, { grantable: { give: given } }, { grantable: { give: { agents: true, install: { label: '安装' } } } }];
  const taken = new Set(), sent = new Set();
  for (let set = 1; set < 16; set++) for (const what of does) for (const term of terms) {
    const carriers = CAPABILITY_CARRIERS.filter((_, index) => set & 1 << index), entry = { title: '项', ...what, ...term, carriers };
    const definition = { ...all, capabilities: { one: entry } }, name = JSON.stringify(entry);
    const problem = definitionProblem(definition);
    if (carriers.includes('client') && !carriers.includes('session')) assert.match(problem, /^协议定义\.capabilities\.one\./, name);
    if (problem) continue;
    taken.add(carriers.join());
    const older = olderDefinition(definition), rows = normalizeCapabilities(definition);
    assert.equal(baseline.definitionProblem(older), null, name);
    assert.ok(!('capabilities' in older) && !JSON.stringify(older).includes('install'), name);
    const before = opened(rows), after = openedByOlder(older);
    for (const each of after) assert.ok(before.has(each), `${name}: ${each}`);
    // no session there has a tool of it: `carriers` says who may start it, never that it is made a tool
    assert.ok(!JSON.stringify(older).includes('"sessions"'), name);
    // no grant may be made of it there that may not here; and what is handed over (`give`) stays what is handed over, or is not there
    const grantedThere = grantedByOlder(older, 'one');
    if (!term.grantable) assert.equal(grantedThere, null, name);
    if (term.grantable?.give && grantedThere) assert.ok(grantedThere.give, name);
    if (!after.size) { assert.deepEqual(older, all, name); continue; }
    // what is sent at all is sent whole, with its conditions: to all but sessions as a permission group, to all as a friend's
    sent.add(`${older.permissions ? 'permissions' : 'friendCapabilities'} ${carriers}`);
    assert.deepEqual(after, new Set([...before].filter(each => !older.permissions || !each.includes(' session '))), name);
    if (older.friendCapabilities) assert.deepEqual(older.friendCapabilities.one.conditions ?? null, rows[0].conditions, name);
  }
  // of fifteen sets, four have the client and no session
  assert.equal(taken.size, 11);
  assert.deepEqual([...sent].sort(), ['friendCapabilities client,session,plugin,host', 'permissions plugin,host', 'permissions session,plugin,host']);
});

test('memory\'s book, of sessions and the client, never leaves as a permission group, and no group leaves as tools of sessions', () => {
  const definition = { ...base, capabilities: { write: { title: '写', operations: ['look', 'stop'], carriers: ['session', 'client'] }, tell: { title: '报', streams: ['log'], carriers: ['plugin', 'host', 'session'] } } };
  const older = olderDefinition(loadDefinition(definition));
  assert.deepEqual(Object.keys(older).filter(key => OLDER.includes(key)), ['permissions']);
  assert.deepEqual(older.permissions, { tell: { title: '报', streams: ['log'] } });
  assert.deepEqual(older.operations, base.operations);
});

test('what the client and sessions may do and may not be granted is not sent: an older Coda makes grants of what its owner calls', () => {
  const look = { title: '查看', operations: ['look'] };
  for (const carriers of [['client', 'session'], ['client', 'session', 'plugin'], ['client', 'session', 'host'], ['client', 'session', 'plugin', 'host']]) {
    const definition = { ...base, capabilities: { look: { ...look, carriers } } };
    assert.equal(grantedCapability(normalizeCapabilities(definition), 'look'), null);
    for (const each of [definition, loadDefinition(definition)]) assert.deepEqual(olderDefinition(each), base, carriers.join());
  }
  // written for the owner it was so already, and goes as it was
  for (const definition of [{ ...base, resourceCapabilities: { look } }, { ...base, capabilities: { look: { ...look, audiences: { owner: {} } } } }])
    assert.deepEqual(grantedByOlder(olderDefinition(loadDefinition(definition)), 'look'), look);
});

test('give.install is taken in every way and never sent: with nothing else to do the capability is left out, not sent as one with no give', () => {
  const look = { title: '查看', operations: ['look'] };
  const ways = give => [{ ...base, friendCapabilities: { look: { ...look, give } } }, { ...base, capabilities: { look: { ...look, audiences: { friend: { give } } } } },
    { ...base, capabilities: { look: { ...look, carriers: [...CAPABILITY_CARRIERS], grantable: { give } } } }];
  for (const [give, left] of [[given, null], [{ ...given, note: '会装上' }, null], [{ ...given, agents: true }, { agents: true }],
    [{ ...given, open: { view: 'inbox', label: '打开' } }, { agents: false, open: { view: 'inbox', label: '打开' } }]])
    for (const definition of ways(give)) {
      assert.equal(definitionProblem(definition), null);
      for (const each of [definition, loadDefinition(definition)]) {
        const [row] = normalizeCapabilities(each), older = olderDefinition(each);
        assert.deepEqual(row.grantable, { conditions: null, give });
        assert.deepEqual(older, left ? { ...base, friendCapabilities: { look: { ...look, give: left } } } : base);
        assert.equal(baseline.definitionProblem(older), null);
      }
    }
  assert.notEqual(baseline.definitionProblem(ways(given)[0]), null);
});

test('coda/thread@1\'s tell and wake, which share withdraw and delivery, may be written with carriers; streams and events may be shared too', () => {
  const { definition, rows } = vectors.carried.find(({ definition: { name } }) => name === 'coda/thread@1');
  for (const operation of ['withdraw', 'delivery']) assert.deepEqual(capabilitiesOpening(rows, { carrier: 'plugin', operation }).map(({ id }) => id), ['tell', 'wake']);
  assert.deepEqual(capabilitiesOpening(rows, { carrier: 'plugin', operation: 'wake' }).map(({ id }) => id), ['wake']);
  assert.deepEqual(loadDefinition(definition).capabilityRows, rows);
  const events = { 'inbox.closed': { payload: {} } }, carriers = ['plugin', 'host'];
  const shared = { ...base, events, capabilities: { a: { title: '甲', streams: ['log'], carriers }, b: { title: '乙', streams: ['log'], operations: ['stop'], carriers },
    c: { title: '丙', events: ['inbox.closed'], carriers }, d: { title: '丁', events: ['inbox.closed'], carriers } } };
  assert.equal(definitionProblem(shared), null);
  // in the older keys each is in one group: the first keeps it, and nothing of the later goes, neither what only it has
  assert.deepEqual(Object.keys(olderDefinition(shared).permissions), ['a', 'c']);
  assert.equal(baseline.definitionProblem(olderDefinition(shared)), null);
  // the host's own in the older keys, which share already, are sent as they are
  const older = { ...base, permissions: { a: { title: '甲', operations: ['look', 'stop'] }, b: { title: '乙', operations: ['stop'] } } };
  assert.deepEqual(olderDefinition(loadDefinition(older)), older);
});

test('coda/plugin-source@1 as proposed: fetched by the client, sessions and the host, never by plugins, granted with its tree, and unknown to an older Coda', () => {
  const { definition, rows } = vectors.carried.find(({ definition: { name } }) => name === 'coda/plugin-source@1');
  const loaded = loadDefinition(definition), [fetch] = loaded.capabilityRows;
  assert.equal(definitionProblem(definition, { namespace: 'coda' }), null);
  assert.deepEqual(loaded.capabilityRows, rows);
  for (const carrier of CAPABILITY_CARRIERS)
    assert.deepEqual(capabilitiesOpening(loaded.capabilityRows, { carrier, stream: 'archive' }), carrier === 'plugin' ? [] : [fetch], carrier);
  assert.equal(grantedCapability(loaded.capabilityRows, 'fetch'), fetch);
  assert.deepEqual(fetch.grantable.give, { agents: false, install: { label: '安装到此机器' } });
  const check = compileFriendConditions(fetch.grantable.conditions);
  for (const [value, holds] of [[{}, true], [{ tree: 'abc' }, true], [{ tree: 1 }, false], [{ commit: 'abc' }, false]]) assert.equal(check(value), holds);
  const older = olderDefinition(loaded);
  assert.deepEqual(Object.keys(older).filter(key => ['capabilities', 'capabilityRows', ...OLDER].includes(key)), []);
  assert.equal(grantedByOlder(older, 'fetch'), null);
});

test('three audiences of one name keep what is each one\'s, under an id of its own, and a grant of the name is of one', () => {
  const definition = { ...base, permissions: { use: { title: '用', operations: ['look', 'stop'], sessions: true } }, friendCapabilities: { use: { title: '看', streams: ['log'] } } };
  const owned = { ...base, permissions: { use: { title: '用', operations: ['stop'] } }, resourceCapabilities: { use: { title: '报', operations: ['look'] } } };
  const rows = normalizeCapabilities(definition), own = normalizeCapabilities(owned);
  assert.deepEqual(rows.map(({ id }) => id), ['use#plugin', 'use#friend']);
  assert.deepEqual(own.map(({ id }) => id), ['use#plugin', 'use#owner']);
  assert.deepEqual(capabilitiesOpening(rows, { name: 'use', operation: 'stop' }).map(({ id }) => id), ['use#plugin']);
  assert.deepEqual(capabilitiesOpening(rows, { carrier: 'client', operation: 'stop' }), []);
  for (const carrier of ['client', 'session']) assert.deepEqual(capabilitiesOpening(own, { carrier, operation: 'look' }).map(({ id }) => id), ['use#owner'], carrier);
  assert.deepEqual(capabilitiesOpening(rows, { carrier: 'client', stream: 'log' }).map(({ id }) => id), ['use#friend']);
  assert.equal(grantedCapability(rows, 'use').id, 'use#friend');
  assert.equal(grantedCapability(own, 'use').id, 'use#owner');
  assert.equal(grantedCapability(own, 'use').grantable, null);
  assert.equal(grantedCapability(normalizeCapabilities({ ...base, permissions: definition.permissions }), 'use'), null);
  const carried = normalizeCapabilities({ ...base, capabilities: { use: { title: '用', operations: ['stop'], carriers: ['client', 'session'] }, share: { title: '看', operations: ['look'], carriers: ['client', 'session'], grantable: {} } } });
  assert.deepEqual(['use', 'share', 'none'].map(name => grantedCapability(carried, name)?.id ?? null), [null, 'share', null]);
  // every vector's ids are of one row each, and as the same definition is written the other way
  for (const { name, rows: each } of [...vectors.same, ...vectors.older, ...vectors.carried]) assert.equal(new Set(each.map(({ id }) => id)).size, each.length, name);
});

test('rows are found by what they open, and what is asked with nothing in it is an error, not everything', () => {
  const rows = normalizeCapabilities(vectors.same[0].older), ids = asked => capabilitiesOpening(rows, asked).map(({ id }) => id);
  assert.deepEqual(ids({ carrier: 'session' }), ['act#plugin', 'submit#owner', 'follow#friend']);
  assert.deepEqual(ids({ carrier: 'client' }), ['submit#owner', 'follow#friend']);
  assert.deepEqual(ids({ name: 'act' }), ['act#plugin']);
  assert.deepEqual(ids({ operation: 'look' }), ['act#plugin', 'follow#friend']);
  assert.deepEqual(ids({ stream: 'log', carrier: 'host', operation: 'stop' }), ['act#plugin']);
  assert.deepEqual(ids({ event: 'inbox.closed' }), ['closed#plugin']);
  assert.deepEqual(ids({ read: true }), ['act#plugin']);
  const empty = ['carrier', 'name', 'operation', 'stream', 'event'].flatMap(key => [{ [key]: '' }, { [key]: undefined }, { carrier: 'client', [key]: '' }]);
  for (const asked of [...empty, {}, { carrier: 'owner' }, { read: false }, { read: undefined }, { operations: 'look' }, { toString: 'look' }, { [Symbol('name')]: 'act' },
    { carrier: 'client', [Symbol('name')]: 'act' }, Object.defineProperty({ carrier: 'client' }, 'operations', { value: 'look' })])
    assert.throws(() => capabilitiesOpening(rows, asked), TypeError);
});

test('a permission group opens sessions its operations, streams and records, whether or not they are made tools; never its events', () => {
  const does = { title: '读取', read: true, operations: ['look'], streams: ['log'] }, events = { title: '订阅', events: ['inbox.closed'] };
  const all = { ...base, events: { 'inbox.closed': { payload: {} } } };
  for (const sessions of [undefined, false, true]) {
    const terms = sessions === undefined ? {} : { sessions };
    for (const definition of [{ ...all, permissions: { read: { ...does, ...terms }, closed: events } },
      { ...all, capabilities: { read: { ...does, audiences: { plugin: terms } }, closed: { ...events, audiences: { plugin: {} } } } }]) {
      assert.equal(definitionProblem(definition), null);
      const rows = normalizeCapabilities(definition), ids = asked => capabilitiesOpening(rows, asked).map(({ id }) => id);
      assert.equal(rows[0].sessions, sessions === true);
      for (const carrier of ['plugin', 'session', 'host']) for (const asked of [{ read: true }, { read: true, operation: 'look' }, { stream: 'log' }])
        assert.deepEqual(ids({ carrier, ...asked }), ['read#plugin'], carrier);
      assert.deepEqual(ids({ carrier: 'client' }), []);
      // a session subscribes to nothing, so of events it is told nothing, however it asks
      assert.deepEqual(ids({ carrier: 'session' }), ['read#plugin']);
      for (const asked of [{ event: 'inbox.closed' }, { name: 'closed' }]) assert.deepEqual(ids({ carrier: 'session', ...asked }), []);
      for (const carrier of ['plugin', 'host']) assert.deepEqual(ids({ carrier, event: 'inbox.closed' }), ['closed#plugin'], carrier);
    }
  }
  // not of a row made by hand either
  const made = capabilityRow('plugin', 'made', { ...events, sessions: true });
  assert.deepEqual(capabilitiesOpening([made], { carrier: 'session', event: 'inbox.closed' }), []);
});

test('carriers with the client and no session are refused by the schema, the check, the manifest and wherever it is taken in, with why and what to write', () => {
  const entry = { title: '停', operations: ['stop'] };
  for (const carriers of [['client'], ['client', 'plugin'], ['host', 'client'], ['client', 'plugin', 'host']]) for (const more of [{}, { grantable: {} }]) {
    const definition = { ...base, capabilities: { ok: { ...entry, carriers: ['session', 'client'] }, stop: { ...entry, carriers, ...more } } }, name = carriers.join();
    const message = '.capabilities.stop.carriers：写了 client 就要写 session：人能做的，替他做事的 Agent 也能提。请补上 session；要限制，就让这个操作要审批';
    assert.equal(shaped(definition), false, name);
    assert.equal(definitionProblem(definition), `协议定义${message}`, name);
    assert.match(manifestProblem(manifest(definition)), /^contributes\.protocols\[0\]\.capabilities\.stop\.carriers：.*client.*session/, name);
    for (const take of [loadDefinition, normalizeCapabilities, olderDefinition]) assert.throws(() => take(definition), { name: 'TypeError', message: base.name + message }, name);
  }
  // sessions need no client beside them
  for (const carriers of [['session'], ['session', 'plugin'], ['session', 'host'], ['plugin', 'session', 'host'], ['plugin', 'host'], ['client', 'session']]) {
    const definition = { ...base, capabilities: { stop: { ...entry, carriers } } };
    assert.equal(definitionProblem(definition), null, carriers.join());
    assert.equal(shaped(definition), true, carriers.join());
    assert.equal(manifestProblem(manifest(definition)), null, carriers.join());
  }
});

test('every set of carriers, with events and without, is taken or refused alike by the schema, the check, the manifest and wherever it is taken in, for one reason', async t => {
  const sets = Array.from({ length: 15 }, (_, index) => CAPABILITY_CARRIERS.filter((_, bit) => index + 1 & 1 << bit));
  for (const does of [{ operations: ['stop'] }, { events: ['inbox.closed'] }]) for (const carriers of sets) await t.test(`${Object.keys(does)}: ${carriers}`, () => {
    const definition = { ...base, events: { 'inbox.closed': { payload: {} } }, capabilities: { it: { title: '它', ...does, carriers } } };
    const client = carriers.includes('client'), session = carriers.includes('session');
    const reason = does.events ? client || session ? '有 events 的能力，载体只能是 plugin、host' : null : client && !session ? '写了 client 就要写 session' : null;
    const thrown = take => { try { take(definition); return null; } catch (error) { assert.equal(error.name, 'TypeError'); return error.message; } };
    const said = { definitionProblem: definitionProblem(definition), manifestProblem: manifestProblem(manifest(definition)),
      ...Object.fromEntries([loadDefinition, normalizeCapabilities, olderDefinition].map(take => [take.name, thrown(take)])) };
    assert.deepEqual({ schema: shaped(definition), ...Object.fromEntries(Object.entries(said).map(([by, problem]) => [by, problem === null])) },
      { schema: !reason, ...Object.fromEntries(Object.keys(said).map(by => [by, !reason])) });
    if (reason) for (const [by, problem] of Object.entries(said)) assert.ok(problem.includes(`.capabilities.it.carriers：${reason}`), `${by}：${problem}`);
  });
});

test('audiences with carriers or grantable is refused by the schema, the manifest and wherever it is taken in', () => {
  const look = { title: '查看', operations: ['look'] }, audienced = { ...look, audiences: { friend: {} } };
  for (const [key, capabilities] of [['a.carriers', { a: { ...audienced, carriers: ['client', 'session'] } }], ['a.grantable', { a: { ...audienced, grantable: {} } }],
    ['b.carriers', { a: audienced, b: { ...look, carriers: ['client', 'session'] } }], ['a.carriers', { a: { ...look, carriers: ['client', 'session'], grantable: {} }, b: audienced }]]) {
    const definition = { ...base, capabilities }, message = `capabilities.${key}：不能与 audiences 同时写，同一份定义只能用一种写法`;
    assert.equal(shaped(definition), false, key);
    assert.equal(definitionProblem(definition), `协议定义.${message}`);
    assert.equal(typeof manifestProblem(manifest(definition)), 'string', key);
    for (const take of [loadDefinition, normalizeCapabilities, olderDefinition]) assert.throws(() => take(definition), { name: 'TypeError', message: `${base.name}.${message}` });
  }
  const many = count => ({ ...base, capabilities: Object.fromEntries(Array.from({ length: count }, (_, index) => [`c-${index}`, { ...look, carriers: ['client', 'session'] }])) });
  for (const count of [50, 51, 150]) {
    assert.equal(definitionProblem(many(count)), null, `${count}`);
    assert.equal(ownedProtocolsProblem(manifest(many(count))), null, `${count}`);
  }
  assert.match(definitionProblem(many(151)), /^协议定义\.capabilities：/);
});

test('every older definition, fifty of each key, can be written with carriers, and no more leaves than an older key takes', () => {
  const names = (prefix, entry) => Object.fromEntries(Array.from({ length: 50 }, (_, index) => [`${prefix}-${index}`, entry(index)]));
  const operations = names('op', () => ({ input: {}, result: {} })), one = index => ({ title: '项', operations: [`op-${index}`] });
  const older = { ...base, operations, permissions: names('group', one), resourceCapabilities: names('own', one), friendCapabilities: names('share', one) };
  assert.equal(definitionProblem(older), null);
  const definition = { ...base, operations, capabilities: Object.fromEntries(normalizeCapabilities(older).map(({ name, title, operations: opens, carriers, grantable }) =>
    [name, { title, operations: opens, carriers, ...(grantable ? { grantable: {} } : {}) }])) };
  assert.equal(definitionProblem(definition), null);
  assert.deepEqual(opened(normalizeCapabilities(definition)), opened(normalizeCapabilities(older)));
  const { resourceCapabilities: _, ...left } = older;
  assert.deepEqual(olderDefinition(definition), left);
  for (const [key, entry] of [['permissions', { read: true, carriers: ['plugin', 'host'] }], ['friendCapabilities', { operations: ['op-0'], carriers: [...CAPABILITY_CARRIERS], grantable: {} }]]) {
    const many = { ...base, operations, capabilities: Object.fromEntries(Array.from({ length: 51 }, (_, index) => [`c-${index}`, { title: '项', ...entry }])) };
    assert.equal(definitionProblem(many), null, key);
    assert.deepEqual(Object.keys(olderDefinition(many)[key]), Array.from({ length: 50 }, (_, index) => `c-${index}`));
    assert.equal(baseline.definitionProblem(olderDefinition(many)), null, key);
  }
});
