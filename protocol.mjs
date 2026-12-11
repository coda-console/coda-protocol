// Protocol definitions, names and the single invocation envelope. A protocol is a name (`namespace/name@major`), a
// record format (spec/status JSON Schemas) and operations (input plus an immediate result schema or a run reference).
// Nothing here reads a live Coda store or decides who may call what.
import { readFileSync } from 'node:fs';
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
// Not a core protocol: the host lists it among its own once it implements it.
export const RESOURCE_GRANT_PROTOCOL = read('resource-grant.json');
export { RESOURCE_PROTOCOL };
export const CORE_PROTOCOLS = Object.freeze(Object.fromEntries(
  [RUN_PROTOCOL, AGENT_PROTOCOL, AGENT_GATEWAY_PROTOCOL, SESSION_PROTOCOL, ENVIRONMENT_PROTOCOL, CARD_PROTOCOL, RESOURCE_PROTOCOL].map(protocol => [protocol.name, protocol])));

const ajv = newAjv({ ownProperties: true, addUsedSchema: false, strict: false });
const definitionCheck = ajv.compile(PROTOCOL_DEFINITION);
const requestCheck = ajv.compile(INVOCATION_REQUEST);
const responseCheck = ajv.compile(INVOCATION_RESPONSE);
const runStatusCheck = ajv.compile(RUN_PROTOCOL.status);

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

// `now`: the schema must answer now, not later with a promise (`$async`).
function schemaProblem(schema, where, now = false) {
  try {
    if (ajv.compile(schema).$async && now) return `${where}：不是可用的 JSON Schema：不能是异步的（$async）`;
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
// Other keywords hold data (`const`, `enum`, `default`, `examples`) or annotations (`x-…`), never a schema.
const ONE_SCHEMA = ['not', 'if', 'then', 'else', 'items', 'additionalProperties', 'contains', 'propertyNames', 'unevaluatedItems',
  'unevaluatedProperties', 'contentSchema'];
const SCHEMA_LISTS = ['allOf', 'anyOf', 'oneOf', 'prefixItems'];
const SCHEMA_MAPS = ['properties', 'patternProperties', 'dependentSchemas', 'dependencies', '$defs', 'definitions'];
const escapeToken = key => key.replaceAll('~', '~0').replaceAll('/', '~1');
// The keywords `validate.mjs` adds for Coda's own manifest schemas: they compile schemas of their own, beyond these checks.
const MANIFEST_KEYWORDS = ['x-max-contains', 'x-ref', 'x-placeholders', 'x-unique-by', 'x-file'];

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

// A capability's conditions are one schema that refers only to itself: no `$id` below its root, and each `$ref` and
// `$dynamicRef` either a JSON Pointer (`#`, `#/…`) to one of its subschemas or an anchor one of them declares; never another
// document, not even one Ajv knows already (its meta-schemas).
function conditionsRefsProblem(conditions, where) {
  const found = subschemas(conditions, '#', where, new Map());
  const nodes = [...found].filter(([, [, node]]) => typeof node === 'object');
  const anchors = new Set(nodes.flatMap(([, [, node]]) => [node.$anchor, node.$dynamicAnchor]));
  for (const [pointer, [at, node]] of nodes) {
    if (pointer !== '#' && Object.hasOwn(node, '$id')) return `${at}.$id：conditions 是自包含的一份 schema，根以下的子 schema 不能写 $id`;
    const internal = MANIFEST_KEYWORDS.find(key => Object.hasOwn(node, key));
    if (internal) return `${at}.${internal}：条件 schema 不能使用 Coda 内部清单专用的关键字 ${internal}`;
    for (const key of ['$ref', '$dynamicRef']) {
      const ref = node[key];
      if (typeof ref !== 'string') continue;
      if (!ref.startsWith('#')) return `${at}.${key}：只能引用 conditions 自身（#、#/… 或它自己的锚点），不能引用「${ref}」`;
      const local = ref === '#' || ref.startsWith('#/') ? found.has(pointerOf(ref)) : anchors.has(ref.slice(1));
      if (!local) return `${at}.${key}：conditions 里没有「${ref}」指向的子 schema`;
    }
  }
  return null;
}

// Friend capabilities name only this definition's own operations and streams.
function friendCapabilitiesProblem({ operations = {}, streams = {}, friendCapabilities = {} }, where) {
  const things = { operations: ['操作', operations], streams: ['流', streams] };
  for (const [capability, entry] of Object.entries(friendCapabilities)) {
    for (const key of ['operations', 'streams']) {
      const [label, defined] = things[key];
      for (const [index, name] of (entry[key] ?? []).entries())
        if (!Object.hasOwn(defined, name)) return `${where}.friendCapabilities.${capability}.${key}[${index}]：没有${label}「${name}」`;
    }
    const refs = conditionsRefsProblem(entry.conditions, `${where}.friendCapabilities.${capability}.conditions`);
    if (refs) return refs;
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

// `namespace`: the plugin ID a manifest owns definitions under; omitted for core definitions and standalone checks.
export function definitionProblem(definition, { namespace = null, where = '协议定义' } = {}) {
  if (!definitionCheck(definition))
    return explain(definitionCheck.errors, where, [PROTOCOL_DEFINITION],
      { style: 'description', required: 'property', schemaBase: PROTOCOL_DEFINITION.$id, leadingDot: true });
  const parsed = parseProtocolName(definition.name);
  if (!parsed) return `${where}.name：${NAME_PROBLEM}`;
  if (namespace !== null && parsed.namespace !== namespace)
    return `${where}.name：命名空间须为「${namespace}」，不能在自己的命名空间之外定义协议`;
  const eventing = eventsProblem(definition, parsed.namespace, where);
  if (eventing) return eventing;
  const recording = recordsProblem(definition, where);
  if (recording) return recording;
  const grouping = permissionsProblem(definition, where);
  if (grouping) return grouping;
  const resource = resourceProblem(definition, where);
  if (resource) return resource;
  const sharing = friendCapabilitiesProblem(definition, where);
  if (sharing) return sharing;
  const parts = protocolHasRecords(definition) ? [['spec', definition.spec], ['status', definition.status]] : [];
  for (const [operation, value] of Object.entries(definition.operations ?? {})) {
    parts.push([`operations.${operation}.input`, value.input]);
    if (value.result !== undefined) parts.push([`operations.${operation}.result`, value.result]);
  }
  for (const [stream, value] of Object.entries(definition.streams ?? {})) parts.push([`streams.${stream}.input`, value.input]);
  for (const [event, value] of Object.entries(definition.events ?? {})) parts.push([`events.${event}.payload`, value.payload]);
  for (const [capability, { conditions }] of Object.entries(definition.friendCapabilities ?? {}))
    if (conditions !== undefined) parts.push([`friendCapabilities.${capability}.conditions`, conditions, true]);
  for (const [key, schema, now] of parts) {
    const problem = schemaProblem(schema, `${where}.${key}`, now);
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
