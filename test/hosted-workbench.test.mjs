import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import { WORK_ENVIRONMENT_PROTOCOL as env, RESOURCE_GRANT_PROTOCOL as grants, compileFriendConditions } from '@coda-console/protocol/protocol';
import { hostedInputProblem, hostedProjectionProblem } from '@coda-console/protocol/validate';
import schema from '../client/hosted-workbench.schema.json' with { type: 'json' };
import vectors from '../vectors/hosted-workbench-v1.json' with { type: 'json' };
import { definitions, jcs, sha256 } from './signed-vectors.mjs';

const valid = definitions(schema);
const cases = Object.fromEntries(['grant', 'environment', 'exchange', 'side'].flatMap(group => vectors[group].map(c => [c.name, c])));
const results = {
  'list-hosted-workbenches': 'ListResult', 'hosted-summary': 'Index', 'hosted-draft': 'DraftResult',
  'hosted-read': 'ReadResult', 'hosted-submit': 'Receipt', 'hosted-changes': 'Change', 'hosted-side': 'Side',
};

test('each standalone operation or stream schema matches the named client definition', () => {
  const inputs = {
    'hosted-summary': 'SummaryInput', 'hosted-draft': 'DraftInput', 'hosted-read': 'ReadInput',
    'hosted-submit': 'SubmitInput', 'hosted-changes': 'ChangesInput', 'hosted-side': 'SideInput',
  };
  function same({ $defs, ...body }, name) {
    assert.deepEqual(body, schema.$defs[name], name);
    for (const [key, def] of Object.entries($defs ?? {})) assert.deepEqual(def, schema.$defs[key], key);
  }
  same(env.friendCapabilities.use.conditions, 'Rights');
  for (const [name, op] of Object.entries({ ...env.operations, ...env.streams })) {
    same(op.input, inputs[name]);
    if (op.result) same(op.result, results[name]);
  }
});

test('use fits the unchanged grant envelope and tightening seats in the same millisecond changes the window', () => {
  const check = compileFriendConditions(env.friendCapabilities.use.conditions);
  const ajv = new Ajv({ strict: true });
  for (const { operation, input, expected: { grant, domain, canonicalUtf8, windowId } } of vectors.grant) {
    assert.ok(ajv.compile(grants.operations[operation].input)(input));
    assert.ok(ajv.compile(grants.operations[operation].result)(grant));
    assert.ok(check(input.conditions));
    assert.equal(hostedProjectionProblem('Rights', input.conditions), null);
    assert.equal(hostedInputProblem(operation, input), null);
    assert.equal(hostedProjectionProblem('Grant', grant), null);
    const { state, ...body } = grant;
    assert.equal(state, 'active');
    assert.equal(domain, 'coda:hosted-window:1\n');
    assert.equal(jcs(body), canonicalUtf8);
    assert.equal(sha256(domain + canonicalUtf8), windowId);
  }
  const [issue, update] = vectors.grant.map(v => v.expected);
  assert.equal(issue.windowId, cases.index.expected.summary.scope.windowId);
  assert.equal(issue.grant.updatedAt, update.grant.updatedAt);
  assert.notEqual(issue.windowId, update.windowId);
  const { conditions, grantId } = issue.grant;
  const { input: { value: presetIds } } = vectors.denials.find(c => c.name === 'grant-order');
  const unordered = { ...conditions, presetIds };
  assert.ok(check(unordered)); // JSON Schema checks uniqueness but cannot enforce ordering.
  assert.equal(hostedProjectionProblem('Rights', unordered), 'invalid_input');
  assert.equal(hostedProjectionProblem('Grant', { ...issue.grant, conditions: unordered }), 'invalid_input');
  for (const diff of [{ ownerRoot: 'node:a' }, { roundId: 'A'.repeat(32) }, { extra: 1 },
    ...[[], ['x', 'x'], ['X'], ['x'.repeat(41)], Array.from({ length: 17 }, (_, i) => 's' + i)].map(presetIds => ({ presetIds }))])
    assert.equal(check({ ...conditions, ...diff }), false);
  assert.equal(hostedInputProblem('update-scope', { grantId }), 'invalid_input');
  assert.equal(hostedInputProblem('revoke', { grantId }), null);
  assert.equal(hostedInputProblem('lookup-request', { requestId: cases.first.input.requestId }), null);
});

test('discovery, operations, streams and side descriptors validate independently', () => {
  const ajv = new Ajv({ strict: true });
  for (const { name, operation, input, expected } of [...vectors.environment, ...vectors.exchange, ...vectors.side]) {
    const op = env.operations[operation] ?? env.streams[operation];
    if (op) assert.ok(ajv.compile(op.input)(input), name);
    if (op?.result) assert.ok(ajv.compile(op.result)(expected), name);
    assert.equal(hostedInputProblem(operation, input), null, name);
    assert.equal(hostedProjectionProblem(results[operation], expected), null, name);
    if (operation === 'hosted-side') assert.equal(hostedInputProblem('hosted-side/1', expected), null);
  }
});

test('denials preserve sealed-field priority at any depth and never echo input', () => {
  for (const { name, input: { base, field, value }, error } of vectors.denials.filter(c => !c.name.startsWith('auth-'))) {
    const sample = structuredClone(cases[base]);
    const path = field.split('.');
    const key = path.pop();
    path.reduce((o, k) => o[k], sample)[key] = value;
    const { operation, input, expected } = sample;
    assert.equal(path[0] === 'input' ? hostedInputProblem(operation, input)
      : hostedProjectionProblem(results[operation], expected), error, name);
  }
});

test('closed branches for drafts, submissions, receipts, changes and denials', () => {
  const { first, invalidate, create, index } = cases;
  for (const [op, input] of [
    ['hosted-draft', { ...create.input, text: '' }], ['hosted-draft', { ...cases.save.input, expectedRevision: 2 ** 53 }],
    ['hosted-submit', { ...first.input, text: '' }], ['hosted-submit', { ...first.input, attachments: [] }],
    ['hosted-submit', { ...first.input, defaultTarget: { ...first.input.defaultTarget, open: false } }],
    ['hosted-changes', { listing: '3', cursor: null }], ['hosted-side', []], ['hosted-summary', { cursor: 'a'.repeat(513) }],
    ['list-hosted-workbenches', { hosted: '1', cursor: null }], ['unknown', {}],
  ]) assert.equal(hostedInputProblem(op, input), 'invalid_input');
  const { threadId, ...rest } = first.expected;
  const failed = { ...rest, state: 'failed', code: 'stopped' };
  assert.ok(valid.Receipt(failed));
  for (const receipt of [rest, { ...rest, state: 'failed' }, { ...failed, threadId }, { ...failed, code: 'debug' },
    { ...first.expected, state: 'pending' }, { ...rest, state: 'unknown' }]) assert.ok(!valid.Receipt(receipt));
  const { id, ...change } = invalidate.expected;
  assert.ok(valid.Change({ ...change, target: 'index' }));
  assert.ok(!valid.Change(change) && !valid.Change({ ...change, target: 'index', id }));
  const error = { message: '当前无法使用这个工作台', code: 'conflict', effects: 'unknown' };
  assert.ok(valid.Denial({ error }));
  for (const diff of [{ message: 'debug' }, { code: 'unexpected' }, { effects: 'maybe' }])
    assert.ok(!valid.Denial({ error: { ...error, ...diff } }));
  const row = index.expected.summary.environment;
  for (const diff of [{ defaultPresetId: 'other' }, { presets: [row.presets[0], row.presets[0]] }])
    assert.equal(hostedProjectionProblem('PresetRow', { ...row, ...diff }), 'invalid_input');
});

test('limits apply to the combined index, characters per message and UTF-8 bytes per response', () => {
  const index = cases.index.expected, page = cases['read-thread'].expected;
  const list = cases.discover.expected;
  assert.ok(!valid.ListResult({ ...list, items: Array(33).fill(list.items[0]) }));
  assert.ok(!valid.ReadResult({ ...page, entries: Array(33).fill(page.entries[0]) }));
  const mixed = n => ({ ...index, threads: Array(n).fill(index.threads[0]) });
  assert.equal(hostedProjectionProblem('Index', mixed(31)), null);
  assert.equal(hostedProjectionProblem('Index', mixed(32)), 'invalid_input');
  const text = '字'.repeat(100000);
  assert.equal(hostedInputProblem('hosted-submit', { ...cases.first.input, text }), null);
  assert.equal(hostedInputProblem('hosted-submit', { ...cases.first.input, text: text + '字' }), 'invalid_input');
  const messages = n => ({ ...page, entries: Array.from({ length: n }, (_, i) => ({ ...page.entries[0], id: String(i), text })) });
  assert.equal(hostedProjectionProblem('ReadResult', messages(3)), null);
  assert.equal(hostedProjectionProblem('ReadResult', messages(4)), 'invalid_input');
  const exact = messages(3);
  exact.entries.push({ ...page.entries[0], text: '' });
  const remaining = 1024 * 1024 - Buffer.byteLength(JSON.stringify({ result: exact }));
  exact.entries.at(-1).text = '字'.repeat(Math.floor(remaining / 3)) + 'x'.repeat(remaining % 3);
  assert.equal(hostedProjectionProblem('ReadResult', exact), null);
  exact.entries.at(-1).text += 'x';
  assert.equal(hostedProjectionProblem('ReadResult', exact), 'invalid_input');
});
