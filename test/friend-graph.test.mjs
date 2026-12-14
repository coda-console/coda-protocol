import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import schema from '../schemas/accord/friend-graph-v1.json' with { type: 'json' };
import vectors from '../vectors/friend-graph-v1.json' with { type: 'json' };
import { definitions, jcs, sha256, signature, signingText, verifies } from './signed-vectors.mjs';

const valid = definitions(schema);
const { authors, seeds, rounds, records, cases } = vectors;
const { A, B, C } = authors;
const { a, b, d, f, h } = records;
const domain = 'accord:record:1\n';

function wellFormed(record) {
  if (!valid.Record(record) || Buffer.byteLength(jcs(record)) > 4096) return false;
  const [peer, round] = record.id.split('/');
  const routes = record.body.endpoints ?? [];
  return peer !== record.author && (!round || round === record.body.roundId)
    && routes.every(({ root, machine }, i) => root === record.author && (!i || routes[i - 1].machine < machine));
}

test('original Swift and friends fixture bytes, direct root signatures and rejections', () => {
  const bytes = readFileSync(new URL('../vectors/friend-graph-v1.json', import.meta.url));
  assert.equal(sha256(bytes), '7bc7511a51650b4b6111d11eb608969ff832defa49a474d2512e362f08f16625');
  const { reject } = cases.find(c => c.id === 'extensions');
  for (const [id, record] of Object.entries(records)) {
    const text = signingText(domain, record);
    if (id === 'h') assert.equal(sha256(text), vectors.hSigningBytesSha256);
    if (reject[id] === 'cert_forbidden') {
      assert.ok(verifies(C, text, record.sig));
      assert.ok(!valid.Record(record));
      continue;
    }
    assert.ok(wellFormed(record), id);
    const seed = seeds[Object.keys(authors).find(name => authors[name] === record.author)];
    const accepted = reject[id] !== 'bad_signature';
    assert.equal(signature(seed, text) === record.sig, accepted, id);
    assert.equal(verifies(record.author, text, record.sig), accepted, id);
  }
  assert.ok(!verifies(A, signingText('accord:cert:1\n', a), a.sig));
  assert.ok(!verifies(A, signingText(domain, a), signature(seeds.C, signingText(domain, a))));
});

test('record, reserve and Head discriminate lane, id and body', () => {
  const route = h.body.endpoints[0];
  for (const change of [{ id: A }, { author: A.replace('ed25519', 'x25519') }, { version: 2 ** 53 },
    { sig: '0'.repeat(127) }, { nickname: '' }, { body: { ...a.body, role: 'owner' } },
    { body: { ...f.body, role: 'init' } }, { body: { ...a.body, extra: true } }])
    assert.ok(!wellFormed({ ...a, ...change }));
  for (const endpoints of [[], [{ ...route, root: B }], [route, route], [route, { root: A, machine: B }],
    Array.from({ length: 9 }, (_, i) => ({ root: A, machine: 'ed25519:' + String(i).repeat(64) }))])
    assert.ok(!wellFormed({ ...h, body: { ...h.body, endpoints } }));
  assert.ok(!wellFormed({ ...d, body: { roundId: rounds.y } }));
  for (const [lane, record] of [['claim', f], ['reserve', a], ['close', d]]) {
    assert.ok(valid.Item({ lane, record }));
    const { author, version, sig } = record;
    const head = { lane, author, version, sig, id: lane === 'claim' ? a.id : d.id };
    assert.ok(valid.Head(head));
    assert.ok(!valid.Head({ ...head, id: lane === 'claim' ? d.id : a.id }));
  }
  for (const [lane, record] of [['reserve', f], ['reserve', d], ['claim', d], ['close', a], ['other', a]])
    assert.ok(!valid.Item({ lane, record }));
});

const head = { lane: 'claim', author: A, version: a.version, sig: a.sig, id: B };
const claim = { lane: 'claim', record: b };
const reserve = { lane: 'reserve', record: a };
const epoch = rounds.x;
test('graph-sync@1 closed inputs and results, optional replica root and mandatory hosted pair', () => {
  for (const [op, fields, result] of [
    ['Scan', { cursor: null, limit: 32 }, { reset: false, epoch, heads: [head], nextCursor: null }],
    ['Fetch', { epoch, heads: [head] }, { reset: false, items: [null] }],
    ['Push', { items: [claim] }, { results: ['stored'] }],
    ['LegacyCandidates', { after: null, limit: 1 }, {
      candidates: [{ selfRoot: A, peerRoot: B, links: [{ node: 'n', linkId: '', machine: C }] }], nextAfter: B
    }]
  ]) {
    const input = { peer: null, ...fields };
    const accepts = valid[op + 'Input'];
    assert.ok(accepts(input) && accepts({ ...input, expectedRoot: A }));
    assert.ok(!accepts({ ...input, expectedRoot: null }) && !accepts({ ...input, extra: 1 }));
    const reply = valid[op + 'Result'];
    assert.ok(reply(result) && !reply({ ...result, extra: 1 }));
    if (op === 'LegacyCandidates') {
      assert.ok(!accepts({ ...input, peer: B }));
      continue;
    }
    const hosted = valid['Hosted' + op + 'Input'];
    assert.ok(hosted({ ...fields, peer: B, expectedRoot: A }));
    assert.ok(!hosted({ ...fields, peer: B }) && !hosted({ ...input, expectedRoot: A }));
  }
  assert.ok(valid.ScanResult({ reset: true }) && valid.FetchResult({ reset: true }));
  assert.ok(!valid.FetchResult({ reset: true, items: [] }));
  assert.ok(valid.FetchResult({ reset: false, items: [reserve, claim, null] }));
  const input = { peer: B, expectedRoot: A, items: [reserve] };
  assert.ok(valid.PushInput(input) && !valid.HostedPushInput(input));
  for (const items of [[], Array(33).fill(claim), [{ ...claim, record: records.i }]])
    assert.ok(!valid.PushInput({ peer: null, items }));
  assert.ok(!valid.ScanInput({ peer: null, cursor: null, limit: 33 }));
  assert.ok(!valid.ScanInput({ peer: null, cursor: 'x'.repeat(513), limit: 1 }));
  assert.ok(!valid.FetchInput({ peer: null, epoch, heads: [] }));
  assert.ok(!valid.ScanResult({ reset: false, epoch, heads: Array(33).fill(head), nextCursor: null }));
  assert.ok(valid.PushResult({ results: ['stored', 'known', 'quota', 'out_of_scope', 'bad_record', 'bad_signature', 'cert_forbidden'] }));
  assert.ok(!valid.PushResult({ results: ['ok'] }));
});

test('local commit phases close over their own fields and bound each batch', () => {
  const tx = '00000000-0000-4000-8000-000000000001';
  const base = { v: 1, ownerRoot: A, epoch, tx, seq: 1 };
  for (const fields of [{ phase: 'begin', peerKeys: [B] }, { phase: 'apply', items: [] },
    { phase: 'recover', items: [reserve], part: 0, last: true }])
    assert.ok(valid.CommitInput({ ...base, ...fields }));
  for (const fields of [{ phase: 'begin', peerKeys: [B, B] }, { phase: 'apply', items: Array(33).fill(claim) },
    { phase: 'recover', items: [] }, { phase: 'other', items: [] }])
    assert.ok(!valid.CommitInput({ ...base, ...fields }));
  assert.ok(valid.CommitResult({ tx, seq: 1, state: 'blocked' }));
  assert.ok(!valid.CommitResult({ tx, seq: 1, state: 'active' }));
});

// Independently replay the original fixture. A reserve occupies a slot but never votes in the fold.
test('fixture convergence, quota, permanent closes and pending tie breaks', () => {
  for (const c of cases.filter(c => c.pair)) {
    replay(c, c.in ?? c.partitions?.flat() ?? []);
    if (c.partitions) replay(c, c.partitions.toReversed().flat());
  }

  function replay(c, ids) {
    const heads = new Map();
    function apply(id, source) {
      const record = records[id];
      const { author, kind, id: peer, body: { roundId } } = record;
      const close = kind === 'coda/friend-close';
      const key = author + '/' + peer;
      const slot = close ? key : key + '/' + roundId;
      const newer = old => !old || record.version > old.version || (record.version === old.version && record.sig > old.sig);
      const update = newer(heads.get(key));
      const reserve = !close && roundId && heads.get(slot)?.kind !== 'coda/friend-close' && newer(heads.get(slot));
      if (!update && (!reserve || source === 'author')) return 'known';
      const added = Number(!heads.has(key)) + Number(!!reserve && !heads.has(slot));
      if (!close && source === 'author' && added && heads.size + added > c.quota) return 'quota';
      if (reserve) heads.set(slot, record);
      if (update) heads.set(key, record);
      return 'stored';
    }
    for (const id of ids) apply(id, 'replica');
    if (c.partitions) assert.equal(heads.size, c.usedA, c.id);
    for (const [id, source, outcome, count] of c.steps ?? c.extra ?? []) {
      assert.equal(apply(id, source), outcome, c.id);
      assert.equal(heads.size, count, c.id);
    }
    const [x, y] = c.pair.map(key => authors[key]);
    const claims = [heads.get(x + '/' + y), heads.get(y + '/' + x)];
    if (c.claimB) assert.equal(claims[1], records[c.claimB]);
    const closed = new Set([...heads.values()].filter(r => r.kind === 'coda/friend-close').map(r => r.body.roundId));
    if (c.closed) assert.deepEqual([...closed].sort(), c.closed.map(key => rounds[key]), c.id);
    const open = claims.filter(r => r?.body.roundId && !closed.has(r.body.roundId));
    const active = open.length === 2 && open[0].body.roundId === open[1].body.roundId && open[0].body.role !== open[1].body.role;
    const [init] = open.filter(r => r.body.role === 'init').sort((p, q) => q.version - p.version || (p.author < q.author ? 1 : -1));
    assert.equal(active ? 'active' : init ? 'pending' : 'none', c.state, c.id);
    assert.equal(init?.body.roundId, rounds[c.round], c.id);
    if (c.init) assert.equal(init.author, authors[c.init], c.id);
  }
});
