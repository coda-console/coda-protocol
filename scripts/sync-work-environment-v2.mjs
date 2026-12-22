// The host compiles each schema of a protocol on its own, so a result schema cannot $ref the record's spec or another
// result. One copy of the shared definitions sits in $defs of each schema that needs them: the spec's own $defs, the spec
// and status themselves, and what get's result defines (record, manage, presetChoice). Run after editing any of these.
// The Agent candidates (runtimeChoice) come from client/common.schema.json with their $refs inlined; the anchor's list
// result carries that one definition too. Run after editing runtimeChoice there as well. get's management
// branch (managed) is the shared manage and, beside it, the seats' Agent candidates, of what runtimeChoice says its reference, title
// and catalog alone: no save has them.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import common from '../client/common.schema.json' with { type: 'json' };

import legacy from '../schemas/protocol/v1/work-environment.json' with { type: 'json' };

const OWN = ['record', 'manage', 'presetChoice'];
export const files = {
  v2: new URL('../schemas/protocol/v1/work-environment-v2.json', import.meta.url),
  manager: new URL('../schemas/protocol/v1/environment-manager.json', import.meta.url),
};

const resolve = value => Array.isArray(value) ? value.map(resolve)
  : value === null || typeof value !== 'object' ? value
  : value.$ref ? resolve(common.$defs[value.$ref.slice('#/$defs/'.length)])
  : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolve(item)]));
export const runtimeChoice = resolve(common.$defs.runtimeChoice);
const seatAgent = {
  type: 'object', additionalProperties: false, required: ['agentRef', 'title', 'seats'],
  properties: {
    ...Object.fromEntries(['agentRef', 'title', 'models', 'defaultModel', 'efforts'].map(key => [key, runtimeChoice.properties[key]])),
    seats: {
      description: '这个 Agent 对本环境每个席位能否选用，按 presetId 唯一。没有 reason 就是能选；有则是不能选的原因，给机主看的一句话。',
      type: 'array', minItems: 1, maxItems: 16, uniqueItems: true,
      items: { type: 'object', additionalProperties: false, required: ['presetId'],
        properties: { presetId: { $ref: '#/$defs/id' }, reason: runtimeChoice.properties.reason } },
    },
  },
};
export const managed = ({ properties, ...manage }) => ({
  ...manage, description: '管理态：同 $defs 的 manage，有席位的环境另可带席位的 Agent 候选。',
  properties: {
    ...Object.fromEntries(Object.keys(properties).map(key => [key, { $ref: `#/$defs/manage/properties/${key}` }])),
    seatAgents: {
      description: '本机 Agent 对各成品席位的候选，由宿主附上，插件不填。每个 Agent 一项，按 agentRef 唯一，模型目录只写一份；判断同启用后用席位开会话，但不看环境是否启用、席位和槽位是否已绑定。空数组表示本机没有可作席位的 Agent；没有这个字段表示宿主不提供候选。',
      type: 'array', uniqueItems: true, items: seatAgent,
    },
  },
  if: { required: ['seatAgents'] },
  then: { properties: { spec: { required: ['presets'] } } },
});

export function sharedDefs(v2) {
  const { $defs, ...spec } = v2.spec, own = v2.operations.get.result.$defs;
  return { ...Object.fromEntries(OWN.map(key => [key, own[key]])), ...$defs, spec, status: v2.status, runtimeChoice };
}

// The schemas carrying the copy: get, save and admit results of @2, save result of the anchor.
export const targets = (v2, manager) =>
  [v2.operations.get, v2.operations.save, v2.operations.admit, manager.operations.save];

// Small values on one line, the rest two-space indented.
const inline = value => Array.isArray(value) ? `[${value.map(inline).join(', ')}]`
  : value !== null && typeof value === 'object' ? `{${Object.entries(value).map(([key, item]) => `${JSON.stringify(key)}: ${inline(item)}`).join(', ')}}`
  : JSON.stringify(value);
function format(value, indent = '') {
  const flat = inline(value);
  if (value === null || typeof value !== 'object' || indent.length + flat.length <= 150) return flat;
  const inner = indent + '  ', array = Array.isArray(value);
  const items = array ? value.map(item => inner + format(item, inner))
    : Object.entries(value).map(([key, item]) => `${inner}${JSON.stringify(key)}: ${format(item, inner)}`);
  return `${array ? '[' : '{'}\n${items.join(',\n')}\n${indent}${array ? ']' : '}'}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const v2 = JSON.parse(readFileSync(files.v2, 'utf8')), manager = JSON.parse(readFileSync(files.manager, 'utf8'));
  Object.assign(manager.operations.migrate.input.properties, { spec: legacy.spec, status: legacy.status });
  const shared = sharedDefs(v2);
  v2.operations.get.result.oneOf[0] = managed(shared.manage);
  for (const operation of targets(v2, manager)) {
    const { $defs, ...rest } = operation.result;
    operation.result = { $defs: shared, ...rest };
  }
  const { $defs, ...list } = manager.operations.list.result;
  manager.operations.list.result = { $defs: { runtimeChoice }, ...list };
  writeFileSync(files.v2, format(v2) + '\n');
  writeFileSync(files.manager, format(manager) + '\n');
}
