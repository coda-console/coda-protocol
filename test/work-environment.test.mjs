import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import {
  AGENT_RUNTIME_PROTOCOL as runtime, CORE_PROTOCOLS, LOCAL_SEALED_BINDING, RUNTIME_CATALOG_FIELDS,
  WORK_ENVIRONMENT_PROTOCOL as environment, WORK_ENVIRONMENT_V2_PROTOCOL as v2, definitionProblem, invocationRequestProblem, invocationResponseProblem,
} from '@coda-console/protocol/protocol';
import { workEnvironmentCallProblem } from '@coda-console/protocol/validate';
import common from '../client/common.schema.json' with { type: 'json' };
import http from '../client/http.json' with { type: 'json' };

const ajv = new Ajv({ strict: true, strictTypes: false, strictRequired: false, allowUnionTypes: true, addUsedSchema: false });
const operation = id => http.operations.find(o => o.id === id);
const calls = operation('work-environments');
const row = calls.examples.find(e => e.name === 'get-work-environment').response.body.result;
const [choice] = row.runtimes;
const without = (value, key) => Object.fromEntries(Object.entries(value).filter(([k]) => k !== key));

test('only host registration, no environment groups or public operations, same runtime group and resource columns', () => {
  for (const definition of [runtime, environment]) {
    assert.equal(definitionProblem(definition), null);
    assert.equal(CORE_PROTOCOLS[definition.name], undefined);
    for (const schema of [definition.spec, definition.status]) ajv.compile(schema);
  }
  assert.equal(environment.name, 'coda/work-environment@1');
  assert.deepEqual(environment.operations, {});
  for (const key of ['permissions', 'friendCapabilities', 'streams', 'resource']) assert.equal(environment[key], undefined);
  assert.equal(runtime.name, 'coda/agent-runtime@1');
  assert.deepEqual(runtime.resource.columns, ['title', 'agent', 'platform']);
  assert.deepEqual(Object.keys(runtime.permissions), ['runtime']);
  const { title, ...group } = runtime.permissions.runtime;
  assert.deepEqual(group, { read: true, trial: true, operations: ['forget'], streams: ['runtime-out', 'runtime-in', 'runtime-result'] });
  assert.deepEqual(Object.keys(runtime.streams), group.streams);
  assert.deepEqual(Object.keys(runtime.operations), group.operations);
  for (const [name, stream] of Object.entries(runtime.streams)) {
    assert.equal(stream.frames, true);
    assert.equal(stream.shape, name === 'runtime-out' ? 'read' : 'write');
  }
  assert.equal(runtime.operations.forget.idempotent, true);
});

test('runtime metadata comes from the record, each field optional, native and transit disjoint', () => {
  const check = ajv.compile(runtime.spec);
  const legacy = { agent: 'codex', title: 'Codex', models: [], defaultModel: '', efforts: [], isolated: true, platform: 'darwin' };
  assert.ok(check(legacy));
  const nativeAgent = choice.agentRef.split('/').at(-1), transit = { upstreamTarget: choice.runtime.id };
  assert.ok(check({ ...legacy, nativeAgent }));
  assert.ok(check({ ...legacy, transit }));
  assert.ok(!check({ ...legacy, nativeAgent, transit }));
  assert.deepEqual(Object.keys(RUNTIME_CATALOG_FIELDS), ['capabilities', 'readiness']);
  for (const [field, schema] of Object.entries(RUNTIME_CATALOG_FIELDS)) {
    assert.equal(runtime.spec.properties[field], schema);
    assert.ok(!check({ ...legacy, [field]: null }));
  }
});

test('standalone client fields match their protocol sources (node scripts/sync-work-environment.mjs)', () => {
  const defs = common.$defs, binding = LOCAL_SEALED_BINDING;
  for (const field of ['models', 'defaultModel', 'efforts'])
    assert.deepEqual(defs.runtimeChoice.properties[field], runtime.spec.properties[field]);
  assert.deepEqual(defs.environmentSpec, environment.spec);
  assert.deepEqual(defs.environmentStatus, environment.status);
  assert.deepEqual(defs.agentRef, binding.properties.agentRef);
  assert.deepEqual(defs.localId, binding.$defs.localId);
  assert.deepEqual(defs.localId, runtime.spec.properties.nativeAgent);
  assert.deepEqual(binding.properties.agent, runtime.spec.properties.agent);
  const uuid = defs.localId.pattern.slice(1, -1);
  assert.equal(defs.agentRef.pattern, `^coda://agents/${uuid}$`);
  assert.equal(defs.environmentComposer.pattern, `^new-work:${uuid}:${uuid}$`);
  assert.equal(defs.runtimeRef.properties.kind.const, runtime.name);
  assert.equal(defs.workEnvironmentV1Ref.properties.kind.const, environment.name);
  assert.deepEqual(defs.workEnvironmentRef.properties.kind.enum, [environment.name, v2.name]);
});

test('environment and native calls: closed records, revision on updates, no credentials or weaker isolation', () => {
  const spec = ajv.compile(environment.spec), status = ajv.compile(environment.status);
  assert.ok(spec(row.spec));
  assert.ok(spec({ ...row.spec, minimumIsolation: 'os-sandbox' }));
  for (const key of Object.keys(row.spec)) assert.ok(!spec(without(row.spec, key)));
  for (const change of [{ name: '  ' }, { name: 'a\nb' }, { minimumIsolation: 'none' }, { allowedCapabilities: [] },
    { allowedCapabilities: ['coda', 'workspace'] }, { credentials: {} }, { path: '/' }]) assert.ok(!spec({ ...row.spec, ...change }));
  for (const state of ['active', 'disabled', 'retired']) assert.ok(status({ state }));
  for (const value of [{}, { state: 'deleted' }, { state: 'active', token: 'test' }]) assert.ok(!status(value));
  assert.equal(calls.path, '/v1/calls');
  for (const { request, response } of calls.examples) {
    assert.equal(invocationRequestProblem(request.body), null);
    if (response.status === 200) assert.equal(invocationResponseProblem(response.body), null);
    else assert.equal(workEnvironmentCallProblem(request.body), null);
  }
});

test('local-sealed pins the agent instance, runtime and provider, independently of historical binding modes', () => {
  const check = ajv.compile(LOCAL_SEALED_BINDING);
  const binding = { version: 1, mode: 'local-sealed', agent: 'codex', agentRef: choice.agentRef, target: choice.runtime.id,
    provider: { kind: 'local', machine: choice.runtime.holder, plugin: 'example' } };
  assert.ok(check(binding));
  for (const key of Object.keys(binding)) assert.ok(!check(without(binding, key)));
  for (const key of Object.keys(binding.provider)) assert.ok(!check({ ...binding, provider: without(binding.provider, key) }));
  for (const change of [{ mode: 'local' }, { mode: 'remote-mcp' }, { agentRef: 'codex' }, { target: null },
    { provider: { ...binding.provider, kind: 'gateway' } }, { runtime: {} }]) assert.ok(!check({ ...binding, ...change }));
});
