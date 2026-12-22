// client/ is also distributed without the host's protocol definitions. Keep its standalone
// schemas in sync without reformatting unrelated parts of common.schema.json.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import runtime from '../schemas/protocol/v1/agent-runtime.json' with { type: 'json' };
import binding from '../schemas/protocol/v1/local-sealed-binding.json' with { type: 'json' };
import environment from '../schemas/protocol/v1/work-environment-v2.json' with { type: 'json' };

const localId = binding.$defs.localId;
const uuid = localId.pattern.slice(1, -1);
// What client/ says of coda/work-environment@2 records, its $refs inlined. A definition that only narrows one $defs entry is folded into it.
const { $defs, properties } = environment.spec;
const resolve = value => Array.isArray(value) ? value.map(resolve)
  : value === null || typeof value !== 'object' ? value
  : value.$ref ? resolve($defs[value.$ref.slice('#/$defs/'.length)])
  : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolve(item)]));
const { allOf: [title], ...narrowed } = resolve(properties.presets.items.properties.title);
const { adoptedCommit, ...blueprint } = resolve(properties.origin.oneOf[0]).properties;
const fields = {
  localId,
  agentRef: binding.properties.agentRef,
  environmentComposer: { type: 'string', pattern: `^new-work:${uuid}:${uuid}$` },
  blueprintSource: { type: 'object', additionalProperties: false, required: Object.keys(blueprint), properties: blueprint },
  environmentPluginId: resolve($defs.id),
  environmentPluginSource: resolve($defs.source),
  environmentSettingKey: resolve($defs.settingKey),
  environmentGrantNeed: resolve($defs.grantSet.properties.grants.items),
  environmentSlotNeed: resolve($defs.grantSet.properties.slots.items),
  presetId: resolve($defs.id),
  presetTitle: { ...title, ...narrowed },
};

const file = new URL('../client/common.schema.json', import.meta.url);
const source = readFileSync(file, 'utf8'), expected = JSON.parse(source);
const choice = expected.$defs.runtimeChoice;
const { models, defaultModel, efforts } = runtime.spec.properties;
Object.assign(choice.properties, { models, defaultModel, efforts });
fields.runtimeChoice = choice;
let updated = source;
for (const [key, schema] of Object.entries(fields)) {
  expected.$defs[key] = schema;
  const start = updated.indexOf(`    "${key}": `);
  const end = updated.indexOf(',\n    "', start);
  assert.ok(start >= 0 && end > start, `common.schema.json: cannot locate ${key}`);
  const json = JSON.stringify(schema, null, 2).replaceAll('\n', '\n    ');
  updated = updated.slice(0, start) + `    "${key}": ` + json + updated.slice(end);
}
assert.deepEqual(JSON.parse(updated), expected);
if (updated !== source) writeFileSync(file, updated);
