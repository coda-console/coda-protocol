import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import {
  submissionRequestProblem, submissionRecordProblem, composerListingProblem, workEnvironmentCallProblem,
  threadRowProblem, threadDetailProblem, pushPayloadProblem, localSealedExecutionProblem, workEnvironmentRequirementsProblem,
} from '@coda-console/protocol/validate';
import common from '../client/common.schema.json' with { type: 'json' };
import http from '../client/http.json' with { type: 'json' };
import push from '../client/push.json' with { type: 'json' };
import listingSchema from '../vectors/composer-protocol.schema.json' with { type: 'json' };
import legacy from '../vectors/composer-protocol.json' with { type: 'json' };
import vectors from '../vectors/work-environment.json' with { type: 'json' };

const operation = id => http.operations.find(o => o.id === id);
const example = (id, name) => operation(id).examples.find(e => e.name === name);
const post = name => example('submissions', name);
const first = post('工作环境首投'), next = post('工作环境续投');
const get = example('work-environments', 'get-work-environment');
const create = example('work-environments', 'configure-work-environment');
const environment = get.response.body.result, { workEnvironment, revision, spec, status } = environment;
const { holder } = workEnvironment, [{ agentRef, runtime }] = environment.runtimes;
const selection = { holder, workEnvironment, threadId: null, agentRef, runtime };
const detail = example('thread-detail', '明确无工作区').response.body;
const thread = { holder, workEnvironment, agentRef, threadId: detail.thread.id };
const { composer, binding, agent } = vectors;
const execution = { holder, environment, runtime: vectors.runtime, agent };
const listing = (record, draft = composer) => ({ 'coda/composer@1': [draft], 'coda/submission@1': [record] });
const ajv = new Ajv({ strict: true, allowUnionTypes: true }).addSchema(common);
const listSchema = ajv.compile(listingSchema);
const recordSchema = ajv.compile(operation('submissions').response.schema);

function field(value, pointer) {
  const parts = pointer.slice(1).split('/'), key = parts.pop();
  return [parts.reduce((object, part) => object[part], value), key];
}

function cases(group, base, problem) {
  assert.equal(problem(base), null, group + ' positive');
  for (const [path, replacement] of Object.entries(vectors.invalid[group])) {
    const changed = structuredClone(base), [parent, key] = field(changed, path);
    assert.notDeepEqual(parent[key], replacement, group + path);
    parent[key] = replacement;
    assert.equal(typeof problem(changed), 'string', group + path);
  }
}

test('live composer sections may be empty independently, only the shared sample needs both populated', () => {
  const live = ajv.getSchema(common.$id + '#/$defs/composerListing');
  const context = { holder, workEnvironment };
  const history = [first.response.body, next.response.body];
  for (const [drafts, records] of [[[composer], []], [[], history], [[], []], [[composer], history]]) {
    const sections = { 'coda/composer@1': drafts, 'coda/submission@1': records };
    assert.ok(live(sections));
    assert.equal(composerListingProblem(sections, context), null);
    assert.equal(listSchema(sections), drafts.length > 0 && records.length > 0);
  }
  for (const invalid of [{}, { 'coda/composer@1': [] }, { 'coda/submission@1': [] },
    { 'coda/composer@1': null, 'coda/submission@1': [] },
    { 'coda/composer@1': [first.response.body], 'coda/submission@1': [] },
    { 'coda/composer@1': [], 'coda/submission@1': [composer] }])
    assert.ok(composerListingProblem(invalid, context));
  const wrong = { ...context, workEnvironment: { ...workEnvironment, id: holder } };
  assert.ok(composerListingProblem({ 'coda/composer@1': [composer], 'coda/submission@1': [] }, wrong));
  assert.ok(composerListingProblem({ 'coda/composer@1': [], 'coda/submission@1': history }, wrong));
});

test('snapshot and change entries share the record arrays without requiring both sections on each read', () => {
  const snapshot = ajv.compile(operation('snapshot').response.schema);
  const changes = ajv.compile(operation('changes').response.schema);
  const base = { epoch: 'e', revision: 1 };
  const session = { ...composer, id: thread.threadId, spec: { thread: thread.threadId, modes: [] },
    status: { modes: [] }, provider: 'coda', creationSequence: 18, createdAt: 1 };
  for (const [kind, records, wrong] of [
    ['coda/composer@1', [composer, session], first.response.body],
    ['coda/submission@1', [first.response.body, next.response.body], composer],
  ]) {
    for (const [entries, valid] of [[[], true], [records, true], [[wrong], false]]) {
      assert.equal(snapshot({ ...base, itemCursor: 0, threads: [], [kind]: entries }), valid);
      assert.equal(changes({ ...base, sectionEntries: { [kind]: { entries } } }), valid);
    }
    assert.ok(!changes({ ...base, sectionEntries: { [kind]: { order: [] } } }));
    assert.ok(!changes({ ...base, sectionEntries: { [kind]: { entries: [], order: [0] } } }));
    assert.ok(changes({ ...base, listing: 2, records: { [kind]: records.map(record => record.id) } }));
  }
});

test('environment composers reject session fields and project keys in the schema and mismatched UUIDs in context', () => {
  assert.equal(composerListingProblem(legacy), null);
  const sample = listing(first.response.body);
  for (const patch of [{ id: 'new:p' }, { spec: { ...composer.spec, thread: 't' } }])
    assert.ok(!listSchema(listing(first.response.body, { ...composer, ...patch })));
  assert.ok(listSchema(sample));
  cases('composer', composer, value => composerListingProblem(listing(first.response.body, value)));
});

test('environment calls pair the correct local request with its list or single result', () => {
  const update = structuredClone(create);
  update.request.body.input = { workEnvironment, expectedRevision: revision, spec, status };
  update.response.body.result.revision = '17:2';
  const list = example('work-environments', 'list-work-environments');
  const check = ({ request, response }) => workEnvironmentCallProblem(request.body, response.body, { holder, fresh: true });
  for (const [name, sample] of Object.entries({ list, get, create, update })) cases(name, sample, check);
  assert.ok(check({ ...list, response: get.response }));
  assert.ok(check({ ...get, response: list.response }));
  const replay = { result: { ...environment, status: { state: 'disabled' }, runtimes: [] } };
  assert.equal(workEnvironmentCallProblem(create.request.body, replay), null);
  assert.ok(workEnvironmentCallProblem(create.request.body, replay, { fresh: true }));
  assert.ok(workEnvironmentCallProblem(list.request.body, { result: { environments: [environment, environment] } }));
  assert.ok(workEnvironmentCallProblem(get.request.body, { result: { ...environment, runtimes: [...environment.runtimes, ...environment.runtimes] } }));
});

test('sealed requests use the selected pair or the existing thread, including when only the holder can tell', () => {
  cases('first', first.request.body, value => submissionRequestProblem(value, selection));
  cases('next', next.request.body, value => submissionRequestProblem(value, thread));
  for (const run of [true, false]) {
    const request = post('工作环境续投拒绝 run: ' + run).request.body;
    assert.equal(submissionRequestProblem(request), null);
    assert.ok(submissionRequestProblem(request, thread));
  }
});

test('POST, GET and vectors reject every inconsistent sealed receipt, including pending and refused', () => {
  const lookup = operation('submission-read');
  assert.deepEqual(lookup.response.schema, operation('submissions').response.schema);
  for (const { request, response } of operation('submissions').examples.filter(e => e.response.status === 200))
    assert.equal(submissionRecordProblem(response.body, { request: request.body }), null);
  for (const { request, response } of lookup.examples.filter(e => e.response.status === 200))
    assert.equal(submissionRecordProblem(response.body, { requestId: request.path.split('/').at(-1) }), null);
  for (const [group, sample] of [['done', first], ['continued', next], ['refused', post('首投停用')],
    ['refused', post('续投停用')], ['pending', lookup.examples[0]]]) {
    const record = sample.response.body, request = sample.request.body ?? first.request.body;
    const context = record.spec.thread === null ? selection : thread;
    cases(group, record, value => {
      const postIssue = submissionRecordProblem(value, { ...context, request });
      const getIssue = submissionRecordProblem(value, { ...context, requestId: record.id });
      const vectorIssue = composerListingProblem(listing(value), { holder, workEnvironment });
      assert.equal(Boolean(postIssue), Boolean(getIssue), postIssue ?? getIssue);
      assert.equal(Boolean(getIssue), Boolean(vectorIssue), getIssue ?? vectorIssue);
      return getIssue;
    });
    assert.ok(submissionRecordProblem(record, { requestId: 'other' }));
    if (group === 'refused') {
      for (const fields of [{ thread: 't' }, { views: [] }, { thread: 't', views: [] }]) {
        const changed = structuredClone(record);
        Object.assign(changed.status.results[0], fields);
        assert.ok(!recordSchema(changed));
        assert.ok(!listSchema(listing(changed)));
      }
    }
  }
});

test('trusted context detects coordinated substitutions even if a record is internally consistent', () => {
  const changed = structuredClone(first.response.body);
  changed.spec.defaultTarget.runtime.id = changed.status.results[0].target.runtime.id = holder;
  assert.equal(submissionRecordProblem(changed), null);
  assert.ok(submissionRecordProblem(changed, { request: first.request.body }));
  const other = structuredClone(next.response.body);
  other.spec.workEnvironment.id = other.status.results[0].workEnvironment.id = holder;
  assert.equal(submissionRecordProblem(other), null);
  assert.ok(submissionRecordProblem(other, thread));
  const request = structuredClone(first.request.body);
  delete request.defaultTarget.open;
  assert.equal(submissionRecordProblem(first.response.body, { request }), null);
});

test('thread rows and details check known ownership, push uses the machine, not the relay', () => {
  cases('row', detail.thread, value => threadRowProblem(value, thread));
  cases('detail', detail, value => threadDetailProblem(value, thread));
  assert.equal(threadRowProblem({ id: 'legacy' }), null);
  for (const { payload } of push.workEnvironments) {
    cases(payload.reply.kind === 'request' ? 'card' : 'message', payload, pushPayloadProblem);
    assert.equal(pushPayloadProblem({ ...payload, serviceID: 'relay' }), null);
    if (payload.reply.kind === 'request') {
      const card = structuredClone(payload);
      card.reply.turnId = '';
      card.reply.request.turnId = null;
      card.reply.targetThreadID = card.reply.request.threadId = 'child';
      assert.equal(pushPayloadProblem(card), null);
    }
  }
});

test('execution checks the binding, native provider, isolation and readiness without invalidating historical reports', () => {
  cases('binding', binding, value => localSealedExecutionProblem(value, execution));
  for (const key of ['runtime', 'agent'])
    cases(key, execution[key], value => localSealedExecutionProblem(binding, { ...execution, [key]: value }));
  for (const field of ['capabilities', 'readiness']) {
    const changed = structuredClone(execution);
    delete changed.runtime.spec[field];
    assert.ok(localSealedExecutionProblem(binding, changed));
  }
  for (const patch of [{ status: { state: 'retired' } }, { spec: { ...spec, minimumIsolation: 'os-sandbox' } }])
    assert.ok(localSealedExecutionProblem(binding, { ...execution, environment: { ...environment, ...patch } }));
});

test('deleted defaults and whole-branch substitutions across all sealed entry points', () => {
  const pending = operation('submission-read').examples[0].response.body;
  const [message, card] = ['message', 'request'].map(kind =>
    push.workEnvironments.find(({ payload }) => (payload.reply.kind ?? 'message') === kind).payload);
  const bases = { done: first.response.body, pending, continued: next.response.body, next: next.request.body,
    composer, row: detail.thread, detail, message, card, create };
  for (const { base, remove, set } of vectors.invalidEdits) {
    const original = bases[base], value = structuredClone(original), label = base + ' ' + remove.join(',');
    for (const path of remove) {
      const [parent, key] = field(value, path);
      assert.ok(Object.hasOwn(parent, key), path);
      delete parent[key];
    }
    for (const [path, replacement] of Object.entries(set ?? {})) {
      const [parent, key] = field(value, path);
      parent[key] = replacement;
    }
    // A complete directory value can be valid on its own. It cannot replace
    // the value expected for this particular sealed thread.
    function check(problem, context) {
      assert.equal(problem(original, context), null, label);
      assert.equal(problem(value) === null, Boolean(set), label);
      assert.ok(problem(value, context), label);
    }
    switch (base) {
      case 'done': case 'pending': case 'continued': {
        const continuing = base === 'continued', context = continuing ? thread : selection;
        const request = structuredClone((continuing ? next : first).request.body);
        delete request.defaultTarget.open;
        assert.equal(recordSchema(value), Boolean(set), label);
        assert.equal(listSchema(listing(value)), Boolean(set), label);
        check(submissionRecordProblem, { ...context, request });
        check(submissionRecordProblem, { ...context, requestId: original.id });
        check((r, c) => composerListingProblem(listing(r), c), { holder, workEnvironment });
        break;
      }
      case 'next': check(submissionRequestProblem, thread); break;
      case 'composer': check((draft, c) => composerListingProblem(listing(first.response.body, draft), c), { holder, workEnvironment }); break;
      case 'row': check(threadRowProblem, thread); break;
      case 'detail': check(threadDetailProblem, thread); break;
      case 'message': case 'card':
        check(pushPayloadProblem, { holder: original.machineID, workEnvironment: original.reply.workEnvironment,
          threadId: original.reply.targetThreadID || original.threadID });
        break;
      case 'create': check((e, c) => workEnvironmentCallProblem(e.request.body, e.response.body, c), { holder, fresh: true }); break;
      default: assert.fail(base);
    }
  }
});

test('only the request may omit open, including a refusal, and false stays false', () => {
  for (const sample of [first, post('首投停用')]) {
    const request = structuredClone(sample.request.body), record = structuredClone(sample.response.body);
    const frozen = record.spec.defaultTarget, echo = record.status.results[0].target;
    delete request.defaultTarget.open;
    assert.equal(submissionRequestProblem(request, selection), null);
    assert.equal(submissionRecordProblem(record, { ...selection, request }), null);
    assert.ok(!Object.hasOwn(request.defaultTarget, 'open'));
    frozen.open = echo.open = false;
    assert.ok(submissionRecordProblem(record, { ...selection, request }));
    request.defaultTarget.open = false;
    assert.equal(submissionRecordProblem(record, { ...selection, request }), null);
    assert.equal(composerListingProblem(listing(record)), null);
    delete frozen.open;
    delete echo.open;
    assert.ok(!recordSchema(record));
    assert.ok(!listSchema(listing(record)));
  }
});

test('frozen content matches omitted and explicit arrays, clearing a draft requires the original revision', () => {
  for (const sample of [first, next]) {
    const request = structuredClone(sample.request.body), record = structuredClone(sample.response.body);
    const context = { ...(sample === first ? selection : thread), request };
    for (const key of ['attachments', 'quotes']) {
      record.spec[key] = ['a', 'b'];
      assert.ok(submissionRecordProblem(record, context));
      request[key] = ['a', 'b'];
      assert.equal(submissionRecordProblem(record, context), null);
    }
    record.spec.text += '!';
    assert.ok(submissionRecordProblem(record, context));
  }
  const record = structuredClone(next.response.body), request = structuredClone(next.request.body);
  record.status.clearedDraftRevision = 3;
  assert.ok(submissionRecordProblem(record, { ...thread, request }));
  request.draftRevision = 2;
  assert.equal(submissionRecordProblem(record, { ...thread, request }), null);
  record.status.clearedDraftRevision = 2;
  assert.ok(submissionRecordProblem(record, { ...thread, request }));
  record.status.clearedDraftRevision = null;
  assert.equal(submissionRecordProblem(record, { ...thread, request }), null);
});

test('trusted ownership is independent of shape, even with missing results, changed machine or missing context fields', () => {
  const directoryFirst = structuredClone(first.response.body);
  const [created] = directoryFirst.status.results;
  delete directoryFirst.spec.workEnvironment;
  delete created.workEnvironment;
  delete created.workspaceMounted;
  Object.assign(directoryFirst.spec, { projectId: 'p', composer: 'new:p', defaultTarget: { kind: 'thread', open: true } });
  created.target = directoryFirst.spec.defaultTarget;
  assert.equal(submissionRecordProblem(directoryFirst), null);
  assert.ok(submissionRecordProblem(directoryFirst, { request: first.request.body }));
  assert.ok(submissionRecordProblem(directoryFirst, { ...selection, requestId: directoryFirst.id }));
  assert.ok(submissionRequestProblem({ ...first.request.body, composer: 'new:p', defaultTarget: created.target }, selection));
  for (const sample of [next, post('续投停用')]) {
    const directory = structuredClone(sample.response.body);
    delete directory.spec.workEnvironment;
    directory.spec.projectId = 'p';
    for (const result of directory.status.results) {
      delete result.workEnvironment;
      delete result.workspaceMounted;
    }
    for (const results of [directory.status.results, []]) {
      directory.status.results = results;
      for (const identity of [{ request: sample.request.body }, { requestId: directory.id }]) {
        assert.equal(submissionRecordProblem(directory, { ...identity, holder }), null);
        assert.ok(submissionRecordProblem(directory, { ...identity, holder, workEnvironment }));
      }
    }
  }
  for (const invalid of [null, undefined, {}, { ...workEnvironment, kind: 'coda/agent-runtime@1' }]) {
    assert.ok(submissionRequestProblem(next.request.body, { ...thread, workEnvironment: invalid }));
    assert.ok(threadRowProblem({ id: thread.threadId }, { ...thread, workEnvironment: invalid }));
  }
  assert.ok(submissionRequestProblem(first.request.body, thread));
  assert.ok(submissionRequestProblem(next.request.body, selection));
  assert.ok(workEnvironmentCallProblem(get.request.body, get.response.body, { holder, workEnvironment: { ...workEnvironment, id: holder } }));
  assert.ok(workEnvironmentCallProblem(create.request.body, create.response.body, { holder, workEnvironment }));
  assert.ok(localSealedExecutionProblem(binding, { ...execution, workEnvironment: { ...workEnvironment, id: holder } }));
  const raw = { kind: workEnvironment.kind, id: workEnvironment.id, spec, status };
  assert.equal(localSealedExecutionProblem(binding, { ...execution, environment: raw, workEnvironment }), null);
  assert.ok(localSealedExecutionProblem(binding, { ...execution, environment: { ...raw, kind: 'coda/project@1' } }));
  for (const { payload } of push.workEnvironments) {
    const expected = { holder: payload.machineID, threadId: payload.threadID, workEnvironment: payload.reply.workEnvironment };
    assert.ok(pushPayloadProblem({ ...payload, reply: null }, expected));
    assert.ok(pushPayloadProblem({ ...payload, reply: { kind: 'run' } }, expected));
    assert.ok(pushPayloadProblem(payload, { ...expected, threadId: 'other' }));
  }
});

test('private operations are optional, local, closed and unique, with a maximum of 32', () => {
  const check = allowedOperations => workEnvironmentCallProblem({
    ...create.request.body, input: { spec: { ...spec, allowedOperations } },
  });
  assert.ok(!Object.hasOwn(spec, 'allowedOperations'));
  assert.equal(workEnvironmentCallProblem(create.request.body), null);
  const [grant] = vectors.allowedOperations;
  const full = Array.from({ length: 32 }, (_, i) => ({ ...grant, operation: 'op-' + i }));
  for (const valid of [[], vectors.allowedOperations, full]) assert.equal(check(valid), null);
  for (const invalid of [...vectors.invalidOperations, [...full, grant], [{ ...grant, protocol: 'notes/notebook@0' }]])
    assert.ok(check(invalid));
  for (const field of Object.keys(grant)) {
    const partial = { ...grant };
    delete partial[field];
    assert.ok(check([partial]));
  }
});

test('catalog choices preserve probing, optional fields and per-model efforts', () => {
  const list = example('work-environments', 'list-work-environments');
  const [choice] = list.response.body.result.environments[0].runtimes;
  const check = patch => workEnvironmentCallProblem(get.request.body,
    { result: { ...environment, runtimes: [{ ...choice, ...patch }] } });
  assert.equal(check({}), null);
  assert.equal(check(vectors.probing), null);
  assert.equal(check({ available: true, defaultModel: '' }), null);
  assert.equal(check({ available: false, reason: '目录更新失败', defaultModel: 'stale' }), null);
  assert.ok(check({ defaultModel: 'unknown' }));
  assert.ok(check({ models: [{ id: choice.defaultModel, efforts: [{ id: '' }] }] }));
  assert.ok(check({ efforts: [{ id: 'high', extra: true }] }));
});

function switched({ nextRuntime, agent }) {
  const { request: { body: request }, response: { body: record } } = structuredClone(next);
  request.requestId = record.id = record.status.results[0].requestId = 'switch-' + nextRuntime.id;
  request.agent = agent;
  record.spec.agent = structuredClone(agent);
  for (const target of [request.defaultTarget, record.spec.defaultTarget, record.status.results[0].target])
    target.nextRuntime = { ...nextRuntime };
  return { request, record };
}

test('only sealed continuations can switch settings or providers, with an exact local selection and echo', () => {
  const list = example('work-environments', 'list-work-environments');
  const candidates = list.response.body.result.environments[0].runtimes;
  for (const choice of vectors.switches) {
    const candidate = candidates.find(c => c.title === choice.title);
    assert.deepEqual(candidate.runtime, choice.nextRuntime);
    assert.equal(candidate.agentRef, choice.agent.agent);
    const { request, record } = switched(choice);
    const context = { ...thread, nextRuntime: choice.nextRuntime, nextAgentRef: choice.agent.agent };
    assert.equal(submissionRequestProblem(request, thread), null);
    assert.equal(submissionRequestProblem(request, context), null);
    assert.equal(submissionRecordProblem(record, { ...context, request }), null);
    assert.equal(threadRowProblem({ ...detail.thread, runtime: choice.nextRuntime }, thread), null);
    assert.ok(threadRowProblem({ id: 'directory', runtime: choice.nextRuntime }));
    assert.ok(submissionRequestProblem(request, { holder, threadId: thread.threadId }));
    assert.ok(submissionRequestProblem(next.request.body, context));
    for (const patch of [{ nextRuntime: { ...runtime, id: holder } }, { nextAgentRef: 'coda://agents/' + holder }]) {
      assert.ok(submissionRequestProblem(request, { ...context, ...patch }));
      assert.ok(submissionRecordProblem(record, { ...context, ...patch }));
    }
    for (const patch of [{ trigger: 'a/b' }, { modes: [] }, { targets: [] }, { divert: false }, { checkout: null }, { projectId: 'p' }])
      assert.ok(submissionRequestProblem({ ...request, ...patch }, context));
    for (const patch of [{ run: false }, { checkout: null }, { projectId: 'p' }])
      assert.ok(submissionRequestProblem({ ...request, defaultTarget: { ...request.defaultTarget, ...patch } }, context));
    for (const select of [r => r, r => r.spec, r => r.spec.agent, r => r.status, r => r.status.results[0]]) {
      const changed = structuredClone(record);
      select(changed).nextRuntime = choice.nextRuntime;
      assert.ok(!recordSchema(changed));
    }
    const directory = structuredClone(record);
    delete directory.spec.workEnvironment;
    directory.spec.projectId = 'p';
    delete directory.status.results[0].workEnvironment;
    directory.status.results[0].workspaceMounted = true;
    delete directory.spec.defaultTarget.nextRuntime;
    delete directory.status.results[0].target.nextRuntime;
    assert.ok(recordSchema(directory));
    for (const target of [directory.spec.defaultTarget, directory.status.results[0].target]) {
      target.nextRuntime = choice.nextRuntime;
      assert.ok(!recordSchema(directory));
      delete target.nextRuntime;
    }
    assert.ok(submissionRecordProblem(directory, { request }));
    record.status.results[0].target.nextRuntime.holder = workEnvironment.id;
    assert.ok(submissionRecordProblem(record));
    record.spec.defaultTarget.nextRuntime.holder = workEnvironment.id;
    assert.ok(submissionRecordProblem(record));
  }
});

test('a pending first receipt can be polled by request ID but has no thread yet', () => {
  const pending = operation('submission-read').examples[0].response.body;
  const context = { holder, workEnvironment, requestId: pending.id };
  assert.deepEqual(pending.status.results, []);
  assert.equal(submissionRecordProblem(pending, context), null);
  assert.ok(submissionRecordProblem(pending, { ...context, threadId: thread.threadId }));
});

test('after A → B, GET and listings use each frozen agent and target, including the first receipt', () => {
  const { record, request } = switched(vectors.switches[1]);
  const history = { holder, workEnvironment, threadId: thread.threadId };
  assert.equal(threadRowProblem({ ...detail.thread, runtime: request.defaultTarget.nextRuntime }, history), null);
  const records = [first.response.body, next.response.body, record];
  assert.equal(composerListingProblem({ 'coda/composer@1': [], 'coda/submission@1': records }, history), null);
  for (const sample of [first, next]) {
    const old = sample.response.body;
    assert.equal(submissionRecordProblem(old, { ...history, requestId: old.id }), null);
    assert.equal(submissionRecordProblem(old, { ...history, request: sample.request.body }), null);
    assert.ok(submissionRecordProblem(old, { ...history, agentRef: request.agent.agent }));
    assert.ok(submissionRecordProblem(old, { ...history, threadId: 'other' }));
  }
  assert.equal(submissionRecordProblem(record, { ...history, request }), null);
  record.spec.agent.settings.effort = 'low';
  assert.ok(submissionRecordProblem(record, { ...history, request }));
});

const configured = example('work-environments', '配置环境私有插件');

test('private plugins: validate request independently, then match configurations against the returned revision', () => {
  const { request: { body: request }, response: { body: response } } = configured;
  cases('plugins', configured, ({ request, response }) => workEnvironmentCallProblem(request.body, response.body));
  assert.equal(workEnvironmentCallProblem(request, response, { fresh: true }), null);
  const update = { ...request, input: { ...request.input, workEnvironment, expectedRevision: revision, status } };
  assert.equal(workEnvironmentCallProblem(update, { result: { ...response.result, revision: '17:2' } }, { fresh: true }), null);
  assert.equal(workEnvironmentCallProblem(get.request.body, response), null);
  const later = structuredClone(response);
  later.result.revision = '17:3';
  later.result.spec.plugins.reverse();
  later.result.pluginConfigurations.reverse();
  assert.equal(workEnvironmentCallProblem(request, later), null);
  assert.ok(workEnvironmentCallProblem(request, later, { fresh: true }));
  later.result.pluginConfigurations.pop();
  assert.ok(workEnvironmentCallProblem(get.request.body, later));
  delete later.result.pluginConfigurations;
  assert.equal(workEnvironmentCallProblem(get.request.body, later), null);
  later.result.spec.plugins[1].plugin = later.result.spec.plugins[0].plugin;
  assert.ok(workEnvironmentCallProblem(get.request.body, later));
  assert.ok(localSealedExecutionProblem(binding, { ...execution, environment: later.result }));
});

test('private plugin locks, grant scope, ordinary settings and paired secret coordinates are closed', () => {
  const { input } = configured.request.body;
  const [npm, git] = input.spec.plugins;
  const check = ajv.getSchema(common.$id + '#/$defs/environmentSpec');
  const valid = (...plugins) => check({ ...spec, plugins });
  assert.ok(valid(npm, git));
  assert.ok(!valid(npm, npm));
  assert.ok(!check({ ...spec, allowedOperations: npm.grants }));
  for (const path of ['', 'one', '.hidden/a-b']) assert.ok(valid({ ...git, source: { ...git.source, path } }));
  for (const path of ['.', '../a', './a', 'a/..', 'a/.', 'a/b/c', '/a', 'a/', 'a\\b'])
    assert.ok(!valid({ ...git, source: { ...git.source, path } }), path);
  for (const repo of ['http://host/x', 'https://user@host/x', 'https://host/x y', 'https://host/x?y', 'https://host/x#y', 'https://host/x\0'])
    assert.ok(!valid({ ...git, source: { ...git.source, repo } }), repo);
  for (const patch of [{ source: { ...npm.source, path: '' } }, { source: { ...npm.source, kind: 'local' } },
    { grants: [...npm.grants, ...npm.grants] }, { settings: { bad: true } }, { secrets: [] }])
    assert.ok(!valid({ ...npm, ...patch }));
  const [top, cell] = input.secrets;
  const checkInput = patch => workEnvironmentCallProblem({ ...configured.request.body, input: { ...input, ...patch } });
  const invalidRepo = { ...git, source: { ...git.source, repo: 'https://host:99999/x' } };
  assert.ok(checkInput({ spec: { ...spec, plugins: [npm, invalidRepo] } }));
  assert.equal(checkInput({ secrets: [cell], clearSecrets: [{ plugin: top.plugin, key: top.key }] }), null);
  for (const secret of [{ ...top, value: '' }, { ...cell, row: '' }, { ...cell, row: 'x'.repeat(129) },
    { ...top, row: 'a' }, { ...cell, column: 'bad-name' }, { ...top, path: 'a' }])
    assert.ok(checkInput({ secrets: [secret] }));
  assert.ok(checkInput({ clearSecrets: [{ plugin: top.plugin, key: top.key, row: 'a' }] }));
});

test('preferred agents still need both isolation floors, reload, prompt, individual modalities and readiness', () => {
  for (const { minimumIsolation = spec.minimumIsolation, requires, capabilities, ok } of vectors.requirements) {
    const ctx = structuredClone(execution);
    Object.assign(ctx.environment.spec, { minimumIsolation, requires, preferredAgents: [binding.agent] });
    Object.assign(ctx.runtime.spec.capabilities, capabilities);
    const label = JSON.stringify({ minimumIsolation, requires, capabilities });
    assert.equal(workEnvironmentRequirementsProblem(ctx.environment.spec, ctx.runtime.spec.capabilities) === null, ok, label);
    assert.equal(localSealedExecutionProblem(binding, ctx) === null, ok, label);
    ctx.runtime.spec.readiness.catalog.state = 'probing';
    assert.ok(localSealedExecutionProblem(binding, ctx), label);
  }
});

test('session references take @1 and @2 alike, any other kind is refused; @1 management and local execution stay @1', () => {
  const { accepted, rejected } = vectors.environmentKinds;
  const owner = ({ holder, workEnvironment }) => ({ ...holder && { holder }, ...workEnvironment && { workEnvironment } });
  const retag = (value, kind) => JSON.parse(JSON.stringify(value).replaceAll('"coda/work-environment@1"', JSON.stringify(kind)));
  const pending = operation('submission-read').examples[0].response.body;
  const preset = post(vectors.presets.requests.first).request.body;
  const [message, card] = ['message', 'request'].map(kind =>
    push.workEnvironments.find(({ payload }) => (payload.reply.kind ?? 'message') === kind).payload);
  const recordCheck = (request, context) => value => submissionRecordProblem(value, { ...context, request }) ??
    submissionRecordProblem(value, { ...context, requestId: value.id }) ??
    composerListingProblem(listing(value, retag(composer, value.spec.workEnvironment.kind)), owner(context));
  // [name, sample carrying a reference, trusted context, check(value, context)]
  const bases = [
    ['first', first.request.body, selection, submissionRequestProblem],
    ['preset first', preset, { ...vectors.presets.context, threadId: null }, submissionRequestProblem],
    ['done', first.response.body, selection, (value, context) => recordCheck(retag(first.request.body, value.spec.workEnvironment.kind), context)(value)],
    ['continued', next.response.body, thread, (value, context) => recordCheck(next.request.body, context)(value)],
    ['pending', pending, selection, (value, context) => submissionRecordProblem(value, { ...context, requestId: value.id })],
    ['composer', composer, { holder, workEnvironment }, (value, context) =>
      composerListingProblem(listing(retag(first.response.body, value.spec.workEnvironment.kind), value), context)],
    ['row', detail.thread, thread, threadRowProblem],
    ['detail', detail, thread, threadDetailProblem],
    ['message', message, {}, pushPayloadProblem],
    ['card', card, {}, pushPayloadProblem],
  ];
  for (const [name, base, context, check] of bases) {
    assert.ok(JSON.stringify(base).includes('"coda/work-environment@1"'), name + ' carries a reference');
    for (const kind of accepted) {
      const value = retag(base, kind), trusted = retag(context, kind);
      assert.equal(check(value, trusted), null, `${name} ${kind}`);
      assert.equal(check(value, {}), null, `${name} ${kind} without context`);
    }
    for (const kind of rejected) {
      const value = retag(base, kind);
      assert.equal(typeof check(value, retag(context, kind)), 'string', `${name} ${kind}`);
      assert.equal(typeof check(value, {}), 'string', `${name} ${kind} without context`);
    }
  }
  // An @1 session cannot pass as @2 nor the other way round under a trusted reference.
  const v2 = retag(thread, 'coda/work-environment@2');
  assert.equal(typeof threadRowProblem(detail.thread, v2), 'string');
  assert.equal(typeof threadRowProblem(retag(detail.thread, 'coda/work-environment@2'), thread), 'string');
  for (const kind of accepted) {
    assert.ok(recordSchema(retag(first.response.body, kind)), kind);
    assert.ok(listSchema(listing(retag(first.response.body, kind), retag(composer, kind))), kind);
  }
  for (const kind of rejected) {
    assert.ok(!recordSchema(retag(first.response.body, kind)), kind);
    assert.ok(!listSchema(listing(retag(first.response.body, kind), retag(composer, kind))), kind);
  }
  // coda/machine@1 calls and local sealed execution keep taking @1 only.
  assert.equal(localSealedExecutionProblem(binding, execution), null);
  for (const kind of ['coda/work-environment@2', ...rejected]) {
    assert.equal(typeof localSealedExecutionProblem(binding, retag(execution, kind)), 'string', kind);
    assert.equal(typeof workEnvironmentCallProblem(retag(get.request.body, kind), retag(get.response.body, kind), { holder }), 'string', kind);
  }
});
