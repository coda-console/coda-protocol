import assert from 'node:assert/strict';
import { test } from 'node:test';
import records from '@coda-console/protocol/schemas/friend-packaged-access/records-v1.json' with { type: 'json' };
import v from '@coda-console/protocol/vectors/friend-packaged-access-v1.json' with { type: 'json' };
import location from '@coda-console/protocol/vectors/friend-packaged-location-v1.json' with { type: 'json' };
import f from '@coda-console/protocol/vectors/friend-packaged-discovery-v1.json' with { type: 'json' };
import {
  canonical, digest, decode, decodeStream, signingBytes, checkGatewayAddress, decodeGatewayQuery, checkGatewayProof,
  checkLocalBinding, decodeMutualQuery, checkMutualQuery, checkMutualProof, decodeManageRead, checkManageStatus,
  checkManage, checkForward, checkOwner, checkRelay, checkArrival, checkLocated, checkGathered, checkSelected, checkIncoming,
  checkReply, checkRequest, acceptAddress,
} from '@coda-console/protocol/friend-packaged-access-v1';
import { signature, sha256 } from './signed-vectors.mjs';

const { now, keys, target } = v;
const { channel, addresses } = location;
const { profile, route, selection, holder, grant, read, reread, off, on, relay, arrival } = f;
const bytes = value => Buffer.from(canonical(value));
const post = { method: 'POST', suffix: '', search: '', profile };
const incoming = { ...post, kind: records.gateway.name, name: 'incoming-discovery', id: addresses.b.body.id };
const accept = search => ({ ...post, kind: records.host.name, name: 'accept-discovery', search });
const manage = { ...post, kind: records.host.name, name: 'manage', id: holder.service };
const resign = (type, signer, value) => ({ ...value, sig: signature(v.seeds[signer], signingBytes(type, value)) });

function binding(atB, link) {
  const self = atB ? 'b' : 'c', other = atB ? 'c' : 'b';
  const root = atB ? keys.p : keys.r, author = atB ? keys.r : keys.p;
  const id = addresses[self].body.id, key = keys[self], machine = keys[other];
  const serviceID = atB ? target.sender : location.receiver.proof.serviceID;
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

// B: the gateway's own key and binding. A: each holder's own key, anchor and round; sender is B as A resolved it.
const atB = { stream: incoming.name, friend: (({ cert, endpoint, ...friend }) => friend)(binding(true).snapshot.peer),
  p: keys.p, roundId: target.roundId, b: keys.b, now };
const atA = { audience: keys.a, p: keys.p, roundId: target.roundId, sender: relay.sender, now };
const located = { owner: f.locateOwner, request: f.locate };
const discovered = { owner: f.discoverOwner, request: f.discover };
const local = { owner: arrival.discoverOwner, request: arrival.discover };

test('C and B prove live bindings before selection without a grant, using local channel names', () => {
  checkForward({ owner: f.selectionOwner, request: route }, 'select', { ...route, space: v.owner.space }, now);
  for (const [c, b] of [['left', null], [null, 'right'], ['left', 'right']])
    exchange(selection, route, binding(false, c), binding(true, b));
  checkSelected(f.selected, route, now);
});

test('C forwards both envelopes unchanged; locate is gathered from holders, discover answered by one A; no use', () => {
  const expected = { ...target, profile };
  for (const packet of [located, discovered])
    checkForward(packet, 'forward-discovery', { ...route, b: keys.b, space: v.owner.space }, now);
  checkGathered(f.gathered, f.locate, now);
  checkReply(f.discovered, f.discover, now);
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
  assert.throws(() => checkMutualProof(f.sameRoot.provider.proof, query, c.snapshot, ctx, now), /binding/);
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
    discover: request => checkRequest(request, now),
    gathered: gathered => checkGathered(gathered, f.locate, now),
  };
  const signers = { query: ['GatewayQuery', 'c'], proof: ['GatewayProof', 'b'], discovered: ['Reply', 'a'], discover: ['Request', 'r'] };
  for (const { at, path, value, signer, error } of f.reject) {
    const input = structuredClone(({ query, proof, outgoing, incoming: b.expected, clock: { now } })[at] ?? f[at]);
    const parts = path.split('.'), field = parts.pop();
    parts.reduce((obj, key) => obj[key], input)[field] = structuredClone(value);
    if (signers[at]) {
      const [type, key] = signers[at];
      input.sig = signature(v.seeds[key], signingBytes(type, input));
    }
    // A gathered answer is re-signed as the holder named by signer.
    if (signer) {
      const item = input.located[Number(parts[1])];
      item.sig = signature(v.seeds[signer], signingBytes('Located', item));
    }
    assert.throws(() => checks[at](input), { message: error }, at + '.' + path);
  }
});

test('holder judges discover: both signatures, the authenticated sender, its own key, anchor and round', () => {
  const { owner, request } = discovered;
  assert.equal(digest(discovered), relay.hash);
  for (const stream of [incoming, accept(relay.search)]) {
    const forward = decodeStream(stream, bytes(discovered));
    assert.deepEqual(forward, discovered);
    if (stream === incoming) checkArrival(forward, atB);
    else checkRelay(forward, atA);
    assert.throws(() => decodeStream(stream, bytes({ ...discovered, owner: null })));
  }
  assert.throws(() => decodeStream(accept('?requestHash=' + relay.hash), bytes(discovered)));
  for (const change of [{ sender: relay.wrongSender }, { p: keys.r }, { audience: keys.b }, { roundId: '0'.repeat(31) + '2' },
    { now: owner.exp }])
    assert.throws(() => checkRelay(discovered, { ...atA, ...change }));
  for (const change of [{ dCert: relay.wrongCert }, { d: keys.c }, { requestHash: relay.hash }, { space: owner.space + 'x' }])
    assert.throws(() => checkRelay({ request, owner: { ...owner, ...change } }, atA));
  const withOwner = change => ({ request, owner: resign('Owner', 'd', { ...owner, ...change }) });
  checkRelay(withOwner({ space: owner.space + 'x' }), atA);
  assert.throws(() => checkRelay(withOwner({ iat: now + 1, exp: request.exp + 1 }), { ...atA, now: now + 1 }), /invalid/);
  assert.throws(() => checkRelay(withOwner({ dCert: relay.wrongCert }), atA), /certificate/);
  assert.throws(() => checkRelay({ owner, request: { ...request, sig: owner.sig } }, atA), /signature/);
});

test('relay path is fixed to discovery/2: validly signed full-profile Request and Owner are refused', () => {
  const full = v.owner.profile;
  assert.notEqual(full, profile);
  for (const base of [discovered, located]) {
    const request = resign('Request', 'r', { ...base.request, profile: full });
    const owner = resign('Owner', 'd', { ...base.owner, profile: full, requestHash: digest(request) });
    const packet = { owner, request };
    checkRequest(request, now);
    checkOwner(packet, now);
    for (const stream of [incoming, accept('?requestHash=' + digest(request))]) {
      decodeStream({ ...stream, profile: full }, bytes(request));
      for (const given of [full, profile, undefined])
        assert.throws(() => decodeStream({ ...stream, profile: given }, bytes(packet)), /unsupported/);
    }
    for (const given of [{}, { profile: full }]) assert.throws(() => checkRelay(packet, { ...atA, ...given }), /unsupported/);
    assert.throws(() => checkArrival(packet, atB), /unsupported/);
  }
});

// Acceptance 1 and 6: the same locate envelope, judged and answered by two holders, B itself among them.
test('B passes the same locate envelope to each candidate holder; each judges it and signs its own answer, B=A included', () => {
  assert.equal(f.locate.audience, keys.p);
  assert.deepEqual(decodeStream(incoming, bytes(located)), located);
  checkArrival(located, atB);
  const address = acceptAddress(f.locate, holder.service);
  assert.deepEqual(address, { record: { kind: records.host.name, id: holder.service }, name: 'accept-discovery', method: 'POST',
    suffix: '', search: relay.locateSearch });
  assert.deepEqual(decodeStream(accept(address.search), bytes(located)), located);
  assert.deepEqual(f.gathered.located.map(answer => answer.a), [keys.a, keys.b]);
  for (const answer of f.gathered.located) {
    // Each holder: its own key as audience, B's key as sender (its own when B=A).
    checkRelay(located, { ...atA, audience: answer.a });
    checkLocated(answer, f.locate, now);
    assert.equal(answer.requestHash, digest(f.locate));
  }
  checkGathered(f.gathered, f.locate, now);
  checkGathered({ ...f.gathered, located: [] }, f.locate, now);
  // Bare requests and stray fields never pass as an envelope.
  for (const bare of [f.locate, arrival.discover]) {
    assert.equal(Object.hasOwn(decodeStream(incoming, bytes(bare)), 'owner'), false);
    assert.throws(() => checkArrival(bare, atB), /invalid/);
    assert.throws(() => checkRelay(bare, atA), /invalid/);
  }
  for (const mixed of [{ ...located, role: 'mutual' }, { ...located, sig: f.locate.sig }, { ...located, owner: null }])
    assert.throws(() => decodeStream(incoming, bytes(mixed)), /invalid/);
});

test('B=A: a discover addressed to the gateway itself passes B and is judged at its own accept-discovery', () => {
  assert.equal(arrival.discover.audience, keys.b);
  assert.deepEqual(decodeStream(incoming, bytes(local)), local);
  checkArrival(local, atB);
  const address = acceptAddress(arrival.discover, holder.service);
  assert.deepEqual(decodeStream(accept(address.search), bytes(local)), local);
  checkRelay(local, { ...atA, audience: keys.b, sender: keys.b });
  assert.throws(() => checkRelay(local, atA), /binding/);
  checkArrival(discovered, atB);
});

// Acceptance 3: only locate may name the provider root.
test('the provider root as audience is for locate only: discover and use addressed to it are refused at B and A', () => {
  const rootDiscover = resign('Request', 'r', { ...f.discover, audience: keys.p });
  const packet = { request: rootDiscover, owner: resign('Owner', 'd', { ...f.discoverOwner, requestHash: digest(rootDiscover) }) };
  assert.throws(() => checkRequest(rootDiscover, now), /binding/);
  assert.throws(() => checkArrival(packet, atB), /binding/);
  assert.throws(() => checkRelay(packet, atA), /binding/);
  assert.throws(() => checkRelay(packet, { ...atA, audience: keys.p }), /binding/);
  const rootUse = resign('Request', 'r', { ...v.request, audience: keys.p });
  assert.throws(() => checkRequest(rootUse, now), /binding/);
  const machineLocate = resign('Request', 'r', { ...f.locate, audience: keys.a });
  assert.throws(() => checkRequest(machineLocate, now), /binding/);
});

// Acceptance 2: changed provider root, wrong B, wrong device certificate, wrong round.
test('fixed holder failures on the locate envelope: provider root, sender, round, device certificate, retired profile', () => {
  const resigners = { r: 'Request', d: 'Owner' };
  for (const { at, path, value, signer, error } of relay.reject) {
    const input = structuredClone({ packet: located, context: atA });
    const object = at === 'context' ? input.context : input.packet[at];
    const parts = path.split('.'), field = parts.pop();
    parts.reduce((obj, key) => obj[key], object)[field] = value;
    if (signer) object.sig = signature(v.seeds[signer], signingBytes(resigners[signer], object));
    assert.throws(() => checkRelay(input.packet, input.context), { message: error }, at + '.' + path);
  }
});

test('fixed gateway failures: wrong binding, owner and request disagreeing, tampered request, owner and device certificate', () => {
  const resigners = { r: 'Request', d: 'Owner' };
  for (const { at, path, value, signer, error } of arrival.reject) {
    const input = structuredClone({ packet: located, context: atB });
    const object = at === 'packet' ? input.packet : at === 'context' ? input.context : input.packet[at];
    const parts = path.split('.'), field = parts.pop();
    parts.reduce((obj, key) => obj[key], object)[field] = value;
    if (signer) object.sig = signature(v.seeds[signer], signingBytes(resigners[signer], object));
    if (at === 'packet') assert.throws(() => decodeStream(incoming, bytes(input.packet)), { message: error }, path);
    assert.throws(() => checkArrival(input.packet, input.context), { message: error }, at + '.' + path);
  }
});

// Acceptance 4 and 5: answers bound to another request, forged, substituted, repeated or old.
test('D takes only holder-signed answers for this locate, one per holder; B cannot sign, add or recycle one', () => {
  const [mine, gateways] = f.gathered.located;
  const { sig, ...unsigned } = mine;
  // B signing A's answer, or any answer bound to another request.
  assert.throws(() => checkLocated({ ...unsigned, sig: signature(v.seeds.b, signingBytes('Located', unsigned)) }, f.locate, now), /signature/);
  for (const request of [f.discover, arrival.discover, resign('Request', 'r', { ...f.locate, proofId: 'f'.repeat(32) })])
    assert.throws(() => checkLocated(mine, request, now), /binding/);
  assert.throws(() => checkLocated(resign('Located', 'a', { ...unsigned, requestHash: digest(f.discover) }), f.locate, now), /binding/);
  // Gathered carries holder answers and nothing else: no gateway signature, no counts, at most 16.
  for (const extra of [{ sig }, { total: 2 }, { online: 1 }, { failed: 0 }])
    assert.throws(() => checkGathered({ ...f.gathered, ...extra }, f.locate, now), /invalid/);
  assert.throws(() => checkGathered({ ...f.gathered, located: [mine, gateways, mine] }, f.locate, now), /binding/);
  assert.throws(() => checkGathered({ ...f.gathered, located: Array(17).fill(mine) }, f.locate, now), /invalid/);
  for (const type of ['Reply', 'Located']) assert.throws(() => decode(type, bytes(f.gathered)), /invalid/);
  assert.deepEqual(decode('Gathered', bytes(f.gathered)), f.gathered);
});

// An empty answer is still bound to one valid discovery/2 locate: the request is checked before any answer.
test('an empty Gathered stands only for a valid locate: another action, a bad signature, an expired or full-profile request are refused', () => {
  const empty = { ...f.gathered, located: [] };
  checkGathered(empty, f.locate, now);
  for (const request of [f.discover, arrival.discover]) {
    assert.throws(() => checkGathered(empty, request, now), /binding/);
    assert.throws(() => checkLocated(f.gathered.located[0], request, now), /binding/);
  }
  assert.throws(() => checkGathered(empty, { ...f.locate, sig: f.discover.sig }, now), /signature/);
  assert.throws(() => checkGathered(empty, f.locate, f.locate.exp), /expired/);
  const full = resign('Request', 'r', { ...f.locate, profile: v.owner.profile });
  assert.throws(() => checkGathered({ ...empty, profile: full.profile }, full, now), /unsupported/);
  const answer = resign('Located', 'a', { ...f.gathered.located[0], profile: full.profile, requestHash: digest(full) });
  assert.throws(() => checkLocated(answer, full, now), /unsupported/);
  assert.throws(() => checkGathered({ ...empty, profile: full.profile, located: [answer] }, full, now), /unsupported/);
});

// An answer lies inside both the request's and the holder certificate's validity, at both ends.
test('a Located issued before its holder certificate starts is refused, even once the certificate is valid', () => {
  const [mine] = f.gathered.located;
  const later = resign('Cert', 'p', { ...mine.aCert, from: now + 1000 });
  const early = resign('Located', 'a', { ...mine, aCert: later });
  assert.equal(early.iat, f.locate.iat);
  for (const check of [() => checkLocated(early, f.locate, now + 5000),
    () => checkGathered({ ...f.gathered, located: [early] }, f.locate, now + 5000)])
    assert.throws(check, /binding/);
  const inside = resign('Located', 'a', { ...mine, aCert: later, iat: later.from });
  checkLocated(inside, f.locate, now + 5000);
  checkGathered({ ...f.gathered, located: [inside] }, f.locate, now + 5000);
});

// A failed discover never tells a friend whether the machine exists: only the non-affirmative unconfirmed.
test('discovery/2 failures carry no holder_offline; unconfirmed and the gateway\'s own failures remain', () => {
  const failure = error => ({ v: 1, profile, error, effects: 'none' });
  for (const error of ['unconfirmed', 'gateway_unreachable', 'limit', 'invalid', 'timeout', 'cancelled'])
    assert.deepEqual(decode('Failure', bytes(failure(error))), failure(error));
  assert.throws(() => decode('Failure', bytes(failure('holder_offline'))), /invalid/);
  decode('Failure', bytes({ ...failure('holder_offline'), profile: v.owner.profile }));
});

// Acceptance 8: nothing of discovery/1, its hints or the full profile is taken.
test('retired discovery/1 envelopes, B-signed locate answers and hints are refused everywhere', () => {
  const { retired } = f;
  const packet = { owner: retired.locateOwner, request: retired.locate };
  assert.equal(retired.locate.profile, 'discovery/1');
  for (const stream of [incoming, accept('?requestHash=' + digest(retired.locate))])
    assert.throws(() => decodeStream(stream, bytes(packet)), /invalid/);
  assert.throws(() => checkArrival(packet, atB), /invalid/);
  assert.throws(() => checkRelay(packet, atA), /invalid/);
  assert.throws(() => checkRequest(retired.locate, now), /invalid/);
  for (const type of ['Reply', 'Gathered']) assert.throws(() => decode(type, bytes(retired.located)), /invalid/);
  assert.throws(() => checkGathered(retired.located, f.locate, now), /invalid/);
  assert.throws(() => checkGathered({ ...f.gathered, located: [retired.hint] }, f.locate, now), /invalid/);
  assert.throws(() => decode('Located', bytes(retired.hint)), /invalid/);
  assert.throws(() => signingBytes('Hint', retired.hint), /invalid/);
  assert.equal(Object.hasOwn(records.gateway.streams, 'hint'), false);
  assert.throws(() => decodeStream({ ...incoming, name: 'hint' }, bytes(retired.hint)), /invalid/);
});

// Acceptance 6 and 7. Wire checks cannot consume; this models the host rule the document fixes:
// each holder consumes under (this machine's key, r, proofId) in its own durable ledger, B keeps no proof ledger,
// and B lets one locate per R be in flight.
test('replay: each holder consumes once under its own key, B=A consumes once, the gateway only bounds locates in flight', () => {
  const ledgers = new Map(), inFlight = new Set();
  function hold(machine, forward, sender = keys.b) {
    checkRelay(forward, { ...atA, audience: machine, sender });
    const ledger = ledgers.get(machine) ?? ledgers.set(machine, new Set()).get(machine);
    const key = canonical([machine, forward.request.r, forward.request.proofId]);
    if (ledger.has(key)) return 'replay';
    ledger.add(key);
    return 'consumed';
  }
  function gateway(forward, holders) {
    checkArrival(forward, atB);
    if (forward.request.command.action !== 'locate') return [hold(forward.request.audience, forward)];
    if (inFlight.has(forward.request.r)) return ['limit'];
    inFlight.add(forward.request.r);
    try { return holders.slice(0, 16).map(machine => hold(machine, forward)); } finally { inFlight.delete(forward.request.r); }
  }
  // Two holders, B among them: each consumes the same proof once, no collision on B=A.
  assert.deepEqual(gateway(located, [keys.a, keys.b]), ['consumed', 'consumed']);
  // The same envelope again: B lets it through, every holder refuses it.
  assert.deepEqual(gateway(located, [keys.a, keys.b]), ['replay', 'replay']);
  // B=A discover and a directed discover: one consumption each, then replay.
  assert.deepEqual(gateway(local, []), ['consumed']);
  assert.deepEqual(gateway(local, []), ['replay']);
  assert.deepEqual(gateway(discovered, []), ['consumed']);
  assert.deepEqual(gateway(discovered, []), ['replay']);
  // A second locate from the same R while one is in flight.
  inFlight.add(keys.r);
  assert.deepEqual(gateway(located, [keys.a]), ['limit']);
  assert.equal(ledgers.size, 2);
});

test('cross-clock discovery keeps each host strict on its own signatures', () => {
  const c = binding(false), b = binding(true);
  const { query, proof } = selection;
  const pending = { ...c.expected, requestHash: digest(route), pending: digest(query) };
  checkMutualQuery(query, b.snapshot, b.expected, now - 80);
  assert.throws(() => checkMutualProof(proof, query, c.snapshot, pending, now - 1), /expired/);
  const atC = { ...route, b: keys.b, space: v.owner.space };
  checkForward(located, 'forward-discovery', atC, now - 80, keys.c);
  assert.throws(() => checkForward(located, 'forward-discovery', atC, now - 80, keys.d), /expired/);
  checkArrival(located, { ...atB, now: now - 80 });
  checkRelay(located, { ...atA, now: now - 80 });
  for (const delta of [-80, 80]) {
    const answer = resign('GatewayProof', 'b', { ...proof, iat: now + delta, exp: now + 1000 });
    checkMutualProof(answer, query, c.snapshot, pending, now);
    const one = resign('Located', 'a', { ...f.gathered.located[0], iat: now + delta, exp: now + 1000 });
    checkGathered({ ...f.gathered, located: [one] }, f.locate, now, keys.b);
    checkLocated(one, f.locate, now + delta, keys.a);
    if (delta > 0) assert.throws(() => checkLocated(one, f.locate, now, keys.a), /expired/);
  }
});
