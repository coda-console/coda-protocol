// What a definition opens, and to whom, in one shape whichever way it is written: the three older keys, or `capabilities`.
// Each row is of one audience. A name may be a plugin's and a friend's at once, of different things (the older keys let it):
// nothing here joins rows by name, and what is asked of them always says for whom.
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
const row = (audience, name, does, terms) => frozen({
  audience, name, title: does.title,
  operations: [...does.operations ?? []], streams: [...does.streams ?? []], events: audience === 'plugin' ? [...does.events ?? []] : [],
  read: audience === 'plugin' && does.read === true,
  trial: audience === 'plugin' && terms.trial === true, sessions: audience === 'plugin' && terms.sessions === true,
  conditions: audience === 'friend' && terms.conditions !== undefined ? copied(terms.conditions) : null,
  give: audience === 'friend' && terms.give !== undefined ? copied(terms.give) : null,
});
function audienceNamed(audience) {
  if (!CAPABILITY_AUDIENCES.includes(audience)) throw new TypeError(`没有这个受众：${audience}`);
  return audience;
}

// Both ways at once are never read: which one holds would be a guess. Nor are rows `loadDefinition` did not put there.
export function capabilityFormProblem(definition, where = '协议定义') {
  if (definition === null || typeof definition !== 'object') return null;
  const older = Object.values(OLDER).filter(key => Object.hasOwn(definition, key));
  if (Object.hasOwn(definition, 'capabilities') && older.length) return `${where}：capabilities 不能与 ${older.join('、')} 同时写，只能用一种写法`;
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
  return Object.freeze(CAPABILITY_AUDIENCES.flatMap(audience => one
    ? one.filter(([, { audiences }]) => Object.hasOwn(audiences, audience)).map(([name, entry]) => row(audience, name, entry, entry.audiences[audience]))
    : Object.entries(definition[OLDER[audience]] ?? {}).map(([name, entry]) => row(audience, name, entry, entry))));
}
export const capabilitiesFor = (rows, audience) => rows.filter(each => each.audience === audienceNamed(audience));
export const capabilityFor = (rows, audience, name) => capabilitiesFor(rows, audience).find(each => each.name === name) ?? null;

// A definition as it is held once taken in: no key it could be read by twice, its rows in their place.
export function loadDefinition(definition) {
  const capabilityRows = normalizeCapabilities(definition);
  if (LOADED.has(definition)) return definition;
  const { capabilities: _c, permissions: _p, resourceCapabilities: _r, friendCapabilities: _f, ...rest } = definition;
  const loaded = Object.freeze({ ...rest, capabilityRows });
  LOADED.add(loaded);
  return loaded;
}

// The same definition in the older keys, for where it leaves for a machine whose Coda knows no other, and nowhere else. Nothing
// is lost: normalized, both are equal.
export function olderDefinition(definition) {
  const rows = normalizeCapabilities(definition);
  if (!LOADED.has(definition) && !Object.hasOwn(definition, 'capabilities')) return definition;
  const { capabilities: _c, capabilityRows: _r, ...rest } = definition;
  for (const audience of CAPABILITY_AUDIENCES) {
    const own = capabilitiesFor(rows, audience);
    if (own.length) rest[OLDER[audience]] = Object.fromEntries(own.map(each => [each.name, olderEntry(each)]));
  }
  return rest;
}
// What a row does not say is left out. Conditions of `false` say something: that no grant holds.
function olderEntry({ audience: _a, name: _n, ...says }) {
  return copied(Object.fromEntries(Object.entries(says).filter(([key, value]) =>
    Array.isArray(value) ? value.length : value !== null && (value !== false || key === 'conditions'))));
}
