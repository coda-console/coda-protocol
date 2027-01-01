// The shared test vectors in vectors/ that the backend and the clients each check themselves against: every vector is
// exported by the package, conforms to its schema (itself a valid draft 2020-12 schema), and holds up on its own: JCS and the
// invitation envelope are run through the reference implementation below (node:crypto), the other vectors through their rules.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import { manifestProblem } from '../validate.mjs';
import { agentMessageProblem, agentValueProblem } from '../agent.mjs';
import pkg from '../package.json' with { type: 'json' };
import { RUNTIME_CATALOG_FIELDS, CORE_PROTOCOLS, RESOURCE_GRANT_PROTOCOL, SESSION_PROTOCOL, SHARE_RECEIVER_PROTOCOL, compileFriendConditions, definitionProblem, invocationRequestProblem, invocationResponseProblem, ownedProtocolsProblem } from '../protocol.mjs';

const NAMES = ['timeline-kinds', 'jcs', 'friend-invite-seal', 'composer-protocol', 'telemetry-gap', 'view-bridge', 'friend-resource-grant', 'friend-share', 'session-attachments', 'session-interactions', 'resource-calls', 'agent-runtime', 'work-environment', 'work-environment-blueprint', 'work-environment-v4', 'timer-target', 'environment-changes-v2', 'workflow-v2', 'address', 'address-failures', 'capabilities', 'live-usage'];
const read = file => JSON.parse(readFileSync(new URL(`../vectors/${file}`, import.meta.url), 'utf8'));
const vector = Object.fromEntries(NAMES.map(name => [name, read(`${name}.json`)]));
const fail = message => { throw new Error(message); };
const ajv = () => new Ajv({ allErrors: true, strict: true, logger: { log() {}, warn: fail, error: fail } });

test('every vector is exported, is a file of the package, and conforms to its schema', async () => {
  assert.equal(pkg.exports['./vectors/*'], './vectors/*');
  assert.ok(pkg.files.includes('vectors'));
  assert.deepEqual(readdirSync(new URL('../vectors/', import.meta.url)).filter(file => file.endsWith('.schema.json')).sort(), NAMES.map(name => `${name}.schema.json`).sort());
  const checker = ajv().addSchema(read('../client/common.schema.json'));
  for (const name of NAMES) {
    const exported = await import(`@coda-console/protocol/vectors/${name}.json`, { with: { type: 'json' } });
    assert.deepEqual(exported.default, vector[name], name);
    const schema = read(`${name}.schema.json`);
    assert.equal(checker.validateSchema(schema), true, `${name}: ${checker.errorsText()}`);
    assert.equal(schema.$id, `https://coda.pub/vectors/${name}.schema.json`);
    const validate = checker.compile(schema);
    assert.equal(validate(vector[name]), true, `${name}: ${checker.errorsText(validate.errors)}`);
  }
});

test('timeline kinds: what is stored and what the history pages add are apart', () => {
  const { stored, derived } = vector['timeline-kinds'];
  assert.ok(stored.includes('agent_message') && stored.includes('user_message'));
  assert.deepEqual(stored.filter(kind => derived.includes(kind)), []);
});

// RFC 8785 for JSON data: object keys by UTF-16 code units, strings and numbers as ECMAScript writes them, a lone surrogate refused.
function jcs(value) {
  if (Array.isArray(value)) return `[${value.map(jcs).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map(key => `${jcs(key)}:${jcs(value[key])}`).join(',')}}`;
  if (typeof value === 'string' && !value.isWellFormed()) throw new TypeError('a lone surrogate has no canonical form');
  if (typeof value === 'number' && !Number.isFinite(value)) throw new TypeError('NaN and Infinity have no canonical form');
  return JSON.stringify(value);
}

test('JCS: each input canonicalizes to its output, and the ones with no canonical form are refused', () => {
  const { canonicalize, reject } = vector.jcs;
  for (const { name, json, jcs: expected } of canonicalize) {
    assert.equal(jcs(JSON.parse(json)), expected, name);
    assert.equal(jcs(JSON.parse(expected)), expected, `${name}: the output is its own canonical form`);
  }
  for (const { name, json } of reject) assert.throws(() => jcs(JSON.parse(json)), TypeError, name);
  for (const want of ['1e+21', '1.23e-18', '5e-324']) assert.ok(canonicalize.some(({ jcs: written }) => written === want), want);
});

// The invitation envelope: X25519, HKDF-SHA256, AES-256-GCM, as the vectors' schema describes.
const hex = text => Buffer.from(text, 'hex');
const strict = text => {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  const bytes = Buffer.from(text, 'base64url');
  return bytes.toString('base64url') === text ? bytes : null;
};
const privateKey = raw => crypto.createPrivateKey({ key: Buffer.concat([hex('302e020100300506032b656e04220420'), raw]), format: 'der', type: 'pkcs8' });
const publicOf = raw => Buffer.from(crypto.createPublicKey(privateKey(raw)).export({ format: 'jwk' }).x, 'base64url');
const publicKey = raw => crypto.createPublicKey({ key: { kty: 'OKP', crv: 'X25519', x: raw.toString('base64url') }, format: 'jwk' });
// The shared secret with a recipient's public key, or null where nothing may be sealed to it.
function agree(ephemeral, recipient) {
  const raw = strict(recipient);
  if (raw === null || raw.length !== 32) return null;
  let shared;
  try { shared = crypto.diffieHellman({ privateKey: privateKey(ephemeral), publicKey: publicKey(raw) }); } catch { return null; }
  return shared.some(byte => byte !== 0) ? shared : null;
}
const keyOf = (shared, salt, info) => Buffer.from(crypto.hkdfSync('sha256', shared, salt, Buffer.from(info), 32));
function open({ header, ciphertext, tag }, recipient, info) {
  const shared = crypto.diffieHellman({ privateKey: privateKey(recipient), publicKey: publicKey(strict(header.epk)) });
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyOf(shared, strict(header.salt), info), strict(header.nonce));
  decipher.setAAD(Buffer.from(jcs(header)));
  decipher.setAuthTag(strict(tag));
  return JSON.parse(Buffer.concat([decipher.update(strict(ciphertext)), decipher.final()]).toString('utf8'));
}

test('friend invitation envelope: each seals byte for byte and opens to its invitation; changed ones and weak keys are refused', () => {
  const { info, seal, refuse, weakRecipientKeys, base64url } = vector['friend-invite-seal'];
  assert.match(vector['friend-invite-seal'].testOnly, /testing only/);
  const known = seal.find(({ plaintext }) => Object.keys(plaintext).length === 0);
  assert.deepEqual([known.envelope.ciphertext, known.envelope.tag], ['t1M', 'yhoFZn3rojp0RXirKddi0Q'], 'the empty invitation under the RFC 7748 keys');
  for (const { name, recipientPrivateKey, ephemeralPrivateKey, plaintext, sharedSecret, key, aad, plaintextJcs, envelope } of seal) {
    const { header } = envelope, recipient = hex(recipientPrivateKey), ephemeral = hex(ephemeralPrivateKey);
    assert.equal(header.recipientPublicKey, publicOf(recipient).toString('base64url'), name);
    assert.equal(header.epk, publicOf(ephemeral).toString('base64url'), name);
    const shared = agree(ephemeral, header.recipientPublicKey);
    assert.equal(shared.toString('hex'), sharedSecret, name);
    assert.equal(keyOf(shared, strict(header.salt), info).toString('hex'), key, name);
    assert.equal(jcs(header), aad, name);
    assert.equal(jcs(plaintext), plaintextJcs, name);
    const cipher = crypto.createCipheriv('aes-256-gcm', hex(key), strict(header.nonce));
    cipher.setAAD(Buffer.from(aad));
    const sealed = Buffer.concat([cipher.update(Buffer.from(plaintextJcs)), cipher.final()]);
    assert.deepEqual({ ciphertext: sealed.toString('base64url'), tag: cipher.getAuthTag().toString('base64url') }, { ciphertext: envelope.ciphertext, tag: envelope.tag }, name);
    assert.deepEqual(open(envelope, recipient, info), plaintext, name);
  }
  for (const { name, recipientPrivateKey, envelope } of refuse) assert.throws(() => open(envelope, hex(recipientPrivateKey), info), name);
  const ephemeral = hex(seal[0].ephemeralPrivateKey);
  for (const { name, recipientPublicKey } of weakRecipientKeys) assert.equal(agree(ephemeral, recipientPublicKey), null, name);
  for (const { text, hex: bytes } of base64url.accept) assert.equal(strict(text)?.toString('hex'), bytes, text);
  for (const text of base64url.reject) assert.equal(strict(text), null, JSON.stringify(text));
});

test('composer protocol: each section holds records of its own kind', () => {
  for (const [kind, records] of Object.entries(vector['composer-protocol'])) for (const record of records) assert.equal(record.kind, kind);
});

test('composer vectors and HTTP share one submission record, including refusal after acceptance', () => {
  const common = read('../client/common.schema.json'), schema = read('composer-protocol.schema.json');
  const op = read('../client/http.json').operations.find(o => o.id === 'submissions');
  const checker = ajv().addSchema(common), listing = checker.compile(schema), answer = checker.compile(op.response.schema);
  assert.deepEqual(op.response.schema, { $ref: common.$id + '#/$defs/submissionRecord' });
  assert.equal(schema.$ref, common.$id + '#/$defs/composerListing');
  assert.equal(common.$defs.composerListing.properties['coda/submission@1'].$ref, '#/$defs/submissionRecords');
  assert.equal(common.$id + common.$defs.submissionRecords.items.$ref, op.response.schema.$ref);
  const accepts = record => {
    const valid = listing({ ...vector['composer-protocol'], 'coda/submission@1': [record] });
    assert.equal(valid, answer(record));
    return valid;
  };
  for (const { response } of op.examples.filter(e => e.response.status === 200)) assert.ok(accepts(response.body));
  for (const name of ['首投停用', '续投停用']) {
    const { response: { status, body } } = op.examples.find(e => e.name === name);
    assert.equal(status, 200);
    assert.equal(body.spec.thread === null, name === '首投停用');
    const [result] = body.status.results;
    assert.equal(result.state, 'refused');
    assert.equal(result.inputId, null);
    assert.equal(result.code, 'invalid_state');
    assert.ok(!Object.hasOwn(result, 'thread'));
    assert.deepEqual(result.workEnvironment, body.spec.workEnvironment);
    assert.deepEqual(result.target, body.spec.defaultTarget);
    for (const change of [{ code: undefined }, { message: undefined }, { inputId: 'wrong' }, { state: 'done', inputId: 'i', views: [] }])
      assert.ok(!accepts({ ...body, status: { ...body.status, results: [{ ...result, ...change }] } }));
  }
});

test('telemetry gap: the event schema takes every valid sample and no invalid one', () => {
  const { receivedAt, event, valid, invalid } = vector['telemetry-gap'];
  // What the service believes of a clock at receivedAt (telemetry/server.mjs): a week back, a day ahead; and an ID once.
  const DAY = 86400_000, ids = [...valid, ...invalid].map(({ event: sample }) => sample.id);
  for (const { name, event: sample } of [...valid, ...invalid]) assert.ok(sample.at >= receivedAt - 7 * DAY && sample.at <= receivedAt + DAY, `${name}: at`);
  assert.equal(new Set(ids).size, ids.length, 'every sample has an ID of its own');
  const validate = ajv().compile(event);
  for (const { name, event: sample } of valid) assert.equal(validate(sample), true, `${name}: ${JSON.stringify(validate.errors)}`);
  for (const { name, event: sample } of invalid) assert.equal(validate(sample), false, name);
  assert.deepEqual(event.properties.reason.enum.toSorted(), ['between', 'estimate', 'other', 'released', 'retainedShrink', 'width']);
  assert.deepEqual(event.properties.held.enum.toSorted(), ['anchor', 'turn']);
  for (const reason of event.properties.reason.enum) assert.ok(validate({ ...valid[0].event, reason }), reason);
});

test('view bridge: levels ascend, each member comes in once, and every stable window.coda member is one', () => {
  const { apiLevel, levels } = vector['view-bridge'];
  const numbers = levels.map(({ level }) => level), members = levels.flatMap(({ members }) => members);
  assert.deepEqual(numbers, [...new Set(numbers)].sort((a, b) => a - b));
  assert.ok(numbers.at(-1) <= apiLevel);
  assert.equal(new Set(members).size, members.length);
  const stable = read('../stable/view.json').entries.map(({ path }) => path).filter(path => path.startsWith('window.coda.'));
  assert.ok(stable.length > 0);
  for (const path of stable) assert.ok(members.includes(path), path);
});

const { definitions, requests, responses } = vector['resource-calls'];
const observe = definition => ({ id: 'observe', name: 'observe', version: '1.0.0', contributes: { protocols: [definition] } });

test('resourceCapabilities: only single operations without conditions or streams', () => {
  for (const definition of definitions.valid) {
    assert.equal(manifestProblem(observe(definition)), null);
    assert.equal(definitionProblem(definition), null);
    assert.equal(ownedProtocolsProblem(observe(definition)), null);
  }
  for (const definition of definitions.invalid) {
    assert.notEqual(manifestProblem(observe(definition)), null);
    assert.notEqual(definitionProblem(definition), null);
  }
});

for (const { definition, at } of definitions.semanticInvalid) test(`resourceCapabilities: reject at ${at}`, () => {
  assert.equal(manifestProblem(observe(definition)), null);
  assert.ok(definitionProblem(definition)?.startsWith(`协议定义.${at}：`));
  assert.ok(ownedProtocolsProblem(observe(definition))?.startsWith(`contributes.protocols[0].${at}：`));
});

test('lookupOnly: only an empty object on lookup, ordinary response envelopes', () => {
  for (const request of requests.valid) assert.equal(invocationRequestProblem(request), null);
  for (const request of requests.invalid) assert.notEqual(invocationRequestProblem(request), null);
  for (const response of responses) assert.equal(invocationResponseProblem(response), null);
  assert.deepEqual(responses.map(({ result }) => result.status), ['pending', 'completed', 'failed', 'unknown']);
});

// What friend-resource-grant says of the package's definitions is checked against them in protocol.test.mjs; here, what it says of itself.
// The keys of a binding as the host checks them (receiveDelegation): the author verified is the binding's, and a personal binding's
// rootAuthor is that key too, a bare machine binding's machine.
const bound = ({ machine, bindingAuthor, author, ...friend }) =>
  author === bindingAuthor && (Object.hasOwn(friend, 'rootAuthor') ? friend.rootAuthor === author : author === machine);

test('friend resource grant: the delegated friend is DelegatedFriend, its keys bound, and only one with rootAuthor can be a grant\'s subject', () => {
  const { delegatedFriend: { schema, valid, invalid, semanticInvalid } } = vector['friend-resource-grant'];
  // the fields of DelegatedFriend in plugin.d.mts, the optional ones (`?`) not required
  const declared = readFileSync(new URL('../plugin.d.mts', import.meta.url), 'utf8').match(/export interface DelegatedFriend \{([^}]*)\}/)[1];
  const fields = [...declared.matchAll(/readonly (\w+)(\??): string;/g)];
  assert.deepEqual(Object.keys(schema.properties), fields.map(([, name]) => name));
  assert.deepEqual(schema.required, fields.filter(([, , optional]) => !optional).map(([, name]) => name));
  const validate = ajv().compile(schema);
  for (const { name, friend, grantSubject } of valid) {
    assert.equal(validate(friend), true, `${name}: ${JSON.stringify(validate.errors)}`);
    assert.equal(bound(friend), true, name);
    assert.equal(grantSubject, Object.hasOwn(friend, 'rootAuthor'), name);
  }
  assert.ok(valid.some(({ grantSubject }) => grantSubject) && valid.some(({ grantSubject }) => !grantSubject), 'a personal root identity and a bare machine binding');
  for (const { name, friend } of invalid) assert.equal(validate(friend), false, name);
  // every field there and well formed, yet the keys not bound: the shape takes them, the binding does not
  for (const { name, friend } of semanticInvalid) {
    assert.equal(validate(friend), true, `${name}: ${JSON.stringify(validate.errors)}`);
    assert.equal(bound(friend), false, name);
  }
  const unbound = semanticInvalid.map(({ friend }) => friend), personal = unbound.filter(friend => Object.hasOwn(friend, 'rootAuthor'));
  const bare = unbound.filter(friend => !Object.hasOwn(friend, 'rootAuthor'));
  assert.ok(personal.some(({ rootAuthor, author }) => rootAuthor !== author), 'rootAuthor apart from author');
  assert.ok(personal.some(({ author, bindingAuthor }) => author !== bindingAuthor), 'with rootAuthor, author apart from bindingAuthor');
  assert.ok(bare.some(({ author, machine }) => author !== machine) && bare.some(({ author, bindingAuthor }) => author !== bindingAuthor), 'a bare machine binding not bound');
});

test('friend resource grant: each grant names a capability its kind declares, with conditions where and only where declared and fitting; the semantic negatives pass the wire and break that', () => {
  const { delegatedFriend, testProtocols, resourceGrant } = vector['friend-resource-grant'];
  for (const definition of testProtocols) assert.equal(definitionProblem(definition), null, definition.name);
  const kinds = new Map([...Object.values(CORE_PROTOCOLS), ...testProtocols].map(definition => [definition.name, definition]));
  const checker = ajv();
  const wire = Object.fromEntries(Object.entries(RESOURCE_GRANT_PROTOCOL.operations).map(([name, { input, result }]) => [name, { input: checker.compile(input), result: checker.compile(result) }]));
  // what names a capability: an issue request and the grants a result holds; an update-scope input is of the grant with its grantId
  const grantsOf = (operation, value) => operation === 'list' ? value.grants : operation === 'lookup-request' ? [value.outcome?.result].filter(Boolean) : [value];
  const named = (operation, side, value) => side === 'result' ? grantsOf(operation, value) : ['issue', 'update-scope'].includes(operation) ? [value] : [];
  const byId = new Map();
  for (const [operation, { result }] of Object.entries(resourceGrant)) for (const { name, value } of result.valid) for (const grant of grantsOf(operation, value)) {
    const { resource, subject, capability } = byId.get(grant.grantId) ?? grant;
    assert.deepEqual({ resource, subject, capability }, { resource: grant.resource, subject: grant.subject, capability: grant.capability }, `${operation}: ${name}: one grant per grantId`);
    byId.set(grant.grantId, grant);
  }
  // null when the kind declares the capability, and conditions are given where, and only where, it declares them, and fit; an
  // update-scope input (no resource: a change to the grant with its grantId) may leave them out, kept as they were; else what is wrong
  // a model service of the host's own (a kind of modelKind) has no definition here: the host declares its capabilities, such as model-use
  const modelKinds = RESOURCE_GRANT_PROTOCOL.operations.issue.input.$defs.modelKind.enum;
  const capabilityProblem = value => {
    const change = !Object.hasOwn(value, 'resource');
    const { resource: { kind }, capability } = change ? byId.get(value.grantId) : value;
    if (modelKinds.includes(kind)) return null;
    const declared = kinds.get(kind)?.friendCapabilities ?? {};
    if (!Object.hasOwn(declared, capability)) return `${kind} declares no capability ${capability}`;
    const { conditions } = declared[capability];
    if (!Object.hasOwn(value, 'conditions')) return conditions === undefined || change ? null : `${capability} declares conditions, and none are given`;
    if (conditions === undefined) return `${capability} declares no conditions`;
    return compileFriendConditions(conditions)(value.conditions) ? null : `the conditions do not fit those of ${capability}`;
  };
  const rootAuthors = new Set(delegatedFriend.valid.filter(({ grantSubject }) => grantSubject).map(({ friend }) => friend.rootAuthor));
  for (const [operation, sides] of Object.entries(resourceGrant)) for (const side of ['input', 'result']) {
    const check = wire[operation][side];
    for (const { name, value } of sides[side].valid) {
      assert.equal(check(value), true, `${operation}.${side}: ${name}: the wire`);
      for (const item of named(operation, side, value)) {
        assert.equal(capabilityProblem(item), null, `${operation}.${side}: ${name}: the kind`);
        if (item.subject?.kind === 'rootAuthor') assert.ok(rootAuthors.has(item.subject.key), `${operation}.${side}: ${name}: a friend's rootAuthor`);
      }
    }
    for (const { name, value } of sides[side].semanticInvalid ?? []) {
      assert.equal(check(value), true, `${operation}.${side}: ${name}: the wire takes it`);
      assert.ok(named(operation, side, value).some(item => capabilityProblem(item) !== null), `${operation}.${side}: ${name}: the kind does not`);
    }
  }
  const all = side => Object.entries(resourceGrant).flatMap(([operation, sides]) => ['input', 'result'].flatMap(at => (sides[at][side] ?? []).flatMap(({ value }) => named(operation, at, value))));
  assert.ok(all('valid').some(item => Object.hasOwn(item, 'conditions')), 'a grant with conditions its capability declares');
  assert.ok(all('semanticInvalid').some(({ capability, conditions }) => capability === 'session-read' && conditions !== undefined), 'session-read with conditions');
  // restricted-exec declares conditions: issued or held without them it is refused; an update-scope that leaves them out is taken
  const bare = (operation, side, kind) => (resourceGrant[operation][side][kind] ?? []).some(({ value }) => named(operation, side, value)
    .some(item => (Object.hasOwn(item, 'resource') ? item : byId.get(item.grantId)).capability === 'restricted-exec' && !Object.hasOwn(item, 'conditions')));
  assert.ok(bare('issue', 'input', 'semanticInvalid') && bare('issue', 'result', 'semanticInvalid'), 'restricted-exec issued and held without conditions');
  assert.ok(bare('update-scope', 'input', 'valid'), 'an update-scope of a restricted-exec grant that leaves its conditions out');
});

test('friend resource grant: grant-2 is issued, its scope updated and revoked in turn, each result what its request asked, later than the one before', () => {
  const { resourceGrant } = vector['friend-resource-grant'];
  const values = (operation, side) => resourceGrant[operation][side].valid.map(({ value }) => value);
  const only = list => { assert.equal(list.length, 1); return list[0]; };
  const ofGrant = (operation, side) => only(values(operation, side).filter(({ grantId }) => grantId === 'grant-2'));
  // the grant apart from what each step writes anew: when it changed, and how it is shown
  const kept = ({ updatedAt, display, ...grant }) => grant;
  const issued = ofGrant('issue', 'result');
  const request = only(values('issue', 'input').filter(({ resource, subject, capability }) =>
    isDeepStrictEqual({ resource, subject, capability }, { resource: issued.resource, subject: issued.subject, capability: issued.capability })));
  assert.deepEqual(Object.fromEntries(Object.keys(request).map(key => [key, issued[key]])), request, 'issued as requested');
  assert.deepEqual([issued.state, issued.updatedAt], ['active', issued.createdAt]);
  // update-scope: what it gives is the new value, the rest as it was
  const change = ofGrant('update-scope', 'input'), changed = ofGrant('update-scope', 'result');
  assert.ok(Object.hasOwn(change, 'conditions'));
  assert.deepEqual(kept(changed), { ...kept(issued), ...change });
  assert.ok(changed.updatedAt > issued.updatedAt);
  // revoke: the grant as changed, revoked later
  assert.deepEqual(ofGrant('revoke', 'input'), { grantId: 'grant-2' });
  const revoked = ofGrant('revoke', 'result');
  assert.deepEqual(kept(revoked), { ...kept(changed), state: 'revoked', revokedAt: revoked.revokedAt });
  assert.ok(revoked.revokedAt > changed.updatedAt && revoked.updatedAt > changed.updatedAt);
  // a lookup found for it answers the step it looked up
  const step = { issue: issued, 'update-scope': changed, revoke: revoked };
  for (const { operation, outcome } of values('lookup-request', 'result'))
    if (outcome?.result?.grantId === 'grant-2') assert.deepEqual(outcome.result, step[operation], operation);
});

// as the host compiles a protocol's schemas
const compile = schema => new Ajv({ allErrors: true, strict: true, strictTypes: false, strictRequired: false }).compile(schema);
const takes = (check, { valid, invalid }, wrap = value => value) => {
  for (const { name, value } of valid) assert.equal(check(wrap(value)), true, name);
  for (const { name, value } of invalid) assert.equal(check(wrap(value)), false, name);
};

test('friend share: a reference is read by who accepts it, and by the rest as text the schema before references takes; the receiver answers by its schemas', () => {
  const { session, shareReceiver } = vector['friend-share'];
  const { read, post } = SESSION_PROTOCOL.operations;
  const input = compile(read.input), result = compile(read.result), posted = compile(post.input);
  takes(input, session.read.input);
  takes(result, session.part, part => ({ messages: [{ id: 'm', cursor: 'c', sender: 'u', text: '', parts: [part] }], cursor: 'c', more: false }));
  takes(posted, session.part, part => ({ text: '', parts: [part] }));
  // the result as 6.93.0 has it: without the reference part and attachments
  const old = structuredClone(read.result);
  delete old.properties.attachments;
  delete old.properties.interactions;
  old.$defs.part.oneOf = old.$defs.part.oneOf.filter(({ properties }) => properties.type.const !== 'reference');
  assert.equal(old.$defs.part.oneOf.length, read.result.$defs.part.oneOf.length - 1);
  const before = compile(old), { accepted, plain } = session.exchange;
  for (const { input: asked, result: answer } of [accepted, plain]) assert.ok(input(asked) && result(answer));
  assert.equal(before(plain.result), true);
  assert.equal(before(accepted.result), false);
  const [{ parts, ...rest }] = accepted.result.messages, { title, machine } = parts.find(({ type }) => type === 'reference');
  assert.deepEqual(plain.result.messages, [rest]);
  assert.ok(rest.text.includes(`@${title} · ${machine}`));

  assert.equal(definitionProblem(SHARE_RECEIVER_PROTOCOL), null);
  assert.ok(!Object.hasOwn(CORE_PROTOCOLS, SHARE_RECEIVER_PROTOCOL.name));
  const { status, ...operations } = shareReceiver;
  assert.deepEqual(Object.keys(operations), Object.keys(SHARE_RECEIVER_PROTOCOL.operations));
  takes(compile(SHARE_RECEIVER_PROTOCOL.status), status);
  for (const [name, sides] of Object.entries(operations)) for (const side of ['input', 'result'])
    takes(compile(SHARE_RECEIVER_PROTOCOL.operations[name][side]), sides[side]);
});

test('session attachments: what a conversation takes is told to who asks for it, and the rest get what the schema before it takes', () => {
  const { exchange, ...sides } = vector['session-attachments'], { read } = SESSION_PROTOCOL.operations;
  const input = compile(read.input), result = compile(read.result);
  takes(input, sides.input);
  takes(result, sides.result);
  const { attachments: _, interactions: __, ...properties } = read.result.properties, before = compile({ ...read.result, properties });
  for (const [name, { input: asked, result: answer }] of Object.entries(exchange)) {
    assert.ok(input(asked) && result(answer), name);
    const wanted = Boolean(asked.accept?.includes('attachments'));
    assert.equal(Object.hasOwn(answer, 'attachments'), wanted, name);
    assert.equal(before(answer), !wanted, name);
  }
});

test('session interactions: who asks for them gets them, the rest get what the schema before them takes; a change posts no text', () => {
  const { exchange, ...sides } = vector['session-interactions'], { read, post } = SESSION_PROTOCOL.operations;
  const input = compile(read.input), result = compile(read.result), posted = compile(post.input);
  takes(input, sides.input);
  takes(result, sides.result);
  takes(posted, sides.post);
  const old = structuredClone(read.result), { message } = old.$defs;
  delete old.properties.interactions;
  for (const key of ['quote', 'recalled', 'reactions']) delete message.properties[key];
  delete message.properties.about.properties.reactions;
  const before = compile(old);
  for (const { name, value } of sides.result.valid) assert.equal(before(value), false, name);
  for (const [name, { input: asked, result: answer }] of Object.entries(exchange)) {
    assert.ok(input(asked) && result(answer), name);
    assert.equal(before(answer), !asked.accept?.includes('interactions'), name);
  }
  const { about: _, ...properties } = post.input.properties, { dependentSchemas: __, ...rest } = post.input;
  const postedBefore = compile({ ...rest, properties });
  for (const { name, value } of sides.post.valid) assert.equal(postedBefore(value), !value.about, name);
});

test('runtime metadata: each field is independently valid or invalid, regardless of readiness to execute', () => {
  const checks = Object.fromEntries(Object.entries(RUNTIME_CATALOG_FIELDS).map(([name, schema]) => [name, ajv().compile(schema)]));
  for (const { name, field, value, valid } of vector['agent-runtime'].cases)
    assert.equal(checks[field](value), valid, name);
});

// What is left of the live figure `held` once the batch report `given` is booked: as much is taken off as was booked, each count by itself — the
// same identity in the same ten minutes (UTC) first, then the same identity's other times, the earliest first, then the rest.
const COUNTS = ['inputTokens', 'outputTokens', 'cachedReadTokens', 'cachedWriteTokens'];
const rowsOf = usage => usage.breakdown ?? [usage];
function less(held, given) {
  const left = rowsOf(held).map(row => ({ ...row })), due = rowsOf(given).map(row => ({ ...row }));
  const who = row => JSON.stringify(['model', 'service', 'asked', 'served'].map(key => row[key] ?? null)), slot = ({ at }) => at && Math.floor(Date.parse(at) / 600_000);
  const near = [(a, b) => who(a) === who(b) && slot(a) === slot(b), (a, b) => who(a) === who(b), () => true];
  for (const same of near) for (const row of due) for (const one of left.filter(one => same(one, row))) for (const count of COUNTS) {
    const taken = Math.min(row[count] ?? 0, one[count] ?? 0);
    if (taken) { row[count] -= taken; one[count] -= taken; }
  }
  const rest = left.filter(row => COUNTS.some(count => row[count] > 0));
  return !rest.length ? null : held.breakdown ? { breakdown: rest } : rest[0];
}
const sumOf = usage => usage === null ? 0 : rowsOf(usage).reduce((sum, row) => sum + COUNTS.reduce((all, count) => all + (row[count] ?? 0), 0), 0);

test('live usage: a later figure replaces the one before, and booking a batch report takes as much off what is in hand', () => {
  const { values, held } = vector['live-usage'];
  for (const { name, value, valid } of values) assert.equal(agentValueProblem('live-usage.json', value) === null, valid, name);
  for (const { name, steps } of held) {
    let inHand = null;
    for (const [at, { receive, exit, held: expected }] of steps.entries()) {
      let given;
      if (exit) inHand = null;
      else if (receive.method === undefined) given = 'error' in receive ? receive.error.data?._meta?.coda?.usage : receive.result.usage;
      else if (receive.method === '_coda/wait') {
        assert.equal(agentMessageProblem(receive.method, receive.params), null, name);
        given = receive.params.usage;
      } else {
        assert.equal(receive.method, 'session/update', name);
        const { sessionId, update } = receive.params, coda = update._meta?.coda;
        if (sessionId === 's1' && update.sessionUpdate === 'session_info_update' && coda && Object.hasOwn(coda, 'liveUsage') &&
            agentValueProblem('live-usage.json', coda.liveUsage) === null) inHand = coda.liveUsage;
      }
      if (given !== undefined && agentValueProblem('prompt-usage.json', given) === null) {
        const before = sumOf(inHand);
        if (inHand !== null) inHand = less(inHand, given);
        // What is booked and what is in hand come to as much as before, unless more is booked than was in hand.
        assert.equal(sumOf(inHand) + sumOf(given), Math.max(before, sumOf(given)), `${name}：第 ${at + 1} 步入账前后总数不变`);
      }
      if (expected !== null) assert.equal(agentValueProblem('prompt-usage.json', expected), null, name);
      assert.deepEqual(inHand, expected, `${name}：第 ${at + 1} 步`);
    }
  }
});
