// client/ is also distributed without the host's protocol definitions. Keep its standalone
// schemas in sync without reformatting unrelated parts of common.schema.json.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import runtime from '../schemas/protocol/v1/agent-runtime.json' with { type: 'json' };
import binding from '../schemas/protocol/v1/local-sealed-binding.json' with { type: 'json' };
import environment from '../schemas/protocol/v1/work-environment.json' with { type: 'json' };

const localId = binding.$defs.localId;
const uuid = localId.pattern.slice(1, -1);
const fields = {
  localId,
  agentRef: binding.properties.agentRef,
  environmentComposer: { type: 'string', pattern: `^new-work:${uuid}:${uuid}$` },
  environmentSpec: environment.spec,
  environmentStatus: environment.status,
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
