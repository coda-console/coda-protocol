import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import { WORK_ENVIRONMENT_BLUEPRINT as blueprintSchema, WORK_ENVIRONMENT_PROTOCOL as environment } from '@coda-console/protocol/protocol';
import { workEnvironmentBlueprintProblem, workEnvironmentBlueprintSettingsProblem } from '@coda-console/protocol/validate';
import vectors from '../vectors/work-environment-blueprint.json' with { type: 'json' };

const groups = {
  blueprint: [vectors.blueprint, workEnvironmentBlueprintProblem],
  free: [vectors.free, workEnvironmentBlueprintProblem],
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

test('the blueprint schema is standalone and shares its fields with the record made from it', () => {
  new Ajv({ strict: true, allowUnionTypes: true }).compile(blueprintSchema);
  const { $defs: defs, properties: blueprint } = blueprintSchema, { $defs: own, properties: { name, origin: { oneOf: [origin] } } } = environment.spec, spec = own.execution.properties;
  // Either schema's own $refs inlined, its descriptions aside; a lone allOf is folded into what narrows it.
  const inline = $defs => function resolve(value) {
    if (Array.isArray(value)) return value.map(resolve);
    if (value === null || typeof value !== 'object') return value;
    if (value.$ref) return resolve($defs[value.$ref.split('/').at(-1)]);
    const { description, allOf, ...rest } = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === 'description' ? item : resolve(item)]));
    return allOf?.length === 1 ? { ...allOf[0], ...rest } : { ...(allOf && { allOf }), ...rest };
  };
  const shared = inline(defs), record = inline(own);
  const [npm, git] = own.source.oneOf, [recordSlot, settingSlot, secretSlot] = spec.slots.items.oneOf;
  const preset = spec.presets.items.properties, grant = spec.capabilities.properties.grants.items.properties;
  const settings = spec.settings.additionalProperties;
  for (const [ours, theirs] of [
    [defs.requires, spec.requires], [defs.requires, preset.requires], [defs.protocol, recordSlot.properties.kind],
    [defs.protocol, grant.protocol], [defs.operation, grant.operation],
    [defs.id, grant.plugin], [defs.id, preset.presetId], [defs.id, recordSlot.properties.id], [defs.id, spec.defaultPresetId],
    [defs.settingKey, settings.propertyNames], [defs.settingKey, settingSlot.properties.setting],
    [defs.settingKey, secretSlot.properties.field], [defs.repo, git.properties.repo], [defs.repo, origin.properties.repo],
    [defs.pluginPath, git.properties.path], [defs.ref.pattern, origin.properties.ref.pattern], [defs.line.pattern, own.line.pattern],
    [defs.line, preset.title], [blueprint.name, name], [blueprint.minimumIsolation, spec.harness.properties.minimumIsolation],
    [blueprint.selectionMode.enum, spec.selectionMode.enum], [defs.id, spec.preferredAgents.items],
    [blueprint.plugins.items.properties.settings.maxProperties, settings.maxProperties],
    [blueprint.presets.items.properties.tools.properties, preset.tools.properties],
    [blueprint.slots.items.oneOf[2].properties.purpose, secretSlot.properties.purpose],
  ]) assert.deepEqual(shared(ours), record(theirs));
  const [bpNpm] = blueprint.plugins.items.properties.source.oneOf;
  for (const key of ['package', 'version', 'integrity']) assert.deepEqual(shared(bpNpm.properties[key]), record(npm.properties[key]));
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
