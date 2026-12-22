import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import {
  AGENT_RUNTIME_PROTOCOL as runtime, CORE_PROTOCOLS, LOCAL_SEALED_BINDING, RUNTIME_CATALOG_FIELDS,
  WORK_ENVIRONMENT_V2_PROTOCOL as environment, definitionProblem, invocationRequestProblem, invocationResponseProblem,
} from '@coda-console/protocol/protocol';
import common from '../client/common.schema.json' with { type: 'json' };
import http from '../client/http.json' with { type: 'json' };

const ajv = new Ajv({ strict: true, strictTypes: false, strictRequired: false, allowUnionTypes: true, addUsedSchema: false });
const operation = id => http.operations.find(o => o.id === id);
const calls = operation('work-environments');
const agentRef = 'coda://agents/44444444-4444-4444-4444-444444444444', runtimeId = '33333333-3333-3333-3333-333333333333';
const without = (value, key) => Object.fromEntries(Object.entries(value).filter(([k]) => k !== key));

test('the runtime is host registration only, with the same group and resource columns', () => {
  assert.equal(definitionProblem(runtime), null);
  assert.equal(CORE_PROTOCOLS[runtime.name], undefined);
  for (const schema of [runtime.spec, runtime.status]) ajv.compile(schema);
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
  const nativeAgent = agentRef.split('/').at(-1), transit = { upstreamTarget: runtimeId };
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
  const { $defs: own, properties: spec } = environment.spec, { title } = spec.presets.items.properties;
  const resolve = value => value?.$ref ? resolve(own[value.$ref.split('/').at(-1)]) : Array.isArray(value) ? value.map(resolve)
    : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v)])) : value;
  for (const [field, source] of Object.entries({ environmentPluginId: own.id, environmentPluginSource: own.source, environmentSettingKey: own.settingKey,
    environmentGrantNeed: own.grantSet.properties.grants.items, environmentSlotNeed: own.grantSet.properties.slots.items,
    environmentRevision: own.revision, presetId: own.id, presetTitle: { ...own.line, maxLength: title.maxLength } }))
    assert.deepEqual(defs[field], resolve(source), field);
  assert.deepEqual(title, { allOf: [{ $ref: '#/$defs/line' }], maxLength: 200 });
  const [{ required, properties: { adoptedCommit, ...tracked } }] = spec.origin.oneOf;
  assert.deepEqual(defs.blueprintSource, { type: 'object', additionalProperties: false, required: required.filter(key => key !== 'adoptedCommit'), properties: resolve(tracked) });
  assert.deepEqual(defs.agentRef, binding.properties.agentRef);
  assert.deepEqual(defs.localId, binding.$defs.localId);
  assert.deepEqual(defs.localId, runtime.spec.properties.nativeAgent);
  assert.deepEqual(binding.properties.agent, runtime.spec.properties.agent);
  const uuid = defs.localId.pattern.slice(1, -1);
  assert.equal(defs.agentRef.pattern, `^coda://agents/${uuid}$`);
  assert.equal(defs.environmentComposer.pattern, `^new-work:${uuid}:${uuid}$`);
  assert.equal(defs.runtimeRef.properties.kind.const, runtime.name);
  assert.deepEqual(defs.workEnvironmentRef.properties.kind.enum, ['coda/work-environment@1', environment.name]);
});

test('native calls share the one invocation envelope', () => {
  assert.equal(calls.path, '/v1/calls');
  for (const { request, response } of calls.examples) {
    assert.equal(invocationRequestProblem(request.body), null);
    assert.equal(invocationResponseProblem(response.body), null);
  }
});

test('local-sealed pins the agent instance, runtime and provider, independently of historical binding modes', () => {
  const check = ajv.compile(LOCAL_SEALED_BINDING);
  const binding = { version: 1, mode: 'local-sealed', agent: 'codex', agentRef, target: runtimeId,
    provider: { kind: 'local', machine: '11111111-1111-1111-1111-111111111111', plugin: 'example' } };
  assert.ok(check(binding));
  for (const key of Object.keys(binding)) assert.ok(!check(without(binding, key)));
  for (const key of Object.keys(binding.provider)) assert.ok(!check({ ...binding, provider: without(binding.provider, key) }));
  for (const change of [{ mode: 'local' }, { mode: 'remote-mcp' }, { agentRef: 'codex' }, { target: null },
    { provider: { ...binding.provider, kind: 'gateway' } }, { runtime: {} }]) assert.ok(!check({ ...binding, ...change }));
});
