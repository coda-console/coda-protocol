// A plugin is right when what it writes is of the types it names: each key of a manifest's `contributes` is a type with a
// JSON Schema of its own. The manifest's schema names only the general ones (schemas/plugin/,
// `https://coda.pub/schemas/plugin/v2/…`); every other key is one Coda's registry of contribution points declares, with a
// schema of its provider's (those of Coda's own still kept here, by file). Checking one is checking it against those
// schemas, nothing else: a field joins a type by joining its schema, never by a rule here, but for two
// rules across a manifest's keys: after the schema, `manifestProblem` checks that a protocol is not both implemented and optionally
// implemented, and that a reserved Accord kind is in the plugin's own namespace, its ID; checked against plugin.json alone, a
// manifest is checked for its shape only. Coda checks a plugin with this
// module when it reads one, and coda-plugins' contract check does where a plugin is written.
// What JSON Schema cannot say of one value alone it says with five keywords, each meaning one thing wherever it is written,
// as Kubernetes extends its OpenAPI with `x-kubernetes-*`:
// - `x-unique-by`: [name, { part } or { key, nested }] — in an array, each named property of its objects is unique among the
//   items having it, and so is `part`'s first group of each of its texts (a directory's last name), and `key` among the
//   items and those in their `nested` arrays, at every depth (a task's answers and those offered on holding one), and with
//   `text: true` a text item counts as the value of `key` itself (an item written as a name or as an object with it);
// - `x-max-contains`: { match, max } — of an object's values, at most `max` satisfy `match` (`maxContains` of an object);
// - `x-ref`: { pointer, part?, key?, split?, match? } — the value (or `part`'s first group of it), or each nonempty token
//   separated by `split`, names a key of the object, or an element (with `key`, that property of an element)
//   of the array, at `pointer` in the manifest: absolute (`/contributes/configuration/properties`), or relative to the value
//   (`2/properties`: two levels up, then down); what it names satisfies `match` when that is given;
// - `x-placeholders`: { names?, config? } — every `${…}` in the text is one of `names`, or `config:<setting>` naming one of
//   the plugin's settings that satisfies `config`;
// - `x-file`: { type, under?, suffix?, contains?, maxBytes?, magic?, schema?, absent? } — the value is a path in the plugin's
//   directory (with `under` before it and `suffix` after it) that never leaves it, of that type, holding `contains`, at most
//   `maxBytes` long, starting with `magic`, with `schema` a JSON Schema these keywords compile; with `absent`, a path there
//   is none at. Checked when the directory is known.
// It imports nothing but Node and Ajv.
import { createHash } from 'node:crypto';
import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { isAbsolute, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { RESOURCE_PROTOCOL } from './resource-protocol.mjs';

export const SCHEMA_DIR = fileURLToPath(new URL('./schemas/plugin/', import.meta.url));
const BASE = 'https://coda.pub/schemas/plugin/v2/';
// The schemas, by file name.
export const SCHEMAS = Object.fromEntries(readdirSync(SCHEMA_DIR).filter(file => file.endsWith('.json')).sort()
  .map(file => [file, JSON.parse(readFileSync(join(SCHEMA_DIR, file), 'utf8'))]));
// The protocol definition schema the manifest schemas reference; it is not a contributes type of its own.
const PROTOCOL_DEFINITION = JSON.parse(readFileSync(new URL('./schemas/protocol/v1/definition.json', import.meta.url), 'utf8'));
// The general types a manifest's schema checks itself; a key of none of them is for whoever declares it.
export const TYPES = Object.keys(SCHEMAS['plugin.json'].properties.contributes.properties);

// What a pointer names, from where a keyword is: the manifest's root, or levels up from the value itself; and where that is.
function locate(pointer, { rootData, instancePath }) {
  const relative = /^(\d+)(.*)$/.exec(pointer);
  const up = relative ? Number(relative[1]) : 0, rest = relative ? relative[2] : pointer;
  const here = instancePath.split('/').slice(1).map(unescape);
  if (up > here.length) return { at: undefined, path: '' };
  const steps = [...(relative ? here.slice(0, here.length - up) : []), ...rest.split('/').slice(1).map(unescape)];
  return { at: steps.reduce((at, step) => at !== null && typeof at === 'object' && Object.hasOwn(at, step) ? at[step] : undefined, rootData),
    path: steps.map(step => `/${escape(step)}`).join('') };
}
const unescape = step => step.replace(/~1/g, '/').replace(/~0/g, '~');
const escape = step => String(step).replace(/~/g, '~0').replace(/\//g, '~1');
const fail = (validate, keyword, message, parentSchema) => { validate.errors = [{ keyword, message, params: {}, parentSchema }]; return false; };

// What each keyword is written with, checked where a schema using it is compiled: one written wrong is refused there, as a schema
// given to `pointProblem` is (x-file `schema`), not where a value is checked against it.
const SCHEMA_VALUE = { type: ['object', 'boolean'] };
const META = {
  'x-max-contains': { type: 'object', properties: { match: SCHEMA_VALUE, max: { type: 'integer', minimum: 0 } }, required: ['match', 'max'], additionalProperties: false },
  'x-unique-by': { type: 'array', minItems: 1, items: { anyOf: [{ type: 'string' },
    { type: 'object', properties: { part: { type: 'string' } }, required: ['part'], additionalProperties: false },
    { type: 'object', properties: { key: { type: 'string' }, nested: { type: 'string' } }, required: ['key', 'nested'], additionalProperties: false },
    { type: 'object', properties: { key: { type: 'string' }, text: { const: true } }, required: ['key', 'text'], additionalProperties: false }] } },
  'x-ref': { type: 'object', properties: { pointer: { type: 'string', pattern: '^(?:\\d+(?:/.*)?|/.*)$' }, part: { type: 'string' }, key: { type: 'string' }, split: { type: 'string' }, match: SCHEMA_VALUE },
    required: ['pointer'], additionalProperties: false },
  'x-placeholders': { type: 'object', properties: { names: { type: 'array', items: { type: 'string' } }, config: SCHEMA_VALUE }, additionalProperties: false },
  'x-file': { type: 'object', properties: { type: { enum: ['file', 'directory'] }, under: { type: 'string' }, suffix: { type: 'string' }, contains: { type: 'string' },
    maxBytes: { type: 'integer', minimum: 0 }, magic: { type: 'string' }, schema: { type: 'boolean' }, absent: { type: 'boolean' } },
    required: ['type'], additionalProperties: false },
};

// A validator that answers now: one of a schema written `$async` answers later, with a promise that would pass for a yes.
function now(validate) {
  if (validate.$async) throw new Error('不能是异步的（$async）');
  return validate;
}

// A schema a keyword is written with (`match`, `config`), for a value elsewhere in what is checked: compiled on its own as a
// validator that answers now, and run as one part of the whole — with what the whole is checked with (`self`, Ajv's context:
// the plugin's directory), on the whole value, at the value's place in it — so that its pointers and files are as the
// schema around it has them.
function inner(ajv, schema) {
  const validate = now(ajv.compile(schema));
  return (self, value, path, { rootData }) => validate.call(self, value, { instancePath: path, rootData, dynamicAnchors: {} });
}

function keywords(ajv) {
  ajv.addKeyword({
    keyword: 'x-max-contains', type: 'object', schemaType: 'object', metaSchema: META['x-max-contains'],
    compile({ match, max }) {
      const matches = inner(ajv, match);
      return function (value, cxt) {
        return Object.entries(value).filter(([key, each]) => matches(this, each, `${cxt.instancePath}/${escape(key)}`, cxt)).length <= max;
      };
    },
  });
  ajv.addKeyword({
    keyword: 'x-unique-by', type: 'array', schemaType: 'array', metaSchema: META['x-unique-by'], errors: true,
    compile(keys, parentSchema) {
      const by = keys.map(key => typeof key !== 'object' ? { key } : key.part !== undefined ? { part: new RegExp(key.part, 'u') } : key);
      // The items, and with `nested` those in each one's array of that name, at every depth: by a stack of its own.
      const every = (items, nested) => {
        if (!nested) return items;
        const found = [], stack = [...items].reverse();
        while (stack.length) {
          const item = stack.pop();
          found.push(item);
          const inner = item && typeof item === 'object' ? item[nested] : undefined;
          if (Array.isArray(inner)) for (let i = inner.length - 1; i >= 0; i--) stack.push(inner[i]);
        }
        return found;
      };
      return function unique(items) {
        for (const { key, part, nested, text } of by) {
          const seen = new Set();
          for (const item of every(items, nested)) {
            const value = part ? (typeof item === 'string' ? part.exec(item)?.[1] : undefined)
              : text && typeof item === 'string' ? item
              : item && typeof item === 'object' && Object.hasOwn(item, key) ? item[key] : undefined;
            if (value === undefined) continue;
            const said = JSON.stringify(value);
            if (seen.has(said)) return fail(unique, 'x-unique-by', part || text ? `不能重复：${value}` : `${key} 不能重复：${value}`, parentSchema);
            seen.add(said);
          }
        }
        return true;
      };
    },
  });
  // A reference: whether `name` is a key (or element) of what `pointer` names, and that satisfies `match`.
  function resolves(self, ref, matches, name, cxt) {
    const { at, path } = locate(ref.pointer, cxt);
    const key = Array.isArray(at) ? ref.key === undefined ? at.indexOf(name)
      : at.findIndex(item => item !== null && typeof item === 'object' && Object.hasOwn(item, ref.key) && item[ref.key] === name)
      : at !== null && typeof at === 'object' && Object.hasOwn(at, name) ? name : -1;
    return key !== -1 && (!matches || matches(self, at[key], `${path}/${escape(key)}`, cxt));
  }
  ajv.addKeyword({
    keyword: 'x-ref', type: 'string', schemaType: 'object', metaSchema: META['x-ref'], errors: true,
    compile(ref, parentSchema) {
      const matches = ref.match !== undefined ? inner(ajv, ref.match) : null, part = ref.part !== undefined ? new RegExp(ref.part, 'u') : null;
      const split = ref.split === undefined ? null : new RegExp(ref.split, 'u');
      return function reference(value, cxt) {
        for (const token of split ? value.split(split).filter(Boolean) : [value]) {
          const name = part ? part.exec(token)?.[1] : token;
          if (name !== undefined && resolves(this, ref, matches, name, cxt)) continue;
          reference.errors = [{ keyword: 'x-ref', params: { value: token }, parentSchema, message: '引用不存在或类型不符' }];
          return false;
        }
        return true;
      };
    },
  });
  ajv.addKeyword({
    keyword: 'x-placeholders', type: 'string', schemaType: 'object', metaSchema: META['x-placeholders'],
    compile(allowed) {
      const config = allowed.config !== undefined ? { pointer: '/contributes/configuration/properties' } : null, matches = config && inner(ajv, allowed.config);
      return function (value, cxt) {
        return [...value.matchAll(/\$\{([^}]*)\}/g)].every(([, place]) => {
          if ((allowed.names ?? []).includes(place)) return true;
          const setting = /^config:(.+)$/.exec(place)?.[1];
          return !!(config && setting && resolves(this, config, matches, setting, cxt));
        });
      };
    },
  });
  ajv.addKeyword({
    keyword: 'x-file', type: 'string', schemaType: 'object', metaSchema: META['x-file'], errors: true,
    validate: function file(spec, value, parentSchema) {
      const dir = this?.dir;
      const path = normalize(spec.under ? join(spec.under, `${value}${spec.suffix ?? ''}`) : `${value}${spec.suffix ?? ''}`);
      if (isAbsolute(path) || path === '.' || path === '..' || path.startsWith(`..${sep}`)) return fail(file, 'x-file', `${value} 须为不离开插件目录的相对路径`, parentSchema);
      if (!dir) return true;
      let found;
      try { found = statSync(join(dir, path)); } catch { return spec.absent ? true : fail(file, 'x-file', `插件目录里没有 ${path}`, parentSchema); }
      if (spec.absent) return fail(file, 'x-file', `插件目录里已有 ${path}`, parentSchema);
      if (spec.type === 'directory' ? !found.isDirectory() : !found.isFile()) return fail(file, 'x-file', `${path} 须为插件目录里的${spec.type === 'directory' ? '目录' : '文件'}`, parentSchema);
      if (spec.contains) try { if (!statSync(join(dir, path, spec.contains)).isFile()) throw new Error(); }
      catch { return fail(file, 'x-file', `${path} 里没有 ${spec.contains}`, parentSchema); }
      if (spec.maxBytes !== undefined && found.size > spec.maxBytes) return fail(file, 'x-file', `${path} 超过 ${spec.maxBytes / 1024} KiB`, parentSchema);
      if (spec.magic) {
        const head = Buffer.alloc(spec.magic.length), fd = openSync(join(dir, path), 'r');
        try { readSync(fd, head, 0, head.length, 0); } finally { closeSync(fd); }
        if (head.toString('latin1') !== spec.magic) return fail(file, 'x-file', `${path} 不是 ${spec.magic.replace(/\W/g, '')}`, parentSchema);
      }
      if (spec.schema) try { declared(JSON.parse(readFileSync(join(dir, path), 'utf8'))); }
      catch (e) { return fail(file, 'x-file', `${path} 不是可用的 JSON Schema：${e.message}`, parentSchema); }
      return true;
    },
  });
}

// An Ajv as these schemas are checked with, the keywords above in it: also for the schemas of the protocol's other parts
// (workflow.mjs), which add their own keywords to it.
export function newAjv(options = {}) {
  const made = new Ajv2020({ allErrors: false, verbose: true, passContext: true, strict: true, strictTypes: false, strictRequired: false, allowUnionTypes: true, ...options });
  keywords(made);
  return made;
}
const ajv = newAjv();
ajv.addSchema(PROTOCOL_DEFINITION);
for (const schema of Object.values(SCHEMAS)) ajv.addSchema(schema);
// The validators of the schemas here, by file.
const compiled = new Map();
const validator = file => {
  if (!compiled.has(file)) compiled.set(file, ajv.getSchema(`${BASE}${file}`));
  return compiled.get(file);
};
// The schema `pointProblem` is given, compiled once by what it says, under an ID of its own beside these (whatever `$id`
// it wrote), so that it builds on them as they build on one another (`common.json#/$defs/line40`): its validator, and the
// schema as compiled, for what it says of a failing value. One that answers later (`$async`) is refused.
const points = new Map();
function declared(schema) {
  const text = JSON.stringify(schema);
  if (!points.has(text)) {
    // `true` and `false` say all they say as they are; what is no schema at all Ajv refuses.
    const object = schema !== null && typeof schema === 'object' && !Array.isArray(schema);
    const own = object ? { ...schema, $id: `${BASE}point-${createHash('sha256').update(text).digest('hex').slice(0, 16)}.json` } : schema;
    points.set(text, { validate: now((object && ajv.getSchema(own.$id)) || ajv.compile(own)), schema: own });
  }
  return points.get(text);
}

// Where in the manifest a value is, as a person writes it: `contributes.composerModes[0].in`.
const place = (path, base, leadingDot = false) => path.split('/').slice(1).map(unescape)
  .reduce((at, step) => /^\d+$/.test(step) ? `${at}[${step}]` : !/^[A-Za-z_$][\w$]*$/.test(step) ? `${at}「${step}」` : at || leadingDot ? `${at}.${step}` : step, base);
const TYPE_NAMES = { array: '数组', object: '对象', string: '文本', number: '数字', integer: '整数', boolean: '开或关' };
// What the schema says of a failing value: the description nearest above the keyword that failed (a branch's `then`, a
// property's), found by where the error says it is, from the schema it failed in (the one a `$ref` names, any of these).
const nodes = function* (node) {
  if (!node || typeof node !== 'object') return;
  yield node;
  for (const child of Object.values(node)) yield* nodes(child);
};
// A registered schema, optionally followed by a JSON Pointer: only own keys, never prototype properties.
export function schemaAt(ref, schemas) {
  if (typeof ref !== 'string') return undefined;
  const [file, fragment = '', extra] = ref.split('#');
  if (extra !== undefined || !Object.hasOwn(schemas, file)) return undefined;
  let pointer;
  try { pointer = decodeURIComponent(fragment); } catch { return undefined; }
  if (pointer && !pointer.startsWith('/')) return undefined;
  let node = schemas[file];
  for (const token of pointer.split('/').slice(1)) {
    if (/~(?:[^01]|$)/.test(token)) return undefined;
    const key = unescape(token);
    node = node && typeof node === 'object' && Object.hasOwn(node, key) ? node[key] : undefined;
  }
  return typeof node === 'boolean' || node && typeof node === 'object' && !Array.isArray(node) ? node : undefined;
}
// A missing property's description may live behind a reference or in its first described allOf branch.
// Walk schemas, not input values, with a stack and a visited set so depth, width and reference cycles are bounded.
function propertyDescription(schema, schemas, base) {
  const registered = Object.fromEntries(schemas.filter(schema => schema.$id).map(schema => [schema.$id, schema]));
  const stack = [{ schema, base }], seen = new Set();
  while (stack.length) {
    const { schema: node, base: from } = stack.pop();
    if (!node || typeof node !== 'object' || seen.has(node)) continue;
    seen.add(node);
    const at = node.$id ? new URL(node.$id, from).href : from;
    if (node.$ref) {
      const ref = new URL(node.$ref, at).href;
      stack.push({ schema: schemaAt(ref, registered), base: ref });
      continue;
    }
    if (node.description) return node.description;
    if (node.allOf) for (let i = node.allOf.length - 1; i >= 0; i--) stack.push({ schema: node.allOf[i], base: at });
  }
}
export function described(error, { roots = true, schemas = [], required = 'object', schemaBase } = {}) {
  if (!error.parentSchema) return undefined;
  if (required === 'property' && error.keyword === 'required') {
    const key = error.params.missingProperty, properties = error.parentSchema.properties;
    const own = properties && Object.hasOwn(properties, key)
      ? propertyDescription(properties[key], [...schemas, ...Object.values(SCHEMAS)], schemaBase) : undefined;
    if (own !== undefined) return own;
  }
  if (error.parentSchema.description) return roots || !error.parentSchema.$id ? error.parentSchema.description : undefined;
  const steps = error.schemaPath.replace(/^#\//, '').split('/').map(unescape).slice(0, -1);
  for (const root of [...schemas, ...Object.values(SCHEMAS)]) for (const from of nodes(root)) {
    const path = [from];
    for (const step of steps) path.push(path.at(-1)?.[step]);
    if (path.at(-1) !== error.parentSchema) continue;
    const said = path.slice(0, -1).reverse().find(node => typeof node?.description === 'string');
    return roots || !said?.$id ? said?.description : undefined;
  }
  return undefined;
}
// What is wrong, said once: the first error, by its place and what the schema says of the value there.
// What a whole type says of itself is too much for a key it lacks or one written twice: those say only what is wrong.
// `schemas`: those besides these the value was checked against (one given to `pointProblem`).
// `style: 'description'` uses schema wording for every keyword. `required: 'property'` names and describes the
// missing property; `schemaBase` resolves its references. `leadingDot` retains relative paths with an empty base.
export function explain(errors, base = '', schemas = [], { style = 'keyword', required = 'object', schemaBase, leadingDot = false } = {}) {
  const [error] = errors;
  const path = error.instancePath + (required === 'property' && error.keyword === 'required' ? `/${escape(error.params.missingProperty)}` : '');
  const at = place(path, base, leadingDot) || (style === 'description' ? '' : 'package.json'), name = error.propertyName ? `「${error.propertyName}」` : '';
  const options = { schemas, required, schemaBase };
  if (style === 'description') return `${at}：${described(error, options) ?? error.message}`;
  if (error.keyword === 'x-unique-by') return `${at}${name}：${error.message}`;
  if (error.keyword === 'required') { const said = described(error, { ...options, roots: false }); return `${at} 缺 ${error.params.missingProperty}${said ? `：${said}` : ''}`; }
  if (error.keyword === 'additionalProperties' || error.keyword === 'unevaluatedProperties')
    return `${at} 里有不认识的键：${error.params.additionalProperty ?? error.params.unevaluatedProperty}`;
  const said = described(error, options);
  if (error.keyword === 'type') return `${at}${name} 须为${TYPE_NAMES[error.params.type] ?? error.params.type}${said ? `：${said}` : ''}`;
  if (error.keyword === 'x-file') { const own = described(error, { ...options, roots: false }); return `${at}${name}：${error.message}${own ? `（${own}）` : ''}`; }
  return `${at}${name}：${said ?? error.message}`;
}

// A manifest checked against its schema, the files it names in `dir` when given. Returns null, or what is wrong.
export function manifestProblem(manifest, dir = null) {
  const validate = validator('plugin.json');
  return validate.call({ dir }, manifest) ? crossKeyProblem(manifest) : explain(validate.errors, '', [PROTOCOL_DEFINITION]);
}
// What the manifest's schema cannot say of one key alone, as its keys stand to each other; the shapes are right by now.
// An optional implementation is none that is implemented already (a text, or the `kind` of an object); a reserved Accord kind
// is in the plugin's own namespace, the plugin's `id` (its `name` when it has none).
function crossKeyProblem({ id, name, contributes }) {
  const { protocolImplementations = [], optionalProtocolImplementations = [], reservedAccordKinds = [] } = contributes ?? {};
  const implemented = new Set(protocolImplementations.map(item => typeof item === 'string' ? item : item.kind));
  const twice = optionalProtocolImplementations.findIndex(kind => implemented.has(kind));
  if (twice !== -1) return `contributes.optionalProtocolImplementations[${twice}]：已写在 protocolImplementations 里，不能再写：${optionalProtocolImplementations[twice]}`;
  const owner = id ?? name;
  const other = reservedAccordKinds.findIndex(kind => kind.split('/')[0] !== owner);
  if (other === -1) return null;
  return `contributes.reservedAccordKinds[${other}]：${owner === undefined ? '须先写插件的 id 或 name' : `命名空间须是本插件的 ID「${owner}」`}：${reservedAccordKinds[other]}`;
}
// A value checked against one of the schemas (`ref`: a file, with a fragment, as `composer-modes.json#/$defs/parameters`),
// as a plugin gives it while it runs: null, or what is wrong, at `where`.
export function valueProblem(ref, value, where) {
  const validate = ajv.getSchema(`${BASE}${ref}`) ?? null;
  if (!validate) throw new Error(`没有这个 schema：${ref}`);
  return validate.call({ dir: null }, value) ? null : explain(validate.errors, where);
}
// A stand-alone `value` (under `where`, as `contributes.panels`), checked against the `schema` given (an object already
// read): null, or what is wrong. `dir`: the plugin's directory, for the files the value names. The schema sees the value alone: its pointers name places in it.
export function pointProblem(schema, value, where, dir = null) {
  const point = declared(schema);
  return point.validate.call({ dir }, value) ? null : explain(point.validate.errors, where, [point.schema]);
}
// A key of a manifest's `contributes` checked against the schema whoever declares the key gives for it (a file of these, as
// `SCHEMAS['agents.json']`, or a provider's own), in the whole manifest: its pointers name places from the manifest's root
// (`/contributes/configuration/properties`), as they do in the manifest's own schema. `dir`: the plugin's directory, for the
// files it names. Null, or what is wrong, said as `manifestProblem` says it.
export function contributionProblem(schema, manifest, key, dir = null) {
  const point = declared(schema);
  return point.validate.call({ dir }, manifest.contributes[key], { instancePath: `/contributes/${escape(key)}`, parentData: manifest.contributes,
    parentDataProperty: key, rootData: manifest, dynamicAnchors: {} }) ? (key === 'agents' && (schema === SCHEMAS['agents.json'] || schema?.$id === SCHEMAS['agents.json'].$id) && Array.isArray(manifest.contributes?.agents) ? agentsProblem(manifest) : null) : explain(point.validate.errors, '', [point.schema]);
}
// What the agents schema cannot say of its values as they stand to each other, the shapes being right by now: from API Level 21
// (`engines.coda`) an agent writes `modes` with `manual`, `auto` and `full` all there, each an ID or null; and a mode ID sits in
// one tier only (`manual`, `auto`, `full`, or the list `safe`) — for a manifest of API Level 21 or one that writes a newer
// `modes` key (`manual`, `safe`, `default`, or a null `auto` or `full`); an older one may still give `auto` and `full` one ID.
function agentsProblem({ engines, contributes }) {
  const strict = engines?.coda >= 21;
  for (const [i, { modes }] of contributes.agents.entries()) {
    const at = `contributes.agents[${i}]`;
    if (modes === undefined) { if (strict) return `${at} 缺 modes：engines.coda 为 21 起，Agent 须写 modes，并写齐 manual、auto、full`; continue; }
    const missing = ['manual', 'auto', 'full'].find(tier => !Object.hasOwn(modes, tier));
    if (strict && missing) return `${at}.modes 缺 ${missing}：engines.coda 为 21 起须写齐 manual、auto、full，没有这一档就写 null`;
    const newer = ['manual', 'safe', 'default'].some(key => Object.hasOwn(modes, key)) || modes.auto === null || modes.full === null;
    if (!strict && !newer) continue;
    const tiers = new Map();
    for (const [tier, id] of [['manual', modes.manual], ['auto', modes.auto], ['full', modes.full], ...(modes.safe ?? []).map(id => ['safe', id])]) {
      if (id === null || id === undefined) continue;
      if (tiers.has(id)) return `${at}.modes：模式 ID「${id}」不能同时放在 ${tiers.get(id)} 和 ${tier}，一个模式只属于一档`;
      tiers.set(id, tier);
    }
  }
  return null;
}

// The serialized size of a value in UTF-8 bytes, `{ ok: true, bytes }`, or why it has none, `{ ok: false, error }`: what
// `JSON.stringify` refuses (a circular structure, a BigInt) or a `toJSON` throws, which may be any value.
function sized(value) {
  try { const text = JSON.stringify(value); return { ok: true, bytes: text === undefined ? 0 : Buffer.byteLength(text) }; }
  catch (thrown) { return { ok: false, error: thrown instanceof Error ? thrown.message || thrown.name || 'Error' : typeof thrown === 'string' && thrown ? thrown : `抛出了 ${typeof thrown === 'object' && thrown !== null ? Object.prototype.toString.call(thrown) : String(thrown)}` }; }
}
// A value as an error message names it, which never throws.
function shown(value) {
  try { return JSON.stringify(value) ?? String(value); } catch { return Object.prototype.toString.call(value); }
}
// What Coda holds the records a plugin's command prints to, beyond the schema: a record at most 64 KiB serialized, a button's
// `args` at most 4096 bytes.
const RECORD_BYTES = 64 * 1024, ARGS_BYTES = 4096;
// What is wrong with the records a plugin writes of `coda/resource@1` (`output`, an array of `{ key, spec, status?, labels? }`, as
// parsed), judged as Coda takes them before it replaces the plugin's whole set of the kind: null, or the first thing found,
// naming the record by its place in the array. Nothing is read or run; the same value always has the same answer.
export function resourceRecordsProblem(output) {
  if (!Array.isArray(output)) return '记录须为数组';
  for (const [i, record] of output.entries()) {
    const size = sized(record);
    if (!size.ok) return `第 ${i + 1} 条记录无法序列化为 JSON：${size.error}`;
    if (size.bytes > RECORD_BYTES) return `第 ${i + 1} 条记录超过 ${RECORD_BYTES / 1024} KiB`;
  }
  const keys = new Set();
  for (const [i, record] of output.entries()) {
    if (record === null || typeof record !== 'object' || Array.isArray(record)) return `第 ${i + 1} 条记录须为 { key, spec, status?, labels? }`;
    if (Object.hasOwn(record, 'id')) return `第 ${i + 1} 条记录不能写 id：插件只给 key，id 由宿主派生`;
    const { key } = record;
    if (typeof key !== 'string' || key.length === 0 || key.length > 256 || key.includes('\0'))
      return `第 ${i + 1} 条记录的 key 须为 1–256 个字符、不含 NUL 的文本，不是 ${shown(key)}`;
    if (keys.has(key)) return `第 ${i + 1} 条记录的 key 重复：${key}`;
    keys.add(key);
  }
  for (const [i, { key, ...value }] of output.entries()) {
    const at = `第 ${i + 1} 条记录（${key}）`;
    const extra = Object.keys(value).find(name => !['spec', 'status', 'labels'].includes(name));
    if (extra !== undefined) return `${at} 里有不认识的键：${extra}（记录只写 key、spec、status、labels）`;
    if (Object.hasOwn(value, 'labels')) {
      const { labels } = value;
      if (labels !== null && (typeof labels !== 'object' || Array.isArray(labels) || !Object.values(labels).every(each => typeof each === 'string')))
        return `${at}：labels 须为 null 或值为文本的对象`;
    }
    const problem = pointProblem(RESOURCE_PROTOCOL.spec, value.spec, `${at} spec`)
      ?? (Object.hasOwn(value, 'status') ? pointProblem(RESOURCE_PROTOCOL.status, value.status, `${at} status`) : null);
    if (problem) return problem;
    if (value.spec.type !== key) return `${at}：spec.type（${value.spec.type}）须与 key 相同`;
    const methods = (value.spec.signIn?.methods ?? []).map(method => method.id), again = methods.find((id, n) => methods.indexOf(id) !== n);
    if (again !== undefined) return `${at}：signIn.methods 的 id 重复：${again}`;
    for (const [r, resource] of value.spec.resources.entries()) for (const [b, { args }] of resource.buttons.entries()) {
      if (args === undefined) continue;
      const size = sized(args), where = `${at}：spec.resources[${r}].buttons[${b}].args`;
      if (!size.ok) return `${where} 无法序列化为 JSON：${size.error}`;
      if (size.bytes > ARGS_BYTES) return `${where} 序列化后 ${size.bytes} 字节，超过 ${ARGS_BYTES} 字节`;
    }
  }
  return null;
}

export {
  submissionRequestProblem, submissionRecordProblem, composerListingProblem, workEnvironmentCallProblem,
  threadRowProblem, threadDetailProblem, pushPayloadProblem, localSealedExecutionProblem, workEnvironmentRequirementsProblem,
  workEnvironmentBlueprintProblem, workEnvironmentBlueprintSettingsProblem, workEnvironmentRecordProblem, sameWorkEnvironment,
  presetProjectionProblem,
  threadChangesProblem, threadPageProblem, threadHistoryProblem, threadDraftSaveProblem, threadWriteProblem,
  presetUserPayload, presetExecutionFieldsProblem,
} from './client/work-environment.mjs';
export { environmentCallProblem } from './client/work-environment-v4.mjs';
