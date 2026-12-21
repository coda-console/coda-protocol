import assert from 'node:assert/strict';
import { test } from 'node:test';
import records from '@coda-console/protocol/schemas/friend-packaged-access/records-v1.json' with { type: 'json' };
import v from '@coda-console/protocol/vectors/friend-packaged-access-v1.json' with { type: 'json' };
import discovery from '@coda-console/protocol/vectors/friend-packaged-discovery-v1.json' with { type: 'json' };
import location from '@coda-console/protocol/vectors/friend-packaged-location-v1.json' with { type: 'json' };
import {
  canonical, decode, decodeStream, digest, signingBytes, decodeGatewayQuery, checkGatewayQuery, checkGatewayProof,
  checkGatewayAddress, checkLocalBinding,
} from '@coda-console/protocol/friend-packaged-access-v1';
import { signature, sha256 } from './signed-vectors.mjs';

const { now, keys, selected, target } = v;
const { receiver, provider } = location;
const aCert = v.gathered.located[0].aCert;
const bytes = value => Buffer.from(canonical(value));
const path = { kind: records.gateway.name, name: 'select', method: 'POST', suffix: '', search: '' };
const streams = Object.fromEntries(Object.entries(records.gateway.streams)
  .map(([name, { shape, subprotocol }]) => [name, { shape, subprotocol }]));
// receiver: D challenges C. provider: B challenges A, whose friends gateway record answers.
function context(role) {
  if (role === 'provider') return {
    role, profile: v.route.profile, current: true, root: keys.p, machine: keys.b, audience: keys.a, cert: aCert, space: target.space,
    sender: target.sender, receiver: target.receiver, recordId: 'f142b86b-9c20-4011-874e-000000000034',
  };
  return {
    role, profile: v.route.profile, current: true, root: keys.r, machine: keys.d, audience: keys.c, cert: selected.cCert, space: v.selectionOwner.space,
    sender: 'f142b86b-9c20-4011-874e-000000000004', receiver: 'f142b86b-9c20-4011-874e-000000000005',
    recordId: 'f142b86b-9c20-4011-874e-000000000031',
  };
}
function service({ receiver: owner, audience: machine, recordId: id }) {
  return { kind: path.kind, owner, machine, id, profile: v.route.profile, enabled: true, streams };
}
function signed(type, key, value) {
  return { ...value, sig: signature(v.seeds[key], signingBytes(type, value)) };
}

for (const [role, fixture, from, to] of [['receiver', receiver, 'd', 'c'], ['provider', provider, 'b', 'a']]) {
  test(role + ' host-only select preflight without a local friends implementation on the sender', () => {
    const ctx = context(role), stream = { ...path, id: ctx.recordId };
    const query = decodeGatewayQuery(stream, bytes(fixture.query)), proof = decode('GatewayProof', bytes(fixture.proof));
    for (const [type, value, key, hash] of [['GatewayQuery', query, from, fixture.queryBytesHash], ['GatewayProof', proof, to, fixture.proofBytesHash]]) {
      assert.equal(sha256(signingBytes(type, value)), hash);
      assert.deepEqual(signed(type, key, value), value);
    }
    const held = { ...ctx, record: service(ctx) };
    checkGatewayQuery(query, held, now);
    const pending = { ...ctx, pending: digest(query) };
    checkGatewayProof(proof, query, pending, now);
    delete pending.pending;
    assert.throws(() => checkGatewayProof(proof, query, pending, now), /replay/);
    assert.throws(() => checkGatewayQuery(query, held, query.exp), /expired/);
    assert.throws(() => decodeStream(stream, bytes(query)));
    for (const change of [{ name: 'hint' }, { name: 'incoming-discovery' }, { id: ctx.receiver }, { search: '?x' }])
      assert.throws(() => decodeGatewayQuery({ ...stream, ...change }, bytes(query)));
  });

  test(from + '→' + to + ' discovery checks each peer against the local root and member key without a remote certificate', () => {
    const { cert, ...member } = context(role);
    const { profile, sameRoot } = discovery;
    const vector = sameRoot[role];
    const query = decodeGatewayQuery({ ...path, id: member.recordId }, bytes(vector.query));
    const proof = decode('GatewayProof', bytes(vector.proof));
    const senderCert = from === 'd' ? v.selectionOwner.dCert : selected.bCert;
    const held = { ...member, profile, cert, record: { ...service(member), profile } };
    const pending = { ...member, profile, senderCert, pending: digest(query) };
    assert.equal(sha256(signingBytes('GatewayQuery', query)), vector.queryBytesHash);
    assert.equal(sha256(signingBytes('GatewayProof', proof)), vector.proofBytesHash);
    checkGatewayQuery(query, held, now);
    checkGatewayProof(proof, query, pending, now);

    const root = role === 'receiver' ? 'r' : 'p', other = root === 'r' ? 'p' : 'r';
    const challenge = senderCert => signed('GatewayQuery', from, { ...query, senderCert });
    const answer = cert => signed('GatewayProof', to, { ...proof, cert });
    assert.throws(() => checkGatewayQuery(challenge(signed('Cert', other, senderCert)), held, now), /signature/);
    assert.throws(() => checkGatewayProof(answer(signed('Cert', other, cert)), query, pending, now), /signature/);
    assert.throws(() => checkGatewayQuery(challenge(cert), held, now), /certificate/);
    assert.throws(() => checkGatewayProof(answer(senderCert), query, pending, now), /certificate/);
    const expired = signed('Cert', root, { ...cert, until: now });
    assert.throws(() => checkGatewayProof(signed('GatewayProof', to, { ...proof, cert: expired, exp: now }), query, pending, now), /certificate/);
    assert.throws(() => checkGatewayProof(signed('GatewayProof', from, proof), query, pending, now), /signature/);
    const next = signed('GatewayQuery', from, { ...query, nonce: fixture.query.nonce });
    assert.throws(() => checkGatewayProof(proof, next, { ...pending, pending: digest(next) }, now), /binding/);
    assert.throws(() => checkGatewayQuery(query, { ...held, sender: member.recordId }, now), /binding/);
    const renewed = value => signed('Cert', root, { ...value, until: value.until + 1 });
    assert.throws(() => checkGatewayQuery(query, { ...held, senderCert: renewed(senderCert) }, now), /binding/);
    assert.throws(() => checkGatewayProof(proof, query, { ...pending, senderCert: renewed(senderCert) }, now), /binding/);
    assert.throws(() => checkGatewayProof(proof, query, { ...pending, cert: renewed(cert) }, now), /binding/);
    assert.throws(() => checkGatewayQuery(query, { ...held, cert: undefined }, now));
    assert.throws(() => checkGatewayProof(proof, query, { ...pending, senderCert: undefined }, now));
    assert.throws(() => checkGatewayProof(proof, query, { ...pending, cert: null }, now));
    assert.throws(() => checkGatewayProof(proof, query, { ...pending, pending: undefined }, now), /replay/);
    assert.throws(() => checkGatewayProof(proof, query, { ...pending, current: false }, now), /binding/);
    assert.throws(() => checkGatewayQuery(query, { ...held, current: false }, now), /binding/);
    assert.throws(() => checkGatewayProof(fixture.proof, query, pending, now), /unsupported/);
    assert.throws(() => checkGatewayProof(fixture.proof, fixture.query,
      { ...member, senderCert, pending: digest(fixture.query) }, now));
  });

  test(from + '=' + to + ' keeps both roles and checks the actual gateway record', () => {
    const ctx = context(role);
    ctx.sender = ctx.receiver;
    ctx.machine = ctx.audience;
    const query = signed('GatewayQuery', to, { ...fixture.query, sender: ctx.sender, senderCert: ctx.cert });
    const proof = signed('GatewayProof', to, { ...fixture.proof, audience: ctx.machine, requestHash: digest(query) });
    checkGatewayQuery(query, { ...ctx, record: service(ctx) }, now);
    checkGatewayProof(proof, query, { ...ctx, pending: digest(query) }, now);
    assert.throws(() => checkGatewayQuery(query, { ...ctx, record: { ...service(ctx), id: ctx.receiver } }, now));
  });
}

test('stale context, valid signatures for other targets, mixed versions and old answers fail closed', () => {
  const { query, proof } = provider, ctx = { ...context('provider'), pending: digest(query) };
  for (const { field, value, error } of location.reject)
    assert.throws(() => checkGatewayProof(proof, query, { ...ctx, [field]: value }, now), { message: error });
  for (const change of [{ audience: keys.d }, { serviceID: ctx.recordId }, { recordId: ctx.receiver },
    { requestHash: receiver.proof.requestHash }, { role: 'receiver' }, { exp: query.exp + 1 }])
    assert.throws(() => checkGatewayProof(signed('GatewayProof', 'a', { ...proof, ...change }), query, ctx, now), /binding/);
  assert.throws(() => checkGatewayProof(signed('GatewayProof', 'c', proof), query, ctx, now), /signature/);
  assert.throws(() => checkGatewayQuery(signed('GatewayQuery', 'd', query), { ...ctx, record: service(ctx) }, now), /signature/);
  for (const old of [selected, v.gathered, { ...proof, subprotocol: 'friend-packaged-access/0' }, { ...proof, url: '/' }])
    assert.throws(() => checkGatewayProof(old, query, ctx, now));
  // A gateway record that still declares the retired hint stream is not the current implementation.
  for (const change of [{ enabled: false }, { owner: ctx.sender }, { machine: keys.c }, { streams: {} },
    { streams: { ...streams, hint: { shape: 'http', subprotocol: 'friend-packaged-access/1' } } }])
    assert.throws(() => checkGatewayQuery(query, { ...ctx, record: { ...service(ctx), ...change } }, now), /unsupported/);
});

// The two friend gateways: C on R's side, B on P's side, each with its own friends record.
const gateways = {
  C: { root: keys.r, key: keys.c, id: context('receiver').receiver, cert: selected.cCert, recordId: receiver.query.recordId },
  B: { root: keys.p, key: keys.b, id: target.sender, cert: selected.bCert, recordId: location.addresses.b.body.id },
};

test('only C has the channel on R’s side, B must independently admit C, neither snapshot proves remote service', () => {
  const { channel, steps } = location;
  for (const { at, direction, channel: name, result } of steps) {
    const atB = at === 'B', here = gateways[at], there = gateways[atB ? 'C' : 'B'];
    const local = { root: here.root, key: here.key, id: here.id, cert: here.cert };
    const peer = { endpoint: atB ? channel.c : channel.b, scope: channel.scope, channel: name,
      rootAuthor: there.root, author: there.root, bindingAuthor: there.root, machine: there.key, cert: there.cert };
    const endpoint = atB ? channel.b : channel.c;
    const expected = { profile: v.route.profile, direction, endpoint, peer, root: local.root, key: local.key, serviceID: local.id, recordId: here.recordId, current: true };
    const held = { receiver: here.id, audience: here.key, recordId: here.recordId };
    const snapshot = { direction, local, endpoint, peer, record: service(held) };
    if (result === 'unbound') {
      assert.throws(() => checkLocalBinding({ ...snapshot, peer: { ...peer, rootAuthor: null } }, expected, now));
      continue;
    }
    checkLocalBinding(snapshot, expected, now);
    assert.throws(() => checkLocalBinding(snapshot, { ...expected, profile: undefined }, now), /unsupported/);
    assert.throws(() => checkLocalBinding(snapshot, expected, peer.cert.until), /certificate/);
    if (atB) {
      // Before directory convergence the old signature still verifies. B must compare the actual held UUID.
      const { b, replacement } = location.addresses;
      const old = checkGatewayAddress(b, { author: keys.b, audience: keys.c, version: now, current: true });
      const changed = { ...snapshot, record: service({ ...held, recordId: replacement.body.id }) };
      assert.throws(() => checkLocalBinding(changed, { ...expected, recordId: old }, now), /unsupported/);
    }
    const linked = { ...peer, channel: 'link:local-id' };
    checkLocalBinding({ ...snapshot, peer: linked }, { ...expected, peer: linked }, now);
    for (const change of [{ scope: 'other' }, { channel: 'node:other' }, { endpoint }, { cert: local.cert }])
      assert.throws(() => checkLocalBinding({ ...snapshot, peer: { ...peer, ...change } }, expected, now));
    assert.throws(() => checkLocalBinding(snapshot, { ...expected, current: false }, now));
    assert.throws(() => decode('GatewayProof', bytes(snapshot)));
  }
});

test('only an original machine-signed Accord address for this one machine yields a candidate', () => {
  const { b, c, reject } = location.addresses;
  const expected = { author: keys.b, audience: keys.c, version: now, current: true };
  assert.equal(checkGatewayAddress(b, expected), discovery.selection.query.recordId);
  assert.equal(checkGatewayAddress(c, { ...expected, author: keys.c, audience: keys.b }), receiver.query.recordId);
  for (const { field, value } of reject)
    assert.throws(() => checkGatewayAddress(b, { ...expected, [field]: value }), /binding/);
  const { sig, ...projection } = b, { audience, ...publicRecord } = b;
  assert.throws(() => checkGatewayAddress(signed('GatewayAddress', 'b', publicRecord), expected), /invalid/);
  assert.throws(() => checkGatewayAddress(projection, expected), /invalid/);
  assert.throws(() => checkGatewayAddress({ ...b, body: c.body }, expected), /signature/);
  assert.throws(() => checkGatewayAddress(signed('GatewayAddress', 'a', b), expected), /signature/);
  for (const change of [{ kind: 'friends/test-packaged-address' }, { cert: selected.bCert },
    { audience: [] }, { audience: [keys.c, keys.d] }, { audience: [keys.d] }, { id: keys.d }, { body: {} },
    { body: { id: 'local' } }, { body: { ...b.body, grantId: 'private' } }, { mutual: true }])
    assert.throws(() => checkGatewayAddress(signed('GatewayAddress', 'b', { ...b, ...change }), expected));
});

test('replacement and withdrawal invalidate earlier addresses, even with a valid signature', () => {
  const { b, replacement, withdrawal } = location.addresses;
  const read = (record, version) => checkGatewayAddress(record, { author: keys.b, audience: keys.c, version, current: true });
  assert.ok(b.version < replacement.version && replacement.version < withdrawal.version);
  assert.throws(() => read(b, replacement.version), /binding/);
  assert.equal(read(replacement, replacement.version), replacement.body.id);
  assert.throws(() => read(replacement, withdrawal.version), /binding/);
  assert.equal(read(withdrawal, withdrawal.version), null);
});

test('addresses, withdrawals and same-root preflights cannot bootstrap incoming streams', () => {
  const { b, c, replacement, withdrawal } = location.addresses;
  for (const value of [b, c, replacement, withdrawal]) {
    for (const type of ['GatewayQuery', 'GatewayProof', 'Selected', 'Request'])
      assert.throws(() => decode(type, bytes(value)), /invalid/);
  }
  for (const name of ['incoming-discovery', 'incoming-use']) {
    const stream = { ...path, name, id: b.body.id };
    for (const value of [b, c, replacement, withdrawal, provider.query, receiver.query, provider.proof]) {
      assert.throws(() => decodeStream(stream, bytes(value)), /invalid/);
      assert.throws(() => decodeGatewayQuery(stream, bytes(value)), /invalid/);
    }
  }
});

test('same-root challenge admits a fast sender but only a live pending local query', () => {
  const ctx = context('receiver'), held = { ...ctx, record: service(ctx) };
  const { query, proof } = receiver;
  const pending = { ...ctx, pending: digest(query) };
  checkGatewayQuery(query, held, now - 80);
  assert.throws(() => checkGatewayProof(proof, query, pending, now - 1), /expired/);
  for (const offset of [-80, 80]) {
    const reply = signed('GatewayProof', 'c', { ...proof, iat: now + offset, exp: now + 1000 });
    checkGatewayProof(reply, query, pending, now);
  }
});
