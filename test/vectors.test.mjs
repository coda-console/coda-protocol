// The shared test vectors in vectors/ that the backend and the clients each check themselves against: every vector is
// exported by the package, conforms to its schema (itself a valid draft 2020-12 schema), and holds up on its own: JCS and the
// invitation envelope are run through the reference implementation below (node:crypto), the other vectors through their rules.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import pkg from '../package.json' with { type: 'json' };

const NAMES = ['timeline-kinds', 'jcs', 'friend-invite-seal', 'composer-protocol', 'telemetry-gap', 'view-bridge', 'friend-resource-grant'];
const read = file => JSON.parse(readFileSync(new URL(`../vectors/${file}`, import.meta.url), 'utf8'));
const vector = Object.fromEntries(NAMES.map(name => [name, read(`${name}.json`)]));
const fail = message => { throw new Error(message); };
const ajv = () => new Ajv({ allErrors: true, strict: true, logger: { log() {}, warn: fail, error: fail } });

test('every vector is exported, is a file of the package, and conforms to its schema', async () => {
  assert.equal(pkg.exports['./vectors/*'], './vectors/*');
  assert.ok(pkg.files.includes('vectors'));
  const checker = ajv();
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

// What friend-resource-grant says of the package's definitions is checked against them in protocol.test.mjs; here, what it says of itself.
test('friend resource grant: the delegated friend is DelegatedFriend, and only one with rootAuthor can be a grant\'s subject', () => {
  const { delegatedFriend: { schema, valid, invalid } } = vector['friend-resource-grant'];
  // the fields of DelegatedFriend in plugin.d.mts, the optional ones (`?`) not required
  const declared = readFileSync(new URL('../plugin.d.mts', import.meta.url), 'utf8').match(/export interface DelegatedFriend \{([^}]*)\}/)[1];
  const fields = [...declared.matchAll(/readonly (\w+)(\??): string;/g)];
  assert.deepEqual(Object.keys(schema.properties), fields.map(([, name]) => name));
  assert.deepEqual(schema.required, fields.filter(([, , optional]) => !optional).map(([, name]) => name));
  const validate = ajv().compile(schema);
  for (const { name, friend, grantSubject } of valid) {
    assert.equal(validate(friend), true, `${name}: ${JSON.stringify(validate.errors)}`);
    assert.equal(grantSubject, Object.hasOwn(friend, 'rootAuthor'), name);
  }
  assert.ok(valid.some(({ grantSubject }) => grantSubject) && valid.some(({ grantSubject }) => !grantSubject), 'a personal root identity and a bare machine binding');
  for (const { name, friend } of invalid) assert.equal(validate(friend), false, name);
});
