import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import {
  submissionRequestProblem, submissionRecordProblem, composerListingProblem, workEnvironmentCallProblem,
  threadRowProblem, threadDetailProblem, pushPayloadProblem, localSealedExecutionProblem,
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
const selection = { holder, workEnvironment, agentRef, runtime };
const detail = example('thread-detail', '明确无工作区').response.body;
const thread = { holder, workEnvironment, agentRef, threadId: detail.thread.id };
const { composer, binding, agent } = vectors;
const execution = { holder, environment, runtime: vectors.runtime, agent };
const listing = (record, draft = composer) => ({ 'coda/composer@1': [draft], 'coda/submission@1': [record] });
const ajv = new Ajv({ strict: true, allowUnionTypes: true }).addSchema(common);
const listSchema = ajv.compile(listingSchema);
const recordSchema = ajv.compile(operation('submissions').response.schema);

function cases(group, base, problem) {
  assert.equal(problem(base), null, group + ' positive');
  for (const [path, replacement] of Object.entries(vectors.invalid[group])) {
    const changed = structuredClone(base), parts = path.slice(1).split('/');
    const key = parts.pop(), parent = parts.reduce((object, part) => object[part], changed);
    assert.notDeepEqual(parent[key], replacement, group + path);
    parent[key] = replacement;
    assert.equal(typeof problem(changed), 'string', group + path);
  }
}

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
  assert.deepEqual(listingSchema.properties['coda/submission@1'].items, lookup.response.schema);
  for (const { request, response } of operation('submissions').examples.filter(e => e.response.status === 200))
    assert.equal(submissionRecordProblem(response.body, { request: request.body }), null);
  for (const { request, response } of lookup.examples)
    assert.equal(submissionRecordProblem(response.body, { requestId: request.path.split('/').at(-1) }), null);
  for (const [group, sample] of [['done', first], ['continued', next], ['refused', post('首投停用')],
    ['refused', post('续投停用')], ['pending', lookup.examples[0]]]) {
    const record = sample.response.body, request = sample.request.body ?? first.request.body;
    const context = record.spec.thread === null ? selection : thread;
    cases(group, record, value => {
      const postIssue = submissionRecordProblem(value, { ...context, request });
      const getIssue = submissionRecordProblem(value, { requestId: record.id });
      const vectorIssue = composerListingProblem(listing(value));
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
