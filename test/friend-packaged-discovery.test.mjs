import assert from 'node:assert/strict';
import { test } from 'node:test';
import records from '@coda-console/protocol/schemas/friend-packaged-access/records-v1.json' with { type: 'json' };
import v from '@coda-console/protocol/vectors/friend-packaged-access-v1.json' with { type: 'json' };
import location from '@coda-console/protocol/vectors/friend-packaged-location-v1.json' with { type: 'json' };
import f from '@coda-console/protocol/vectors/friend-packaged-discovery-v1.json' with { type: 'json' };
import {
  canonical, digest, decode, decodeStream, signingBytes, checkGatewayAddress, decodeGatewayQuery, checkGatewayProof,
  checkLocalBinding, decodeMutualQuery, checkMutualQuery, checkMutualProof, decodeManageRead, checkManageStatus,
  checkManage, checkForward, checkOwner, checkRelay, checkArrival, checkSelected, checkIncoming, checkTarget, checkReply, checkRequest,
  acceptAddress,
} from '@coda-console/protocol/friend-packaged-access-v1';
import { signature, sha256 } from './signed-vectors.mjs';

const { now, keys, target } = v;
const { channel, addresses } = location;
const { profile, route, selection, holder, grant, read, reread, off, on } = f;
const bytes = value => Buffer.from(canonical(value));
const post = { method: 'POST', suffix: '', search: '', profile };
const incoming = { ...post, kind: records.gateway.name, name: 'incoming-discovery', id: addresses.b.body.id };
const manage = { ...post, kind: records.host.name, name: 'manage', id: holder.service };

function binding(atB, link) {
  const self = atB ? 'b' : 'c', other = atB ? 'c' : 'b';
  const root = atB ? keys.p : keys.r, author = atB ? keys.r : keys.p;
  const id = addresses[self].body.id, key = keys[self], machine = keys[other];
  const serviceID = (atB ? location.provider : location.receiver).proof.serviceID;
  const local = { root, key, id: serviceID, cert: v.selected[self + 'Cert'] };
  const record = { kind: records.gateway.name, owner: serviceID, id, machine: key, profile, enabled: true, streams: records.gateway.streams };
  const peer = { machine, author, rootAuthor: author, bindingAuthor: author, cert: v.selected[other + 'Cert'],
    channel: link ? 'link:' + link : 'node:' + channel[other], endpoint: channel[other], scope: channel.scope };
  const endpoint = channel[self], direction = atB ? 'incoming' : 'outgoing';
  const peerRecordId = checkGatewayAddress(addresses[other], { author: machine, audience: key, current: true, version: now });
  const expected = { profile, current: true, direction, endpoint, root, key, serviceID, peer: { ...peer }, recordId: id, peerRecordId,
    round: { state: 'active', roundId: target.roundId } };
  return { snapshot: { local, peer, endpoint, direction, record }, expected };
}

function exchange(fixture, request, c, b) {
  checkLocalBinding(c.snapshot, c.expected, now);
  checkLocalBinding(b.snapshot, b.expected, now);
  const query = decodeMutualQuery(incoming, bytes(fixture.query));
  checkMutualQuery(query, b.snapshot, b.expected, now);
  const proof = decode('GatewayProof', bytes(fixture.proof));
  for (const [type, value, key, hash] of [['GatewayQuery', query, 'c', fixture.queryBytesHash], ['GatewayProof', proof, 'b', fixture.proofBytesHash]]) {
    assert.equal(sha256(signingBytes(type, value)), hash);
    assert.equal(signature(v.seeds[key], signingBytes(type, value)), value.sig);
  }
  const pending = { ...c.expected, requestHash: digest(request), pending: digest(query) };
  checkMutualProof(proof, query, c.snapshot, pending, now);
  delete pending.pending;
  assert.throws(() => checkMutualProof(proof, query, c.snapshot, pending, now), /replay/);
}

test('C and B prove live bindings before selection without a grant, using local channel names', () => {
  checkForward({ owner: f.selectionOwner, request: route }, 'select', { ...route, space: v.owner.space }, now);
  for (const [c, b] of [['left', null], [null, 'right'], ['left', 'right']])
    exchange(selection, route, binding(false, c), binding(true, b));
  checkSelected(f.selected, route, now);
});

test('separate challenges for signed locate and discover, only a disabled candidate, no use', () => {
  const expected = { ...target, profile };
  for (const [request, owner, challenge, reply] of [
    [f.locate, f.locateOwner, f.locating, f.located], [f.discover, f.discoverOwner, f.discovering, f.discovered],
  ]) {
    checkForward({ owner, request }, 'forward-discovery', { ...route, b: keys.b, space: v.owner.space }, now);
    exchange(challenge, request, binding(false, 'left'), binding(true));
    checkIncoming(decodeStream(incoming, bytes(request)), incoming.name, expected, now);
    const locate = request === f.locate;
    checkTarget(request, { ...expected, audience: locate ? keys.b : keys.a, stream: locate ? incoming.name : 'accept-discovery',
      search: locate ? '' : '?requestHash=' + digest(request) }, now);
    checkReply(reply, request, now);
  }
  assert.deepEqual(f.discovered.result.data.items, [{ grantId: grant.id, generation: on.entry.generation, name: grant.name, supported: false }]);
  assert.throws(() => checkIncoming(v.request, 'incoming-use', expected, now), /unsupported/);
  assert.throws(() => checkIncoming(f.discover, incoming.name, target, now), /unsupported/);
  assert.throws(() => checkSelected(v.selected, route, now));
  assert.throws(() => decodeStream({ ...incoming, profile: undefined }, bytes(f.locate)), /unsupported/);
  assert.throws(() => checkForward({ owner: v.selectionOwner, request: route }, 'select', { ...route, space: v.owner.space }, now), /unsupported/);
});

test('read only a matching owner row, before and after an independent change', () => {
  const expected = { current: true, profile, holder, grant, revision: 3 };
  for (const [query, status, revision] of [[read, off, 3], [reread, on, 4]]) {
    const row = { ...expected, revision };
    checkManageStatus(decode('ManageStatus', bytes(status)), decodeManageRead(manage, bytes(query)), row);
    assert.throws(() => decodeStream(manage, bytes(query)));
    assert.throws(() => checkManage(query, { ...row, grantId: grant.id }));
    assert.throws(() => decodeManageRead(incoming, bytes(query)));
    for (const change of [{ current: false }, { holder: { ...holder, key: keys.b } }, { grant: { ...grant, agentRef: 'other' } }])
      assert.throws(() => checkManageStatus(status, query, { ...row, ...change }), /binding/);
  }
  const toggle = { ...v.manage, profile };
  assert.throws(() => decodeManageRead(manage, bytes(toggle)));
  checkManage(toggle, { profile, ...keys, grantId: grant.id, revision: 3 });
  checkManage({ v: 1, profile, grantId: grant.id, expectedRevision: 4, enabled: false }, { profile, grantId: grant.id, revision: 4 });
});

test('host-only purposes cannot mix with same-root select, addresses or personal traffic', () => {
  const { query, proof } = selection;
  const select = { ...incoming, name: 'select' };
  for (const value of [location.provider.query, location.provider.proof, addresses.b, f.selected, f.discover, proof, read, { ...query, mutual: true }])
    assert.throws(() => decodeMutualQuery(incoming, bytes(value)));
  for (const change of [{ id: addresses.c.body.id }, { name: 'incoming-use' }, select, { search: '?x' }, { method: 'GET' }, { suffix: '/' }])
    assert.throws(() => decodeMutualQuery({ ...incoming, ...change }, bytes(query)));
  assert.throws(() => decodeGatewayQuery(select, bytes(query)));
  assert.throws(() => decodeStream(incoming, bytes(query)));
  assert.throws(() => checkGatewayProof(proof, query, {}, now), /invalid/);
  const b = binding(true);
  assert.throws(() => checkMutualQuery({ ...query, sig: proof.sig }, b.snapshot, b.expected, now), /signature/);
  const c = binding(false);
  const ctx = { ...c.expected, pending: digest(query), requestHash: digest(route) };
  assert.throws(() => checkMutualProof({ ...proof, sig: query.sig }, query, c.snapshot, ctx, now), /signature/);
  assert.throws(() => checkMutualProof(f.locating.proof, query, c.snapshot, ctx, now), /binding/);
  for (const record of [{ ...b.snapshot.record, enabled: false }, { ...b.snapshot.record, id: addresses.replacement.body.id }])
    assert.throws(() => checkMutualQuery(query, { ...b.snapshot, record }, b.expected, now), /unsupported/);
});

test('fixed cross-language failures with fresh signatures on altered messages', () => {
  const c = binding(false, 'local'), b = binding(true);
  const { query, proof } = selection;
  const outgoing = { ...c.expected, requestHash: digest(route), pending: digest(query) };
  const checks = {
    clock: t => checkMutualProof(proof, query, c.snapshot, outgoing, t.now),
    query: q => checkMutualQuery(q, b.snapshot, b.expected, now),
    proof: p => checkMutualProof(p, query, c.snapshot, outgoing, now),
    outgoing: ctx => checkMutualProof(proof, query, c.snapshot, ctx, now),
    incoming: ctx => checkMutualQuery(query, b.snapshot, ctx, now),
    read: q => decodeManageRead(manage, bytes(q)),
    on: status => checkManageStatus(status, reread, { profile, grant, holder, revision: 4, current: true }),
    discovered: reply => checkReply(reply, f.discover, now),
    located: reply => checkReply(reply, f.locate, now),
    discover: request => checkRequest(request, now),
  };
  const signers = { query: ['GatewayQuery', 'c'], proof: ['GatewayProof', 'b'], discovered: ['Reply', 'a'], located: ['Reply', 'b'],
    discover: ['Request', 'r'] };
  for (const { at, path, value, error } of f.reject) {
    const input = structuredClone(({ query, proof, outgoing, incoming: b.expected, clock: { now } })[at] ?? f[at]);
    const parts = path.split('.'), field = parts.pop();
    parts.reduce((obj, key) => obj[key], input)[field] = value;
    if (signers[at]) {
      const [type, key] = signers[at];
      input.sig = signature(v.seeds[key], signingBytes(type, input));
    }
    assert.throws(() => checks[at](input), { message: error }, at + '.' + path);
  }
});

test('relay binds both signatures to discover and the authenticated sender, without a local space comparison', () => {
  const { discover: request, discoverOwner: owner, relay } = f;
  const packet = { owner, request };
  const context = { audience: keys.a, p: keys.p, sender: relay.sender, now };
  const accept = { ...post, kind: records.host.name, name: 'accept-discovery', search: relay.search };
  assert.equal(digest(packet), relay.hash);
  for (const stream of [incoming, accept]) {
    const forward = decodeStream(stream, bytes(packet));
    assert.deepEqual(forward, packet);
    checkRelay(forward, context);
    assert.throws(() => decodeStream(stream, bytes({ ...packet, owner: null })));
  }
  assert.throws(() => decodeStream({ ...accept, search: '?requestHash=' + relay.hash }, bytes(packet)));
  for (const change of [{ sender: relay.wrongSender }, { p: keys.r }, { audience: keys.b }, { now: owner.exp }])
    assert.throws(() => checkRelay(packet, { ...context, ...change }));
  for (const change of [{ dCert: relay.wrongCert }, { d: keys.c }, { requestHash: relay.hash }, { space: owner.space + 'x' }])
    assert.throws(() => checkRelay({ request, owner: { ...owner, ...change } }, context));
  const resign = change => {
    const value = { ...owner, ...change };
    return { request, owner: { ...value, sig: signature(v.seeds.d, signingBytes('Owner', value)) } };
  };
  checkRelay(resign({ space: owner.space + 'x' }), context);
  assert.throws(() => checkRelay(resign({ iat: now + 1, exp: request.exp + 1 }), { ...context, now: now + 1 }), /invalid/);
  assert.throws(() => checkRelay(resign({ dCert: relay.wrongCert }), context), /certificate/);
  assert.throws(() => checkRelay({ owner, request: { ...request, sig: owner.sig } }, context), /signature/);
  assert.throws(() => checkRelay({ owner: f.locateOwner, request: f.locate }, { ...context, audience: keys.b }), /binding/);
});

test('relay path is fixed to discovery/1: validly signed full-profile Request and Owner are refused', () => {
  const full = v.owner.profile;
  assert.notEqual(full, profile);
  const unsigned = { ...f.discover, profile: full };
  const request = { ...unsigned, sig: signature(v.seeds.r, signingBytes('Request', unsigned)) };
  const bare = { ...f.discoverOwner, profile: full, requestHash: digest(request) };
  const owner = { ...bare, sig: signature(v.seeds.d, signingBytes('Owner', bare)) };
  const packet = { owner, request };
  checkRequest(request, now);
  checkOwner(packet, now);
  const accept = { ...post, kind: records.host.name, name: 'accept-discovery', search: '?requestHash=' + digest(request) };
  for (const stream of [incoming, accept]) {
    decodeStream({ ...stream, profile: full }, bytes(request));
    for (const given of [full, profile, undefined])
      assert.throws(() => decodeStream({ ...stream, profile: given }, bytes(packet)), /unsupported/);
  }
  const context = { audience: keys.a, p: keys.p, sender: f.relay.sender, now };
  for (const given of [{}, { profile: full }]) assert.throws(() => checkRelay(packet, { ...context, ...given }), /unsupported/);
});

const atB = { stream: incoming.name, friend: (({ cert, endpoint, ...friend }) => friend)(binding(true).snapshot.peer),
  p: keys.p, roundId: target.roundId, audience: keys.b, now };
const located = { owner: f.locateOwner, request: f.locate };
const local = { owner: f.arrival.discoverOwner, request: f.arrival.discover };

test('B ends only a locate envelope; every discover goes on to A, the local accept-discovery when B=A', () => {
  const forward = decodeStream(incoming, bytes(located));
  assert.deepEqual(forward, located);
  checkArrival(forward, atB);
  // B=A: the discover is addressed to this machine, still refused here and judged by checkRelay with itself as sender.
  assert.equal(f.arrival.discover.audience, keys.b);
  for (const relay of [local, { owner: f.discoverOwner, request: f.discover }]) {
    assert.deepEqual(decodeStream(incoming, bytes(relay)), relay);
    assert.throws(() => checkArrival(relay, atB), /binding/);
  }
  checkRelay(local, { audience: keys.b, p: keys.p, sender: keys.b, now });
  checkRelay({ owner: f.discoverOwner, request: f.discover }, { audience: keys.a, p: keys.p, sender: keys.b, now });
  // Only the full Owner: never a bare Request, and no field of another message beside it.
  for (const bare of [f.locate, f.arrival.discover]) {
    assert.equal(Object.hasOwn(decodeStream(incoming, bytes(bare)), 'owner'), false);
    assert.throws(() => checkArrival(bare, atB), /invalid/);
  }
  for (const mixed of [{ ...located, role: 'mutual' }, { ...located, sig: f.locate.sig }, { ...located, owner: null }])
    assert.throws(() => decodeStream(incoming, bytes(mixed)), /invalid/);
});

test('A never takes a locate envelope: accept-discovery, checkRelay and acceptAddress refuse it', () => {
  const packet = located;
  const accept = { ...post, kind: records.host.name, name: 'accept-discovery', search: f.arrival.search };
  assert.throws(() => decodeStream(accept, bytes(packet)), /binding/);
  assert.throws(() => decodeStream(accept, bytes(f.locate)), /binding/);
  for (const audience of [keys.a, keys.b])
    assert.throws(() => checkRelay(packet, { audience, p: keys.p, sender: keys.b, now }), /binding/);
  assert.throws(() => acceptAddress(f.locate, holder.service), /binding/);
  const address = acceptAddress(f.arrival.discover, holder.service);
  assert.deepEqual(address, { record: { kind: records.host.name, id: holder.service }, name: 'accept-discovery', method: 'POST',
    suffix: '', search: '?requestHash=' + digest(f.arrival.discover) });
  assert.deepEqual(decodeStream({ ...accept, search: address.search }, bytes(local)), local);
});

test('fixed arrival failures: wrong audience, owner and request disagreeing, tampered request, owner and device certificate', () => {
  const resign = { r: 'Request', d: 'Owner' };
  for (const { at, path, value, signer, error } of f.arrival.reject) {
    const input = structuredClone({ packet: located, context: atB });
    const object = at === 'packet' ? input.packet : at === 'context' ? input.context : input.packet[at];
    const parts = path.split('.'), field = parts.pop();
    parts.reduce((obj, key) => obj[key], object)[field] = value;
    if (signer) object.sig = signature(v.seeds[signer], signingBytes(resign[signer], object));
    if (at === 'packet') assert.throws(() => decodeStream(incoming, bytes(input.packet)), { message: error }, path);
    assert.throws(() => checkArrival(input.packet, input.context), { message: error }, at + '.' + path);
  }
});

test('D accepts B\'s signed locate answer and refuses a hint or answer not signed by its own key', () => {
  checkReply(f.located, f.locate, now);
  const unsigned = { ...f.located };
  delete unsigned.sig;
  assert.throws(() => checkReply({ ...unsigned, sig: signature(v.seeds.a, signingBytes('Reply', unsigned)) }, f.locate, now), /signature/);
  const [hint] = f.located.result.data.hints;
  const { sig, ...bare } = hint;
  const withdrawn = { ...bare, state: 'withdraw' };
  for (const [changed, error] of [[{ ...hint, sig: signature(v.seeds.b, signingBytes('Hint', hint)) }, /signature/],
    [{ ...withdrawn, sig: signature(v.seeds.a, signingBytes('Hint', withdrawn)) }, /invalid/]]) {
    const answer = { ...unsigned, result: { action: 'locate', data: { hints: [changed] } } };
    assert.throws(() => checkReply({ ...answer, sig: signature(v.seeds.b, signingBytes('Reply', answer)) }, f.locate, now), error);
  }
});
