// Keeps the copies of coda/work-environment@3's definitions in step with their one source. Run after editing any of them.
// - The host compiles each schema of a protocol on its own, so get's result cannot $ref the record's spec: its $defs hold a copy of
//   the spec's own $defs, the spec and status themselves, and the Agent candidates (runtimeChoice of client/common.schema.json).
// - client/ is also distributed without the host's protocol definitions: client/common.schema.json holds what it says of the
//   records, $refs inlined, without reformatting its unrelated parts.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const files = {
  environment: new URL('../schemas/protocol/v1/work-environment.json', import.meta.url),
  runtime: new URL('../schemas/protocol/v1/agent-runtime.json', import.meta.url),
  binding: new URL('../schemas/protocol/v1/local-sealed-binding.json', import.meta.url),
  common: new URL('../client/common.schema.json', import.meta.url),
};
const load = name => JSON.parse(readFileSync(files[name], 'utf8'));
const inlined = $defs => function resolve(value) {
  return Array.isArray(value) ? value.map(resolve)
    : value === null || typeof value !== 'object' ? value
    : value.$ref ? { ...resolve($defs[value.$ref.slice('#/$defs/'.length)]), ...value.description && { description: value.description } }
    : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolve(item)]));
};

// What get's result defines itself; the rest of its $defs is copied. An Agent for the seats (seatAgent) says its reference, title and
// catalog as runtimeChoice does, and only its seats itself.
const OWN = ['record', 'from', 'above', 'below', 'conflict', 'resolved', 'environmentPlugin', 'pluginDetail', 'presetChoice'];
const CATALOG = ['agentRef', 'title', 'models', 'defaultModel', 'efforts'];
export function resultDefs(environment, common) {
  const { $defs, ...spec } = environment.spec, own = environment.operations.get.result.$defs;
  const runtimeChoice = inlined(common.$defs)(common.$defs.runtimeChoice), { seatAgent } = own;
  return { ...Object.fromEntries(OWN.map(key => [key, own[key]])), ...$defs, spec, status: environment.status, runtimeChoice,
    seatAgent: { ...seatAgent, properties: { ...Object.fromEntries(CATALOG.map(key => [key, runtimeChoice.properties[key]])), seats: seatAgent.properties.seats } } };
}

export function clientDefs(environment, runtime, binding, common) {
  const { $defs, properties } = environment.spec, resolve = inlined($defs), own = environment.operations.get.result.$defs;
  const localId = binding.$defs.localId, uuid = localId.pattern.slice(1, -1);
  // A definition that only narrows one $defs entry is folded into it.
  const { allOf: [title], ...narrowed } = resolve($defs.execution.properties.presets.items.properties.title);
  const { adoptedCommit, ...blueprint } = resolve(properties.origin.oneOf[0]).properties;
  const { models, defaultModel, efforts } = runtime.spec.properties, choice = common.$defs.runtimeChoice;
  return {
    localId,
    agentRef: binding.properties.agentRef,
    environmentComposer: { type: 'string', pattern: `^new-work:${uuid}:${uuid}$` },
    blueprintSource: { type: 'object', additionalProperties: false, required: Object.keys(blueprint), properties: blueprint },
    environmentPluginId: resolve($defs.id),
    environmentPluginSource: resolve($defs.source),
    environmentSettingKey: resolve($defs.settingKey),
    environmentGrantNeed: resolve($defs.grantSet.properties.grants.items),
    environmentSlotNeed: resolve($defs.grantSet.properties.slots.items),
    environmentPlugins: resolve($defs.plugins),
    environmentBelow: inlined({ ...own, ...$defs })(own.below),
    environmentRevision: resolve($defs.revision),
    presetId: resolve($defs.id),
    presetTitle: { ...title, ...narrowed },
    runtimeChoice: { ...choice, properties: { ...choice.properties, models, defaultModel, efforts } },
  };
}

// Small values on one line, the rest two-space indented.
const inline = value => Array.isArray(value) ? `[${value.map(inline).join(', ')}]`
  : value !== null && typeof value === 'object' ? `{${Object.entries(value).map(([key, item]) => `${JSON.stringify(key)}: ${inline(item)}`).join(', ')}}`
  : JSON.stringify(value);
export function format(value, indent = '') {
  const flat = inline(value);
  if (value === null || typeof value !== 'object' || indent.length + flat.length <= 150) return flat;
  const inner = indent + '  ', array = Array.isArray(value);
  const items = array ? value.map(item => inner + format(item, inner))
    : Object.entries(value).map(([key, item]) => `${inner}${JSON.stringify(key)}: ${format(item, inner)}`);
  return `${array ? '[' : '{'}\n${items.join(',\n')}\n${indent}${array ? ']' : '}'}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const environment = load('environment'), source = readFileSync(files.common, 'utf8'), expected = JSON.parse(source);
  let updated = source;
  for (const [key, schema] of Object.entries(clientDefs(environment, load('runtime'), load('binding'), expected))) {
    expected.$defs[key] = schema;
    const start = updated.indexOf(`    "${key}": `), end = updated.indexOf(',\n    "', start);
    assert.ok(start >= 0 && end > start, `common.schema.json: cannot locate ${key}`);
    updated = updated.slice(0, start) + `    "${key}": ` + JSON.stringify(schema, null, 2).replaceAll('\n', '\n    ') + updated.slice(end);
  }
  assert.deepEqual(JSON.parse(updated), expected);
  if (updated !== source) writeFileSync(files.common, updated);
  const { get } = environment.operations, { $defs, ...result } = get.result;
  get.result = { $defs: resultDefs(environment, expected), ...result };
  writeFileSync(files.environment, format(environment) + '\n');
}
