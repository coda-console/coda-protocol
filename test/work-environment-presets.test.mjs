// The preset (sealed) use projection: capability negotiation, the use rows, the preset branch of /v1/submissions with its
// hard refusal, and every read exit's sealed shape, each with the shared vectors' counterexamples.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import {
  submissionRequestProblem, submissionRecordProblem, composerListingProblem, workEnvironmentCallProblem,
  threadRowProblem, threadDetailProblem, pushPayloadProblem, presetProjectionProblem,
  threadChangesProblem, threadPageProblem, threadHistoryProblem, threadDraftSaveProblem, threadWriteProblem,
  presetUserPayload, presetExecutionFieldsProblem,
} from '@coda-console/protocol/validate';
import common from '../client/common.schema.json' with { type: 'json' };
import pushSchema from '../client/push-payload.schema.json' with { type: 'json' };
import http from '../client/http.json' with { type: 'json' };
import push from '../client/push.json' with { type: 'json' };
import vectors from '../vectors/work-environment.json' with { type: 'json' };

const { presets } = vectors, { context, refusal } = presets;
const operation = id => http.operations.find(o => o.id === id);
const example = (id, name) => structuredClone(operation(id).examples.find(e => e.name === name) ?? assert.fail(name));
const ajv = new Ajv({ strict: true, allowUnionTypes: true }).addSchema(common).addSchema(pushSchema);
const schema = id => ajv.compile(operation(id).response.schema);
const snapshotSchema = schema('snapshot'), changesSchema = schema('changes'), recordSchema = schema('submissions');
const pushCheck = ajv.getSchema(pushSchema.$id);
const detailSchema = schema('thread-detail'), refusalSchema = ajv.getSchema(common.$id + '#/$defs/presetRefusal');
// What the HTTP schema of an exit says alone, as a problem function.
const bySchema = check => value => check(value) ? null : 'schema';
const { holder, workEnvironment, threadId } = context;
const sealed = { holder, workEnvironment, presets: context.presets };
const session = { ...sealed, threadId };
const bases = Object.fromEntries(Object.entries(presets.requests).map(([key, name]) => [key, example('submissions', name)]));
const requestContext = key => key === 'single' ? { ...context.single, threadId: null } : key === 'first' ? { ...sealed, threadId: null } : session;

function field(value, pointer) {
  const parts = pointer.slice(1).split('/'), key = parts.pop();
  return [parts.reduce((object, part) => object[part], value), key];
}
// Each pointer of a group, added or replaced alone, must be refused.
function cases(label, group, base, problem) {
  assert.equal(problem(base), null, label + ' positive');
  for (const [path, replacement] of Object.entries(group)) {
    const changed = structuredClone(base), [parent, key] = field(changed, path);
    assert.notDeepEqual(parent[key], replacement, label + path);
    parent[key] = replacement;
    assert.ok(problem(changed), label + path);
  }
}

test('capability: health declares workEnvironmentPresets, listing 3 and the projection need it', () => {
  const health = ajv.compile(operation('health').response.schema);
  const body = example('health', '支持第 2 版列表与立即追赶的后端').response.body;
  assert.equal(body.workEnvironmentPresets, true);
  assert.equal(body.listing, 2, 'health.listing does not announce the preset projection');
  for (const value of [false, 'true', 1]) assert.ok(!health({ ...body, workEnvironmentPresets: value }));
  assert.ok(health({ ...body, workEnvironmentPresets: undefined }));
  for (const id of ['snapshot', 'changes']) assert.match(operation(id).requires, /workEnvironmentPresets/);
  for (const id of ['thread-detail', 'thread-item', 'thread-draft-read', 'submission-read', 'thread-children', 'thread-archives', 'thread-history', 'thread-history-process'])
    assert.deepEqual(operation(id).query.properties.listing.enum, ['3'], id);
  assert.ok(example('snapshot', '没有 workEnvironmentPresets 时请求第 3 版').response.status === 400);
});

test('old clients: free rows and old submissions stay valid, preset environments are absent or refused', () => {
  const legacy = example('work-environments', '未声明投影：混合环境只列自由选型行');
  const old = example('work-environments', 'list-work-environments');
  for (const sample of [legacy, old]) {
    assert.equal(workEnvironmentCallProblem(sample.request.body, sample.response.body, { holder, fresh: true }), null);
    assert.ok(sample.response.body.result.environments.every(row => row.runtimes && row.spec.selectionMode !== 'preset'));
  }
  assert.deepEqual(legacy.response.body, old.response.body, 'the mixed holder lists only its free rows, as before');
  cases('legacyList', presets.leaks.legacyList, legacy.response.body, value => workEnvironmentCallProblem(legacy.request.body, value, { holder }));
  const managed = example('work-environments', '管理态单读成品席位环境');
  const withoutProjection = structuredClone(managed.request.body);
  delete withoutProjection.input.projection;
  assert.ok(workEnvironmentCallProblem(withoutProjection, managed.response.body), 'no record of a preset environment without manage');
  const get = example('work-environments', '未声明投影单读成品席位环境');
  assert.deepEqual([get.response.status, get.response.body.error.code, get.response.body.error.effects], [404, 'not_found', 'none']);
  for (const name of ['工作环境首投', '工作环境续投']) {
    const { request, response } = example('submissions', name);
    assert.ok(ajv.compile(operation('submissions').request.schema)(request.body));
    assert.equal(submissionRecordProblem(response.body, { request: request.body }), null);
  }
  for (const [id, name] of [['thread-detail', '未声明投影读成品席位会话'], ['submission-read', '未声明投影查回成品席位提交']]) {
    const { request, response } = example(id, name);
    assert.equal(request.query, undefined);
    assert.equal(response.status, 404);
  }
});

test('use projection: closed preset rows with the two redacted reasons beside complete free rows', () => {
  const list = example('work-environments', '使用态列表：自由选型行与成品席位行');
  const check = (value, request = list.request.body) => workEnvironmentCallProblem(request, value, { holder, fresh: true });
  assert.equal(check(list.response.body), null);
  const [free, ...rows] = list.response.body.result.environments;
  assert.ok(free.runtimes.length > 0, 'a free row keeps its runtimes');
  const single = example('work-environments', '使用态单读：助手暂不可用');
  assert.equal(check(single.response.body, single.request.body), null);
  cases('useGet', presets.leaks.useGet, single.response.body, value => check(value, single.request.body));
  const reasons = [...rows, single.response.body.result].flatMap(row => row.presets).filter(p => !p.available).map(p => p.reason);
  assert.deepEqual([...new Set(reasons)].toSorted(), ['setup-incomplete', 'unavailable']);
  cases('list', presets.leaks.list, list.response.body, value => check(value));
  const row = rows[0], answer = ajv.compile(operation('work-environments').response.schema);
  for (const patch of [{ defaultPresetId: 'auditor' }, { presets: [...row.presets, row.presets[0]] }])
    assert.ok(check({ result: { environments: [free, { ...row, ...patch }] } }));
  for (const choice of [{ ...row.presets[0], reason: 'unavailable' }, { ...row.presets[2], reason: undefined }, { ...row.presets[2], reason: '缺 model-a' }])
    assert.ok(!answer({ result: { ...row, presets: [choice] } }), JSON.stringify(choice));
  assert.ok(!answer({ result: { ...row, status: { state: 'disabled' } } }), 'a disabled environment has no available seat');
  const managed = example('work-environments', '管理态单读成品席位环境');
  assert.equal(workEnvironmentCallProblem(managed.request.body, managed.response.body, { holder }), null);
  assert.ok(workEnvironmentCallProblem(managed.request.body, { result: row }), 'manage gets the record, not the use row');
  assert.ok(workEnvironmentCallProblem({ ...list.request.body, input: { projection: 'manage' } }, list.response.body));
});

test('preset requests: a seat or none for a single one, a continuation by the thread, a switch by presetId', () => {
  for (const [key, { request }] of Object.entries(bases)) {
    assert.equal(submissionRequestProblem(request.body, requestContext(key)), null, key);
    assert.equal(submissionRequestProblem(request.body), null, key + ' shape alone');
    assert.ok(!Object.hasOwn(request.body, 'agent'), key);
    cases(key, presets.invalidRequests[key] ?? {}, request.body, value => submissionRequestProblem(value, requestContext(key)));
  }
  assert.equal(bases.single.request.body.defaultTarget.presetId, undefined);
  const omitted = structuredClone(bases.first.request.body);
  delete omitted.defaultTarget.presetId;
  assert.ok(submissionRequestProblem(omitted, requestContext('first')), 'several seats need an explicit one');
  // A free environment or session does not take the preset form, nor a preset one the free form.
  const free = { holder, workEnvironment: { ...workEnvironment, id: '22222222-2222-2222-2222-222222222222' }, threadId: 't-sealed',
    agentRef: 'coda://agents/44444444-4444-4444-4444-444444444444' };
  assert.ok(submissionRequestProblem({ ...bases.next.request.body, composer: 't-sealed', defaultTarget: { kind: 'message', thread: 't-sealed' } }, free));
  assert.equal(submissionRequestProblem(example('submissions', '工作环境续投').request.body, session), refusal.message);
});

test('hard refusal: every execution field in first, continuation and switch gets one fixed answer that echoes nothing', () => {
  for (const [key, { request }] of Object.entries(bases)) {
    for (const { pointer, value } of presets.injections) {
      const changed = structuredClone(request.body), [parent, name] = field(changed, pointer);
      parent[name] = value;
      const answer = submissionRequestProblem(changed, requestContext(key));
      assert.equal(answer, refusal.message, `${key} ${pointer} ${JSON.stringify(value)}`);
      if (value !== null && typeof value !== 'object') assert.ok(!answer.includes(value));
    }
  }
  const refused = operation('submissions').examples.filter(e => e.response.body?.error?.reason === 'preset_sealed');
  assert.ok(refused.length >= 5);
  for (const { name, request, response } of refused) {
    assert.deepEqual({ status: response.status, ...response.body.error }, refusal, name);
    const key = request.body.defaultTarget.kind === 'thread' ? 'first' : 'next';
    assert.equal(submissionRequestProblem(request.body, requestContext(key)), refusal.message, name);
    assert.ok(!JSON.stringify(response.body).includes('model-a') && !JSON.stringify(response.body).includes('coda://'), name);
  }
  assert.ok(refused.some(({ request }) => request.body.requestId === bases.first.request.body.requestId), 'a used requestId is still refused, not a conflict');
});

test('scan: execution fields are looked for outside the user payload of each write, top level included', () => {
  assert.ok(Object.isFrozen(presetUserPayload) && Object.values(presetUserPayload).every(Object.isFrozen));
  for (const { name, route, refused, body } of presets.scan) {
    assert.equal(presetExecutionFieldsProblem(route, body), refused ? refusal.message : null, name);
    if (!refused) assert.ok(presetProjectionProblem(body), name + ': only the payload exclusion lets it through');
  }
  // Every excluded payload has a positive carrying an execution-named key inside it, every listed write a refusal.
  for (const [route, excluded] of Object.entries(presetUserPayload)) {
    assert.ok(presets.scan.some(v => v.route === route && v.refused), route);
    // `/*` is every top-level member's subtree.
    const payload = (body, pointer) => pointer === '/*' ? Object.values(body) : [body[pointer.slice(1)]];
    for (const pointer of excluded)
      assert.ok(presets.scan.some(v => v.route === route && !v.refused && payload(v.body, pointer).some(presetProjectionProblem)), route + pointer);
  }
  assert.ok(presets.scan.some(v => v.route === 'requests' && !v.refused && v.body.answer.options), 'a card answer with answer.options is taken');
  // The validators scan the same way: the payload alone no longer gets the hard refusal.
  for (const { name, route, refused, body } of presets.scan.filter(v => v.route === 'submissions'))
    assert.equal(submissionRequestProblem(body, session) === refusal.message, refused, name);
  const saved = example('thread-draft-save', '保存成品席位会话的草稿');
  for (const { name, refused, body } of presets.scan.filter(v => v.route === 'thread-draft-save'))
    assert.equal(!!threadWriteProblem('thread-draft-save', { query: { listing: '3' }, body }, saved.response, session), refused, name);
});

test('POST and GET answer the frozen seat, never the execution fields, including a refusal after acceptance', () => {
  for (const [key, { request, response }] of Object.entries(bases)) {
    const ctx = requestContext(key);
    assert.ok(recordSchema(response.body), key);
    assert.equal(submissionRecordProblem(response.body, { ...ctx, request: request.body }), null, key);
    assert.equal(submissionRecordProblem(response.body, { ...ctx, requestId: response.body.id }), null, key);
    assert.ok(!Object.hasOwn(response.body.spec, 'agent'));
  }
  const first = bases.first.response.body;
  assert.equal(first.spec.defaultTarget.presetId, first.spec.preset.presetId);
  assert.equal(bases.single.response.body.spec.defaultTarget.presetId, 'assistant', 'the holder freezes the only seat');
  const switched = bases.switch.response.body;
  assert.equal(switched.spec.preset.presetId, switched.spec.defaultTarget.presetId);
  assert.equal(submissionRecordProblem(switched, { ...session, presetId: 'reviewer', requestId: switched.id }), null, 'a switch names its seat');
  assert.ok(submissionRecordProblem(bases.next.response.body, { ...session, presetId: 'editor', requestId: bases.next.response.body.id }));
  const late = example('submissions', '成品席位续投受理后助手不可用');
  assert.equal(late.response.body.status.results[0].message, '助手当前暂不可用');
  // POST, its replay (the same request again) and GET share the record contract, the refusal text included.
  for (const ctx of [{ request: late.request.body }, { requestId: late.response.body.id }]) {
    assert.equal(submissionRecordProblem(late.response.body, { ...session, ...ctx }), null);
    cases('refused', presets.leaks.refused, late.response.body, value => submissionRecordProblem(value, { ...session, ...ctx }));
  }
  cases('refused', presets.leaks.refused, late.response.body, bySchema(recordSchema));
  const read = example('submission-read', '成品席位提交查回');
  assert.deepEqual(read.request.query, { listing: '3' });
  assert.deepEqual(read.response.body, first);
  cases('post', presets.leaks.post, first, value => !recordSchema(value) || submissionRecordProblem(value, { ...requestContext('first'), request: bases.first.request.body }));
  cases('get', presets.leaks.get, read.response.body, value => !recordSchema(value) || submissionRecordProblem(value, { ...sealed, requestId: first.id }));
  // The free and the preset form do not stand in for each other.
  const free = example('submissions', '工作环境首投').response.body;
  assert.ok(submissionRecordProblem(free, { holder, workEnvironment: free.spec.workEnvironment, presets: context.presets, requestId: free.id }));
  assert.ok(submissionRecordProblem(first, { ...sealed, agentRef: 'coda://agents/44444444-4444-4444-4444-444444444444', requestId: first.id }));
  const mixed = structuredClone(first);
  mixed.spec.defaultTarget.runtime = mixed.status.results[0].target.runtime = { kind: 'coda/agent-runtime@1', holder, id: holder };
  assert.ok(!recordSchema(mixed));
});

test('listing 3 rows, changes, detail, composer, history and push carry the seat and no execution field', () => {
  const snapshot = example('snapshot', '第 3 版列表：成品席位会话').response.body;
  const row = snapshot.threads.find(t => t.preset);
  const rows = value => !snapshotSchema(value) || threadRowProblem(value.threads.find(t => t.id === threadId), session);
  assert.equal(snapshot.listing, 3);
  cases('snapshot', presets.leaks.snapshot, snapshot, rows);
  const plain = structuredClone(row);
  delete plain.preset;
  assert.ok(threadRowProblem(plain, session), 'a known preset session is shown by its seat');
  assert.ok(threadRowProblem(row, { holder, workEnvironment, threadId, agentRef: 'coda://agents/44444444-4444-4444-4444-444444444444' }));
  const changes = example('changes', '第 3 版：成品席位会话切换席位').response.body;
  cases('changes', presets.leaks.changes, changes, value => threadChangesProblem(value, { presetThreads: [threadId] }));
  // A session composer entry belongs to its thread: sealed like the items.
  const entry = structuredClone(presets.leaks.changes['/sectionEntries']);
  entry['coda/composer@1'].entries[0].spec.modes = entry['coda/composer@1'].entries[0].status.modes = [];
  assert.equal(threadChangesProblem({ ...changes, sectionEntries: entry }, { presetThreads: [threadId] }), null);
  assert.ok(changesSchema({ ...changes, sectionEntries: presets.leaks.changes['/sectionEntries'] }), 'the HTTP schema cannot tell whose entry it is');
  // A composer is merged by its id: one keyed by the preset session but naming another thread is refused.
  cases('changesKey', presets.leaks.changesKey, changes, value => threadChangesProblem(value, { presetThreads: [threadId] }));
  // An entry is sealed by the session it belongs to, a child session's included.
  const childChange = example('changes', '第 3 版：成品席位子会话变化').response.body;
  assert.equal(threadChangesProblem(childChange), null);
  childChange.items[0].data = { model: 'model-a' };
  assert.ok(changesSchema(childChange), 'the HTTP schema cannot tell whose entry it is');
  assert.ok(threadChangesProblem(childChange));
  assert.ok(threadChangesProblem({ ...changes, threads: [{ ...changes.threads[0], preset: undefined }] }, { presetThreads: [threadId] }));
  const reset = example('changes', '第 3 版：增量接不上，回 reset 后按第 3 版重读快照').response.body;
  assert.deepEqual([reset.listing, reset.reset], [3, true]);
  const detail = example('thread-detail', '成品席位会话详情').response.body;
  cases('detail', presets.leaks.detail, detail, bySchema(detailSchema));
  cases('detail', presets.leaks.detail, detail, value => threadDetailProblem(value, session));
  const records = [bases.first.response.body, bases.next.response.body, bases.switch.response.body];
  const listing = draft => ({ 'coda/composer@1': [draft], 'coda/submission@1': records });
  cases('composer', presets.leaks.composer, presets.composer, value => composerListingProblem(listing(value), { ...sealed, threadId }));
  for (const [name, path, id] of [['history', '成品席位会话视图', 'thread-history'], ['process', '展开成品席位会话的一条摘要', 'thread-history-process'],
    ['item', '读成品席位会话的一条工具调用', 'thread-item']]) {
    const { request, response } = example(id, path);
    assert.deepEqual(request.query.listing, '3');
    cases(name, presets.leaks[name], response.body, bySchema(ajv.compile(operation(id).response.schema)));
    cases(name, presets.leaks[name], response.body, value => threadHistoryProblem(id, value, session));
    const unmarked = structuredClone(response.body);
    delete unmarked.preset;
    assert.ok(threadHistoryProblem(id, unmarked, session), id + ': a known preset session is read with its seat');
  }
  for (const { payload } of push.presets) {
    const ctx = { ...sealed, threadId: payload.reply.targetThreadID || payload.threadID };
    assert.equal(pushPayloadProblem(payload, ctx), null);
    assert.ok(!Object.hasOwn(payload.reply, 'agent'));
    const old = structuredClone(payload);
    delete old.reply.preset;
    assert.ok(pushPayloadProblem(old, ctx), 'a known preset session is pushed by its seat');
  }
  cases('push', presets.leaks.push, push.presets[0].payload, value => !pushCheck(value) || pushPayloadProblem(value, { ...sealed, threadId }));
});

test('a preset session row appears only in listing 3, in lists, changes, child and archive pages alike', () => {
  for (const [group, id, name] of [['legacySnapshot', 'snapshot', '第 2 版列表'], ['legacyChanges', 'changes', '第 2 版：一行变了，带回两条新记录']]) {
    const base = example(id, name).response.body;
    assert.equal(base.listing, 2);
    cases(group, presets.leaks[group], base, bySchema(schema(id)));
  }
  const v1 = example('snapshot', '明确无工作区').response.body;
  assert.ok(snapshotSchema({ ...v1, 'coda/submission@1': [] }));
  assert.ok(!snapshotSchema({ ...v1, 'coda/submission@1': [bases.first.response.body] }), 'no preset submission in listing 1');
  for (const [id, legacy, current, group] of [['thread-children', '计数', '第 3 版：成品席位会话的子会话', 'children'],
    ['thread-archives', '进入归档时先计数', '第 3 版：成品席位归档组', 'archives']]) {
    const old = example(id, legacy), page = example(id, current);
    assert.equal(threadPageProblem(id, old.response.body, old.request.query), null);
    assert.equal(threadPageProblem(id, page.response.body, page.request.query), null);
    cases(group === 'children' ? 'legacyChildren' : 'legacyArchives', presets.leaks[group === 'children' ? 'legacyChildren' : 'legacyArchives'],
      old.response.body, value => threadPageProblem(id, value, old.request.query));
    cases(group, presets.leaks[group], page.response.body, value => threadPageProblem(id, value, page.request.query));
    assert.ok(threadPageProblem(id, page.response.body, {}), id + ': a listing 3 page answers a listing 3 request only');
    assert.ok(threadPageProblem(id, old.response.body, { listing: '3' }), id + ': a listing 3 request is answered with listing 3');
  }
});

test('composers: a session composer by its thread, a first-submission draft by its environment', () => {
  const records = [bases.first.response.body, bases.next.response.body, bases.switch.response.body];
  const context = { ...sealed, threadId };
  const listing = (session, draft) => ({ 'coda/composer@1': [draft, session], 'coda/submission@1': records });
  assert.equal(composerListingProblem(listing(presets.sessionComposer, presets.composer), context), null);
  cases('session', presets.invalidComposers.session, presets.sessionComposer, value => composerListingProblem(listing(value, presets.composer), context));
  cases('draft', presets.invalidComposers.draft, presets.composer, value => composerListingProblem(listing(presets.sessionComposer, value), context));
  assert.ok(composerListingProblem(listing(presets.sessionComposer, presets.composer), { ...context, threadId: 't-other' }));
});

test('writes to a preset session: the legacy message refuses, every other write goes on without execution fields; without listing 3 it is not found', () => {
  const answer = (id, name) => example(id, name);
  const writes = (id, request, status) => body => threadWriteProblem(id, request, { status, body }, session);
  const unlisted = ({ query, ...request }) => request;
  // What operation.preset publishes, picked by the request: the refusal, or the route's and the preset success schema.
  const published = (id, request, { status, body }) => {
    const { response, preset } = operation(id), compileRef = schema => ajv.compile(schema);
    if (!preset.response || presetExecutionFieldsProblem(id, request.body)) return status === 400 && compileRef(preset.refusal)(body);
    return status === 200 && compileRef(response.schema)(body) && compileRef(preset.response)(body);
  };
  const routes = [...presets.writeRoutes.refused, ...presets.writeRoutes.allowed];
  assert.deepEqual(routes.map(r => r.route).toSorted(), http.operations.filter(op => op.preset).map(op => op.id).toSorted(), 'every write with a preset contract has vectors');
  for (const { route: id, hidden: hiddenName, example: name, refusal: refusedName } of routes) {
    const op = operation(id), hidden = answer(id, hiddenName);
    assert.deepEqual(op.query.properties.listing.enum, ['3'], id);
    assert.equal(hidden.request.query, undefined, id);
    assert.deepEqual([hidden.response.status, hidden.response.body.error.code], [404, 'not_found'], id);
    assert.equal(writes(id, hidden.request, 404)(hidden.response.body), null, id);
    // Without listing 3 nothing but 404 is due, whatever the request carries.
    for (const sample of [name, refusedName].filter(Boolean).map(n => answer(id, n))) {
      assert.deepEqual(sample.request.query, { listing: '3' }, id);
      assert.equal(writes(id, sample.request, sample.response.status)(sample.response.body), null, id + ' / ' + sample.name);
      assert.ok(published(id, sample.request, sample.response), id + ' / ' + sample.name + ': the published schema takes it');
      assert.ok(writes(id, unlisted(sample.request), sample.response.status)(sample.response.body), id + ' / ' + sample.name + ' without listing 3');
    }
    if (!name) {
      const refused = answer(id, refusedName);
      assert.ok(op.errors.some(e => e.status === 400 && e.code === 'invalid_state' && e.schema?.$ref?.endsWith('presetRefusal')), id);
      assert.deepEqual(refused.response.body.error, { code: 'invalid_state', message: '成品席位会话只接受输入框提交', effects: 'none', reason: 'preset_sealed' }, id);
      continue;
    }
    const allowed = answer(id, name);
    assert.ok(!op.errors.some(e => e.code === 'invalid_state'), id + ': a session control is not refused');
    assert.equal(allowed.response.status, 200, id);
    assert.equal(presetProjectionProblem(allowed.response.body), null, id);
    assert.equal(threadWriteProblem(id, allowed.request, allowed.response, {}), null, id + ': without presets the route schema alone');
    if (!refusedName) {
      assert.equal(allowed.request.body, undefined, id + ': only a write without a body has no refusal sample');
      continue;
    }
    const leak = answer(id, refusedName);
    assert.ok(op.errors.some(e => e.status === 400 && e.code === 'invalid_input'), id);
    assert.equal(presetExecutionFieldsProblem(id, leak.request.body), refusal.message, id + ': the refused body carries an execution field');
    assert.deepEqual({ status: leak.response.status, ...leak.response.body.error }, refusal, id);
    assert.ok(writes(id, leak.request, 200)(allowed.response.body), id + ': an execution field never goes through');
    // Every injection the submissions refuse, written into this write's own body, is refused the same way.
    for (const { pointer, value } of presets.injections) {
      const changed = structuredClone(allowed.request), parts = pointer.slice(1).split('/'), key = parts.pop();
      const parent = parts.reduce((object, part) => object?.[part], changed.body);
      if (!parent) continue;
      parent[key] = value;
      assert.ok(writes(id, changed, 200)(allowed.response.body), `${id} ${pointer}`);
      assert.equal(writes(id, changed, 400)(leak.response.body), null, `${id} ${pointer}`);
    }
  }
  for (const { name, route, example: sample, bySchema: schemaAlone, response } of presets.invalidWrites) {
    const { request } = answer(route, sample);
    assert.ok(writes(route, request, response.status)(response.body), name);
    if (schemaAlone) assert.ok(!published(route, request, response), name + ': the published schema alone refuses it');
  }
  // The draft keeps its own sealed answer and counterexamples.
  const saved = answer('thread-draft-save', '保存成品席位会话的草稿'), leak = answer('thread-draft-save', '成品席位会话的草稿夹带执行字段：硬拒');
  const saves = (request, status) => body => threadDraftSaveProblem(request, { status, body }, session);
  assert.equal(saves(saved.request.body, 200)(saved.response.body), null);
  assert.equal(threadDraftSaveProblem(saved.request.body, saved.response, {}), null, 'a free session saves as before');
  cases('draft', presets.leaks.draft, saved.response.body, saves(saved.request.body, 200));
  cases('refusalInput', presets.leaks.refusalInput, leak.response.body, saves(leak.request.body, 400));
  cases('refusalInput', presets.leaks.refusalInput, leak.response.body, bySchema(refusalSchema));
  const route = { 200: bySchema(ajv.compile(operation('thread-draft-save').response.schema)), 400: bySchema(ajv.getSchema(common.$id + '#/$defs/errorBody')) };
  for (const { name, example: sample, response } of presets.invalidDraftSaves) {
    assert.equal(route[response.status](response.body), null, name + ': the route schema alone takes it');
    assert.ok(saves(answer('thread-draft-save', sample).request.body, response.status)(response.body), name);
  }
  // The code and the fixed text go together, and the body carries nothing else.
  cases('refusal', presets.leaks.refusal, answer('thread-message', '成品席位会话：此入口不收').response.body, bySchema(refusalSchema));
  for (const body of [{ error: { code: 'invalid_input', message: '不接受 model-a', effects: 'none', reason: 'preset_sealed' } }, { error: { code: 'invalid_state', message: '成品席位会话只接受输入框提交', effects: 'some', reason: 'preset_sealed' } }])
    assert.ok(!refusalSchema(body));
});

test('acceptance vectors for retries, cold recovery and the hard refusal name real samples', () => {
  for (const { name, example: sample, expect } of presets.acceptance) {
    if (!sample) continue;
    const { response } = example('submissions', sample);
    assert.equal(response.status, expect.status, name);
    if (expect.status === 400)
      assert.deepEqual({ status: response.status, ...response.body.error }, { ...refusal, status: expect.status, message: expect.message }, name);
    else if (expect.result) {
      const [result] = response.body.status.results;
      if (!name.startsWith('冷恢复')) assert.equal(result.state, expect.result, name);
      if (expect.message) assert.equal(result.message, expect.message, name);
    }
  }
  const messages = presets.acceptance.map(({ expect }) => expect.message).filter(Boolean);
  assert.deepEqual([...new Set(messages)].toSorted(), [refusal.message, '助手当前暂不可用', '环境尚未完成本机配置'].toSorted());
});
