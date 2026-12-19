import assert from 'node:assert/strict';
import { test } from 'node:test';
import records from '@coda-console/protocol/schemas/friend-packaged-access/records-v1.json' with { type: 'json' };
import v from '@coda-console/protocol/vectors/friend-packaged-access-v1.json' with { type: 'json' };
import discovery from '@coda-console/protocol/vectors/friend-packaged-discovery-v1.json' with { type: 'json' };
import use from '@coda-console/protocol/vectors/friend-packaged-use-v1.json' with { type: 'json' };
import {
  canonical, decodeStream, signingBytes, checkForward, checkArrival, checkIncoming, checkRelay,
  checkUseTarget, checkReply, acceptAddress, fingerprint,
} from '@coda-console/protocol/friend-packaged-access-v1';
import { signature } from './signed-vectors.mjs';

const { profile, apply, open } = use;
const { now, keys } = v;
const atC = { ...discovery.route, profile, b: keys.b, space: v.owner.space };
const atB = { ...use.arrival, profile, now };
const atA = { ...use.relay, profile, now };
const row = use.target;
const bytes = value => Buffer.from(canonical(value));
const post = (name, search = '') => ({
  kind: (name.startsWith('start-') || name.startsWith('accept-') ? records.host : records.gateway).name,
  name, method: 'POST', suffix: '', search, profile,
});
const packet = ({ request, owner }) => ({ request, owner });

for (const { request, owner, reply, expected } of [apply, open]) {
  test(request.command.action + ' through four use streams to the discovered holder', () => {
    const [item] = discovery.discovered.result.data.items;
    assert.equal(request.audience, discovery.discovered.audience);
    assert.equal(request.command.grantId, item.grantId);
    assert.equal(request.command.generation, item.generation);
    const start = decodeStream(post('start-use'), bytes(request));
    const body = bytes({ request: start, owner });
    const forward = decodeStream(post('forward-use'), body);
    checkForward(forward, 'forward-use', atC, now);
    checkArrival(decodeStream(post('incoming-use'), body), atB);
    const address = acceptAddress(forward.request, v.target.receiver);
    assert.equal(address.search, expected.search);
    const accepted = decodeStream({ ...address, kind: address.record.kind, profile }, body);
    checkRelay(accepted, atA);
    checkUseTarget(accepted.request, row);
    checkReply(reply, start, now);
  });
}

test('use requires Forward at C, B and A, Request at D', () => {
  const bare = bytes(apply.request);
  assert.throws(() => decodeStream(post('start-use'), bytes(packet(apply))), /invalid/);
  for (const entry of [post('forward-use'), post('incoming-use'), post('accept-use', apply.expected.search)])
    assert.throws(() => decodeStream(entry, bare), /invalid/);
  assert.throws(() => checkArrival(apply.request, atB), /invalid/);
  assert.throws(() => checkRelay(apply.request, atA), /invalid/);
});

test('the combined target validator is no longer exported', async () => {
  const api = await import('@coda-console/protocol/friend-packaged-access-v1');
  assert.equal(Object.hasOwn(api, 'checkTarget'), false);
});

for (const [name, value] of [['start-use', apply.request], ['forward-use', packet(apply)]]) {
  test(name + ' decoding rejects an omitted or wrong profile', () => {
    const { profile, ...entry } = post(name);
    assert.throws(() => decodeStream(entry, bytes(value)), /unsupported/);
    assert.throws(() => decodeStream({ ...entry, profile: discovery.profile }, bytes(value)), /unsupported/);
  });
}

test('checkForward rejects an omitted or wrong use profile', () => {
  const { profile, ...route } = atC;
  assert.throws(() => checkForward(packet(apply), 'forward-use', route, now), /unsupported/);
  assert.throws(() => checkForward(packet(apply), 'forward-use', { ...route, profile: discovery.profile }, now), /unsupported/);
});

test('checkIncoming rejects an omitted or wrong use profile', () => {
  checkIncoming(apply.request, 'incoming-use', { ...v.target, profile }, now);
  assert.throws(() => checkIncoming(apply.request, 'incoming-use', v.target, now), /unsupported/);
  assert.throws(() => checkIncoming(apply.request, 'incoming-use', { ...v.target, profile: discovery.profile }, now), /unsupported/);
});

test('use envelopes at B and A require an explicit full profile', () => {
  const forward = packet(apply);
  for (const profile of [undefined, discovery.profile]) {
    for (const entry of [post('incoming-use'), post('accept-use', apply.expected.search)])
      assert.throws(() => decodeStream({ ...entry, profile }, bytes(forward)), /unsupported/);
    assert.throws(() => checkArrival(forward, { ...atB, profile }), /unsupported/);
    assert.throws(() => checkRelay(forward, { ...atA, profile }), /unsupported/);
  }
});

test('discovery arrival and relay ignore the caller profile even when it is full', () => {
  const forward = { request: discovery.discover, owner: discovery.discoverOwner };
  checkArrival(forward, { ...atB, stream: 'incoming-discovery' });
  checkRelay(forward, { ...atA, stream: 'accept-discovery' });
});

test('discovery and use envelopes cannot cross streams even with matching signatures', () => {
  const discover = { request: discovery.discover, owner: discovery.discoverOwner };
  for (const [forward, scope, profile, search] of [
    [discover, 'use', discovery.profile, discovery.relay.search],
    [packet(apply), 'discovery', use.profile, apply.expected.search],
  ]) {
    for (const hop of ['incoming', 'accept']) {
      const name = hop + '-' + scope;
      assert.throws(() => decodeStream({ ...post(name, hop === 'accept' ? search : ''), profile }, bytes(forward)));
    }
    assert.throws(() => checkArrival(forward, { ...atB, stream: 'incoming-' + scope, profile }), /binding/);
    assert.throws(() => checkRelay(forward, { ...atA, stream: 'accept-' + scope, profile }), /binding/);
  }
  assert.throws(() => checkRelay(packet(apply), { ...atA, stream: undefined }), /binding/);
  const fullDiscover = { request: v.discover, owner: { ...v.owner, requestHash: v.discovered.requestHash } };
  fullDiscover.owner.sig = signature(v.seeds.d, signingBytes('Owner', fullDiscover.owner));
  assert.throws(() => checkArrival(fullDiscover, { ...atB, stream: 'incoming-discovery' }), /unsupported/);
  assert.throws(() => checkRelay(fullDiscover, { ...atA, stream: 'accept-discovery' }), /unsupported/);
  assert.throws(() => checkUseTarget(v.discover, { ...use.relay, subject: row.subject }), /binding/);
  assert.throws(() => checkUseTarget({ ...apply.request, profile: discovery.profile }, row), /binding/);
  const mixed = { request: apply.request, owner: discovery.discoverOwner };
  assert.throws(() => decodeStream(post('incoming-use'), bytes(mixed)), /unsupported/);
  assert.throws(() => checkArrival(mixed, atB), /unsupported/);
  assert.throws(() => checkRelay(mixed, atA), /unsupported/);
});

test('after relay validation the original grant row needs no profile or remote channel', () => {
  checkRelay(packet(apply), atA);
  checkUseTarget(apply.request, row);
  checkUseTarget(apply.request, { ...row, profile: discovery.profile });
});

test('use binds the authenticated channel at B, actual relay at A and local grant row', () => {
  // The standalone incoming check compares the trusted route even if the channel still matches.
  for (const change of [{ r: keys.p }, { c: keys.b }])
    assert.throws(() => checkIncoming(apply.request, 'incoming-use', { ...v.target, profile, ...change }, now), /binding/);
  for (const { at, path, value, signer, error } of use.reject) {
    const input = structuredClone({ arrival: atB, relay: atA, target: row, ...packet(apply) });
    const parts = path.split('.'), field = parts.pop();
    parts.reduce((obj, key) => obj[key], input[at])[field] = value;
    if (signer) input.owner.sig = signature(v.seeds[signer], signingBytes('Owner', input.owner));
    const rejects = check => assert.throws(check, { message: error }, at + '.' + path);
    if (at === 'target') {
      // The current relationship matches even when the row belongs to an old round or another holder.
      checkRelay(packet(input), input.relay);
      rejects(() => checkUseTarget(input.request, input.target));
    } else {
      if (at !== 'relay') rejects(() => checkArrival(packet(input), input.arrival));
      if (at !== 'arrival') rejects(() => checkRelay(packet(input), input.relay));
    }
  }
});

test('apply fingerprint survives a retry but rejects changed content for the same business ID', () => {
  const { request, expected } = apply;
  assert.equal(fingerprint(request), expected.fingerprint);
  assert.equal(fingerprint(v.retry), expected.fingerprint);
  assert.equal(v.conflict.requestId, request.requestId);
  assert.notEqual(fingerprint(v.conflict), expected.fingerprint);
});
