import assert from 'node:assert/strict';
import { test } from 'node:test';
import { definitionProblem, CORE_PROTOCOLS } from '../protocol.mjs';
import records from '@coda-console/protocol/schemas/friend-packaged-access/records-v1.json' with { type: 'json' };
import v from '@coda-console/protocol/vectors/friend-packaged-access-v1.json' with { type: 'json' };
import {
  canonical, digest, decode, decodeStream, checkShape, checkManage, checkSelected, checkForward, checkIncoming, checkRelay, checkUseTarget,
  checkGathered, checkRequest, checkReply, acceptAddress, fingerprint, signingBytes,
} from '@coda-console/protocol/friend-packaged-access-v1';
import { signature } from './signed-vectors.mjs';

const { request, now, expected, keys, route, reply, owner } = v;
const atC = { ...route, space: owner.space, b: keys.b };
const target = { ...v.target, profile: route.profile };
const row = { ...keys, profile: route.profile, grantId: target.grantId, revision: 3 };
const [located] = v.gathered.located;

test('standalone records, only the two B streams exposed, no core registration', () => {
  for (const record of [records.host, records.gateway]) {
    assert.equal(definitionProblem(record), null);
    assert.ok(!Object.hasOwn(CORE_PROTOCOLS, record.name));
    assert.equal(record.friendCapabilities, undefined);
  }
  assert.deepEqual(records.friendStreams, [{ kind: records.gateway.name, streams: ['incoming-discovery', 'incoming-use'] }]);
  assert.deepEqual(Object.values(records.host.permissions).map(p => p.streams), [['accept-discovery'], ['accept-use']]);
});

test('fixed canonical bytes, Ed25519 signatures, hashes and the accept address', () => {
  assert.deepEqual(decode('Request', Buffer.from(expected.requestJCS)), request);
  assert.equal(canonical(request), expected.requestJCS);
  for (const [name, type, signer, value] of [
    ['request', 'Request', 'r', request], ['owner', 'Owner', 'd', owner], ['reply', 'Reply', 'a', reply],
    ['located', 'Located', 'a', located], ['selected', 'Selected', 'c', v.selected], ['cert', 'Cert', 'p', located.aCert],
  ]) {
    const text = expected.signingText[name];
    assert.equal(signingBytes(type, value).toString(), text);
    assert.equal(signature(v.seeds[signer], text), value.sig);
  }
  assert.equal(digest(request.command.body), expected.bodyHash);
  assert.equal(digest(request), expected.requestHash);
  assert.equal(digest(reply.result), expected.resultHash);
  assert.deepEqual(acceptAddress(request, target.receiver), {
    record: { kind: records.host.name, id: target.receiver }, name: 'accept-use', method: 'POST', suffix: '', search: expected.search,
  });
  assert.equal(acceptAddress(v.discover, target.receiver).name, 'accept-discovery');
  assert.deepEqual(acceptAddress(v.locate, target.receiver), {
    record: { kind: records.host.name, id: target.receiver }, name: 'accept-discovery', method: 'POST', suffix: '',
    search: '?requestHash=' + digest(v.locate),
  });
  assert.throws(() => acceptAddress(request, keys.a), /invalid/);
});

test('single-row toggle, C selection, discover and use requests and replies', () => {
  checkManage(v.manage, row);
  const { provider, receiver, ...off } = v.manage;
  checkManage({ ...off, enabled: false }, row);
  assert.throws(() => checkManage(v.manage, { ...row, revision: 4 }), /conflict/);
  assert.throws(() => checkManage({ ...v.manage, provider: receiver }, row));
  assert.throws(() => checkManage({ ...v.manage, receiver: { ...receiver, version: 8 } }, row), /signature/);
  checkForward({ request: route, owner: v.selectionOwner }, 'select', atC, now);
  checkSelected(v.selected, route, now);
  // Full-profile Located/Gathered only freeze the bytes; answers are taken for discovery/2 locates only.
  assert.throws(() => checkGathered(v.gathered, v.locate, now), /unsupported/);
  checkIncoming(v.discover, 'incoming-discovery', target, now);
  checkReply(v.discovered, v.discover, now);
  checkForward({ request, owner }, 'forward-use', atC, now);
  checkIncoming(request, 'incoming-use', target, now);
  checkReply(reply, request, now);
  checkReply(v.receipt, v.lookup, now);
  assert.throws(() => checkGathered(v.gathered, v.discover, now), /binding/);
  assert.throws(() => checkForward({ request, owner }, 'forward-use', { ...atC, space: target.space }, now), /binding/);
  assert.throws(() => checkIncoming(request, 'incoming-use', { ...target, friend: { ...target.friend, rootAuthor: undefined } }, now));
  assert.throws(() => checkForward({ request, owner }, 'forward-discovery', atC, now));
  assert.throws(() => checkIncoming(request, 'incoming-discovery', target, now));
  assert.throws(() => checkReply(reply, v.retry, now));
  assert.throws(() => checkSelected(v.selected, route, now + 30000), /expired/);
  assert.throws(() => checkGathered(v.gathered, v.locate, now + 30000), /expired/);
});

test('closed command and response pairs, no execution or generic service arguments', () => {
  for (const { command, result } of v.examples) {
    checkShape('Command', command);
    checkShape('Result', result);
    assert.throws(() => checkShape('Command', { ...command, path: '/v1' }));
    assert.throws(() => checkShape('Result', { ...result, data: { ...result.data, author: keys.r } }));
    const q = { ...request, command };
    q.sig = signature(v.seeds.r, signingBytes('Request', q));
    const answer = { ...reply, result, requestHash: digest(q) };
    answer.sig = signature(v.seeds.a, signingBytes('Reply', answer));
    checkReply(answer, q, now);
  }
  assert.throws(() => checkShape('Command', { ...v.examples[2].command, waitMs: 10001 }));
  assert.throws(() => checkShape('Failure', { error: 'timeout', effects: 'none' }));
});

test('fixed rejections, including re-signed machine substitutions and changed trusted context', () => {
  const checks = {
    request: q => checkRequest(q, now),
    // The old vector combines facts now checked at different hops.
    target: t => {
      checkIncoming(request, 'incoming-use', { ...t, profile: route.profile }, now);
      checkRelay({ request, owner }, { stream: t.stream, profile: route.profile, audience: t.audience, p: t.p, roundId: t.roundId, sender: t.b, now });
      checkUseTarget(request, t);
      decodeStream({ ...acceptAddress(request, t.receiver), kind: records.host.name, profile: route.profile, search: t.search },
        Buffer.from(canonical({ request, owner })));
    },
    owner: o => checkForward({ request, owner: o }, 'forward-use', atC, now),
    reply: r => checkReply(r, request, now), clock: t => checkRequest(request, t.now),
  };
  checks.target(v.target);
  for (const { at, path, value, error } of v.reject) {
    const input = structuredClone(at === 'clock' ? { now } : v[at]);
    const parts = path.split('.'), field = parts.pop();
    parts.reduce((obj, key) => obj[key], input)[field] = value.count ? value.repeat.repeat(value.count) : value;
    assert.throws(() => checks[at](input), { message: error }, at + '.' + path);
  }
});

test('reject noncanonical wire and byte overflows before accepting a payload', () => {
  for (const text of [expected.requestJCS + ' ', '{"v":1,' + expected.requestJCS.slice(1), expected.requestJCS.replace('"v":1', '"v":1.0')])
    assert.throws(() => decode('Request', Buffer.from(text)));
  assert.throws(() => canonical('\ud800'));
  assert.throws(() => decode('Request', Buffer.alloc(65537)), /limit/);
  assert.throws(() => decode('Reply', Buffer.alloc(524289)), /limit/);
});

// Model the required state transitions. The wire verifier cannot consume a durable nonce or transact a write.
test('replayed proof, fresh proof after path and instance change, conflict and readback', () => {
  assert.equal(fingerprint(request), expected.fingerprint);
  assert.equal(fingerprint(v.retry), expected.fingerprint);
  assert.equal(fingerprint(v.conflict), expected.conflictFingerprint);
  assert.notEqual(expected.fingerprint, expected.conflictFingerprint);
  const proofs = new Set(), writes = new Map();
  function decide(q) {
    checkRequest(q, now);
    const proof = canonical([q.audience, q.r, q.proofId]);
    if (proofs.has(proof)) return 'replay';
    proofs.add(proof);
    const lookup = q.command.action === 'receipt';
    const key = canonical([q.r, q.command.grantId, q.command.generation, lookup ? q.command.originalId : q.requestId]);
    const hash = lookup ? q.command.fingerprint : fingerprint(q);
    if (writes.has(key)) return writes.get(key) === hash ? 'existing' : 'conflict';
    if (lookup) return 'unknown';
    writes.set(key, hash);
    return 'commit';
  }
  for (const { attempt, expect } of v.stateful) assert.equal(decide(v[attempt]), expect);
  assert.equal(writes.size, 1);
});

test('actual POST targets, exact raw search and empty suffix at every hop', () => {
  const bytes = Buffer.from(expected.requestJCS);
  const start = { profile: route.profile, kind: records.host.name, name: 'start-use', method: 'POST', suffix: '', search: '' };
  const accept = { ...start, name: 'accept-use', search: expected.search };
  const incoming = { ...start, kind: records.gateway.name, name: 'incoming-use' };
  assert.deepEqual(decodeStream(start, bytes), request);
  const packet = Buffer.from(canonical({ request, owner }));
  for (const entry of [accept, incoming]) assert.deepEqual(decodeStream(entry, packet), { request, owner });
  for (const wrong of [{ name: 'start-discovery' }, { kind: records.gateway.name }, { method: 'GET' }, { suffix: '/' }, { search: '?x=1' }])
    assert.throws(() => decodeStream({ ...start, ...wrong }, bytes));
  assert.throws(() => decodeStream(accept, Buffer.from(canonical({ request: v.retry, owner }))));
  assert.throws(() => decodeStream({ ...accept, search: expected.search + '&' + expected.search.slice(1) }, packet));
  assert.throws(() => decodeStream({ ...incoming, name: 'forward-use' }, bytes));
});

test('C-side select, forward-discovery and forward-use still decode full-profile Owner packets', () => {
  const discoverOwner = { ...owner, requestHash: digest(v.discover) };
  discoverOwner.sig = signature(v.seeds.d, signingBytes('Owner', discoverOwner));
  const at = name => ({ kind: records.gateway.name, name, method: 'POST', suffix: '', search: '', profile: owner.profile });
  for (const [name, packet] of [
    ['select', { request: route, owner: v.selectionOwner }],
    ['forward-discovery', { request: v.discover, owner: discoverOwner }],
    ['forward-use', { request, owner }],
  ]) {
    assert.equal(packet.owner.profile, owner.profile);
    const value = decodeStream(at(name), Buffer.from(canonical(packet)));
    assert.deepEqual(value, packet);
    checkForward(value, name, atC, now);
    assert.throws(() => decodeStream({ ...at(name), profile: 'discovery/2' }, Buffer.from(canonical(packet))), /unsupported/);
  }
});

for (const delta of v.clockSkew.acceptedMs) {
  test(`Selected fast by ${delta} ms and client Request fast by the same amount`, () => {
    const answer = { ...v.selected, iat: now + delta };
    answer.sig = signature(v.seeds.c, signingBytes('Selected', answer));
    checkSelected(answer, route, now, keys.d);
    checkRequest(request, now - delta, keys.a);
    if (delta) {
      assert.throws(() => checkSelected(answer, route, now, keys.c), /expired/);
      assert.throws(() => checkRequest(request, now - delta), /expired/);
    }
  });
  test(`Reply slow by ${delta} ms at the holder and the gateway`, () => {
    const answer = { ...reply, iat: now - delta, exp: request.exp - delta };
    answer.sig = signature(v.seeds.a, signingBytes('Reply', answer));
    checkReply(answer, request, now, keys.b);
    checkReply(answer, request, now - delta, keys.a);
  });
}

test('clock allowance preserves duration, end and same-clock boundaries', () => {
  const over = v.clockSkew.refusedMs;
  assert.throws(() => checkRequest(request, now - over, keys.d), /expired/);
  assert.throws(() => checkRequest(request, request.exp, keys.d), /expired/);
  for (const lifetime of [-1, 0, 30001]) {
    const frame = { ...request, iat: now + 80, exp: now + 80 + lifetime };
    frame.sig = signature(v.seeds.r, signingBytes('Request', frame));
    assert.throws(() => checkRequest(frame, now, keys.d), /expired/);
  }
  const early = { ...reply, iat: now - over, exp: request.exp - over };
  early.sig = signature(v.seeds.a, signingBytes('Reply', early));
  assert.throws(() => checkReply(early, request, now, keys.b), /binding/);
});
