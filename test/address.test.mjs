// @coda-console/protocol/address: the exports, held to vectors/address.json and vectors/address-failures.json (which Swift checks
// itself against), to being pure so a page can load it as it is, and to what only JS can be handed: lone surrogates, holes, getters.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as exported from '../address.mjs';
import { BUILTIN_TYPES, UNADDRESSABLE, addressProblem, appendParameters, createRegistrations, decodeAddress, decodeReference, decodeScope, extendsAddress,
  formatAddress, formatReference, parameterValues, parseAddress, parseReference, recordOf, sameObject } from '../address.mjs';
import pkg from '../package.json' with { type: 'json' };
import { CORE_PROTOCOLS, parseProtocolName, protocolShortName } from '../protocol.mjs';

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const vectors = JSON.parse(read('vectors/address.json')), failures = JSON.parse(read('vectors/address-failures.json'));
const U = '0f1e2d3c-4b5a-4978-8a6b-5c4d3e2f1a0b', [M, N] = vectors.holders;
const AGENT = `coda://coda.agent/instance/${U}`;
const inputOf = ({ text, repeat }) => text ?? repeat[0] + repeat[1].repeat(repeat[2]) + repeat[3];
const isDeepFrozen = value => value === null || typeof value !== 'object' || (Object.isFrozen(value) && Object.values(value).every(isDeepFrozen));
const options = { registered: createRegistrations(vectors.registered.holder, vectors.registered.entries).value, knownHolder: machine => vectors.holders.includes(machine),
  protocolForPlural: (holder, plural) => holder === null || holder === vectors.registered.holder ? vectors.registered.plurals[plural] : null };

test('the module is pure, its types name the same exports, no short name is written, and the package ships it', () => {
  const source = read('address.mjs');
  for (const banned of ['import', 'node:', 'Buffer', 'URL(', 'URLSearchParams']) assert.equal(source.includes(banned), false, banned);
  const names = ['BUILTIN_TYPES', 'UNADDRESSABLE', 'addressProblem', 'appendParameters', 'createRegistrations', 'decodeAddress', 'decodeReference', 'decodeScope',
    'extendsAddress', 'formatAddress', 'formatReference', 'parameterValues', 'parseAddress', 'parseReference', 'recordOf', 'sameObject'];
  assert.deepEqual(Object.keys(exported).sort(), names);
  assert.deepEqual([...read('address.d.mts').matchAll(/^export (?:function|const) (\w+)/gm)].map(([, name]) => name).sort(), names);
  assert.deepEqual(pkg.exports['./address'], { types: './address.d.mts', default: './address.mjs' });
  for (const file of ['address.mjs', 'address.d.mts', 'vectors']) assert.ok(pkg.files.includes(file), file);
});

test('the types hold up under strict TypeScript', () => {
  execFileSync(process.execPath, [fileURLToPath(import.meta.resolve('typescript/bin/tsc')), '--strict', '--noEmit', '--module', 'nodenext',
    fileURLToPath(new URL('../address.d.mts', import.meta.url))], { stdio: 'inherit' });
});

test('addresses: each reads as written, spells itself again, and is frozen throughout', () => {
  for (const { name, text, address } of vectors.addresses) {
    const got = decodeAddress(text);
    assert.deepEqual(got, { ok: true, value: address }, name);
    assert.ok(isDeepFrozen(got), name);
    assert.equal(formatAddress(got.value), text, name);
    assert.equal(formatAddress(address), text, `${name}: of plain JSON`);
    assert.equal(addressProblem(text), null, name);
  }
});

test('refused addresses: each by its code, with something to tell a person', () => {
  for (const vector of vectors.refused) {
    const text = inputOf(vector);
    assert.deepEqual(decodeAddress(text), { ok: false, code: vector.code }, vector.name);
    assert.equal(parseAddress(text), null, vector.name);
    assert.equal(typeof addressProblem(text), 'string', vector.name);
  }
  for (const text of [undefined, null, 1, new String(AGENT), `${AGENT}\ud800`]) assert.equal(decodeAddress(text).code, 'not_text');
});

test('the limits are taken to the last one', () => {
  for (const text of [`coda://${'a'.repeat(40)}.${'b'.repeat(40)}/${'c'.repeat(40)}/${'d'.repeat(200)}`, `${AGENT}?a=1${'&a=1'.repeat(63)}`,
    `${AGENT}?${'k'.repeat(128)}=${'v'.repeat(4096)}`, `${AGENT}?a=${'v'.repeat(4096)}&b=${'v'.repeat(8192 - AGENT.length - 6 - 4096)}`])
    assert.equal(formatAddress(parseAddress(text)), text);
  // Counted in UTF-8 bytes, read.
  assert.equal(decodeAddress(`${AGENT}?${'%C3%A9'.repeat(64)}=1`).ok, true);
  assert.equal(decodeAddress(`${AGENT}?${'%C3%A9'.repeat(65)}=1`).code, 'bad_key');
});

test('older and current references: each field as written, frozen throughout', () => {
  for (const { name, text, reference } of vectors.references) {
    const got = decodeReference(text, options);
    assert.deepEqual(got, { ok: true, value: reference }, name);
    assert.ok(isDeepFrozen(got), name);
    if (reference.form === 'address') assert.equal(formatReference(got.value.address, got.value.anchor), text.trim(), name);
  }
  for (const vector of vectors.refusedReferences) {
    assert.deepEqual(decodeReference(inputOf(vector), options), { ok: false, code: vector.code }, vector.name);
    assert.equal(parseReference(inputOf(vector), options), null, vector.name);
  }
  assert.equal(decodeReference(`coda://agents/${U}?model=\ud800`).code, 'not_text');
  const { address } = parseReference(`coda://sessions/${U}`);
  for (const [at, anchor] of [[address, M], [parseAddress(`coda://coda.session/thread/${U}`), 'top']]) assert.equal(formatReference(at, anchor), null);
});

test('a long run of blanks: cut at the ends, refused inside', () => {
  const blanks = ' '.repeat(65000), text = `coda://threads/${U}`;
  assert.equal(parseReference(text + blanks).original, text);
  assert.equal(parseReference(blanks + text).original, text);
  assert.equal(decodeReference(`coda://threads/${blanks}x`).code, 'bad_id');
});

test('an anchor goes by the fields written, not by what the object says when asked again', () => {
  const shifting = new Proxy({ ...parseAddress(`coda://coda.session/external/${U}`) }, { get: (target, key) => key === 'type' ? 'thread' : target[key] });
  assert.equal(formatReference(shifting), `coda://coda.session/external/${U}`);
  assert.equal(formatReference(shifting, M), null);
});

test('the registrations are asked with the holder already known, and what they answer is held to', () => {
  const asked = [], text = holder => `coda+space://${holder}/a-1thing-21/${U}`;
  const registered = (...given) => { asked.push(given); return null; };
  decodeReference(text(M), { ...options, registered });
  decodeReference(`coda://a-1thing-21/${U}`, { registered });
  decodeReference(text(U), { ...options, registered });
  assert.deepEqual(asked, [[M, 'a/thing@1', U], [null, 'a/thing@1', U]]);
  for (const answer of [`coda://coda.session/thread/${U}`, `coda://alice.a/thing/${U}?a=1`, new String(`coda://alice.a/thing/${U}`), 'a', 1, undefined])
    assert.equal(parseReference(`coda://a-1thing-21/${U}`, { registered: () => answer }).unresolved, 'registration');
  assert.equal(decodeReference(text(M)).code, 'unknown_holder');
});

test('a plural is asked of a known holder, for a kind nothing else says, and its answer is held to', () => {
  const asked = [], protocolForPlural = (...given) => { asked.push(given); return null; };
  for (const at of ['coda://inboxes', `coda+space://${M}/inboxes`, `coda+space://${U}/inboxes`, 'coda://threads', 'coda://a-1thing-21', 'coda://openai-speech',
    'coda://plugin-views', 'coda://shared-sessions'])
    decodeReference(`${at}/${U}`, { ...options, protocolForPlural });
  assert.deepEqual(asked, [[null, 'inboxes'], [M, 'inboxes']]);
  for (const answer of ['coda/thread@1', 'observe/inbox', new String('observe/inbox@1'), 1, undefined])
    assert.equal(parseReference(`coda://inboxes/${U}`, { protocolForPlural: () => answer }).unresolved, 'unknown-kind');
});

test('a reserved kind reads the same whatever plural the holder claims for it', () => {
  const protocolForPlural = () => 'observe/inbox@1';
  for (const kind of ['threads', 'coda-1session-21', 'a-1thing-21', 'openai-speech', 'plugin-views', 'shared-sessions']) {
    const text = `coda://${kind}/${U}`;
    assert.deepEqual(parseReference(text, { ...options, protocolForPlural }), parseReference(text, options), kind);
  }
});

test('a record ID is registered and read by one rule: found as it was registered, or refused by both', () => {
  const protocol = 'observe/inbox@1', address = 'coda://alice.observe/inbox/x';
  const register = id => createRegistrations(M, [{ address, records: [{ protocol, id }] }]);
  const readers = ['observe-1inbox-21', 'inboxes'].map(kind => (id, registered) =>
    decodeReference(`coda://${kind}/${id}`, { registered, protocolForPlural: () => protocol }));
  for (const id of [U, 'Inbox-42', 'A.b_C-9', '9', 'a'.repeat(200)]) for (const reading of readers) {
    const { value } = reading(id, register(id).value);
    assert.deepEqual([value.id, value.address], [id, parseAddress(address)], id);
  }
  for (const id of ['', ' ', 'a b', 'a\u0001b', 'a/b', '..', 'a..b', '.a', '-a', 'a%2Fb', 'é', 'a'.repeat(201)]) {
    assert.equal(register(id).code, 'bad_registration', id);
    for (const reading of readers) assert.equal(reading(id).ok, false, id);
  }
});

test('registrations: one table to a machine, answering for no other', () => {
  for (const { name, holder, entries, code } of failures.registrations) {
    const made = createRegistrations(holder, entries);
    assert.equal(made.code ?? null, code, name);
    if (!made.ok) continue;
    for (const { address, records } of entries) for (const { protocol, id } of records) {
      assert.equal(made.value(holder, protocol, id), address, name);
      assert.equal(made.value(null, protocol, id), address, name);
      assert.equal(made.value(N, protocol, id), null, name);
    }
  }
  // Of the protocol names protocol.mjs takes, and of no other.
  for (const length of [26, 27, 28]) {
    const protocol = `${'a'.repeat(28)}-b/${'c'.repeat(length)}@1`, taken = parseProtocolName(protocol) !== null;
    assert.equal(taken, length < 28);
    assert.equal(createRegistrations(M, [{ address: `coda://alice.a/thing/${U}`, records: [{ protocol, id: U }] }]).ok, taken);
    assert.equal(decodeScope(`coda://${protocol}/${U}`) !== null, taken);
  }
  for (const entries of [undefined, {}, [null], new Array(1), [{ address: `coda://alice.a/thing/${U}`, records: [null] }]]) assert.equal(createRegistrations(M, entries).code, 'bad_registration');
});

test('holders and older parameters', () => {
  for (const { name, text, known, code } of failures.holders) assert.equal(decodeReference(text, { knownHolder: machine => known.includes(machine) }).code ?? null, code, name);
  for (const { name, text, parameters, values } of failures.parameters) {
    const reference = parseReference(text);
    assert.deepEqual([reference.parameters, reference.values], [parameters, values], name);
  }
  // A machine's file is still opened by the entry there is (the client's CodaReference `filePath`), not by `values`.
  const fileOf = text => text.split('?')[1].split('&').filter(part => part.startsWith('path=')).map(part => decodeURIComponent(part.slice(5))).find(path => path.startsWith('/')) ?? null;
  for (const { name, text, path, values } of failures.files) assert.deepEqual([fileOf(text), parseReference(text).values], [path, values], name);
});

test('parameters are only added to, and what was there stays in front', () => {
  for (const { name, from, add, to } of vectors.appends) {
    const before = parseAddress(from), after = appendParameters(before, add);
    assert.equal(after && formatAddress(after), to, name);
    assert.equal(formatAddress(before), from, name);
    if (after) assert.ok(isDeepFrozen(after) && extendsAddress(after, before), name);
  }
  for (const { name, child, parent, same, extends: extended } of vectors.relations) {
    assert.equal(sameObject(parseAddress(child), parseAddress(parent)), same, name);
    assert.equal(extendsAddress(parseAddress(child), parseAddress(parent)), extended, name);
  }
  const repeated = parameterValues(parseAddress(`${AGENT}?a=1&b=2&a=3`), 'a');
  assert.deepEqual(repeated, ['1', '3']);
  assert.ok(Object.isFrozen(repeated));
});

test('the length is counted as escaped, to the last character, before anything is', t => {
  const at = parseAddress(AGENT), said = [['a', "é报😀(!'*)% ~"], ['b', 'v'.repeat(4096)]];
  const left = 8192 - formatAddress(appendParameters(at, said)).length - '&c='.length, last = extra => [...said, ['c', 'v'.repeat(left + extra)]];
  const made = appendParameters(at, last(0));
  assert.equal(formatAddress(made).length, 8192);
  assert.deepEqual(parseAddress(formatAddress(made)), made);
  const { mock } = t.mock.method(globalThis, 'encodeURIComponent');
  for (const parameters of [last(1), [['a', '%'.repeat(3000)]], [['a', '报'.repeat(1000)]]]) {
    assert.equal(appendParameters(at, parameters), null);
    assert.equal(formatAddress({ ...at, parameters }), null);
  }
  // Of an address that has parameters: its own are not escaped either, one character too many or one parameter.
  assert.equal(appendParameters(appendParameters(at, said), last(1).slice(2)), null);
  assert.equal(appendParameters(appendParameters(at, Array(64).fill(['a', '1'])), [['a', '1']]), null);
  assert.deepEqual(appendParameters(appendParameters(at, said), last(0).slice(2)), made);
  assert.equal(mock.callCount(), 0);
});

test('nothing but an array of own pairs of own strings makes a parameter', () => {
  const at = parseAddress(AGENT), inherited = Object.setPrototypeOf(new Array(2), ['a', '1']);
  let reads = 0;
  const shifting = Object.defineProperty(['a', '1'], 1, { get: () => reads++ ? '\n' : '1' });
  const lists = { holes: [new Array(2)], half: [['a']], 'inherited halves': [inherited], getter: [shifting], object: [[new String('a'), '1']], triple: [['a', '1', '2']],
    'not a list': 'a=1', number: [['a', 1]], sparse: new Array(1), 'inherited pair': Object.setPrototypeOf(new Array(1), [['a', '1']]),
    'lone surrogate': [['a', '\ud800']], '65 pairs': Array(65).fill(['a', '1']), 'past the length, escaped': [['a', '%'.repeat(3000)]],
    'past the length, as it is': Array(3).fill(['a', 'v'.repeat(4000)]), huge: [['a', 'v'.repeat(50_000_000)]] };
  for (const [name, parameters] of Object.entries(lists)) {
    assert.equal(appendParameters(at, parameters), null, name);
    assert.equal(formatAddress({ ...at, parameters }), null, name);
  }
  assert.equal(reads, 0);
  // A list whose length is no count: read as none it would drop what it holds, asked again it could go past 64.
  let asked = 0;
  for (const length of [-1, NaN, 0.5, '1', { valueOf: () => asked++ ? 65 : 0 }]) {
    const parameters = new Proxy(Array(65).fill(['a', '1']), { get: (target, key) => key === 'length' ? length : target[key] });
    assert.equal(appendParameters(at, parameters), null, String(length));
    assert.equal(formatAddress({ ...at, parameters }), null, String(length));
  }
  // A length the proxy only says: the list is read at the length it holds, and a triple is no pair.
  const saying = (list, said) => new Proxy(list, { get: (target, key) => key === 'length' ? said : target[key] });
  const shortened = saying([['a', '1'], ['b', '2']], 1);
  assert.equal(formatAddress({ ...at, parameters: shortened }), `${AGENT}?a=1&b=2`, 'shortened list: formatted');
  assert.equal(formatAddress(appendParameters(at, shortened)), `${AGENT}?a=1&b=2`, 'shortened list: appended');
  const disguised = [saying(['a', '1', '2'], 2)];
  assert.equal(formatAddress({ ...at, parameters: disguised }), null, 'triple as a pair: formatted');
  assert.equal(appendParameters(at, disguised), null, 'triple as a pair: appended');
  assert.equal(appendParameters(parseAddress(`${AGENT}?a=1${'&a=1'.repeat(63)}`), [['a', '1']]), null);
  const { parameters, ...bare } = at;
  for (const [name, address] of Object.entries({ inherited: Object.create(at), 'inherited parameters': Object.assign(Object.create({ parameters: [['a', '1']] }), bare),
    'no parameters said': bare, 'query in the ID': { ...at, id: 'a?x=1' }, 'dots in the ID': { ...at, id: 'a..b' }, 'object for an ID': { ...at, id: new String(U) }, null: null, text: AGENT }))
    assert.equal(formatAddress(address), null, name);
});

test("Coda's own types: each protocol, alias and type once, every protocol of the host's in the table or said to have no address", () => {
  assert.deepEqual(BUILTIN_TYPES, vectors.types);
  assert.deepEqual(UNADDRESSABLE, vectors.unaddressable);
  assert.ok(isDeepFrozen(BUILTIN_TYPES) && isDeepFrozen(UNADDRESSABLE));
  assert.equal(BUILTIN_TYPES.length, 26);
  const traits = BUILTIN_TYPES.flatMap(type => type.traits.map(({ protocol }) => protocol)), aliases = BUILTIN_TYPES.flatMap(type => type.aliases);
  for (const all of [BUILTIN_TYPES.map(({ module, type }) => `${module}/${type}`), [...traits, ...UNADDRESSABLE], aliases.map(({ kind }) => kind), BUILTIN_TYPES.flatMap(type => type.interfaces)])
    assert.equal(new Set(all).size, all.length);
  // The backend's HOST_PROTOCOLS (assembly/host-protocols.mjs).
  const host = ['work-environment@3', 'agent-runtime@1', 'agent-runtime-gateway@1', 'agent-sandbox@1', 'thread@1', 'project@1', 'plugin@1', 'usage@1', 'accord@1', 'machine@1', 'macos@1',
    'control@1', 'inbox@1', 'resource-grant@1', 'agent-quota@1', 'shared-plugin@1', 'resource-sample@1', 'model-receiver@1', 'share-receiver@1', 'workflow@1', 'workflow@2', 'workflow-run@1', 'workflow-run@2', 'composer@1', 'submission@1', 'group@1'];
  const known = new Set([...host.map(name => `coda/${name}`), ...Object.keys(CORE_PROTOCOLS)]);
  assert.deepEqual([...known].sort(), [...new Set([...traits, ...aliases.map(({ protocol }) => protocol), ...UNADDRESSABLE])].sort());
  for (const { name, plural } of Object.values(CORE_PROTOCOLS)) if (plural) assert.ok(aliases.some(alias => alias.kind === plural && alias.protocol === name), name);
  for (const protocol of known) assert.equal(parseReference(`coda://${protocolShortName(protocol)}/${U}`).protocol, protocol);
});

test('records of addresses: a built-in ID or none', () => {
  for (const { name, address, protocol, record } of vectors.records) {
    const got = recordOf(parseAddress(address), protocol);
    assert.deepEqual(got, record, name);
    assert.ok(isDeepFrozen(got), name);
  }
  for (const { module, type, traits } of BUILTIN_TYPES) for (const { protocol } of traits) {
    assert.deepEqual(recordOf(parseAddress(`coda://coda.${module}/${type}/${U}`), protocol), { kind: protocol, id: U });
    assert.equal(recordOf(parseAddress(`coda://coda.${module}/${type}/local`), protocol), null);
  }
});

// The alias names one protocol, version 1's, as it always has; what it refers to is read by its address, whichever version a host keeps.
test('a workflow run by its older reference is a record of either version', () => {
  const old = `coda://workflow-runs/${U}`, reference = parseReference(old);
  assert.equal(reference.protocol, 'coda/workflow-run@1');
  assert.equal(formatAddress(reference.address), `coda://coda.workflow/run/${U}`);
  for (const each of [reference, parseReference(`coda://coda.workflow/run/${U}`), parseReference(`coda://${protocolShortName('coda/workflow-run@2')}/${U}`)]) {
    for (const protocol of ['coda/workflow-run@1', 'coda/workflow-run@2']) assert.deepEqual(recordOf(each.address, protocol), { kind: protocol, id: U });
    assert.equal(recordOf(each.address, 'coda/workflow@2'), null);
  }
  // It is a reference and no address: read as one it is refused, as before.
  assert.equal(parseAddress(old), null);
});

test('ticket scopes: those told apart, and null for the rest', () => {
  for (const { name, text, scope } of vectors.scopes) {
    const got = decodeScope(text);
    assert.deepEqual(got, scope, name);
    assert.ok(isDeepFrozen(got), name);
  }
});

// What the backend's entries do, made of `recordOf` alone: the record first, then the string a ticket is signed for.
test('replays: a ticket signed before is good for the older reference and the address of one object, and of no other', () => {
  const resourceOf = { thread: ({ id }) => `coda://threads/${id}`, run: ({ id }) => `coda://workflow-runs/${id}`, project: ({ id }) => `coda://projects/${id}`, record: ({ kind, id }) => `coda://${kind}/${id}` };
  for (const { name, entry, protocol, text, resource, signed, passes } of failures.replays) {
    const record = recordOf(parseReference(text, options).address, protocol), got = record && resourceOf[entry](record);
    assert.equal(got, resource, name);
    assert.equal(got !== null && signed.includes(got), passes, name);
  }
});
