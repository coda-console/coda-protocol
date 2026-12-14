import assert from 'node:assert/strict';
import { test } from 'node:test';
import schema from '../client/hosted-auth.schema.json' with { type: 'json' };
import vectors from '../vectors/hosted-workbench-v1.json' with { type: 'json' };
import { definitions, jcs, sha256, signature, signingText, verifies } from './signed-vectors.mjs';

const valid = definitions(schema);
const cases = Object.fromEntries(vectors.auth.map(c => [c.name, c]));
const { input: { keys, qr }, expected: { binding } } = cases.invite;
const { subject, ownerRoot, machine } = binding;
const domains = {
  invite: 'coda:hosted-invite:1\n', bind: 'coda:hosted-bind:1\n', proof: 'coda:person-proof:1\n',
  cert: 'accord:cert:1\n', hello: 'coda:hosted-hello:1\n'
};
const wire = value => Buffer.from(jcs(value)).toString('base64url');
const matches = (value, fields) => fields.every(field => value[field] === binding[field]);
const pair = ['holder', 'ownerRoot', 'machine', 'peerNode', 'subject', 'roundId'];
const nodesFit = value => [value.peerNode, value.clientNode].every(node => !node || Buffer.byteLength(node) <= 128);
const signedBy = (name, value, author) => verifies(author, signingText(domains[name], value), value.sig);

function checkTrace(trace, name, value, signer) {
  const { sig, ...body } = value;
  const canonicalUtf8 = jcs(body);
  const text = domains[name] + canonicalUtf8;
  assert.deepEqual(trace, { ...(signer && { signer }), domain: domains[name], canonicalUtf8, sha256: sha256(text) });
  if (signer) assert.equal(signature(keys[signer], text), sig);
}

const invalid = 'proof_invalid';
const expired = 'proof_expired';
function invitation(invite, now) {
  if (!valid.Invite(invite) || !nodesFit(invite) || !matches(invite, [...pair, 'spaceID', 'inviteId'])
    || invite.control !== qr.invite.control || new URL(invite.control).origin !== invite.control
    || !signedBy('invite', invite, ownerRoot)
    || invite.exp - invite.iat > 300000) return invalid;
  if (now < invite.iat || now >= invite.exp) return expired;
  return null;
}

function helloOK(hello, header, proof, now) {
  if (!valid.Hello(hello) || !matches(hello, [...pair, 'clientNode', 'bindingId', 'spaceID'])) return false;
  const { cert, iat, exp } = hello;
  return cert.key === machine && cert.from <= now && now < cert.until && signedBy('cert', cert, ownerRoot)
    && signedBy('hello', hello, machine) && hello.clientNonce === header.nonce && hello.proofHash === sha256(jcs(proof))
    && iat <= now && now < exp && exp === Math.min(iat + 300000, binding.expiresAt, cert.until);
}

function decodeHeader(encoded) {
  const bytes = Buffer.from(encoded, 'base64url');
  if (bytes.length > 4096) throw new RangeError('oversized header');
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (wire(value) !== encoded) throw new TypeError('noncanonical header');
  return value;
}

function validTarget(path) {
  const url = new URL(path, 'https://holder.example.test');
  const names = [...url.searchParams.keys()];
  return url.pathname + url.search === path && new Set(names).size === names.length;
}

function headers({ header, proof, requestId }) {
  return { 'X-Coda-Hosted': wire(header), 'X-Coda-Request': requestId, 'X-Coda-Person-Proof': wire(proof) };
}

function authenticate(input, state) {
  const { now, header, proof, requestId, rawBody, method, path, hello } = input;
  if (input.qr) {
    if (!valid.QR(input.qr) || sha256(input.qr.authKey) !== input.qr.invite.keyHash) return invalid;
    return invitation(input.qr.invite, now);
  }
  const fields = headers(input);
  if (input.duplicateHeader) fields[input.duplicateHeader] = [fields[input.duplicateHeader], fields[input.duplicateHeader]];
  if (!valid.Headers(fields) || !valid.HostedHeader(header) || !valid.PersonProof(proof)
    || [header, proof].some(value => Buffer.byteLength(jcs(value)) > 4096)
    || !nodesFit(header) || header.clientNode !== binding.clientNode || now >= binding.expiresAt) return invalid;
  if (header.phase === 'request') {
    const channel = state.channel;
    if (!channel || now >= channel.exp || channel.channelId !== header.channelId || channel.serverNonce !== header.serverNonce
      || !matches(header, pair) || Buffer.byteLength(rawBody) > 1048576) return invalid;
  } else {
    if (method !== 'GET' || path !== '/v1/guest/handshake' || rawBody !== '') return invalid;
    if (header.phase === 'open') {
      const problem = invitation(header.invite, now);
      if (problem) return problem;
    } else if (header.bindingId !== binding.bindingId) return invalid;
  }
  if (proof.subject !== subject || proof.audience.machine !== machine || proof.requestId !== requestId
    || proof.method !== method || proof.path !== path || !validTarget(path) || proof.bodyHash !== 'sha256:' + sha256(rawBody)
    || proof.id !== 'h1.' + sha256(domains.bind + jcs(header)) || !signedBy('proof', proof, subject)
    || proof.exp <= proof.iat || proof.exp - proof.iat > 30000) return invalid;
  if (now < proof.iat - 5000 || now >= proof.exp) return expired;
  const proofKey = jcs({ subject, id: proof.id });
  const nonceKey = header.phase === 'request' && jcs({ channelId: header.channelId, nonce: header.nonce });
  if (state.seen.has(proofKey) || state.seen.has(nonceKey)) return 'proof_replayed';
  if (state.seen.size >= state.capacity) return 'service_unavailable';
  state.seen.add(proofKey);
  if (nonceKey) state.seen.add(nonceKey);
  if (header.phase !== 'request' && !helloOK(hello, header, proof, now)) return invalid;
  return null;
}

function initialState(name) {
  return { seen: new Set(), capacity: 32, channel: (name === 'pair' ? cases.open : cases.resume).input.hello };
}

test('QR, direct owner invitation and local binding', () => {
  const { input, expected } = cases.invite;
  assert.ok(valid.Binding(binding) && valid.PersonCode(expected.personCode) && valid.InviteCode(expected.inviteCode));
  assert.equal(expected.personCode, 'coda-person-v1.' + subject);
  assert.equal(expected.inviteCode, 'coda-hosted-v1.' + wire(qr));
  assert.equal(authenticate(input), null);
  assert.ok(binding.expiresAt <= cases.open.input.now + 86400000);
  checkTrace(expected.invite, 'invite', qr.invite, 'owner');
});

for (const name of ['open', 'pair', 'resume', 'changes', 'instance']) {
  test('hosted ' + name + ' signed bytes, request binding and replay keys', () => {
    const { input, expected } = cases[name];
    const { header, proof, hello } = input;
    assert.equal(authenticate(input, initialState(name)), null);
    assert.deepEqual(headers(input), expected.headers);
    assert.deepEqual(decodeHeader(expected.headers['X-Coda-Hosted']), header);
    assert.deepEqual(decodeHeader(expected.headers['X-Coda-Person-Proof']), proof);
    checkTrace(expected.bind, 'bind', header);
    checkTrace(expected.proof, 'proof', proof, 'subject');
    assert.ok(valid.ProofReplay(expected.proofReplay));
    assert.deepEqual(expected.proofReplay, { subject, id: proof.id });
    if (header.phase === 'request') {
      assert.ok(valid.ChannelReplay(expected.channelReplay));
      assert.deepEqual(expected.channelReplay, { channelId: header.channelId, nonce: header.nonce });
    } else {
      checkTrace(expected.cert, 'cert', hello.cert, 'owner');
      checkTrace(expected.hello, 'hello', hello, 'machine');
    }
  });
}

test('authentication denials use one change to a passing exchange', () => {
  for (const { name, input: { base, field, value }, error } of vectors.denials.filter(c => c.name.startsWith('auth-'))) {
    const input = structuredClone(cases[base].input);
    const state = initialState(base);
    if (field === 'replay') {
      if (value === 'restart') state.channel = null;
      if (value === 'full') state.capacity = 0;
      if (value === 'proof') assert.equal(authenticate(input, state), null);
      if (value === 'nonce') state.seen.add(jcs(cases[base].expected.channelReplay));
    } else {
      const parts = field.split('.');
      const last = parts.pop();
      const target = parts.reduce((obj, key) => obj[key], input);
      assert.notDeepEqual(target[last], value, name);
      target[last] = value;
    }
    assert.equal(authenticate(input, state), error, name);
  }
});

test('even correctly signed proofs must match the audience, lifetime, body limit and raw target', () => {
  const base = cases.pair.input;
  for (const change of [{ audience: { machine: ownerRoot } }, { exp: base.proof.iat }, { exp: base.proof.iat + 30001 },
    { path: '/v1//calls' }, { path: '/v1/../calls' }, { path: '/v1/calls/' }, { path: '/v1%2fcalls' },
    { path: '/v1/calls?a=1&a=2' }, { path: '/v1/%2e%2e/calls' }, { path: '/' + 'a'.repeat(2048) }, { rawBody: '界'.repeat(349526) }]) {
    const input = structuredClone(base);
    if (change.rawBody) {
      input.rawBody = change.rawBody;
      input.proof.bodyHash = 'sha256:' + sha256(change.rawBody);
    } else {
      Object.assign(input.proof, change);
      if (change.path) input.path = change.path;
    }
    input.proof.sig = signature(keys.subject, signingText(domains.proof, input.proof));
    assert.equal(authenticate(input, initialState('pair')), invalid);
  }
});

test('signed headers reject malformed UTF-8, duplicate keys, noncanonical encoding and excess bytes', () => {
  for (const text of ['{"v":1,"v":1}', '{"v": 1}', '{"v":9007199254740992}', '{"v":1.5}', '{"v":"\\ud800"}',
    Buffer.from([34, 255, 34]), jcs('界'.repeat(1365))])
    assert.throws(() => decodeHeader(Buffer.from(text).toString('base64url')));
  assert.throws(() => decodeHeader(wire({ v: 1 }) + '='));
});

test('strict shape, context, UTF-8 byte limits and replay consumption', () => {
  const { header, proof } = cases.changes.input;
  for (const change of [{ extra: 1 }, { phase: 'unknown' }, { scope: null }, { at: { ...header.at, kind: 'other' } },
    { draftRevision: 1 }, { environmentId: undefined }, { nonce: 'AB'.repeat(32) }])
    assert.ok(!valid.HostedHeader({ ...header, ...change }));
  assert.ok(!valid.PersonProof({ ...proof, iat: 2 ** 53 }));
  assert.ok(!valid.PersonProof({ ...proof, method: 'TRACE' }));
  assert.ok(!valid.Invite({ ...qr.invite, control: 'https://user@control.example.test' }));
  assert.ok(!valid.Headers({ ...cases.open.expected.headers, 'X-Coda-Hosted': 'a'.repeat(5463) }));
  assert.ok(!nodesFit({ clientNode: '界'.repeat(43) }));
  assert.throws(() => jcs({ text: '\ud800' }), TypeError);
  const state = initialState('pair');
  const results = [1, 2].map(() => authenticate(cases.pair.input, state));
  assert.deepEqual(results, [null, 'proof_replayed']);
});
