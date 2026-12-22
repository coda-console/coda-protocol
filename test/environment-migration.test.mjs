import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENVIRONMENT_MANAGER_PROTOCOL as manager, WORK_ENVIRONMENT_PROTOCOL as v1, WORK_ENVIRONMENT_V2_PROTOCOL as v2 } from '../protocol.mjs';
import { newAjv, workEnvironmentCallProblem, workEnvironmentRequirementsProblem, workEnvironmentV2RecordProblem } from '../validate.mjs';
import http from '../client/http.json' with { type: 'json' };
import vectors from '../vectors/work-environment-blueprint.json' with { type: 'json' };
import migration from '../vectors/environment-migration.json' with { type: 'json' };
import sessions from '../vectors/work-environment.json' with { type: 'json' };

const calls = http.operations.find(op => op.id === 'work-environments');
const get = calls.examples.find(e => e.name === 'get-work-environment');
const row = get.response.body.result, ref = row.workEnvironment;
const input = { requestId: 'm', environmentId: ref.id, revision: row.revision, ...vectors.record };
const functions = () => import('../client/environment-definition.mjs');
const convert = async (entry = vectors.record) => (await functions()).migrateEnvironment({ ...entry, environmentId: ref.id });

test('migrate uses exact @1 schemas, a revision and a closed receipt', () => {
  const op = manager.operations.migrate;
  assert.deepEqual(op.input.properties.spec, v1.spec);
  assert.deepEqual(op.input.properties.status, v1.status);
  const accept = newAjv().compile(op.input), result = newAjv().compile(op.result);
  assert.ok(accept(input));
  for (const bad of [{ revision: 'digest' }, { status: {} }, { spec: {} }, { legacy: {} }]) assert.ok(!accept({ ...input, ...bad }));
  const receipt = { record: { kind: 'coda/work-environment@2', id: ref.id }, revision: '3:2' };
  assert.ok(result(receipt));
  assert.ok(!result({ ...receipt, outcome: 'new' }));
});

test('migrate takes a @1 environment or one directory, never both', () => {
  const accept = newAjv().compile(manager.operations.migrate.input), shape = newAjv().compile(v2.spec);
  const { accepted, rejected } = sessions.migrateInputs;
  for (const value of accepted) assert.ok(accept(value), value.requestId);
  for (const [name, value] of Object.entries(rejected)) assert.ok(!accept(value), name);
  // The kinds are those of a record's file source, and every accepted directory makes a valid record as it stands.
  assert.deepEqual(manager.operations.migrate.input.properties.project.properties.kind.enum,
    v2.spec.properties.fileSource.oneOf.map(each => each.properties.kind.const));
  for (const { project } of accepted.filter(value => value.project)) {
    const spec = { name: project.name, fileSource: { kind: project.kind, project: project.id }, capabilities: { mode: 'directory' } };
    assert.ok(shape(spec), project.id);
    assert.equal(workEnvironmentV2RecordProblem({ spec, status: { state: 'active' } }), null);
  }
});

test('Git approval retains unused grants and adopted locks, drops the pending candidate', async () => {
  const source = structuredClone(vectors.record);
  source.status.sync.approved.slots.push({ slot: 'extra', protocol: 'issues/tracker@1', operation: 'read' });
  const { spec, status } = await convert(source);
  assert.deepEqual(status, { state: 'active' });
  assert.deepEqual(spec.legacy, { environmentId: ref.id });
  assert.deepEqual(spec.origin, { ...source.spec.origin, adoptedCommit: source.status.sync.commit });
  assert.deepEqual(spec.local.approved, { ...source.status.sync.approved,
    plugins: source.spec.plugins.map(({ plugin, source }) => ({ plugin, source })) });
});

test('directory snapshot drops origin, keeps non-Git permissions and terminal states', async () => {
  for (const state of ['active', 'disabled', 'retired']) {
    const { spec, status } = await convert({ ...vectors.local, status: { state } });
    assert.equal(spec.origin, undefined);
    assert.deepEqual(status, { state });
    assert.equal(spec.local.approved.slots.length, 1);
  }
});

test('setting slot moves once and rejects values outside the new domain', async () => {
  const { spec } = await convert();
  assert.deepEqual(spec.settings.notes, { 'notes.language': 'zh' });
  assert.deepEqual(spec.local.slots[1], { slot: 'notes-account', value: vectors.record.spec.plugins[0].settings['notes.account'] });
  for (const value of [null, false, '', 'a\nb', 'x'.repeat(1025)]) {
    const entry = structuredClone(vectors.record);
    entry.spec.plugins[0].settings['notes.account'] = value;
    await assert.rejects(convert(entry), TypeError);
  }
});

test('preset and record bindings live only in local', async () => {
  const { spec } = await convert();
  assert.deepEqual(spec.local.presets, [{ presetId: 'reviewer', binding: vectors.record.spec.presets[0].binding }]);
  assert.equal(spec.presets[0].binding, undefined);
  assert.equal(spec.slots[0].record, undefined);
  assert.deepEqual(spec.local.slots[0].record, vectors.record.spec.slots[0].record);
});

test('all @1 vector and example records preserve effective elements per seat', async () => {
  const { effectiveEnvironment } = await functions();
  const rows = [];
  function collect(value) {
    if (!value || typeof value !== 'object') return;
    if (value.spec?.allowedCapabilities && value.status?.state) rows.push(value);
    else Object.values(value).forEach(collect);
  }
  collect([vectors.record, vectors.local, vectors.secretBind, sessions, calls.examples.map(e => e.response.body)]);
  assert.ok(rows.length > 10);
  for (const entry of rows) {
    const next = await convert(entry), old = entry.spec;
    assert.equal(workEnvironmentV2RecordProblem(next), null);
    assert.equal(next.status.state, entry.status.state);
    for (const seat of old.presets ?? [undefined]) {
      const result = effectiveEnvironment(next.spec, seat?.presetId);
      const plugins = (old.plugins ?? []).filter(p => !seat?.tools || seat.tools.plugins?.includes(p.plugin));
      assert.deepEqual(result.plugins ?? [], plugins.map(({ plugin, source }) => ({ plugin, source, scope: 'private' })));
      assert.deepEqual(result.settings ?? {}, Object.fromEntries(plugins.filter(p => p.settings && Object.keys(p.settings).length).map(p => [p.plugin, p.settings])));
      assert.deepEqual(result.capabilities.grants ?? [], plugins.flatMap(p => (p.grants ?? []).map(g => ({ ...g, plugin: p.plugin }))));
      assert.deepEqual(result.capabilities.allowedOperations ?? [], (old.allowedOperations ?? []).filter(g => !seat?.tools ||
        old.slots?.some(s => seat.tools.slots?.includes(s.id) && s.kind === g.protocol && s.record?.recordId === g.recordId && s.operations.includes(g.operation))));
      assert.equal(result.role, [old.role, seat?.role].filter(Boolean).join('\n\n') || undefined);
      assert.equal(result.harness.minimumIsolation, old.minimumIsolation);
      assert.deepEqual(result.preferredAgents, old.preferredAgents);
      assert.deepEqual(result.binding, seat?.binding);
    }
  }
});

test('machine calls restrict target kinds, input, holder and result', () => {
  const workEnvironment = { ...ref, kind: 'coda/work-environment@2' };
  const source = vectors.record.spec.origin, origin = { ...source, adoptedCommit: 'a'.repeat(40) };
  const { approved } = vectors.record.status.sync;
  const changes = [
    { change: 'added', grant: approved.grants[0] }, { change: 'removed', slot: approved.slots[0] },
    { change: 'added', plugin: 'notes', source: vectors.record.spec.plugins[0].source },
    { change: 'removed', presetId: 'reviewer' }, { change: 'removed', slot: 'tracker' },
  ];
  const blueprint = { origin, spec: { name: 'x', origin, local: { approved: { plugins: [], grants: [], slots: [] } } }, changes };
  for (const [operation, input, result] of [
    ['read-blueprint', { source }, blueprint],
    ['read-blueprint', { workEnvironment, expectedRevision: '1:2' }, blueprint],
    ['restore-work-environment', { workEnvironment: ref }, row],
    ['set-environment-secrets', { workEnvironment, plugin: 'notes', patch: { 'notes.token': 'new', 'notes.old': null } }, {}],
  ]) {
    const request = { ...get.request.body, operation, input };
    assert.equal(workEnvironmentCallProblem(request, { result }), null);
    for (const bad of [{ ...input, extra: true }, { ...input, workEnvironment: { ...workEnvironment, holder: ref.id } },
      { ...input, workEnvironment: input.workEnvironment === ref ? workEnvironment : ref }])
      assert.ok(workEnvironmentCallProblem({ ...request, input: bad }));
    assert.ok(workEnvironmentCallProblem(request, { result: result === row ? { ...row, revision: null } : { ...result, patch: {} } }));
    assert.ok(workEnvironmentCallProblem(request, { result: result === row ? {} : row }));
    if (operation === 'read-blueprint') {
      for (const bad of [{ changes: ['grants'] }, { origin: source }, { spec: { ...result.spec, legacy: { environmentId: ref.id } } }])
        assert.ok(workEnvironmentCallProblem(request, { result: { ...result, ...bad } }));
    }
  }
});

test('shared conversion vectors and seat subsets, including two sources and a handwritten operation', async () => {
  for (const example of migration.cases) {
    const { spec } = await convert(vectors[example.record]);
    assert.equal(spec.origin?.kind ?? null, example.origin);
    assert.deepEqual(spec.settings ?? {}, example.settings);
    assert.deepEqual((spec.local.presets ?? []).map(item => item.presetId), example.boundPresets);
    assert.deepEqual((spec.local.slots ?? []).map(item => item.slot), example.boundSlots);
  }
  const { effectiveEnvironment } = await functions();
  const { spec } = structuredClone(vectors.record);
  delete spec.origin;
  spec.slots.push({ ...spec.slots[0], id: 'duplicate', operations: ['read'] });
  spec.allowedOperations.push({ ...spec.allowedOperations[0], operation: 'write' });
  for (const { tools, plugins, operations } of migration.seatCases) {
    if (tools) spec.presets[0].tools = tools;
    else delete spec.presets[0].tools;
    const next = await convert({ spec, status: { state: 'active' } });
    const result = effectiveEnvironment(next.spec);
    assert.deepEqual((result.plugins ?? []).map(item => item.plugin), plugins);
    assert.deepEqual(result.capabilities.allowedOperations.map(item => item.operation), operations);
    assert.deepEqual(result.capabilities.grants.map(item => item.plugin), plugins);
    assert.deepEqual(result.requires, { mcpReload: 'cold-reload', modalities: { imageInput: true } });
  }
});

test('migration preserves the @1 requirement and operation vectors', async () => {
  const { effectiveEnvironment } = await functions();
  for (const { minimumIsolation = row.spec.minimumIsolation, requires, capabilities, ok } of sessions.requirements) {
    const spec = { ...row.spec, requires, minimumIsolation, allowedOperations: sessions.allowedOperations };
    const effective = effectiveEnvironment((await convert({ spec, status: row.status })).spec);
    assert.deepEqual(effective.capabilities.allowedOperations, sessions.allowedOperations);
    const actual = workEnvironmentRequirementsProblem({ ...effective.harness, requires: effective.requires },
      { ...sessions.runtime.spec.capabilities, ...capabilities });
    assert.equal(actual === null, ok);
  }
});

test('secret patch addresses the same top-level and table fields as @1, without returning values', () => {
  const workEnvironment = { ...ref, kind: 'coda/work-environment@2' };
  const check = patch => workEnvironmentCallProblem({ ...get.request.body, operation: 'set-environment-secrets',
    input: { workEnvironment, plugin: 'mail', patch } }, { result: {} });
  for (const value of ['new', 'replacement', null]) {
    assert.equal(check({ 'mail.token': value }), null);
    assert.equal(check({ 'mail.accounts': { primary: { '.row': 'primary', password: value } } }), null);
  }
  for (const bad of [{}, { 'mail.token': '' }, { 'mail.accounts': { primary: { password: 'x' } } },
    { 'mail.accounts': { primary: { '.row': 'other', password: 'x' } } }, { 'mail.accounts': { primary: { '.row': 'primary' } } }])
    assert.ok(check(bad));
});
