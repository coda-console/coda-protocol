import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import { WORK_ENVIRONMENT_BLUEPRINT as blueprintSchema, WORK_ENVIRONMENT_PROTOCOL as environment } from '@coda-console/protocol/protocol';
import {
  workEnvironmentBlueprintProblem, workEnvironmentBlueprintSettingsProblem, workEnvironmentRecordProblem, workEnvironmentCallProblem,
} from '@coda-console/protocol/validate';
import http from '../client/http.json' with { type: 'json' };
import vectors from '../vectors/work-environment-blueprint.json' with { type: 'json' };

const calls = http.operations.find(o => o.id === 'work-environments');
const example = name => structuredClone(calls.examples.find(e => e.name === name));
const holder = '11111111-1111-1111-1111-111111111111';
const groups = {
  blueprint: [vectors.blueprint, workEnvironmentBlueprintProblem],
  free: [vectors.free, workEnvironmentBlueprintProblem],
  record: [vectors.record, value => workEnvironmentRecordProblem(value, { holder })],
  local: [vectors.local, value => workEnvironmentRecordProblem(value, { holder })],
};

function field(value, pointer) {
  const parts = pointer.slice(1).split('/').map(part => part.replaceAll('~1', '/').replaceAll('~0', '~')), key = parts.pop();
  return [parts.reduce((object, part) => object[part], value), key];
}

function cases(group, base, problem) {
  assert.equal(problem(base), null, group + ' positive');
  for (const [path, replacement] of Object.entries(vectors.invalid[group] ?? {})) {
    const changed = structuredClone(base), [parent, key] = field(changed, path);
    assert.notDeepEqual(parent[key], replacement, group + path);
    parent[key] = replacement;
    assert.equal(typeof problem(changed), 'string', group + path);
  }
}

test('the blueprint schema is standalone and shares its fields with the materialized record', () => {
  new Ajv({ strict: true, allowUnionTypes: true }).compile(blueprintSchema);
  const { $defs: defs, properties: blueprint } = blueprintSchema, spec = environment.spec.properties;
  const resolve = value => value?.$ref ? resolve(defs[value.$ref.split('/').at(-1)]) : Array.isArray(value) ? value.map(resolve)
    : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([k]) => k !== 'description').map(([k, v]) => [k, resolve(v)])) : value;
  const plugin = spec.plugins.items.properties, [npm, git] = plugin.source.oneOf;
  const [origin] = spec.origin.oneOf, [recordSlot, settingSlot, secretSlot] = spec.slots.items.oneOf;
  const preset = spec.presets.items.properties;
  for (const [shared, own] of [
    [defs.requires, spec.requires], [defs.requires, preset.requires], [defs.protocol, recordSlot.properties.kind],
    [defs.protocol, plugin.grants.items.properties.protocol], [defs.operation, plugin.grants.items.properties.operation],
    [defs.id, plugin.plugin], [defs.id, preset.presetId], [defs.id, recordSlot.properties.id], [defs.id, spec.defaultPresetId],
    [defs.settingKey, plugin.settings.propertyNames], [defs.settingKey, settingSlot.properties.setting],
    [defs.settingKey, secretSlot.properties.field], [defs.repo, git.properties.repo], [defs.repo, origin.properties.repo],
    [defs.pluginPath, git.properties.path], [defs.ref.pattern, origin.properties.ref.pattern], [defs.line.pattern, spec.name.pattern],
    [defs.line, preset.title], [blueprint.name, spec.name], [blueprint.minimumIsolation, spec.minimumIsolation],
    [blueprint.selectionMode.enum, spec.selectionMode.enum], [defs.id, spec.preferredAgents.items],
    [blueprint.plugins.items.properties.settings.maxProperties, plugin.settings.maxProperties],
    [blueprintSchema.properties.presets.items.properties.tools.properties, preset.tools.properties],
    [blueprint.slots.items.oneOf[2].properties.purpose, secretSlot.properties.purpose],
  ]) assert.deepEqual(resolve(shared), resolve(own));
  const [bpNpm] = blueprint.plugins.items.properties.source.oneOf;
  for (const key of ['package', 'version', 'integrity']) assert.deepEqual(resolve(bpNpm.properties[key]), resolve(npm.properties[key]));
  assert.deepEqual(bpNpm.required, ['kind', 'package', 'version']);
  assert.ok(!Object.hasOwn(blueprint.plugins.items.properties.grants.items.properties, 'recordId'));
  for (const key of ['binding', 'agentRef', 'runtime', 'model', 'effort', 'options'])
    assert.ok(!Object.hasOwn(blueprint.presets.items.properties, key), key);
});

test('blueprints: forbidden local facts and every cross-field rule are rejected', () => {
  for (const group of ['blueprint', 'free']) cases(group, ...groups[group]);
  const pinned = structuredClone(vectors.blueprint);
  pinned.plugins[1].source = { kind: 'git', repo: 'https://example.org/p.git', path: 'tools/mail', commit: 'a'.repeat(40) };
  assert.equal(workEnvironmentBlueprintProblem(pinned), null);
  for (const role of ['role.md', '.coda/role.md', 'a/b/c.md']) assert.equal(workEnvironmentBlueprintProblem({ ...vectors.free, role }), null, role);
  for (const ref of ['main', 'release/1.x', 'feature_a-b']) {
    const value = structuredClone(vectors.blueprint);
    value.plugins[1].source.ref = ref;
    assert.equal(workEnvironmentBlueprintProblem(value), null, ref);
  }
  for (const ref of ['../main', 'a..b', 'a//b', '/main', 'main/', 'main.lock', 'a/.b', 'main.']) {
    const value = structuredClone(vectors.blueprint);
    value.plugins[1].source.ref = ref;
    assert.ok(workEnvironmentBlueprintProblem(value), ref);
  }
  for (const settings of [{ 'notes.url': 'https://example.org/a' }, { 'notes.limit': 3 }, { 'notes.tags': ['a', 'b'] }]) {
    const value = structuredClone(vectors.blueprint);
    Object.assign(value.plugins[0].settings, settings);
    assert.equal(workEnvironmentBlueprintProblem(value), null, JSON.stringify(settings));
  }
  for (const nested of [{ 'notes.paths': ['~/notes'] }, { 'notes.route': { url: 'http://localhost:3000' } }, { 'notes.file': 'file:///tmp/a' }]) {
    const value = structuredClone(vectors.blueprint);
    Object.assign(value.plugins[0].settings, nested);
    assert.ok(workEnvironmentBlueprintProblem(value), JSON.stringify(nested));
  }
});

test('materialized records: free or preset, unbound presets, the slot mapping and the sync state', () => {
  for (const group of ['record', 'local']) cases(group, ...groups[group]);
  const { record, local } = vectors, check = value => workEnvironmentRecordProblem(value, { holder });
  assert.equal(record.spec.selectionMode, 'preset');
  assert.ok(record.spec.presets.some(preset => !preset.binding), 'an unbound preset');
  const unbound = structuredClone(record);
  for (const preset of unbound.spec.presets) delete preset.binding;
  delete unbound.spec.slots[0].record;
  delete unbound.spec.allowedOperations;
  delete unbound.spec.plugins[0].settings['notes.account'];
  assert.equal(check(unbound), null);
  const unreachable = structuredClone(record);
  unreachable.status.sync.candidate = { reason: 'unreachable', checkedAt: 1, message: '配方仓不可达' };
  assert.equal(check(unreachable), null);
  unreachable.status.sync.candidate = { reason: 'invalid', commit: 'e'.repeat(40), checkedAt: 1 };
  assert.equal(check(unreachable), null);
  delete unreachable.status.sync.candidate;
  assert.equal(check(unreachable), null);
  assert.equal(check({ spec: local.spec }), null);
  for (const { response } of calls.examples) {
    if (response.status !== 200) continue;
    // A use row (presetEnvironmentRow) projects a record and is no record itself.
    for (const row of (response.body.result.environments ?? [response.body.result]).filter(row => row.spec))
      assert.equal(workEnvironmentRecordProblem(row), null, row.revision);
  }
  for (const { base, remove = [], set = {} } of vectors.invalidEdits) {
    const [original, problem] = groups[base], value = structuredClone(original), label = base + JSON.stringify({ remove, set });
    for (const path of remove) {
      const [parent, key] = field(value, path);
      assert.ok(Object.hasOwn(parent, key), label);
      delete parent[key];
    }
    for (const [path, replacement] of Object.entries(set)) {
      const [parent, key] = field(value, path);
      parent[key] = replacement;
    }
    assert.equal(typeof problem(value), 'string', label);
  }
});

test('management calls: import, bind, enable, refresh and approve, each against the stored row', () => {
  const rows = Object.fromEntries(calls.examples.filter(e => e.response.status === 200).map(e => [e.name, e.response.body.result]));
  for (const [group, { example: name, current }] of Object.entries(vectors.calls)) {
    const sample = example(name), context = { holder, fresh: true, ...(current && { current: rows[current] }) };
    if (sample.response.status !== 200) {
      assert.equal(workEnvironmentCallProblem(sample.request.body), null, group);
      assert.ok(workEnvironmentCallProblem(sample.request.body, undefined, context), group);
      continue;
    }
    cases(group, sample, ({ request, response }) => workEnvironmentCallProblem(request.body, response.body, context));
  }
});

test('a Git origin is only made by import and only changes bindings, secrets and state; a local one stays editable', () => {
  const imported = example('从 Git 配方导入').response.body.result, bound = example('绑定槽位、席位与密文');
  const directory = example('从本机目录导入').response.body.result;
  const enable = example('启用 Git 来源环境').request.body;
  const patch = (body, input) => ({ ...body, input: { ...body.input, ...input } });
  const rows = { git: example('启用 Git 来源环境').response.body.result, local: directory };
  assert.equal(workEnvironmentCallProblem(patch(enable, { status: { state: 'disabled' }, clearSecrets: [{ plugin: 'notes', key: 'notes.token' }] }),
    undefined, { current: rows.git }), null);
  assert.ok(workEnvironmentCallProblem(patch(enable, { spec: { ...enable.input.spec, origin: { kind: 'local' } } }), undefined, { current: rows.git }));
  const edit = { workEnvironment: directory.workEnvironment, expectedRevision: directory.revision,
    spec: { ...directory.spec, name: '长篇写作', role: '你是长篇写作助手。' }, status: { state: 'active' } };
  assert.equal(workEnvironmentCallProblem(patch(enable, edit), undefined, { current: rows.local }), null);
  assert.ok(workEnvironmentCallProblem(patch(enable, { ...edit, spec: { ...edit.spec, origin: imported.spec.origin } }), undefined, { current: rows.local }));
  const refresh = example('刷新得到待批准候选').request.body, approve = example('批准候选').request.body;
  for (const body of [refresh, approve]) {
    const target = { workEnvironment: directory.workEnvironment };
    assert.ok(workEnvironmentCallProblem(patch(body, target), undefined, { current: rows.local }));
  }
  assert.ok(workEnvironmentCallProblem(approve, undefined, { current: rows.git }), 'no candidate yet');
  const unbind = patch(bound.request.body, { slots: [{ slot: 'tracker', record: null }, { slot: 'notes-account', value: null }],
    presets: [{ presetId: 'reviewer', binding: null }], secrets: undefined, expectedRevision: '21:2' });
  delete unbind.input.secrets;
  const response = { result: { ...bound.response.body.result, revision: '21:3', spec: imported.spec } };
  delete response.result.pluginConfigurations;
  assert.equal(workEnvironmentCallProblem(unbind, response, { holder, fresh: true, current: bound.response.body.result }), null);
  assert.ok(workEnvironmentCallProblem(unbind, bound.response.body, { holder, fresh: true, current: bound.response.body.result }));
  const freeBind = patch(bound.request.body, { workEnvironment: directory.workEnvironment, slots: [], presets: [{ presetId: 'reviewer', binding: null }] });
  delete freeBind.input.secrets;
  assert.ok(workEnvironmentCallProblem(freeBind, undefined, { current: rows.local }));
  assert.ok(workEnvironmentCallProblem({ ...bound.request.body, input: { workEnvironment: imported.workEnvironment, expectedRevision: '21:1' } }),
    'bind needs something to bind');
});

test('fixed settings and slots follow the plugin setting definitions, whatever the value looks like', () => {
  const definitions = vectors.settingDefinitions;
  cases('settings', vectors.blueprint, value => workEnvironmentBlueprintSettingsProblem(value, definitions));
  assert.ok(workEnvironmentBlueprintSettingsProblem(vectors.blueprint, { notes: definitions.notes }), 'a plugin without definitions');
  assert.ok(workEnvironmentBlueprintSettingsProblem({ ...vectors.blueprint, schemaVersion: 2 }, definitions), 'the shape first');
  assert.equal(workEnvironmentBlueprintSettingsProblem(vectors.free, {}), null);
});

test('a blueprint fits one record once every slot is bound: 32 operations and 64 settings per plugin', () => {
  const operations = structuredClone(vectors.blueprint), settings = structuredClone(vectors.blueprint);
  operations.slots.push(...Array.from({ length: 30 }, (_, i) => ({ id: 'r' + i, kind: 'issues/tracker@1', operations: ['read'] })));
  settings.plugins[0].settings = Object.fromEntries(Array.from({ length: 63 }, (_, i) => ['notes.k' + i, 'x']));
  for (const value of [operations, settings]) assert.equal(workEnvironmentBlueprintProblem(value), null);
});

test('the approval ceiling moves only by import and approve; a write answers for its own operation', () => {
  const rows = Object.fromEntries(calls.examples.filter(e => e.response.status === 200).map(e => [e.name, e.response.body.result]));
  for (const swap of vectors.swaps) {
    const request = example(swap.request).request.body, response = example(swap.response).response.body;
    assert.equal(workEnvironmentCallProblem(request, response), null, 'shape alone cannot tell');
    assert.ok(workEnvironmentCallProblem(request, response, { holder, fresh: true, current: rows[swap.current] }));
  }
  const refresh = example('刷新得到待批准候选'), current = rows['启用 Git 来源环境'];
  const adopted = structuredClone(refresh.response.body);
  adopted.result.status.sync = { ...current.status.sync, fetchedAt: adopted.result.status.sync.fetchedAt, commit: 'e'.repeat(40) };
  assert.equal(workEnvironmentCallProblem(refresh.request.body, adopted, { holder, fresh: true, current }), null, 'adopting within the ceiling');
  for (const reason of ['invalid', 'unreachable']) {
    const kept = structuredClone(refresh.response.body);
    kept.result.status.sync.candidate = reason === 'invalid' ? { reason, commit: 'e'.repeat(40), checkedAt: 1 } : { reason, checkedAt: 1 };
    assert.equal(workEnvironmentCallProblem(refresh.request.body, kept, { holder, fresh: true, current }), null, reason);
    kept.result.spec.name = '换过的评审台';
    assert.ok(workEnvironmentCallProblem(refresh.request.body, kept, { holder, fresh: true, current }), reason);
  }
});

test('a bind recomputes only slot-derived grants and named bindings, keeping hand-written grants, other bindings and status', () => {
  const { current, request, response } = vectors.secretBind;
  cases('secretBind', { request: { body: request }, response: { body: response } },
    ({ request, response }) => workEnvironmentCallProblem(request.body, response.body, { holder, fresh: true, current }));
  const rebind = { ...request, input: { ...request.input, slots: [{ slot: 'tracker', record: null }] } };
  delete rebind.input.secrets;
  const result = structuredClone(response), [bound, manual] = current.spec.allowedOperations;
  assert.deepEqual([current.spec.slots[0].record.recordId, manual.protocol], [bound.recordId, bound.protocol]);
  delete result.result.spec.slots[0].record;
  result.result.spec.allowedOperations = [manual];
  assert.equal(workEnvironmentCallProblem(rebind, result, { holder, fresh: true, current }), null, 'unbinding keeps the hand-written grant');
  result.result.spec.allowedOperations = [];
  assert.ok(workEnvironmentCallProblem(rebind, result, { holder, fresh: true, current }));
  const same = { ...rebind, input: { ...rebind.input, slots: [{ slot: 'tracker', record: { recordId: manual.recordId } }] } };
  assert.equal(workEnvironmentCallProblem(same), null, 'only the stored row tells a hand-written grant');
  assert.ok(workEnvironmentCallProblem(same, undefined, { current }), 'binding onto a hand-written grant is refused');
});

test('a setting slot goes from declaration to binding to settings as one text value', () => {
  const definitions = vectors.settingDefinitions, imported = example('从 Git 配方导入').response.body.result;
  const { request, response } = example('绑定槽位、席位与密文');
  const slot = vectors.blueprint.slots.find(item => item.setting);
  assert.deepEqual(definitions[slot.plugin][slot.setting].type, 'string');
  assert.equal(workEnvironmentBlueprintSettingsProblem(vectors.blueprint, definitions), null);
  const item = request.body.input.slots.find(binding => binding.slot === slot.id);
  assert.equal(typeof item.value, 'string');
  assert.equal(workEnvironmentCallProblem(request.body, response.body, { holder, fresh: true, current: imported }), null);
  assert.equal(response.body.result.spec.plugins.find(p => p.plugin === slot.plugin).settings[slot.setting], item.value);
});

test('approving replaces the ceiling with the candidate needs, which a record can always hold', () => {
  const approve = example('批准候选'), current = structuredClone(example('刷新得到待批准候选').response.body.result);
  current.status.sync.approved.grants.push({ plugin: 'mail', protocol: 'mail/box@1', operation: 'delete' });
  const context = { holder, fresh: true, current };
  assert.equal(workEnvironmentCallProblem(approve.request.body, approve.response.body, context), null, 'the old extra is dropped');
  const union = structuredClone(approve.response.body);
  union.result.status.sync.approved.grants.push({ plugin: 'mail', protocol: 'mail/box@1', operation: 'delete' });
  assert.ok(workEnvironmentCallProblem(approve.request.body, union, context), 'a union is not the ceiling');
  // 32 plugins of 32 grants fill the ceiling; a candidate swapping one grant still fits once approved.
  const grants = n => Array.from({ length: 32 }, (_, i) => ({ protocol: 'notes/notebook@1', operation: i === 31 ? n : 'op-' + i }));
  const plugins = last => Array.from({ length: 32 }, (_, i) => ({ plugin: 'p' + i, source: current.spec.plugins[0].source, grants: grants(i === 31 ? last : 'op-31') }));
  const scope = list => ({ grants: list.flatMap(({ plugin, grants }) => grants.map(grant => ({ plugin, ...grant }))), slots: [] });
  const base = { name: '满额', minimumIsolation: 'app-sealed', allowedCapabilities: ['coda'], origin: current.spec.origin };
  const [before, after] = [plugins('op-31'), plugins('op-new')];
  const full = structuredClone(current);
  full.spec = { ...base, plugins: before };
  full.status.sync = { ...full.status.sync, approved: scope(before), candidate: { ...full.status.sync.candidate, requested: scope(after) } };
  const answer = structuredClone(approve.response.body);
  answer.result.spec = { ...base, plugins: after };
  answer.result.status.sync.approved = scope(after);
  assert.equal(scope(after).grants.length, 1024);
  assert.equal(workEnvironmentCallProblem(approve.request.body, answer, { ...context, current: full }), null);
  answer.result.status.sync.approved.grants.push(scope(before).grants.at(-1));
  assert.ok(workEnvironmentCallProblem(approve.request.body, answer, { ...context, current: full }), 'the union has 1025 grants');
});

test('configure on a local environment shares the overlap rule, and a later unbind keeps the hand-written grant', () => {
  const { current, request } = vectors.secretBind, [bound, manual] = current.spec.allowedOperations;
  const configure = (spec, status = current.status) => ({ ...example('启用 Git 来源环境').request.body,
    input: { workEnvironment: current.workEnvironment, expectedRevision: current.revision, spec, status } });
  const occupy = structuredClone(current.spec);
  occupy.slots[0].record = { recordId: manual.recordId };
  occupy.allowedOperations = [manual];
  assert.equal(workEnvironmentCallProblem(configure(occupy)), null, 'only the stored row tells a hand-written grant');
  assert.ok(workEnvironmentCallProblem(configure(occupy), undefined, { holder, current }), 'a slot may not take over a hand-written grant');
  const moved = structuredClone(current.spec), other = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
  moved.slots[0].record = { recordId: other };
  moved.allowedOperations = [{ ...bound, recordId: other }, manual];
  const saved = { ...current, revision: '22:3', spec: moved };
  assert.equal(workEnvironmentCallProblem(configure(moved), { result: saved }, { holder, fresh: true, current }), null);
  const unbind = { ...request, input: { workEnvironment: current.workEnvironment, expectedRevision: '22:3', slots: [{ slot: 'tracker', record: null }] } };
  const after = structuredClone(saved);
  after.revision = '22:4';
  delete after.spec.slots[0].record;
  after.spec.allowedOperations = [manual];
  assert.equal(workEnvironmentCallProblem(unbind, { result: after }, { holder, fresh: true, current: saved }), null, 'the hand-written grant stays');
  after.spec.allowedOperations = [];
  assert.ok(workEnvironmentCallProblem(unbind, { result: after }, { holder, fresh: true, current: saved }));
});

test('a replayed configure is checked against a later row without the overlap rule of a newer revision', () => {
  const { current } = vectors.secretBind, [bound, manual] = current.spec.allowedOperations;
  const other = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', grant = { ...bound, recordId: other };
  const moved = structuredClone(current.spec);
  moved.slots[0].record = { recordId: other };
  moved.allowedOperations = [grant, manual];
  const configure = { ...example('启用 Git 来源环境').request.body,
    input: { workEnvironment: current.workEnvironment, expectedRevision: current.revision, spec: moved, status: current.status } };
  assert.equal(workEnvironmentCallProblem(configure, undefined, { holder, current }), null, 'the first write');
  // A later write unbinds the slot and keeps its grant by hand; the replay reads that row back.
  const later = structuredClone({ ...current, revision: '22:4', spec: moved });
  delete later.spec.slots[0].record;
  assert.equal(workEnvironmentCallProblem(configure, { result: later }, { holder, current: later }), null);
  // At the revision it was made against, the same overlap is still refused.
  assert.ok(workEnvironmentCallProblem(configure, undefined, { holder, current: { ...later, revision: current.revision } }));
});
