// Object addresses: `coda://<publisher.module>/<type>/<ID>[?parameters]`, one spelling each, and the older references they
// take the place of. Pure and byte for byte what the Swift one does (vectors/address.json): neither uses its platform's URL.
const MAX_ADDRESS = 8192, MAX_REFERENCE = 65536, MAX_PARAMETERS = 64, MAX_KEY = 128, MAX_VALUE = 4096;
const NAME = /^[a-z][a-z0-9-]{0,39}$/, TYPE = /^[a-z0-9][a-z0-9-]{0,39}$/, ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
const HEX = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const UUID = new RegExp(`^${HEX}$`), ANCHOR = new RegExp(`^(?:${HEX}|command:${HEX}:${HEX})$`);
const KIND = /^[a-z][a-z0-9-]{0,62}$/, PROTOCOL = /^([a-z][a-z0-9-]{0,39})\/([a-z0-9][a-z0-9-]{0,39})@([1-9][0-9]*)$/;
// As protocol.mjs takes one: its short name, where each `-`, `/` and `@` is two characters, at most 63 long.
const isProtocol = value => { const parts = PROTOCOL.exec(value); return parts !== null && Number.isSafeInteger(Number(parts[3])) && value.replace(/[-/@]/g, '--').length <= 63; };
const CONTROL = /[\u0000-\u001f\u007f]/;
// What shows as nothing, or turns round what stands beside it: C0, DEL, C1 and the bidirectional controls.
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

const yes = value => Object.freeze({ ok: true, value });
const no = code => Object.freeze({ ok: false, code });
const sizeOf = text => new TextEncoder().encode(text).length;
const lower = text => text.replace(/[A-Z]/g, letter => String.fromCharCode(letter.charCodeAt(0) + 32));
// Lengths first, in UTF-16 units, never more than the bytes: nothing long is copied, escaped or joined before it is refused.
const isText = (value, limit) => typeof value === 'string' && value.length <= limit && value.isWellFormed();
const own = (object, key) => Object.getOwnPropertyDescriptor(object, key)?.value;
const isID = value => ID.test(value) && !value.includes('..') && (UUID.test(value) || !UUID.test(lower(value)));
const isPluginProtocol = value => isText(value, 200) && isProtocol(value) && !value.startsWith('coda/');
// The ID of a plugin's older record, the same to register and to read: as it was written, its case kept.
const isRecordID = value => isText(value, 200) && isID(value);
const isKey = value => value !== '' && isText(value, MAX_KEY) && sizeOf(value) <= MAX_KEY && !HIDDEN.test(value);
const isValue = value => isText(value, MAX_VALUE) && sizeOf(value) <= MAX_VALUE && !HIDDEN.test(value);
const escaped = value => encodeURIComponent(value).replace(/[!'()*]/g, mark => `%${mark.charCodeAt(0).toString(16).toUpperCase()}`);
// How long `escaped` makes it, without making it: three characters to a UTF-8 byte that is not left as it is.
function escapedLength(text) {
  let length = 0;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    length += code >= 0x800 ? (code >= 0xd800 && code <= 0xdfff ? 6 : 9) : code >= 0x80 ? 6 : /[A-Za-z0-9._~-]/.test(text[index]) ? 1 : 3;
  }
  return length;
}
const unescaped = raw => { try { return decodeURIComponent(raw); } catch { return null; } };
const made = (publisher, module, type, id, parameters) =>
  Object.freeze({ publisher, module, type, id, parameters: Object.freeze(parameters.map(([key, value]) => Object.freeze([key, value]))) });

function readParameters(query) {
  const parts = query.split('&'), read = [];
  if (parts.length > MAX_PARAMETERS) return no('too_many_parameters');
  for (const part of parts) {
    const equals = part.indexOf('=');
    if (equals < 0) return no('bad_query');
    const pair = [];
    for (const [raw, valid, code] of [[part.slice(0, equals), isKey, 'bad_key'], [part.slice(equals + 1), isValue, 'bad_value']]) {
      const text = unescaped(raw);
      if (text === null || escaped(text) !== raw) return no('bad_encoding');
      if (!valid(text)) return no(code);
      pair.push(text);
    }
    read.push(pair);
  }
  return yes(read);
}

export function decodeAddress(text) {
  if (typeof text !== 'string') return no('not_text');
  if (text.length > MAX_ADDRESS) return no('too_long');
  if (!text.isWellFormed()) return no('not_text');
  if (sizeOf(text) > MAX_ADDRESS) return no('too_long');
  if (!/^[\x21-\x7e]*$/.test(text)) return no('bad_character');
  if (!text.startsWith('coda://')) return no('bad_scheme');
  if (text.includes('#')) return no('has_fragment');
  const mark = text.indexOf('?'), segments = text.slice(7, mark < 0 ? undefined : mark).split('/'), names = segments[0].split('.');
  if (names.length !== 2 || !names.every(name => NAME.test(name))) return no('bad_authority');
  if (segments.length !== 3) return no('bad_path');
  if (!TYPE.test(segments[1])) return no('bad_type');
  if (!isID(segments[2])) return no('bad_id');
  const parameters = mark < 0 ? yes([]) : readParameters(text.slice(mark + 1));
  return parameters.ok ? yes(made(...names, segments[1], segments[2], parameters.value)) : parameters;
}
export const parseAddress = text => { const read = decodeAddress(text); return read.ok ? read.value : null; };

const PROBLEMS = {
  not_text: '地址须是文本', too_long: '地址过长', bad_character: '地址里有空白、控制符或非 ASCII 字符，参数里的须写成 %XX',
  bad_scheme: '地址须以小写的 coda:// 开头', has_fragment: '对象地址不带 #，消息位置写在引用里',
  bad_authority: '须写成两段的「发布者.模块」，如 coda.session', bad_path: '路径须恰为「/类型/ID」', bad_type: '类型名只用小写字母、数字和「-」，至多 40 个字符',
  bad_id: 'ID 不合法；UUID 须全小写', bad_query: '参数须写成「键=值」，用 & 分隔，不能有空段', too_many_parameters: '参数至多 64 个',
  bad_key: '参数名不能为空、过长或含控制符', bad_encoding: '参数转义不规范：只转义保留字符，用大写 %XX 与合法 UTF-8', bad_value: '参数值过长或含控制符' };
export function addressProblem(text) {
  const read = decodeAddress(text);
  return read.ok ? null : PROBLEMS[read.code];
}

// The parts of an address given as an object, with the parameters `added` after its own: copies, each half of a pair a string the pair
// itself holds, so that no hole, inherited element or getter gets by. Null too when written they would be past an address's length,
// told of all of them together before anything is escaped or joined.
function partsOf(address, ...added) {
  if (address === null || typeof address !== 'object') return null;
  const [publisher, module, type, id] = ['publisher', 'module', 'type', 'id'].map(part => own(address, part));
  if (![publisher, module, type, id].every(part => isText(part, 200)) || !NAME.test(publisher) || !NAME.test(module) || !TYPE.test(type) || !isID(id)) return null;
  const pairs = [];
  let size = 'coda://.//'.length + publisher.length + module.length + type.length + id.length;
  for (const given of [own(address, 'parameters'), ...added]) {
    if (!Array.isArray(given)) return null;
    const length = own(given, 'length');
    if (!Number.isInteger(length) || length < 0 || length > MAX_PARAMETERS - pairs.length) return null;
    for (let index = 0; index < length; index++) {
      const pair = own(given, index);
      if (!Array.isArray(pair) || own(pair, 'length') !== 2) return null;
      const key = own(pair, 0), value = own(pair, 1);
      if (typeof key !== 'string' || typeof value !== 'string' || !isKey(key) || !isValue(value)) return null;
      size += escapedLength(key) + escapedLength(value) + 2;
      if (size > MAX_ADDRESS) return null;
      pairs.push([key, value]);
    }
  }
  return { publisher, module, type, id, pairs };
}
export function formatAddress(address) {
  const parts = partsOf(address);
  return parts && `coda://${parts.publisher}.${parts.module}/${parts.type}/${parts.id}`
    + parts.pairs.map(([key, value], index) => `${index ? '&' : '?'}${escaped(key)}=${escaped(value)}`).join('');
}
export function appendParameters(address, parameters) {
  const parts = partsOf(address, parameters);
  return parts && made(parts.publisher, parts.module, parts.type, parts.id, parts.pairs);
}
export const parameterValues = (address, key) => Object.freeze(address.parameters.filter(([name]) => name === key).map(([, value]) => value));
export const sameObject = (a, b) => ['publisher', 'module', 'type', 'id'].every(part => a[part] === b[part]);
export const extendsAddress = (child, parent) => sameObject(child, parent) && child.parameters.length >= parent.parameters.length
  && parent.parameters.every(([key, value], index) => child.parameters[index][0] === key && child.parameters[index][1] === value);

const frozen = items => Object.freeze(items.map(item => Object.freeze(item)));
const builtin = (module, type, traits, aliases = [], interfaces = []) => Object.freeze({ module, type,
  traits: frozen(traits.map(each => typeof each === 'string' ? { protocol: each, platform: null } : each)), interfaces: Object.freeze(interfaces),
  aliases: frozen(aliases.map(([kind, protocol]) => ({ kind, protocol }))) });
export const BUILTIN_TYPES = Object.freeze([
  builtin('session', 'thread', ['coda/thread@1'], [['threads', 'coda/thread@1']]),
  builtin('session', 'external', ['coda/session@1'], [['sessions', 'coda/session@1']]),
  builtin('agent', 'instance', ['coda/agent@1'], [['agents', 'coda/agent@1']]),
  builtin('agent', 'gateway', [], [['agent-gateways', 'coda/agent-gateway@1']]),
  builtin('agent', 'sandbox', ['coda/agent-sandbox@1'], [['agent-sandboxes', 'coda/agent-sandbox@1']]),
  builtin('agent', 'runtime', ['coda/agent-runtime@1']),
  builtin('agent', 'runtime-gateway', ['coda/agent-runtime-gateway@1']),
  builtin('agent', 'quota', ['coda/agent-quota@1']),
  builtin('model', 'source', [], [], ['openai-completions', 'openai-responses', 'anthropic-messages', 'openai-speech', 'gemini-generate']),
  builtin('model', 'receiver', ['coda/model-receiver@1']),
  builtin('workflow', 'workflow', ['coda/workflow@1', 'coda/workflow@2']),
  // The older reference still says `@1`; its address is of a record of either version (`recordOf`).
  builtin('workflow', 'run', ['coda/workflow-run@1', 'coda/workflow-run@2'], [['workflow-runs', 'coda/workflow-run@1']]),
  builtin('workflow', 'group', ['coda/group@1']),
  builtin('run', 'run', ['coda/run@1']),
  builtin('card', 'card', ['coda/card@1'], [['cards', 'coda/card@1']]),
  builtin('project', 'project', ['coda/project@1'], [['projects', 'coda/project@1']]),
  builtin('environment', 'environment', ['coda/work-environment@3']),
  builtin('environment', 'external', ['coda/environment@1']),
  builtin('machine', 'machine', ['coda/machine@1', 'coda/control@1', { protocol: 'coda/macos@1', platform: 'darwin' }], [['machines', 'coda/machine@1']]),
  builtin('machine', 'inbox', ['coda/inbox@1']),
  builtin('plugin', 'shared', ['coda/shared-plugin@1']),
  builtin('resource', 'type', ['coda/resource@1'], [['resource-types', 'coda/resource@1']]),
  builtin('resource', 'sample', ['coda/resource-sample@1']),
  builtin('access', 'grant-book', ['coda/resource-grant@1']),
  builtin('access', 'share-receiver', ['coda/share-receiver@1']),
  builtin('composer', 'composer', ['coda/composer@1']),
]);
// Of Coda's own, those whose records' IDs say the same thing on one machine only, or are whatever a client wrote.
export const UNADDRESSABLE = Object.freeze(['coda/submission@1', 'coda/plugin@1', 'coda/accord@1', 'coda/usage@1']);
const LOCATORS = ['plugin-views', 'shared-sessions'];
const typeOf = protocol => BUILTIN_TYPES.find(({ traits, aliases }) => [...traits, ...aliases].some(each => each.protocol === protocol)) ?? null;
// Every record of these types goes by a UUID, a machine's by the machine's: an address of one with any other ID is of no record.
export function recordOf(address, protocol) {
  const found = address.publisher === 'coda' && BUILTIN_TYPES.find(({ module, type }) => module === address.module && type === address.type);
  return found && UUID.test(address.id) && found.traits.some(each => each.protocol === protocol) ? Object.freeze({ kind: protocol, id: address.id }) : null;
}

// The protocol an escaped name in an older reference is of. For reading those alone: nothing writes such a name any more.
function protocolOf(kind) {
  let bad = false;
  const name = kind.replace(/-(.?)/g, (_, mark) => ({ 0: '-', 1: '/', 2: '@' })[mark] ?? (bad = true, ''));
  return !bad && isProtocol(name) ? name : null;
}

// Which plugin object an older record is, as the machine that holds it wrote down when it knew where the plugin came from. Never
// worked out from the names: `a/thing@1` and `a/thing@2`, or an ID two publishers' plugins have had, need not be one object. The
// table is that machine's alone: a reference that says another holds its object finds nothing in it.
export function createRegistrations(holder, entries) {
  if (typeof holder !== 'string' || !UUID.test(holder) || !Array.isArray(entries)) return no('bad_registration');
  const records = new Map(), addresses = new Set();
  for (const entry of entries) {
    const { address, records: given } = entry ?? {}, at = parseAddress(address);
    if (!at || at.parameters.length || !Array.isArray(given) || !given.length) return no('bad_registration');
    if (at.publisher === 'coda') return no('reserved_publisher');
    if (addresses.has(address)) return no('duplicate_address');
    addresses.add(address);
    for (const record of given) {
      const { protocol, id } = record ?? {};
      if (!isPluginProtocol(protocol) || !isRecordID(id)) return no('bad_registration');
      if (records.has(`${protocol}/${id}`)) return no('duplicate_record');
      records.set(`${protocol}/${id}`, address);
    }
  }
  return yes((asked, protocol, id) => (asked === null || asked === holder ? records.get(`${protocol}/${id}`) ?? null : null));
}

const isInterface = kind => BUILTIN_TYPES.some(({ interfaces }) => interfaces.includes(kind));
// The protocol an older reference's kind says of itself: by an alias of Coda's or by its escaped name.
const namedProtocol = kind => BUILTIN_TYPES.flatMap(({ aliases }) => aliases).find(alias => alias.kind === kind)?.protocol ?? protocolOf(kind);

// What an older reference names of its own: its protocol or model interface, and its object, or why that cannot be said here.
function placed(holder, kind, protocol, id, registered) {
  const nowhere = (unresolved, protocol = null) => ({ protocol, interface: unresolved === 'interface' ? kind : null, address: null, unresolved });
  if (LOCATORS.includes(kind)) return nowhere('locator');
  if (isInterface(kind)) return nowhere('interface');
  if (!protocol) return nowhere('unknown-kind');
  if (UNADDRESSABLE.includes(protocol)) return nowhere('unaddressable', protocol);
  const found = typeOf(protocol);
  if (found) return { protocol, interface: null, address: made('coda', found.module, found.type, id, []), unresolved: null };
  if (protocol.startsWith('coda/')) return nowhere('unknown-kind', protocol);
  const address = parseAddress(registered?.(holder, protocol, id));
  return address && !address.parameters.length && address.publisher !== 'coda' ? { protocol, interface: null, address, unresolved: null } : nowhere('registration', protocol);
}

// By hand: a pattern for the blanks at the end is tried again from every blank there is, seconds of it within the length allowed.
function trimmed(text) {
  const blank = index => ' \t\n\v\f\r'.includes(text[index]);
  let start = 0, end = text.length;
  while (start < end && blank(start)) start++;
  while (end > start && blank(end - 1)) end--;
  return text.slice(start, end);
}
const hasMessages = ({ publisher, module, type }) => publisher === 'coda' && module === 'session' && type === 'thread';
export function decodeReference(input, { registered, knownHolder, protocolForPlural } = {}) {
  if (typeof input !== 'string') return no('not_text');
  if (input.length > MAX_REFERENCE) return no('too_long');
  if (!input.isWellFormed()) return no('not_text');
  if (sizeOf(input) > MAX_REFERENCE) return no('too_long');
  const original = trimmed(input);
  const start = original.indexOf('://'), scheme = start < 0 ? '' : lower(original.slice(0, start));
  if (scheme !== 'coda' && scheme !== 'coda+space') return no('bad_scheme');
  const hash = original.indexOf('#'), body = hash < 0 ? original : original.slice(0, hash), fragment = hash < 0 ? null : original.slice(hash + 1);
  if (scheme === 'coda' && body.slice(7).split(/[/?]/, 1)[0].includes('.')) {
    const read = decodeAddress(body);
    if (!read.ok) return read;
    return fragment === null || (hasMessages(read.value) && ANCHOR.test(fragment)) ? yes(Object.freeze({ form: 'address', address: read.value, anchor: fragment })) : no('bad_anchor');
  }
  if (CONTROL.test(original)) return no('bad_character');
  const mark = body.indexOf('?'), segments = body.slice(start + 3, mark < 0 ? undefined : mark).split('/');
  let holder = null;
  if (scheme === 'coda+space') {
    holder = lower(segments.shift());
    if (!UUID.test(holder)) return no('bad_authority');
    if (mark >= 0) return no('bad_query');
  }
  if (segments.length !== 2) return no('bad_path');
  const kind = lower(segments[0]);
  if (!KIND.test(kind)) return no('bad_kind');
  // Coda's aliases, the escaped names, the locators and the model interfaces are reserved: the holder is asked for a plugin's plural
  // of no such kind, so none takes one over, and of no machine it is not known to be.
  const named = namedProtocol(kind), asks = !named && !LOCATORS.includes(kind) && !isInterface(kind) && protocolForPlural;
  const stranger = () => holder !== null && knownHolder?.(holder) !== true;
  if (asks && stranger()) return no('unknown_holder');
  const said = asks ? protocolForPlural(holder, kind) : null, protocol = named ?? (isPluginProtocol(said) ? said : null);
  const plugin = protocol !== null && !protocol.startsWith('coda/');
  // A shared session's ID is a binding's, taken as it was given: a UUID in upper case is one too. A plugin record's keeps its case
  // likewise, though a UUID of one is read in either.
  const id = kind === 'shared-sessions' || (plugin && !UUID.test(lower(segments[1]))) ? segments[1] : lower(segments[1]);
  if (!(kind === 'shared-sessions' ? ID.test(id) && !id.includes('..') : plugin ? isRecordID(id) : UUID.test(id))) return no('bad_id');
  const anchor = fragment === null ? null : lower(fragment);
  if (anchor !== null && (kind !== 'threads' || !ANCHOR.test(anchor))) return no('bad_anchor');
  const parts = mark < 0 ? [] : body.slice(mark + 1).split('&').filter(part => part !== ''), parameters = [], values = new Map();
  if (parts.length > MAX_PARAMETERS) return no('too_many_parameters');
  for (const part of parts) {
    const equals = part.indexOf('='), pair = (equals < 0 ? [part, ''] : [part.slice(0, equals), part.slice(equals + 1)]).map(raw => unescaped(raw.replaceAll('+', ' ')));
    if (pair.includes(null)) return no('bad_encoding');
    parameters.push(pair);
    if (pair[0] && pair[1]) values.set(...pair);
  }
  if (!asks && stranger()) return no('unknown_holder');
  const found = placed(holder, kind, protocol, id, registered);
  return yes(Object.freeze({ form: 'legacy', original, kind, id, protocol: found.protocol, interface: found.interface, holder, anchor,
    parameters: frozen(parameters), values: frozen([...values]), address: found.address, unresolved: found.unresolved }));
}
export const parseReference = (text, options) => { const read = decodeReference(text, options); return read.ok ? read.value : null; };
export function formatReference(address, anchor = null) {
  const text = formatAddress(address);
  if (text === null || anchor === null) return text;
  return isText(anchor, 200) && ANCHOR.test(anchor) && hasMessages(parseAddress(text)) ? `${text}#${anchor}` : null;
}

// Of a ticket's signed resource strings, those told apart here, for an audit to show. Null says nothing of the ticket, and what is
// read here lets nothing through: a ticket is held to its strings as they were signed.
export function decodeScope(text) {
  if (!isText(text, 256) || !/^coda:\/\/[\x21-\x7e]+$/.test(text)) return null;
  const scope = (kernel, protocol, id, address) => Object.freeze({ original: text, kernel, protocol, id, address });
  const segments = text.slice(7).split('/'), id = segments.at(-1);
  if (segments[0] === 'kernel') return segments.length === 3 && segments[1] && segments[2] ? scope(segments.slice(1).join('/'), null, null, null) : null;
  const kinds = { projects: 'coda/project@1', threads: 'coda/thread@1', 'workflow-runs': 'coda/workflow-run@1' };
  const protocol = segments.length === 2 && Object.hasOwn(kinds, segments[0]) ? kinds[segments[0]]
    : segments.length === 3 && isProtocol(`${segments[0]}/${segments[1]}`) ? `${segments[0]}/${segments[1]}` : null;
  if (!protocol || !ID.test(id) || id.includes('..')) return null;
  // Only a UUID names the same thing on every machine.
  const found = UUID.test(id) ? typeOf(protocol) : null;
  return scope(null, protocol, id, found && made('coda', found.module, found.type, id, []));
}
