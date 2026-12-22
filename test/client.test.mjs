// The HTTP contract between the clients and the backend in client/: every file is exported by the package, every schema is a
// valid draft 2020-12 schema, the operation list and the push samples conform to their own schemas, and every sample request
// and response conforms to the schemas of its operation (a failure to the common error body and one of the errors listed).
import { createPublicKey, verify } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import pkg from '../package.json' with { type: 'json' };

const FILES = ['common.schema.json', 'http.json', 'http.schema.json', 'push-payload.schema.json', 'push.json', 'push.schema.json'];
const SCHEMAS = FILES.filter(file => file.endsWith('.schema.json'));
const read = file => JSON.parse(readFileSync(new URL(`../client/${file}`, import.meta.url), 'utf8'));
const file = Object.fromEntries(FILES.map(name => [name, read(name)]));
const http = file['http.json'], push = file['push.json'];
const fail = message => { throw new Error(message); };
const ajv = () => {
  const checker = new Ajv({ allErrors: true, strict: true, allowUnionTypes: true, logger: { log() {}, warn: fail, error: fail } });
  for (const name of SCHEMAS) checker.addSchema(file[name]);
  return checker;
};
const checker = ajv();
const validator = schema => checker.compile(schema);
const errors = validate => checker.errorsText(validate.errors);

test('every file is exported, is a file of the package, and every schema is valid with its own $id', async () => {
  assert.equal(pkg.exports['./client/*'], './client/*');
  assert.ok(pkg.files.includes('client'));
  for (const name of FILES) {
    const exported = await import(`@coda-console/protocol/client/${name}`, { with: { type: 'json' } });
    assert.deepEqual(exported.default, file[name], name);
  }
  for (const name of SCHEMAS) {
    assert.equal(checker.validateSchema(file[name]), true, `${name}: ${checker.errorsText()}`);
    assert.equal(file[name].$id, `https://coda.pub/client/${name}`);
  }
  for (const [data, schema] of [['http.json', 'http.schema.json'], ['push.json', 'push.schema.json']]) {
    const validate = checker.getSchema(`https://coda.pub/client/${schema}`);
    assert.equal(validate(file[data]), true, `${data}: ${errors(validate)}`);
  }
});

test('the text names the same commit of the main repository and every operation', () => {
  const readme = readFileSync(new URL('../client/README.md', import.meta.url), 'utf8');
  assert.equal(push.source.commit, http.source.commit);
  assert.ok(readme.includes(http.source.commit), 'README names the commit');
  const ids = http.operations.map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length, 'operation IDs are unique');
  for (const id of ids) assert.ok(readme.includes(`\`${id}\``), `README names ${id}`);
});

// A path template's regular expression: {name} is one segment, {name*} one or more, {/name*} none or more, each after a /.
const pattern = template => new RegExp(`^${template.replace(/[.?+^$()|[\]\\]/g, '\\$&')
  .replace(/\{\/[A-Za-z]+\*\}/g, '(?:/[^/]+)*').replace(/\{[A-Za-z]+\*\}/g, '.+').replace(/\{[A-Za-z]+\}/g, '[^/]+')}$`);
const header = (headers, name) => Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];

test('every operation: its schemas compile, and each sample conforms to them', () => {
  const errorBody = checker.getSchema('https://coda.pub/client/common.schema.json#/$defs/errorBody');
  for (const op of http.operations) {
    const query = op.query && validator(op.query), body = op.request?.schema && validator(op.request.schema);
    const answer = op.response.schema && validator(op.response.schema), path = pattern(op.path);
    const names = op.path.match(/\{\/?[A-Za-z]+\*?\}/g) ?? [];
    assert.equal(new Set(names.map(name => name.replace(/[/*]/g, ''))).size, names.length, `${op.id}: path parameters are unique`);
    let succeeded = false;
    for (const { name, request, response } of op.examples) {
      const where = `${op.id} / ${name}`;
      assert.ok(op.method === 'ANY' || [op.method].flat().includes(request.method), `${where}: method`);
      assert.match(request.path, path, `${where}: path`);
      // With a marker, an answer is the operation's own by its header whatever its status; without it, an entry's refusal.
      const { answered } = op.response;
      const success = answered ? header(response.headers, answered.header) === answered.value : op.response.status.includes(response.status);
      if (success) {
        succeeded = true;
        if (query) assert.equal(query(request.query ?? {}), true, `${where}: query: ${errors(query)}`);
        else assert.equal(request.query, undefined, `${where}: the operation takes no query`);
        if (body) assert.equal(body(request.body), true, `${where}: request: ${errors(body)}`);
        if (answer) assert.equal(answer(response.body), true, `${where}: response: ${errors(answer)}`);
        else assert.equal(response.body, undefined, `${where}: a byte answer has no JSON body`);
      } else {
        assert.ok(response.status >= 400, `${where}: ${response.status} is neither a success nor an error`);
        // Only a 400 says the request itself is refused; any other failure is one a well-formed request meets.
        if (response.status !== 400) {
          if (query) assert.equal(query(request.query ?? {}), true, `${where}: query: ${errors(query)}`);
          // A submission's identity is checked before its target is read: what a conflict carries of the target is not held to the schema.
          const conflict = op.id === 'submissions' && response.body?.error?.code === 'idempotency_conflict';
          if (body && !conflict) assert.equal(body(request.body), true, `${where}: request: ${errors(body)}`);
        }
        const code = response.body?.error?.code;
        const listed = op.errors.find(each => each.status === response.status && (each.code === code || each.code === '*'));
        assert.ok(listed, `${where}: ${response.status} ${code} is listed`);
        const shape = listed.schema ? validator(listed.schema) : errorBody;
        assert.equal(shape(response.body), true, `${where}: error body: ${errors(shape)}`);
      }
    }
    assert.ok(succeeded, `${op.id}: at least one sample succeeds`);
  }
});

// A replay is answered with the receipt as it is now: what the first write settled is the same, and the sample shows what
// moved since, so that no one takes a replay for the first receipt again.
test('a replayed write: same request, the first write\'s fields kept, the receipt read again', () => {
  const replays = http.operations.flatMap(op => op.examples.filter(each => each.replays).map(each => [op, each]));
  assert.deepEqual(replays.map(([op]) => op.id).toSorted(), ['thread-message', 'thread-retry']);
  for (const [op, replay] of replays) {
    const first = op.examples.find(({ name }) => name === replay.replays), where = `${op.id} / ${replay.name}`;
    assert.ok(first && first !== replay, `${where}: replays a sample of its operation`);
    assert.deepEqual(replay.request, first.request, `${where}: the same request`);
    for (const key of ['requestId', 'threadId', 'inputId', 'clearedDraftRevision'])
      assert.deepEqual(replay.response.body.operation[key], first.response.body.operation[key], `${where}: operation.${key} is the first write's`);
    assert.notDeepEqual(replay.response.body, first.response.body, `${where}: the receipt is read again, not the first one`);
  }
});

const operation = id => http.operations.find(op => op.id === id);

test('health: ephemeralCompositions is optional, only true, and a sample shows it', () => {
  const health = validator(operation('health').response.schema);
  const body = { version: '0.0.0', epoch: 'e', sessions: [] };
  assert.equal(health(body), true, 'an older backend without it');
  assert.equal(health({ ...body, ephemeralCompositions: true }), true);
  for (const value of [false, 'true', 1, null]) assert.equal(health({ ...body, ephemeralCompositions: value }), false, JSON.stringify(value));
  assert.ok(operation('health').examples.some(({ response }) => response.body?.ephemeralCompositions === true));
  assert.ok(operation('health').examples.some(({ response }) => response.status === 200 && response.body.ephemeralCompositions === undefined));
});

test('submissions: the request is the real one, and members is two or more distinct projects of a new session only', () => {
  const op = operation('submissions');
  assert.deepEqual([op.method, op.path, op.auth], ['POST', '/v1/submissions', 'bearer']);
  assert.match(op.requires, /ephemeralCompositions/);
  const request = validator(op.request.schema);
  const agent = { agent: 'codex', settings: {} };
  const body = (defaultTarget, extra = {}) => ({ requestId: 'r', composer: 'new:p-1', text: 'hi', agent, defaultTarget, ...extra });
  const thread = extra => body({ kind: 'thread', ...extra });
  // What a client sends today stays valid, with or without members.
  assert.equal(request(thread({})), true);
  assert.equal(request(thread({ open: true, checkout: { kind: 'worktree', baseRef: 'main' }, settings: { model: 'm' } })), true, errors(request));
  assert.equal(request(body({ kind: 'message', thread: 't-1' }, { composer: 't-1', draftRevision: 3 })), true, errors(request));
  assert.equal(request(body({ kind: 'loop', thread: 't-1', every: 'PT1H' })), true);
  assert.equal(request(thread({ members: ['p-1', 'p-2'] })), true, errors(request));
  assert.equal(request(thread({ members: ['p-2', 'p-1', 'p-3'] })), true, 'no main member: any order, any number from two');
  // members: at least two, no repeats, strings, a new session's target alone, and not with a checkout the backend fixes.
  for (const members of [[], ['p-1'], ['p-1', 'p-1'], ['p-1', ''], ['p-1', 2], 'p-1', null, { 0: 'p-1', 1: 'p-2' }])
    assert.equal(request(thread({ members })), false, JSON.stringify(members));
  assert.equal(request(thread({ members: ['p-1', 'p-2'], checkout: { kind: 'original' } })), false);
  assert.equal(request(thread({ members: ['p-1', 'p-2'], handoffSource: 't-1' })), false);
  assert.equal(request(body({ kind: 'message', thread: 't-1', members: ['p-1', 'p-2'] })), false);
  assert.equal(request(body({ kind: 'loop', thread: 't-1', every: 'PT1H', members: ['p-1', 'p-2'] })), false);
  // The body is what Composers.submit takes alone: no invented fields (modes are the server's), the required ones.
  assert.equal(request({ ...thread({}), modes: [] }), false);
  for (const key of ['requestId', 'composer', 'text', 'agent', 'defaultTarget']) assert.equal(request(Object.fromEntries(Object.entries(thread({})).filter(([name]) => name !== key))), false, key);
  // What a checkout kind needs is the delivery's to check (a refused result, not a 400): the acceptance takes the shape alone.
  assert.equal(request(thread({ checkout: { kind: 'worktree' } })), true, 'a worktree without baseRef is accepted, then refused at delivery');
  assert.equal(request(thread({ checkout: { kind: 'original', baseRef: 'main' } })), true);
  assert.equal(request(thread({ checkout: { kind: 'handoff' } })), true);
  for (const checkout of [{ kind: 'shared' }, { baseRef: 'main' }, { kind: 'worktree', baseRef: '' }, { kind: 'worktree', baseRef: 'main', extra: 1 }])
    assert.equal(request(thread({ checkout })), false, JSON.stringify(checkout));
  // The guest's limits are not the shape's: a run, a trigger and attachments are well-formed requests.
  assert.equal(request(thread({ run: false })), true);
  assert.equal(request(body({ kind: 'thread' }, { trigger: 'example/trigger', attachments: ['u-1'] })), true);
});

test('submissions: the answer is the coda/submission@1 record, not the write receipt', () => {
  const op = operation('submissions'), answer = validator(op.response.schema);
  assert.notDeepEqual(op.response.schema, { $ref: 'https://coda.pub/client/common.schema.json#/$defs/submission' });
  for (const { response } of op.examples.filter(({ response }) => response.status === 200)) {
    assert.equal(response.body.kind, 'coda/submission@1');
    assert.equal(response.body.operation, undefined, 'no write receipt');
  }
  const { body } = op.examples.find(({ name }) => name.startsWith('带 members')).response;
  assert.equal(answer(body), true);
  assert.equal(answer({ ...body, status: { ...body.status, results: [{ ...body.status.results[0], thread: undefined }] } }), false, 'done has a thread');
  assert.equal(answer({ ...body, status: { ...body.status, results: [{ ...body.status.results[0], state: 'refused', inputId: null }] } }), false, 'refused has a code and a message');
  // The samples cover an ordinary new session, the composition, its replay in another order, and each way to be refused.
  const names = op.examples.map(({ name }) => name);
  for (const part of ['普通单项目', '带 members', '顺序不同', '换了成员集合', '只有一项', '重复项', '受限访客', '被拒', '不认识的值', '没带起点分支'])
    assert.ok(names.some(name => name.includes(part)), part);
  const first = op.examples.find(({ name }) => name.startsWith('带 members')), again = op.examples.find(({ name }) => name.includes('顺序不同'));
  assert.equal(first.request.body.requestId, again.request.body.requestId);
  assert.notDeepEqual(first.request.body.defaultTarget.members, again.request.body.defaultTarget.members);
  assert.deepEqual(first.request.body.defaultTarget.members.toSorted(), again.request.body.defaultTarget.members.toSorted());
  // The record's target, whatever holds it, is one shape, with open for the client to read.
  const holders = [['spec.defaultTarget', record => record.spec.defaultTarget], ['spec.targets[]', record => record.spec.targets[0]], ['status.results[].target', record => record.status.results[0].target]];
  const withTargets = { ...body, spec: { ...body.spec, targets: [{ kind: 'message', thread: 't-1' }] } };
  for (const [where, pick] of holders) {
    assert.equal(answer(withTargets), true, where);
    const opened = (value) => where === 'spec.defaultTarget' ? { ...withTargets, spec: { ...withTargets.spec, defaultTarget: value } }
      : where === 'spec.targets[]' ? { ...withTargets, spec: { ...withTargets.spec, targets: [value] } }
        : { ...withTargets, status: { ...withTargets.status, results: [{ ...withTargets.status.results[0], target: value }] } };
    assert.equal(answer(opened({ ...pick(withTargets), open: false })), true, `${where}: open false`);
    assert.equal(answer(opened({ ...pick(withTargets), open: 'yes' })), false, `${where}: open is a boolean`);
    assert.equal(answer(opened({ ...pick(withTargets), kind: 'other' })), false, `${where}: a kind`);
  }
  for (const { response } of op.examples.filter(({ response }) => response.status === 200))
    for (const result of response.body.status.results.filter(({ target }) => target.kind === 'thread'))
      assert.equal(result.target.open, true, 'a new session\'s target is recorded with open, which the client reads');
  // The identity is checked before the target: a conflict for a kind nothing knows, and a worktree without baseRef is refused at delivery.
  const unknown = op.examples.find(({ name }) => name.includes('不认识的值'));
  assert.equal(unknown.response.status, 409);
  assert.equal(validator(op.request.schema)(unknown.request.body), false);
  assert.deepEqual({ ...unknown.request.body, defaultTarget: null }, { ...first.request.body, defaultTarget: null }, 'the same request, but for the target');
  const late = op.examples.find(({ name }) => name.includes('没带起点分支'));
  assert.equal(late.response.status, 200);
  assert.equal(validator(op.request.schema)(late.request.body), true);
  assert.deepEqual(late.response.body.status.results.map(({ state, code }) => [state, code]), [['refused', 'invalid_input']]);
  // A guest is refused 403 for what a guest may not send, whatever the shape.
  const guests = op.examples.filter(({ name }) => name.startsWith('受限访客'));
  assert.deepEqual(guests.map(({ request }) => Object.keys(request.body).filter(key => key === 'trigger' || key === 'attachments').concat(request.body.defaultTarget.run === false ? ['run'] : [], request.body.defaultTarget.members ? ['members'] : [])).toSorted(),
    [['attachments'], ['members'], ['run'], ['trigger']]);
  for (const [status, code] of [[400, 'invalid_input'], [400, 'invalid_environment'], [401, 'unauthorized'], [403, 'forbidden'], [404, 'not_found'],
    [409, 'idempotency_conflict'], [409, 'environment_cycle'], [409, 'checkout_conflict']])
    assert.ok(op.errors.some(each => each.status === status && each.code === code), `${status} ${code}`);
});

test('projects: ephemeral is an optional boolean, and the project rows of the snapshot and the changes take it', () => {
  const row = validator({ $ref: 'https://coda.pub/client/common.schema.json#/$defs/projectRow' });
  assert.equal(row({ id: 'p-1', name: 'example', path: '/x' }), true, 'an older row stays valid, with fields it did not know');
  assert.equal(row({ id: 'p-1', ephemeral: false }), true);
  assert.equal(row({ id: 'p-eph', ephemeral: true }), true);
  for (const value of ['true', 1, null]) assert.equal(row({ id: 'p-eph', ephemeral: value }), false, JSON.stringify(value));
  const snapshot = validator(operation('snapshot').response.schema), changes = validator(operation('changes').response.schema);
  const projects = [{ id: 'p-1' }, { id: 'p-eph', ephemeral: true }];
  assert.equal(snapshot({ epoch: 'e', revision: 1, itemCursor: 0, threads: [], projects }), true);
  assert.equal(snapshot({ epoch: 'e', revision: 1, itemCursor: 0, threads: [], projects: [{ id: 'p', ephemeral: 'yes' }] }), false);
  assert.equal(changes({ epoch: 'e', revision: 2, sections: { projects } }), true);
  assert.equal(changes({ epoch: 'e', revision: 2, sections: { projects: [{ id: 'p', ephemeral: 1 }] } }), false);
  assert.ok(operation('snapshot').examples.some(({ response }) => response.body?.projects?.some(project => project.ephemeral === true)));
});

test('a process summary\'s expansion is asked with what the history page gave', () => {
  const page = operation('thread-history').examples.find(({ response }) => response.body?.items?.some(item => item.kind === 'process_summary'));
  const [, thread] = page.request.path.match(/^\/v1\/threads\/([^/]+)\/history$/);
  const { data } = page.response.body.items.find(item => item.kind === 'process_summary');
  const [expand] = operation('thread-history-process').examples;
  assert.equal(expand.request.path, `/v1/threads/${thread}/history/process/${data.startItemId}`);
  assert.deepEqual([expand.request.query.historyVersion, expand.request.query.lastSeq, expand.request.query.revision],
    [String(data.historyVersion), String(data.lastSeq), data.revision]);
  assert.equal(expand.response.body.revision, data.revision);
});

// What a client takes a notification to be (Sources/CodaCore/MobilePushReply.swift): its target, and whether the notification
// extension keeps it as a reply preview.
const nonEmpty = value => typeof value === 'string' && value.length > 0;
const target = payload => nonEmpty(payload.machineID) && nonEmpty(payload.threadID);
function preview(payload) {
  const { reply, aps } = payload, body = aps?.alert?.body;
  if (!target(payload) || !nonEmpty(payload.serviceID) || !(Number.isFinite(payload.settledAt) && payload.settledAt > 0)) return false;
  if (!reply || typeof reply !== 'object' || !nonEmpty(reply.id) || !(reply.historyVersion >= 0)) return false;
  for (const key of ['seq', 'historyVersion', 'createdAt']) if (typeof reply[key] !== 'number') return false;
  if (reply.workEnvironment ? reply.workEnvironment.holder !== payload.machineID : typeof reply.projectId !== 'string') return false;
  // A preset session's reply names its seat instead of the agent.
  if (typeof reply.turnId !== 'string' || (reply.preset ? Object.hasOwn(reply, 'agent') : typeof reply.agent !== 'string')) return false;
  if (typeof reply.truncated !== 'boolean') return false;
  const message = reply.kind === undefined && nonEmpty(reply.turnId) && reply.seq > 0;
  const card = reply.kind === 'request' && reply.request?.id === reply.id;
  return (message || card) && nonEmpty(body) && Buffer.byteLength(body) <= 4096;
}

test('push payloads: each valid one conforms and fits, is taken as it says, and no invalid one conforms', () => {
  const validate = checker.getSchema('https://coda.pub/client/push-payload.schema.json');
  for (const { name, target: targeted, preview: previewed, payload } of [...push.valid, ...push.workEnvironments, ...push.presets]) {
    assert.equal(validate(payload), true, `${name}: ${errors(validate)}`);
    assert.ok(Buffer.byteLength(JSON.stringify(payload)) <= 4096, `${name}: at most 4096 bytes`);
    assert.equal(target(payload), targeted, `${name}: target`);
    assert.equal(preview(payload), previewed, `${name}: preview`);
  }
  for (const { name, payload } of push.invalid) assert.equal(validate(payload), false, name);
  for (const kind of ['request', 'run', 'session', 'machine', undefined])
    assert.ok(push.valid.some(({ payload }) => payload.reply !== null && payload.reply?.kind === kind), `a sample of reply kind ${kind ?? 'message'}`);
});

test('usage receipts: a pending draft has no sig or cert, a signed one has sig and no cert, and the snapshot and changes carry the drafts', () => {
  const ref = name => validator({ $ref: `https://coda.pub/client/common.schema.json#/$defs/${name}` });
  const pending = ref('pendingUsageReceipt'), signed = ref('signedUsageReceipt');
  const draft = operation('snapshot').examples.find(({ response }) => response.body?.pendingUsageReceipts).response.body.pendingUsageReceipts[0];
  const sig = 'cd'.repeat(64);
  assert.equal(pending(draft), true);
  assert.equal(pending({ ...draft, sig }), false, 'a draft is not signed');
  assert.equal(pending({ ...draft, cert: {} }), false);
  assert.equal(signed({ ...draft, sig }), true);
  assert.equal(signed(draft), false, 'no sig');
  assert.equal(signed({ ...draft, sig, cert: {} }), false, 'root-only');
  assert.equal(signed({ ...draft, sig: 'cd' }), false);
  const slot = (...values) => ({ ...draft, body: { ...draft.body, items: [{ ...draft.body.items[0], slots: [values] }] } });
  assert.equal(pending(slot(1800000, 0, 0, 0, 0)), true);
  assert.equal(pending(slot(1800001, 0, 0, 0, 0)), false, 'not on a slot boundary');
  assert.equal(pending(slot(1800000, -1, 0, 0, 0)), false);
  assert.equal(pending(slot(1800000, 0, 0, 0)), false);
  assert.equal(pending({ ...draft, body: { ...draft.body, items: [{ ...draft.body.items[0], model: {} }] } }), false, 'a model has an identity');
  assert.equal(pending({ ...draft, audience: ['friends'] }), false);
  assert.equal(pending({ ...draft, kind: 'coda/other' }), false);
  const snapshot = validator(operation('snapshot').response.schema), changes = validator(operation('changes').response.schema);
  assert.equal(snapshot({ epoch: 'e', revision: 1, itemCursor: 0, threads: [], pendingUsageReceipts: [draft] }), true);
  assert.equal(snapshot({ epoch: 'e', revision: 1, itemCursor: 0, threads: [], pendingUsageReceipts: [{ ...draft, sig }] }), false);
  assert.equal(changes({ epoch: 'e', revision: 2, pendingUsageReceipts: [draft] }), true);
  assert.equal(changes({ epoch: 'e', revision: 2, pendingUsageReceipts: [{}] }), false);
  const op = operation('usage-receipt-submit'), request = validator(op.request.schema), answer = validator(op.response.schema);
  assert.deepEqual([op.method, op.path, op.auth], ['POST', '/v1/usage/receipts', 'bearer']);
  assert.equal(request({ record: { ...draft, sig } }), true);
  assert.equal(request({ record: draft }), false);
  for (const state of ['accepted', 'duplicate']) assert.equal(answer({ state, id: draft.id, version: 3 }), true);
  assert.equal(answer({ state: 'other', id: draft.id, version: 3 }), false);
  assert.deepEqual(op.errors.map(({ status, code }) => `${status} ${code}`), ['400 invalid_input', '401 unauthorized', '403 forbidden', '409 receipt_stale']);
});

test('usage receipts: id format, model identity, and the samples carry real Ed25519 root signatures', () => {
  const ref = name => validator({ $ref: `https://coda.pub/client/common.schema.json#/$defs/${name}` });
  const id = ref('usageReceiptId'), model = ref('resourceUsageModel'), body = ref('resourceUsageBody');
  assert.equal(id('src-1/2026-12-10'), true);
  for (const bad of ['bad', 'src-1/2026-12', '/2026-12-10', 'a/b/2026-12-10', 'a\u0000b/2026-12-10', `${'x'.repeat(250)}/2026-12-10`]) assert.equal(id(bad), false, bad);
  assert.equal(model({ s: 'm' }), true);
  assert.equal(model({ s: 'm', extra: true }), true);
  for (const bad of [{}, { extra: true }, { s: '' }]) assert.equal(model(bad), false, JSON.stringify(bad));
  const sample = operation('snapshot').examples.find(({ response }) => response.body?.pendingUsageReceipts).response.body.pendingUsageReceipts[0].body;
  assert.equal(body({ ...sample, provider: 'a/b' }), false);
  assert.equal(body({ ...sample, provider: 'a\u0000b' }), false);
  // AIP-01: the signature is over "accord:record:1\n" + the RFC 8785 form of the record without sig.
  const jcs = v => Array.isArray(v) ? `[${v.map(jcs).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${jcs(v[k])}`).join(',')}}` : JSON.stringify(v);
  const spki = Buffer.from('302a300506032b6570032100', 'hex');
  const signedBy = ({ sig, ...record }) => verify(null, Buffer.from(`accord:record:1\n${jcs(record)}`),
    createPublicKey({ key: Buffer.concat([spki, Buffer.from(record.author.slice(8), 'hex')]), format: 'der', type: 'spki' }), Buffer.from(sig, 'hex'));
  const samples = operation('usage-receipt-submit').examples.filter(({ response }) => response.status !== 400);
  assert.equal(samples.length, 4);
  for (const { name, request } of samples) assert.equal(signedBy(request.body.record), true, name);
  const { sig, ...unsigned } = samples[0].request.body.record;
  assert.equal(signedBy({ ...unsigned, version: 9, sig }), false, 'a changed record fails');
  assert.equal(snapshotDraft().author, unsigned.author);
  function snapshotDraft() { return operation('snapshot').examples.find(({ response }) => response.body?.pendingUsageReceipts).response.body.pendingUsageReceipts[0]; }
  assert.equal(jcs(unsigned), jcs(snapshotDraft()));
});

test('work environments: owner operations, full update vs create, explicit unavailable reason', () => {
  const op = operation('work-environments'), request = validator(op.request.schema), answer = validator(op.response.schema);
  const { request: create, response } = op.examples.find(e => e.name === 'configure-work-environment');
  const { workEnvironment, revision, spec, runtimes } = response.body.result;
  const input = { workEnvironment, expectedRevision: revision, spec, status: { state: 'disabled' } };
  assert.ok(request({ ...create.body, input }));
  for (const field of Object.keys(input)) assert.ok(!request({ ...create.body, input: { ...input, [field]: undefined } }));
  assert.ok(!request({ ...create.body, parent: { kind: 'plugin', id: 'test' } }));
  const candidate = { ...runtimes[0], available: false };
  assert.ok(!answer({ result: { ...response.body.result, runtimes: [candidate] } }));
  assert.ok(answer({ result: { ...response.body.result, runtimes: [{ ...candidate, reason: '未安装' }] } }));
  const health = validator(operation('health').response.schema);
  const enabled = operation('health').examples.find(e => e.response.body?.workEnvironmentSwitching).response.body;
  for (const key of ['workEnvironments', 'workEnvironmentSwitching'])
    assert.ok(!health({ ...enabled, [key]: false }));
  assert.ok(!op.errors.some(e => e.status === 409 && e.code === 'invalid_state'));
  assert.ok(!operation('submission-read').errors.some(e => e.status === 409 && e.code === 'forbidden'));
});

test('health reports the environment manager anchor in five states, closed and anchored to its own kind', () => {
  const health = validator(operation('health').response.schema);
  const ready = operation('health').examples.find(e => e.response.body?.environmentManager).response.body;
  const { environmentManager: { record } } = ready, { environmentManager, ...absent } = ready;
  for (const state of [undefined, { enabled: false }, { enabled: true }, { enabled: true, record }, { enabled: false, record }])
    assert.ok(health({ ...absent, ...(state && { environmentManager: state }) }), errors(health));
  for (const state of [{}, { enabled: 'true' }, { record }, { enabled: true, extra: 1 }, { enabled: true, record: null },
    { enabled: true, record: { ...record, kind: 'coda/work-environment@2' } },
    { enabled: true, record: { ...record, kind: 'coda/environment-manager@2' } },
    { enabled: true, record: { ...record, id: 'not-a-uuid' } },
    { enabled: true, record: { ...record, id: record.id.toUpperCase() } },
    { enabled: true, record: { ...record, holder: record.id } },
    { enabled: true, record: { kind: record.kind } }])
    assert.ok(!health({ ...absent, environmentManager: state }), JSON.stringify(state));
});

test('work environments: first submission needs a matching draft form and closed target, follow-up stays a message', () => {
  const op = operation('submissions'), request = validator(op.request.schema), answer = validator(op.response.schema);
  const vector = validator(read('../vectors/composer-protocol.schema.json'));
  const first = op.examples.find(e => e.name === '工作环境首投'), next = op.examples.find(e => e.name === '工作环境续投');
  const body = first.request.body, target = body.defaultTarget, env = target.workEnvironment;
  assert.equal(body.composer, `new-work:${env.holder}:${env.id}`);
  assert.equal(target.runtime.holder, env.holder);
  for (const change of [{ checkout: null }, { checkout: { kind: 'original' } }, { members: ['a', 'b'] }, { handoffSource: 't' },
    { parentThreadId: 't' }, { packaged: 'p' }, { agent: body.agent }, { runtime: undefined }, { workEnvironment: undefined },
    { runtime: env }, { workEnvironment: { ...env, holder: undefined } }, { nextRuntime: target.runtime }])
    assert.ok(!request({ ...body, defaultTarget: { ...target, ...change } }), JSON.stringify(change));
  for (const change of [{ composer: 'new:p' }, { composer: 'new-work:bad' }, { agent: { agent: 'codex', settings: {} } },
    { defaultTarget: { kind: 'thread' } }, { trigger: 'a/b' }, { draftRevision: 0 }, { defaultTarget: next.request.body.defaultTarget }])
    assert.ok(!request({ ...body, ...change }));
  for (const field of ['runtime', 'workEnvironment', 'expectedParticipant'])
    assert.ok(!request({ ...next.request.body, defaultTarget: { ...next.request.body.defaultTarget, [field]: target.runtime } }));
  const composer = { kind: 'coda/composer@1', id: body.composer, revision: '1:1',
    spec: { workEnvironment: env, modes: [] }, status: { compactions: 0, modes: [] } };
  assert.ok(vector({ 'coda/composer@1': [composer], 'coda/submission@1': [first.response.body, next.response.body] }), errors(vector));
  for (const { response: { body: record } } of [first, next]) {
    const [result] = record.status.results;
    assert.deepEqual(record.spec.workEnvironment, env);
    assert.deepEqual(result.workEnvironment, env);
    assert.deepEqual(result.target, record.spec.defaultTarget);
    assert.equal(result.thread, next.request.body.composer);
    for (const change of [{ projectId: 'p' }, { workEnvironment: undefined }])
      assert.ok(!answer({ ...record, spec: { ...record.spec, ...change } }));
    for (const change of [{ workEnvironment: undefined }, { workspaceMounted: true }, { workspaceMounted: undefined },
      { views: undefined }, { thread: undefined }, { target: { ...result.target, checkout: {} } }])
      assert.ok(!answer({ ...record, status: { ...record.status, results: [{ ...result, ...change }] } }));
  }
});

test('work environments: resolve the session before accepting run, reject it in both sealed echoes', () => {
  const op = operation('submissions'), request = validator(op.request.schema), answer = validator(op.response.schema);
  const follow = op.examples.find(e => e.name === '工作环境续投');
  const closed = validator({ $ref: 'https://coda.pub/client/common.schema.json#/$defs/environmentMessageTarget' });
  assert.ok(closed(follow.request.body.defaultTarget));
  for (const run of [true, false]) {
    const { request: { body }, response } = op.examples.find(e => e.name === `工作环境续投拒绝 run: ${run}`);
    assert.equal(body.composer, follow.request.body.composer);
    assert.deepEqual(body.defaultTarget, { ...follow.request.body.defaultTarget, run });
    assert.ok(request(body), 'the wire request alone cannot tell which session has a directory');
    assert.ok(!closed(body.defaultTarget));
    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, 'invalid_input');
    assert.equal(response.body.error.effects, 'none');
    for (const pick of [r => r.spec.defaultTarget, r => r.status.results[0].target]) {
      const record = structuredClone(follow.response.body);
      pick(record).run = run;
      assert.ok(!answer(record), 'each sealed echo independently excludes run');
    }
    const directory = structuredClone(follow.response.body);
    delete directory.spec.workEnvironment;
    directory.spec.projectId = 'p-1';
    const [result] = directory.status.results;
    delete result.workEnvironment;
    result.workspaceMounted = true;
    directory.spec.defaultTarget.run = result.target.run = run;
    assert.ok(answer(directory), errors(answer));
  }
});

test('work environments: every list, detail, receipt and push distinguishes no workspace from missing detail', () => {
  const detail = operation('thread-detail'), body = detail.examples.find(e => e.name === '明确无工作区').response.body;
  const { thread } = body;
  for (const id of ['snapshot', 'changes', 'thread-archives', 'thread-children']) {
    const schema = operation(id).response.schema.properties.threads;
    const list = validator(schema);
    assert.ok(list([thread, { id: 'old' }, { id: 'p', projectId: 'p', workspaceMounted: true }]));
    for (const change of [{ projectId: 'p' }, { views: undefined }, { views: [{}] }, { workEnvironment: undefined },
      { workspaceMounted: undefined }, { workspaceMounted: true }]) assert.ok(!list([{ ...thread, ...change }]), id);
  }
  const receipt = { ...operation('thread-message').examples[0].response.body, thread, checkout: null };
  for (const [schema, value] of [[detail.response.schema, body], [operation('thread-message').response.schema, receipt]]) {
    const check = validator(schema);
    assert.ok(check(value), errors(check));
    for (const checkout of [undefined, {}]) assert.ok(!check({ ...value, checkout }));
  }
  assert.deepEqual(push.workEnvironments.map(e => e.payload.reply.kind ?? 'message').sort(), ['message', 'request']);
  for (const { payload } of push.workEnvironments)
    assert.equal(preview({ ...payload, machineID: 'another' }), false);
});

test('access grants: unmigrated is optional with a closed reason set, repair is owner-shaped and carries the expected revision', () => {
  const list = operation('access-grants'), repair = operation('access-grant-repair');
  const answer = validator(list.response.schema), request = validator(repair.request.schema), result = validator(repair.response.schema);
  const full = list.examples.find(e => e.response.body.unmigrated).response.body;
  const { unmigrated, ...old } = full;
  assert.ok(answer(old), 'an older host has no unmigrated');
  assert.ok(answer({ ...old, unmigrated: [] }));
  // The first hosts to serve this list had neither the packaged Agent nor the terms of a grant.
  const early = ({ packaged, model, effort, options, name, ...kept }) => kept;
  assert.ok(answer({ revision: 1, grants: old.grants.map(early), invites: old.invites.map(early) }), 'an early host has rows without terms');
  assert.equal(answer({ ...old, grants: [{ ...early(old.grants[0]), subject: undefined }] }), false);
  assert.deepEqual(checker.getSchema('https://coda.pub/client/common.schema.json#/$defs/unmigratedAccessReason').schema.enum,
    ['id_too_long', 'id_conflict', 'subject_invalid', 'conditions_invalid']);
  const [row] = unmigrated, listed = value => answer({ ...old, unmigrated: [value] });
  assert.ok(listed({ ...row, id: 'x'.repeat(4096), reason: 'id_too_long' }), 'the source ID is given whole');
  for (const bad of [{ ...row, reason: 'unverified' }, { ...row, friendAccess: null }, { ...row, repairable: undefined },
    { ...row, reason: 'subject_invalid', repairable: true }, { ...row, reason: 'conditions_invalid', repairable: true }])
    assert.equal(listed(bad), false, JSON.stringify(bad));
  assert.equal(answer({ ...old, grants: [{ ...full.grants[0], friendAccess: null }] }), false);

  const done = repair.examples.find(e => e.response.status === 200);
  for (const sourceId of ['a', 'x'.repeat(4096)])
    assert.ok(request({ ...done.request.body, input: { sourceId, expectedRevision: 0 } }));
  for (const input of [{}, { sourceId: 'a' }, { expectedRevision: 1 }, { sourceId: '', expectedRevision: 1 },
    { sourceId: 'a', expectedRevision: '1' }, { sourceId: 'a', expectedRevision: 1, subject: full.grants[0].subject }])
    assert.equal(request({ ...done.request.body, input }), false, JSON.stringify(input));
  assert.equal(request({ ...done.request.body, awaited: false }), false);
  assert.equal(request({ ...done.request.body, operation: 'restore-work-environment' }), false);
  assert.notEqual(done.response.body.result.grant.id, done.request.body.input.sourceId);
  assert.equal(result({ result: { grant: done.response.body.result.grant } }), false);
  assert.equal(result({ result: { ...done.response.body.result, grant: early(done.response.body.result.grant) } }), false, 'a grant given out now has every term');
  // The examples share one list: what is repaired has no grant in force for its target, what conflicts has one.
  const target = each => JSON.stringify([each.subject, each.projectId, each.agentRef, each.packaged]);
  const covered = id => old.grants.some(grant => target(grant) === target(unmigrated.find(each => each.id === id)));
  const conflict = repair.examples.find(e => e.response.body.error?.code === 'conflict');
  assert.equal(covered(done.request.body.input.sourceId), false);
  assert.equal(target(done.response.body.result.grant), target(unmigrated.find(each => each.id === done.request.body.input.sourceId)));
  assert.equal(covered(conflict.request.body.input.sourceId), true);
});
