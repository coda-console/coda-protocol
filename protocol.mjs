// Protocol definitions, names and the single invocation envelope. A protocol is a name (`namespace/name@major`), a
// record format (spec/status JSON Schemas) and operations (input plus an immediate result schema or a run reference).
// Nothing here reads a live Coda store or decides who may call what.
import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import { CAPABILITY_AUDIENCES, capabilityFormProblem } from './capabilities.mjs';
import { RESOURCE_PROTOCOL } from './resource-protocol.mjs';
import { explain, newAjv } from './validate.mjs';

const base = new URL('./schemas/protocol/v1/', import.meta.url);
const read = file => JSON.parse(readFileSync(new URL(file, base), 'utf8'));

export const PROTOCOL_DEFINITION = read('definition.json');
export const INVOCATION_REQUEST = read('request.json');
export const INVOCATION_RESPONSE = read('response.json');
export const RUN_PROTOCOL = read('run.json');
export const AGENT_PROTOCOL = read('agent.json');
export const AGENT_GATEWAY_PROTOCOL = read('agent-gateway.json');
export const SESSION_PROTOCOL = read('session.json');
export const ENVIRONMENT_PROTOCOL = read('environment.json');
export const CARD_PROTOCOL = read('card.json');
// Not core protocols: the host lists each among its own once it implements it.
export const RESOURCE_GRANT_PROTOCOL = read('resource-grant.json');
export const SHARE_RECEIVER_PROTOCOL = read('share-receiver.json');
// Held, computed and written by the host itself, which registers it as its own local kind.
export const WORK_ENVIRONMENT_PROTOCOL = read('work-environment.json');
// The environments the clients' new screens are made on. A machine lists it once every entry it has is open.
export const WORK_ENVIRONMENT_V4_PROTOCOL = read('work-environment-v4.json');
// Workflows and their runs, of an environment; version 1, of a project, is the host's own and not here.
export const WORKFLOW_V2_PROTOCOL = read('workflow-v2.json');
export const WORKFLOW_RUN_V2_PROTOCOL = read('workflow-run-v2.json');
// The portable blueprint file (.coda/work-environment.json) a coda/work-environment@3 record is made from.
export const WORK_ENVIRONMENT_BLUEPRINT = read('work-environment-blueprint.json');
export const LOCAL_SEALED_BINDING = read('local-sealed-binding.json');
export const AGENT_SANDBOX_PROTOCOL = read('agent-sandbox.json');
export const AGENT_RUNTIME_PROTOCOL = read('agent-runtime.json');
// Also used independently by the gateway and the v2 friends catalog.
const { capabilities, readiness } = AGENT_RUNTIME_PROTOCOL.spec.properties;
export const RUNTIME_CATALOG_FIELDS = Object.freeze({ capabilities, readiness });
export { RESOURCE_PROTOCOL };
export * from './capabilities.mjs';
export const CORE_PROTOCOLS = Object.freeze(Object.fromEntries(
  [RUN_PROTOCOL, AGENT_PROTOCOL, AGENT_GATEWAY_PROTOCOL, SESSION_PROTOCOL, ENVIRONMENT_PROTOCOL, CARD_PROTOCOL, RESOURCE_PROTOCOL].map(protocol => [protocol.name, protocol])));

const AJV_OPTIONS = { ownProperties: true, addUsedSchema: false, strict: false };
const ajv = newAjv(AJV_OPTIONS);
const definitionCheck = ajv.compile(PROTOCOL_DEFINITION);
const requestCheck = ajv.compile(INVOCATION_REQUEST);
const responseCheck = ajv.compile(INVOCATION_RESPONSE);
const runStatusCheck = ajv.compile(RUN_PROTOCOL.status);
// Conditions are compiled as the host compiles a protocol's schemas (backend/src/components/protocols/types.mjs): this very
// configuration, no keyword added, so that conditions a declaration check takes are conditions the holder takes.
const CONDITIONS_AJV_OPTIONS = { allErrors: true, addUsedSchema: false, strict: true, strictTypes: false, strictRequired: false, allowUnionTypes: true };

const NAMESPACE = /^[a-z][a-z0-9-]{0,39}$/, NAME = /^[a-z0-9][a-z0-9-]{0,39}$/, MAJOR = /^[1-9][0-9]*$/;
const SHORT_NAME_MAX = 63;
const NAME_PROBLEM = '须为「命名空间/名字@大版本」：命名空间以小写字母开头，名字以小写字母或数字开头，两者只用小写字母、数字和「-」（各至多 40 个字符），大版本是正整数，短名至多 63 个字符';

function shortName({ namespace, name, major }) {
  return `${namespace.replaceAll('-', '-0')}-1${name.replaceAll('-', '-0')}-2${major}`;
}

export function parseProtocolName(value) {
  if (typeof value !== 'string') return null;
  const slash = value.indexOf('/'), at = value.lastIndexOf('@');
  if (slash <= 0 || at <= slash + 1 || at === value.length - 1) return null;
  const namespace = value.slice(0, slash), name = value.slice(slash + 1, at);
  if (!NAMESPACE.test(namespace) || !NAME.test(name) || !MAJOR.test(value.slice(at + 1))) return null;
  const major = Number(value.slice(at + 1));
  if (!Number.isSafeInteger(major)) return null;
  const parsed = { namespace, name, major };
  return shortName(parsed).length <= SHORT_NAME_MAX ? parsed : null;
}

export function formatProtocolName(parts) {
  if (parts === null || typeof parts !== 'object') return null;
  const { namespace, name, major } = parts;
  if (typeof namespace !== 'string' || !NAMESPACE.test(namespace)) return null;
  if (typeof name !== 'string' || !NAME.test(name)) return null;
  if (!Number.isSafeInteger(major) || major < 1) return null;
  const parsed = { namespace, name, major };
  return shortName(parsed).length <= SHORT_NAME_MAX ? `${namespace}/${name}@${major}` : null;
}

export function protocolNameProblem(value, where = '协议名') {
  return parseProtocolName(value) ? null : `${where}：${NAME_PROBLEM}`;
}

// DNS-safe and reversible: every `-` in the canonical name is written `-0`, `/` is `-1`, `@` is `-2`, and every other
// character stays as it is. Because a literal `-` always starts an escape, the result is injective.
export function protocolShortName(value) {
  const parsed = parseProtocolName(value);
  return parsed ? shortName(parsed) : null;
}

// `compiler`: of the definition being checked alone. An Ajv holds each schema it compiled and the validator made of it, even
// after `removeSchema`, and a definition is read again and again as new objects (the backend's store does): with one Ajv for
// all, none would ever be let go of.
function schemaProblem(compiler, schema, where) {
  try {
    compiler.compile(schema);
    return null;
  } catch (error) {
    return `${where}：不是可用的 JSON Schema：${error.message}`;
  }
}

// Permission groups, when written: every group names real operations, streams and events and covers something, every
// operation, stream and event sits in at most one group. One that is in no group is not open to plugins. A group with events
// holds only events: subscribing to the group is subscribing to all of them. A group that writes sessions holds an operation or a stream.
function permissionsProblem({ operations = {}, streams = {}, events = {}, permissions }, where) {
  if (permissions === undefined) return null;
  const owner = { operations: new Map(), streams: new Map(), events: new Map() };
  const things = { operations: ['操作', operations], streams: ['流', streams], events: ['事件', events] };
  for (const [group, entry] of Object.entries(permissions)) {
    for (const key of ['operations', 'streams', 'events']) {
      const [label, defined] = things[key];
      for (const name of entry[key] ?? []) {
        if (!Object.hasOwn(defined, name)) return `${where}.permissions.${group}.${key}：没有${label}「${name}」`;
        if (owner[key].has(name)) return `${where}.permissions.${group}.${key}：${label}「${name}」已经属于权限组「${owner[key].get(name)}」，一个${label}只能属于一组`;
        owner[key].set(name, group);
      }
    }
    if (entry.events !== undefined && ['operations', 'streams', 'read', 'sessions'].some(key => Object.hasOwn(entry, key)))
      return `${where}.permissions.${group}：有 events 的组只放事件，不能再写 operations、streams、read、sessions`;
    if (Object.hasOwn(entry, 'sessions') && !entry.operations?.length && !entry.streams?.length)
      return `${where}.permissions.${group}.sessions：写了 sessions 的组至少要有一个操作或一条流，只有 read 不够`;
    if (!entry.operations?.length && !entry.streams?.length && !entry.events?.length && entry.read !== true)
      return `${where}.permissions.${group}：至少管一样东西：写 operations、streams 或 events，或 read 为 true`;
  }
  return null;
}

// Where JSON Schema 2020-12 has subschemas: one, a list or a map of them; and `dependencies`, whose schemas Ajv applies too.
// Other keywords hold data (`const`, `enum`, `default`, `examples`) or annotations, never a schema.
const ONE_SCHEMA = ['not', 'if', 'then', 'else', 'items', 'additionalProperties', 'contains', 'propertyNames', 'unevaluatedItems',
  'unevaluatedProperties', 'contentSchema'];
const SCHEMA_LISTS = ['allOf', 'anyOf', 'oneOf', 'prefixItems'];
const SCHEMA_MAPS = ['properties', 'patternProperties', 'dependentSchemas', 'dependencies', '$defs', 'definitions'];
const escapeToken = key => key.replaceAll('~', '~0').replaceAll('/', '~1');
// References by dynamic scope, and anchors: conditions, one schema, refer to their subschemas by `$ref` alone.
const UNREFERENCED = ['$dynamicRef', '$dynamicAnchor', '$anchor', '$recursiveRef', '$recursiveAnchor'];
// The keywords of JSON Schema 2020-12 (its vocabularies', and `definitions`, `dependencies` its meta-schema still takes) but
// those refused above; none of Ajv's own (`nullable`, `discriminator`, `$async`, `id`).
const STANDARD_KEYWORDS = new Set(['$schema', '$id', '$ref', '$vocabulary', '$comment', '$defs', 'definitions', 'prefixItems', 'items',
  'contains', 'additionalProperties', 'properties', 'patternProperties', 'dependentSchemas', 'dependencies', 'propertyNames', 'if', 'then',
  'else', 'allOf', 'anyOf', 'oneOf', 'not', 'unevaluatedItems', 'unevaluatedProperties', 'type', 'const', 'enum', 'multipleOf', 'maximum',
  'exclusiveMaximum', 'minimum', 'exclusiveMinimum', 'maxLength', 'minLength', 'pattern', 'maxItems', 'minItems', 'uniqueItems',
  'maxContains', 'minContains', 'maxProperties', 'minProperties', 'required', 'dependentRequired', 'title', 'description', 'default',
  'deprecated', 'readOnly', 'writeOnly', 'examples', 'format', 'contentEncoding', 'contentMediaType', 'contentSchema']);

// Every subschema of a schema by its JSON Pointer (`#`, `#/$defs/item`, …), with where it is to say so and what it is: in a
// `$defs` no reference reaches too, which Ajv does not compile.
function subschemas(schema, pointer, at, found) {
  if (typeof schema !== 'boolean' && (schema === null || typeof schema !== 'object' || Array.isArray(schema))) return found;
  found.set(pointer, [at, schema]);
  if (typeof schema === 'boolean') return found;
  for (const [key, value] of Object.entries(schema)) {
    if (ONE_SCHEMA.includes(key)) subschemas(value, `${pointer}/${key}`, `${at}.${key}`, found);
    else if (SCHEMA_LISTS.includes(key) && Array.isArray(value))
      value.forEach((each, index) => subschemas(each, `${pointer}/${key}/${index}`, `${at}.${key}[${index}]`, found));
    else if (SCHEMA_MAPS.includes(key) && value !== null && typeof value === 'object')
      for (const [name, each] of Object.entries(value)) subschemas(each, `${pointer}/${key}/${escapeToken(name)}`, `${at}.${key}.${name}`, found);
  }
  return found;
}

// `#/…` as the JSON Pointer of a subschema, its `%`-escapes decoded; a broken escape names none.
function pointerOf(ref) {
  try { return `#${decodeURIComponent(ref.slice(1))}`; } catch { return null; }
}

// A capability's conditions are one schema of standard JSON Schema 2020-12 that refers only to itself: in every subschema,
// also in a `$defs` no reference reaches (which Ajv does not compile), no `$id` below its root, no dynamic reference nor anchor,
// no keyword but the standard's (no `x-…`, nor Ajv's own), and each `$ref` a JSON Pointer (`#`, `#/…`) to one of its
// subschemas; never another document, not even one Ajv knows already (its meta-schemas).
function conditionsRefsProblem(conditions, where) {
  const found = subschemas(conditions, '#', where, new Map());
  for (const [pointer, [at, node]] of found) {
    if (typeof node === 'boolean') continue;
    if (pointer !== '#' && Object.hasOwn(node, '$id')) return `${at}.$id：conditions 是自包含的一份 schema，根以下的子 schema 不能写 $id`;
    const dynamic = UNREFERENCED.find(key => Object.hasOwn(node, key));
    if (dynamic) return `${at}.${dynamic}：conditions 是自包含的一份 schema，不用动态引用与锚点，引用请用 $ref 写 # 或指向自身子 schema 的 #/…（如 #/$defs/…）`;
    const unknown = Object.keys(node).find(key => !STANDARD_KEYWORDS.has(key));
    if (unknown !== undefined) return `${at}.${unknown}：conditions 只收标准 JSON Schema 2020-12 的关键字，不收「${unknown}」；注解请用 description、examples、$comment`;
    const ref = node.$ref;
    if (typeof ref !== 'string') continue;
    if (ref !== '#' && !ref.startsWith('#/')) return `${at}.$ref：只能引用 conditions 自身（# 或 #/…），不能引用「${ref}」`;
    if (!found.has(pointerOf(ref))) return `${at}.$ref：conditions 里没有「${ref}」指向的子 schema`;
  }
  return null;
}

// The one way conditions are compiled, by the declaration check and by the holder alike: checked as above (no `$async` among
// their keywords, so they answer now), then compiled by the host's Ajv. Throws a TypeError saying where and what is wrong.
// Each call compiles with an Ajv of its own: one Ajv keeps what it compiled by the schema object, so conditions changed in place
// would get the check compiled before, and every conditions ever compiled would stay in it.
export function compileFriendConditions(conditions, where = 'conditions') {
  const problem = conditionsRefsProblem(conditions, where);
  if (problem) throw new TypeError(problem);
  try {
    return new Ajv2020(CONDITIONS_AJV_OPTIONS).compile(conditions);
  } catch (error) {
    throw new TypeError(`${where}：不是可用的 JSON Schema：${error.message}`);
  }
}

// Both entry points share the grant book, so a capability name must identify one declaration.
function capabilitiesProblem({ operations = {}, streams = {}, friendCapabilities = {}, resourceCapabilities = {} }, where) {
  for (const [capability, { operations: [name] }] of Object.entries(resourceCapabilities)) {
    const at = `${where}.resourceCapabilities.${capability}`;
    if (Object.hasOwn(friendCapabilities, capability)) return `${at}：能力名与 friendCapabilities 重名`;
    if (!Object.hasOwn(operations, name)) return `${at}.operations[0]：没有操作「${name}」`;
  }
  const things = { operations: ['操作', operations], streams: ['流', streams] };
  const given = Object.keys(friendCapabilities).filter(capability => friendCapabilities[capability].give !== undefined);
  if (given.length > 1) return `${where}.friendCapabilities.${given[1]}.give：一个种类至多一项能力写 give，「${given[0]}」已经写了`;
  for (const [capability, entry] of Object.entries(friendCapabilities)) {
    for (const key of ['operations', 'streams']) {
      const [label, defined] = things[key];
      for (const [index, name] of (entry[key] ?? []).entries())
        if (!Object.hasOwn(defined, name)) return `${where}.friendCapabilities.${capability}.${key}[${index}]：没有${label}「${name}」`;
    }
    if (entry.conditions === undefined) continue;
    try {
      compileFriendConditions(entry.conditions, `${where}.friendCapabilities.${capability}.conditions`);
    } catch (error) {
      return error.message;
    }
  }
  return null;
}

// Events: a protocol outside `coda/` may not use Coda's own event domains, and a payload leaves the top-level `coda` to the host.
const CODA_EVENT_DOMAINS = ['workflow', 'session', 'user'];
function eventsProblem({ events = {} }, namespace, where) {
  for (const [name, { payload }] of Object.entries(events)) {
    if (namespace !== 'coda' && CODA_EVENT_DOMAINS.includes(name.slice(0, name.indexOf('.'))))
      return `${where}.events.${name}：事件名的域不能是 ${CODA_EVENT_DOMAINS.join('、')}，那是 Coda 自己的`;
    if (payload !== null && typeof payload === 'object' && Object.hasOwn(payload.properties ?? {}, 'coda'))
      return `${where}.events.${name}.payload：顶层不能定义 coda，那是留给宿主的`;
  }
  return null;
}

// A definition with no `spec` has no records (a protocol of events only): it is no record kind. Operations, streams and
// reads are addressed by record, so such a protocol has none.
export function protocolHasRecords(definition) {
  return definition.spec !== undefined;
}

function recordsProblem(definition, where) {
  if (protocolHasRecords(definition)) return null;
  const { operations = {}, streams = {}, permissions = {} } = definition;
  const without = '没有记录的协议（没写 spec、status）不能有';
  if (Object.keys(operations).length) return `${where}.operations：${without}操作，要定义操作须同时写 spec 和 status`;
  if (Object.keys(streams).length) return `${where}.streams：${without}流，要定义流须同时写 spec 和 status`;
  if (definition.resourceCapabilities !== undefined) return `${where}.resourceCapabilities：${without}原生调用的资源能力，要它须同时写 spec 和 status`;
  if (definition.friendCapabilities !== undefined) return `${where}.friendCapabilities：${without}好友共享能力，要它须同时写 spec 和 status`;
  const reading = Object.entries(permissions).find(([, group]) => group.read === true);
  return reading ? `${where}.permissions.${reading[0]}.read：${without}读记录的权限，要它须同时写 spec 和 status` : null;
}

// `resource.columns`: each is a scalar top-level field of `spec` (a string, number, integer or boolean; `null` beside one is fine).
const SCALAR_TYPES = ['string', 'number', 'integer', 'boolean'];
function isScalarSchema(schema) {
  if (schema === null || typeof schema !== 'object') return false;
  const types = (Array.isArray(schema.type) ? schema.type : [schema.type]).filter(type => type !== 'null');
  return types.length === 1 && SCALAR_TYPES.includes(types[0]);
}

function resourceProblem({ spec, resource }, where) {
  if (resource === undefined) return null;
  if (spec === undefined) return `${where}.resource：没有记录的协议（没写 spec）不能写 resource`;
  const properties = spec?.properties ?? {};
  for (const [index, column] of resource.columns.entries()) {
    if (!Object.hasOwn(properties, column)) return `${where}.resource.columns[${index}]：spec 里没有字段「${column}」`;
    if (!isScalarSchema(properties[column])) return `${where}.resource.columns[${index}]：字段「${column}」不是标量，须是 string、number、integer 或 boolean`;
  }
  return null;
}

// Written as `capabilities` with `audiences`: what only this way can say wrong is checked here; the rest as the older keys are, of the very
// entries written (their conditions not copied), sorted by audience, each problem told where it was written. Each audience has
// no more than an older key may hold, so that every definition taken can be said in them.
const AUDIENCE_MAX = 50;
function unifiedProblem(definition, where) {
  const entries = Object.entries(definition.capabilities);
  for (const audience of CAPABILITY_AUDIENCES) {
    const count = entries.filter(([, { audiences }]) => Object.hasOwn(audiences, audience)).length;
    if (count > AUDIENCE_MAX) return `${where}.capabilities：给 ${audience} 的能力至多 ${AUDIENCE_MAX} 项，现在有 ${count} 项`;
  }
  for (const [name, entry] of entries) {
    const at = `${where}.capabilities.${name}`, { plugin, owner, friend } = entry.audiences;
    if (plugin && Object.hasOwn(plugin, 'sessions') && entry.events)
      return `${at}.audiences.plugin.sessions：有 events 的能力只放事件，不能写 sessions，写 false 也不行`;
    if (plugin && Object.hasOwn(plugin, 'sessions') && !entry.operations && !entry.streams)
      return `${at}.audiences.plugin.sessions：写了 sessions 的能力至少要有一个操作或一条流，只有 read 不够`;
    if (owner && friend) return `${at}.audiences：owner 与 friend 共用授权簿，不能同写在一项能力里，请分成两项`;
    if ((owner || friend) && !protocolHasRecords(definition)) return `${at}.audiences：没有记录的协议（没写 spec、status）只能把事件开放给 plugin`;
    if (owner && (entry.operations?.length !== 1 || entry.streams || entry.events || entry.read))
      return `${at}：owner 能力须恰好写一个操作，不能有 streams、events、read`;
    if (friend && (entry.events || entry.read)) return `${at}：friend 能力不能有 events、read`;
  }
  const { spec, operations, streams, events } = definition;
  const [permissions, resourceCapabilities, friendCapabilities] = CAPABILITY_AUDIENCES.map(audience => Object.fromEntries(entries
    .filter(([, { audiences }]) => Object.hasOwn(audiences, audience)).map(([name, { audiences, ...does }]) => [name, { ...does, ...audiences[audience] }])));
  const problem = recordsProblem({ spec, operations, streams, permissions }, where) ?? permissionsProblem({ operations, streams, events, permissions }, where)
    ?? capabilitiesProblem({ operations, streams, resourceCapabilities, friendCapabilities }, where);
  return problem && where + problem.slice(where.length)
    .replace(/^\.friendCapabilities\.([a-z0-9-]+)\.(conditions|give)/, '.capabilities.$1.audiences.friend.$2')
    .replace(/^\.(?:permissions|resourceCapabilities|friendCapabilities)\./, '.capabilities.');
}

// Written as `capabilities` with `carriers`. What a plugin asks for by name (`uses`) tells one group of each operation, stream and
// event, so these sit in at most one capability of the `plugin` carrier; one that may be granted is beside it and may name them
// again, as `friendCapabilities` may beside `permissions`. What is granted is operations and streams of a record alone.
function carriedProblem(definition, where) {
  const { operations = {}, streams = {}, events = {}, capabilities } = definition;
  const things = { operations: ['操作', operations, new Map()], streams: ['流', streams, new Map()], events: ['事件', events, new Map()] };
  let given = null;
  for (const [name, { carriers, trial, grantable, ...does }] of Object.entries(capabilities)) {
    const at = `${where}.capabilities.${name}`, grouped = carriers.includes('plugin') && !grantable;
    for (const [key, [label, defined, owner]] of Object.entries(things)) for (const [index, each] of (does[key] ?? []).entries()) {
      if (!Object.hasOwn(defined, each)) return `${at}.${key}[${index}]：没有${label}「${each}」`;
      if (!grouped) continue;
      if (owner.has(each)) return `${at}.${key}[${index}]：${label}「${each}」已经属于能力「${owner.get(each)}」，给 plugin 载体又不可授出的能力里，一个${label}只能属于一项`;
      owner.set(each, name);
    }
    if (does.events && (does.operations || does.streams || does.read)) return `${at}：有 events 的能力只放事件，不能再写 operations、streams、read`;
    if (does.events && carriers.some(carrier => carrier !== 'plugin' && carrier !== 'host')) return `${at}.carriers：有 events 的能力，载体只能是 plugin、host`;
    if (does.read && !protocolHasRecords(definition)) return `${at}.read：没有记录的协议（没写 spec、status）不能有读记录的能力`;
    if (trial !== undefined && !carriers.includes('plugin')) return `${at}.trial：carriers 里有 plugin 才能写 trial`;
    if (!grantable) continue;
    if (does.events || does.read) return `${at}.grantable：可授出的能力只放 operations、streams，不能有 events、read`;
    if (grantable.give !== undefined) {
      if (given !== null) return `${at}.grantable.give：一个种类至多一项能力写 give，「${given}」已经写了`;
      given = name;
    }
    if (grantable.conditions === undefined) continue;
    try { compileFriendConditions(grantable.conditions, `${at}.grantable.conditions`); } catch (error) { return error.message; }
  }
  return null;
}
function declaredProblem(definition, where) {
  if (definition.capabilities === undefined) return recordsProblem(definition, where);
  if (Object.values(definition.capabilities).some(entry => entry.audiences)) return unifiedProblem(definition, where);
  return recordsProblem(definition, where) ?? carriedProblem(definition, where);
}

// `namespace`: the plugin ID a manifest owns definitions under; omitted for core definitions and standalone checks.
export function definitionProblem(definition, { namespace = null, where = '协议定义' } = {}) {
  const form = capabilityFormProblem(definition, where);
  if (form) return form;
  if (!definitionCheck(definition))
    return explain(definitionCheck.errors, where, [PROTOCOL_DEFINITION],
      { style: 'description', required: 'property', schemaBase: PROTOCOL_DEFINITION.$id, leadingDot: true });
  const parsed = parseProtocolName(definition.name);
  if (!parsed) return `${where}.name：${NAME_PROBLEM}`;
  if (namespace !== null && parsed.namespace !== namespace)
    return `${where}.name：命名空间须为「${namespace}」，不能在自己的命名空间之外定义协议`;
  const eventing = eventsProblem(definition, parsed.namespace, where);
  if (eventing) return eventing;
  const recording = declaredProblem(definition, where);
  if (recording) return recording;
  const grouping = permissionsProblem(definition, where);
  if (grouping) return grouping;
  const resource = resourceProblem(definition, where);
  if (resource) return resource;
  const sharing = capabilitiesProblem(definition, where);
  if (sharing) return sharing;
  const parts = protocolHasRecords(definition) ? [['spec', definition.spec], ['status', definition.status]] : [];
  for (const [operation, value] of Object.entries(definition.operations ?? {})) {
    parts.push([`operations.${operation}.input`, value.input]);
    if (value.result !== undefined) parts.push([`operations.${operation}.result`, value.result]);
  }
  for (const [stream, value] of Object.entries(definition.streams ?? {})) parts.push([`streams.${stream}.input`, value.input]);
  for (const [event, value] of Object.entries(definition.events ?? {})) parts.push([`events.${event}.payload`, value.payload]);
  if (!parts.length) return null;
  const compiler = newAjv(AJV_OPTIONS);
  for (const [key, schema] of parts) {
    const problem = schemaProblem(compiler, schema, `${where}.${key}`);
    if (problem) return problem;
  }
  return null;
}

// A plugin owns only its own namespace: check each contributes.protocols definition against its id (or name).
export function ownedProtocolsProblem(manifest) {
  const protocols = manifest?.contributes?.protocols;
  if (protocols === undefined) return null;
  if (!Array.isArray(protocols)) return 'contributes.protocols：须为数组';
  const owner = manifest.id ?? manifest.name;
  if (typeof owner !== 'string') return 'contributes.protocols：插件须有 id 或 name，定义只能放在自己的命名空间下';
  if (owner === 'coda') return 'contributes.protocols：命名空间 coda 保留给核心协议';
  for (const [index, definition] of protocols.entries()) {
    const problem = definitionProblem(definition, { namespace: owner, where: `contributes.protocols[${index}]` });
    if (problem) return problem;
  }
  return null;
}

export const RUN_STATES = Object.freeze(['working', 'input-required', 'completed', 'failed', 'canceled']);
export const RUN_TERMINAL_STATES = Object.freeze(['completed', 'failed', 'canceled']);

function statusProblem(value, where) {
  if (runStatusCheck(value)) return null;
  return explain(runStatusCheck.errors, where, [RUN_PROTOCOL.status],
    { style: 'description', required: 'property', schemaBase: RUN_PROTOCOL.status.$id, leadingDot: true });
}

// Terminal states are final: a status write after one is refused, even one that would write the same state again.
export function runStatusProblem(before, after, where = '运行状态') {
  const problem = statusProblem(before, `${where}（之前）`) ?? statusProblem(after, `${where}（之后）`);
  if (problem) return problem;
  return RUN_TERMINAL_STATES.includes(before.state) ? `${where}：${before.state} 是终态，不能再变` : null;
}

function invocationProblem(check, schema, value, where) {
  if (check(value)) return null;
  return explain(check.errors, where, [schema], { style: 'description', required: 'property', schemaBase: schema.$id, leadingDot: true });
}

export function invocationRequestProblem(value, where = '调用请求') {
  return invocationProblem(requestCheck, INVOCATION_REQUEST, value, where);
}

export function invocationResponseProblem(value, where = '调用回答') {
  return invocationProblem(responseCheck, INVOCATION_RESPONSE, value, where);
}
