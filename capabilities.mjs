// What a definition opens, by which carriers and whether it may be granted, in one shape whichever of three ways it is written:
// the three older keys, `capabilities` with `audiences`, or `capabilities` with `carriers`. The first two are of audiences, each
// row of one: a name may be a plugin's and a friend's at once, of different things (the older keys let it), so nothing here
// joins rows by name, and each has an `id` of its own.
export const CAPABILITY_CARRIERS = Object.freeze(['client', 'session', 'plugin', 'host']);
export const CAPABILITY_AUDIENCES = Object.freeze(['plugin', 'owner', 'friend']);
const OLDER = Object.freeze({ plugin: 'permissions', owner: 'resourceCapabilities', friend: 'friendCapabilities' });
// The definitions `loadDefinition` made: known by being here, never by a key they have, which anyone can write.
const LOADED = new WeakSet();

// Conditions may hold JSON nested as deep as their check takes, so neither walk below is by calls, which run out sooner.
const holds = value => value !== null && typeof value === 'object';
function frozen(value) {
  const seen = new WeakSet([value]);
  for (const left = [value]; left.length;)
    for (const each of Object.values(Object.freeze(left.pop()))) if (holds(each) && !seen.has(each)) { seen.add(each); left.push(each); }
  return value;
}
const shallow = value => Array.isArray(value) ? [...value] : { ...value };
function copied(value) {
  if (!holds(value)) return value;
  // `within`: what is being copied now, from the root down to here. `copies`: what is met again beside it is copied once.
  const within = new Set(), copies = new Map(), left = [];
  const enter = from => {
    const copy = shallow(from);
    within.add(from);
    copies.set(from, copy);
    left.push([from, copy, Object.keys(copy).values()]);
    return copy;
  };
  const whole = enter(value);
  while (left.length) {
    const [from, copy, keys] = left.at(-1), { done, value: key } = keys.next();
    if (done) { within.delete(from); left.pop(); continue; }
    const each = copy[key];
    if (within.has(each)) throw new TypeError('能力声明里有循环引用，不是 JSON');
    if (holds(each)) copy[key] = copies.get(each) ?? enter(each);
  }
  return whole;
}
// `conditions` and `give` are also told on the row itself, as they were before there was `grantable`: whoever reads only these
// never takes a capability with conditions for one with none.
const made = ({ id, audience, name, does, carriers, trial, sessions, grantable }) => frozen({
  id, audience, name, title: does.title,
  operations: [...does.operations ?? []], streams: [...does.streams ?? []], events: [...does.events ?? []], read: does.read === true,
  carriers: [...carriers], trial: trial === true, sessions, grantable, conditions: grantable?.conditions ?? null, give: grantable?.give ?? null,
});
const granted = ({ conditions = null, give = null }) => ({ conditions: copied(conditions), give: copied(give) });
// A row of an audience, as the two older ways have it. What a person may start, the sessions acting for them may too, so no audience is
// of the client alone; `sessions` says only whether a permission group is made tools of sessions. `#` is in no capability's name, so no
// two rows of a definition are of one `id`.
function row(audience, name, { title, operations, streams, events, read }, terms) {
  const plugin = audience === 'plugin', friend = audience === 'friend', sessions = plugin && terms.sessions === true;
  return made({ id: `${name}#${audience}`, audience, name, does: { title, operations, streams, ...(plugin ? { events, read } : {}) },
    carriers: plugin ? ['plugin', 'session', 'host'] : friend ? CAPABILITY_CARRIERS : ['client', 'session'],
    trial: plugin && terms.trial, sessions, grantable: friend ? granted(terms) : null });
}
// A row of a capability written with `carriers`: of no audience, so whoever asks by audience is not told of it, and opens nothing by it.
const carriedRow = (name, entry) => made({ id: name, audience: null, name, does: entry, carriers: entry.carriers, trial: entry.trial,
  sessions: false, grantable: entry.grantable === undefined ? null : granted(entry.grantable) });
function audienceNamed(audience) {
  if (!CAPABILITY_AUDIENCES.includes(audience)) throw new TypeError(`没有这个受众：${audience}`);
  return audience;
}

// `capabilities` written with `audiences`, in one of them or in all.
const audienced = capabilities => Object.values(capabilities).some(entry => holds(entry) && Object.hasOwn(entry, 'audiences'));
function mixedProblem(capabilities, where) {
  if (!holds(capabilities) || !audienced(capabilities)) return null;
  for (const [name, entry] of Object.entries(capabilities)) {
    const key = holds(entry) && ['carriers', 'grantable'].find(each => Object.hasOwn(entry, each));
    if (key) return `${where}.capabilities.${name}.${key}：不能与 audiences 同时写，同一份定义只能用一种写法`;
  }
  return null;
}
// The client and sessions are one face: nothing is declared for people alone. Events neither may have, so there it is not asked that
// one be written beside the other.
function carriersProblem(capabilities, where) {
  if (!holds(capabilities)) return null;
  for (const [name, entry] of Object.entries(capabilities)) {
    if (!Array.isArray(entry?.carriers)) continue;
    const client = entry.carriers.includes('client'), session = entry.carriers.includes('session'), at = `${where}.capabilities.${name}.carriers`;
    if (entry.events !== undefined && (client || session)) return `${at}：有 events 的能力，载体只能是 plugin、host`;
    if (client && !session) return `${at}：写了 client 就要写 session：人能做的，替他做事的 Agent 也能提。请补上 session；要限制，就让这个操作要审批`;
  }
  return null;
}
// Two ways at once are never read: which one holds would be a guess. Nor are rows `loadDefinition` did not put there.
export function capabilityFormProblem(definition, where = '协议定义') {
  if (definition === null || typeof definition !== 'object') return null;
  const older = Object.values(OLDER).filter(key => Object.hasOwn(definition, key));
  if (Object.hasOwn(definition, 'capabilities') && older.length) return `${where}：capabilities 不能与 ${older.join('、')} 同时写，只能用一种写法`;
  const written = mixedProblem(definition.capabilities, where) ?? carriersProblem(definition.capabilities, where);
  if (written) return written;
  return Object.hasOwn(definition, 'capabilityRows') && !LOADED.has(definition)
    ? `${where}：capabilityRows 只由 loadDefinition 给出，不能自己写` : null;
}
function readable(definition) {
  const problem = capabilityFormProblem(definition, definition.name ?? definition.kind);
  if (problem) throw new TypeError(problem);
}

// One row on its own, of an entry as an older key has it: for a protocol of Coda's own that is told one more.
export const capabilityRow = (audience, name, entry) => row(audienceNamed(audience), name, entry, entry);

// The rows of a definition already checked (definitionProblem), of one of Coda's own, whose name is under `kind`, or of one loaded.
export function normalizeCapabilities(definition) {
  readable(definition);
  if (LOADED.has(definition)) return definition.capabilityRows;
  const one = Object.hasOwn(definition, 'capabilities') ? Object.entries(definition.capabilities) : null;
  if (one && !audienced(definition.capabilities)) return Object.freeze(one.map(([name, entry]) => carriedRow(name, entry)));
  return Object.freeze(CAPABILITY_AUDIENCES.flatMap(audience => one
    ? one.filter(([, { audiences }]) => Object.hasOwn(audiences, audience)).map(([name, entry]) => row(audience, name, entry, entry.audiences[audience]))
    : Object.entries(definition[OLDER[audience]] ?? {}).map(([name, entry]) => row(audience, name, entry, entry))));
}
// By the audience a row was written for. One written with `carriers` is of none and never found here.
export const capabilitiesFor = (rows, audience) => rows.filter(each => each.audience === audienceNamed(audience));
export const capabilityFor = (rows, audience, name) => capabilitiesFor(rows, audience).find(each => each.name === name) ?? null;

const ASKED = Object.freeze({
  carrier: ({ carriers }, carrier) => carriers.includes(carrier), name: (each, name) => each.name === name,
  operation: ({ operations }, operation) => operations.includes(operation), stream: ({ streams }, stream) => streams.includes(stream),
  event: ({ events }, event) => events.includes(event), read: ({ read }) => read,
});
// A permission group is open to sessions but for its events: they are subscribed to, which a session has no way to do. One of events has
// nothing else in it.
const closedTo = ({ events }, { carrier }) => carrier === 'session' && events.length > 0;
// The rows that open all that is asked, of whichever way they were written. What is asked is said in full: a key not known, or one
// with nothing in it, would find more than was meant, so it is an error.
export function capabilitiesOpening(rows, asked) {
  const keys = Reflect.ownKeys(asked);
  if (!keys.length) throw new TypeError('要查什么能力：至少写 carrier、name、operation、stream、event、read 中的一个');
  for (const key of keys) {
    if (!Object.hasOwn(ASKED, key)) throw new TypeError(`能力不能按「${String(key)}」查`);
    const value = asked[key];
    if (key === 'read' ? value !== true : typeof value !== 'string' || !value) throw new TypeError(`能力的 ${key} 要写${key === 'read' ? ' true' : '不为空的文本'}`);
    if (key === 'carrier' && !CAPABILITY_CARRIERS.includes(value)) throw new TypeError(`没有这种载体：${value}`);
  }
  return rows.filter(each => !closedTo(each, asked) && keys.every(key => ASKED[key](each, asked[key])));
}
// The capability a grant names, which holds its name alone: the friend's of that name, or the owner's, or one written with
// `carriers` that may be granted. Never a plugin's: a permission group of the same name opens other things. An owner's may be
// named by a grant made before, and has no `grantable`: whether a new grant may be made is asked of that.
export const grantedCapability = (rows, name) => capabilityFor(rows, 'friend', name)
  ?? rows.find(each => each.audience === null && each.name === name && each.grantable) ?? capabilityFor(rows, 'owner', name);

// A definition as it is held once taken in: no key it could be read by twice, its rows in their place.
export function loadDefinition(definition) {
  const capabilityRows = normalizeCapabilities(definition);
  if (LOADED.has(definition)) return definition;
  const { capabilities: _c, permissions: _p, resourceCapabilities: _r, friendCapabilities: _f, ...rest } = definition;
  const loaded = Object.freeze({ ...rest, capabilityRows });
  LOADED.add(loaded);
  return loaded;
}

// `give` as an older Coda knows it: with no `install`; null when that leaves nothing to do.
function olderGive({ install: _i, ...give }) {
  return give.open || give.agents ? give : null;
}
// What of a row the older keys can say, as a row of their audiences, or null: then it is left out, never said as something near.
// - Given only to install, it is left out whole. Sent with no `give`, an older Coda would grant it as what is never handed over:
//   without asking for the owner's own client, and in force still once the friend was removed and made again.
// - Written with `carriers`, it is said only where a key opens it to no other carrier: a permission group is of plugins and the host,
//   so it says what both may start, and a friend's is of all four.
// - Never with `sessions: true`: to an older Coda that is a tool of every session, and `carriers` says only who may start it. Its
//   sessions are opened less by it.
// - Never as `resourceCapabilities`: an older Coda lets a grant be made of what is there, and this was written not to be granted.
function olderRow(each) {
  const { audience, name, carriers, trial, grantable, give } = each;
  if (give && !olderGive(give)) return null;
  if (audience !== null) return each;
  if (grantable) return carriers.length === CAPABILITY_CARRIERS.length ? row('friend', name, each, grantable) : null;
  return carriers.includes('plugin') && carriers.includes('host') && !carriers.includes('client') ? row('plugin', name, each, { trial }) : null;
}
// Of rows written with `carriers`, those one older key takes together: fifty at most, and in `permissions` each operation, stream
// and event in one group. The first that has it keeps it, and a later one is left out whole.
const OLDER_MAX = 50;
function olderTogether(rows) {
  const taken = new Set();
  return rows.filter(each => {
    const opens = each.audience === 'plugin' ? ['operations', 'streams', 'events'].flatMap(key => each[key].map(name => `${key} ${name}`)) : [];
    if (opens.some(one => taken.has(one))) return false;
    for (const one of opens) taken.add(one);
    return true;
  }).slice(0, OLDER_MAX);
}

// The same definition in the older keys, for where it leaves for a machine whose Coda knows no other, and nowhere else: a Coda that
// knows `carriers` opens a permission group to sessions as well, and would read more in it than was written. Of one
// written for audiences nothing is lost: normalized, both are equal. Of one written with `carriers`, and of `install`, what those
// keys cannot say is left out, so that an older Coda opens less than was written, never more.
export function olderDefinition(definition) {
  const rows = normalizeCapabilities(definition);
  if (!LOADED.has(definition) && !Object.hasOwn(definition, 'capabilities') && !rows.some(({ give }) => give?.install)) return definition;
  const { capabilities: _c, capabilityRows: _r, permissions: _p, resourceCapabilities: _o, friendCapabilities: _f, ...rest } = definition;
  const older = rows.map(olderRow).filter(Boolean), carried = rows.some(({ audience }) => audience === null);
  for (const audience of CAPABILITY_AUDIENCES) {
    const said = capabilitiesFor(older, audience), own = carried ? olderTogether(said) : said;
    if (own.length) rest[OLDER[audience]] = Object.fromEntries(own.map(each => [each.name, olderEntry(each)]));
  }
  return rest;
}
// What a row does not say is left out. Conditions of `false` say something: that no grant holds.
function olderEntry({ title, operations, streams, events, read, trial, sessions, conditions, give }) {
  const says = { title, operations, streams, events, read, trial, sessions, conditions, give: give && olderGive(give) };
  return copied(Object.fromEntries(Object.entries(says).filter(([key, value]) =>
    Array.isArray(value) ? value.length : value !== null && (value !== false || key === 'conditions'))));
}
