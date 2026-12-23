// coda/work-environment@3: the record model, what get answers and the operations' inputs, valid and invalid.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import { CORE_PROTOCOLS, WORK_ENVIRONMENT_PROTOCOL as environment, definitionProblem } from '@coda-console/protocol/protocol';
import { sameWorkEnvironment, workEnvironmentRecordProblem } from '@coda-console/protocol/validate';
import { resultDefs } from '../scripts/sync-work-environment.mjs';
import common from '../client/common.schema.json' with { type: 'json' };
import http from '../client/http.json' with { type: 'json' };
import vectors from '../vectors/work-environment.json' with { type: 'json' };

// The configuration the host compiles a protocol's schemas with (backend/src/components/protocols/types.mjs).
const ajv = new Ajv({ allErrors: true, addUsedSchema: false, strict: true, strictTypes: false, strictRequired: false, allowUnionTypes: true });
const check = schema => { const validate = ajv.compile(schema); return value => validate(value); };
const uuid = n => `0000000${n}-0000-4000-8000-00000000000${n}`;
const revision = '12:3';
const digest = `sha256:${'a'.repeat(64)}`;
const record = { kind: 'coda/work-environment@3', id: uuid(1) };
const npmLock = { kind: 'npm', package: '@acme/drafts', version: '1.2.3', integrity: `sha512-${'A'.repeat(86)}==` };
const without = (value, key) => Object.fromEntries(Object.entries(value).filter(([k]) => k !== key));

// The execution definition, the rest of the record and the whole.
const fullExecution = {
  plugins: [
    { plugin: 'notes', scope: 'machine' },
    { plugin: 'drafts', scope: 'private', source: npmLock },
    { plugin: 'shared-tool', sharedFrom: uuid(3) },
  ],
  capabilities: {
    disabled: { skills: [{ plugin: 'notes', name: 'summarize' }], tools: [{ plugin: 'drafts', name: 'publish' }] },
    allowedOperations: [{ protocol: 'acme/board@1', operation: 'read', recordId: uuid(4) }],
    grants: [{ plugin: 'drafts', protocol: 'drafts/doc@1', operation: 'write' }],
  },
  settings: { notes: { 'notes.folder': 'inbox', 'notes.rows': { a: { on: true } } } },
  role: '你是编辑。',
  instructions: [{ kind: 'text', text: '用简体中文。' }, { kind: 'file', path: 'docs/STYLE.md' }],
  harness: { minimumIsolation: 'app-sealed', disabled: ['web-search'] },
  requires: { isolation: 'os-sandbox', mcpReload: 'dynamic', modalities: { imageInput: true } },
  preferredAgents: ['codex'],
  slots: [
    { id: 'board', kind: 'acme/board@1', operations: ['read'] },
    { id: 'folder', plugin: 'notes', setting: 'notes.root' },
    { id: 'token', plugin: 'drafts', field: 'drafts.token', purpose: '发布用令牌' },
  ],
  presets: [{ presetId: 'editor', title: '编辑', tools: { plugins: ['notes'], slots: ['board'] }, agent: { implementations: ['codex'], model: 'gpt-x', effort: 'high', options: { fast: true } } }],
  selectionMode: 'preset', defaultPresetId: 'editor',
};
const inherited = { memory: { enabled: true }, feishu: { settings: { 'feishu.account': { value: 'egg' }, 'feishu.token': { secret: true }, 'feishu.bots': { entries: { a: { value: { name: 'x', key: { secret: true } } }, b: null } } } } };
const fullSpec = {
  name: '写作', icon: 'pencil',
  config: { plugins: inherited, execution: fullExecution },
  mounts: [{ kind: 'coda/project@1', id: 'p-1' }, { kind: 'coda/work-environment@3', id: uuid(2) }],
  origin: { kind: 'git', repo: 'https://example.com/acme/envs.git', path: 'writing', ref: 'main', adoptedCommit: 'b'.repeat(40) },
  legacy: { environmentId: uuid(5) },
  local: {
    presets: [{ presetId: 'editor', binding: { agentRef: `coda://agents/${uuid(6)}`, model: 'gpt-x' } }],
    slots: [{ slot: 'board', record: { recordId: uuid(4) } }, { slot: 'folder', value: '/Users/me/notes' }],
    approved: {
      plugins: [{ plugin: 'drafts', source: npmLock }],
      grants: [{ plugin: 'drafts', protocol: 'drafts/doc@1', operation: 'write' }],
      slots: [{ slot: 'board', protocol: 'acme/board@1', operation: 'read' }],
    },
  },
};
const ex = (execution, rest = {}) => ({ name: 'x', config: { execution }, ...rest });
const manageView = { projection: 'manage', record, revision, spec: fullSpec, status: { state: 'active', setup: 'ready' }, parents: [{ kind: record.kind, id: uuid(9), name: 'research' }],
  below: [{ kind: 'coda/project@1', id: 'p-1', name: '写作', path: '/work/writing', empty: false }, { kind: record.kind, id: uuid(2), name: 'lib', fromManifest: true }],
  plugins: vectors.environmentPlugins.accepted, gaps: [], secrets: [{ slot: 'token', set: true }] };
// Agent candidates of a free environment: one ready, one down with its reason; then malformed ones.
const candidate = {
  agentRef: `coda://agents/${uuid(6)}`, runtime: { kind: 'coda/agent-runtime@1', holder: uuid(3), id: uuid(8) }, title: 'Codex', available: true,
  models: [{ id: 'gpt-x', efforts: [{ id: 'high' }] }], defaultModel: 'gpt-x',
};
const down = { ...candidate, available: false, reason: '未登录' };
const plain = { projection: 'use', record, revision, name: '写作', state: 'active', selectionMode: 'free', runtimes: [candidate, down] };
const seats = [{ presetId: 'editor', title: '编辑', available: true }, { presetId: 'writer', title: '写手', available: false, reason: 'unavailable' }];
const sealed = { projection: 'use', record, revision, name: '写作', state: 'active', selectionMode: 'preset', presets: seats, defaultPresetId: 'editor' };
const badCandidates = [
  without(candidate, 'agentRef'), { ...candidate, agentRef: 'codex' }, without(candidate, 'runtime'),
  { ...candidate, runtime: { ...candidate.runtime, kind: 'coda/agent@1' } }, { ...candidate, runtime: { ...candidate.runtime, extra: 1 } },
  without(candidate, 'title'), { ...candidate, available: 'yes' }, without(down, 'reason'), { ...candidate, models: [{ name: 'x' }] },
  { ...candidate, models: [{ id: 'gpt-x', efforts: [{ id: '' }] }] }, { ...candidate, efforts: [{ id: 'high', extra: true }] },
];
// [label, schema, valid values, invalid values]
function cases(label, schema, valid, invalid) {
  const validate = check(schema);
  for (const [index, value] of valid.entries()) assert.ok(validate(value), `${label} valid #${index}`);
  for (const [index, value] of invalid.entries()) assert.ok(!validate(value), `${label} invalid #${index}`);
}

test('a valid definition, kept apart from the core protocols, with no host flags', () => {
  assert.equal(definitionProblem(environment), null);
  assert.equal(environment.name, 'coda/work-environment@3');
  assert.equal(CORE_PROTOCOLS[environment.name], undefined);
  for (const key of ['local', 'listed', 'nativeOnly', 'codaOnly', 'spaceProjection', 'permissions', 'friendCapabilities', 'streams', 'resource'])
    assert.equal(environment[key], undefined, key);
  assert.deepEqual(Object.keys(environment.operations), ['get', 'save', 'set-plugin', 'mount', 'unmount', 'create', 'remove', 'bind', 'configure']);
  // One resource capability per operation.
  assert.deepEqual(Object.values(environment.resourceCapabilities).map(({ operations: [name] }) => name), Object.keys(environment.operations));
  // What a resend does again to the same end is not kept, nor so any secret in it; what makes something new, compares a revision or removes one that may be put back is.
  assert.equal(environment.operations.get.safe, true);
  for (const [name, { idempotent }] of Object.entries(environment.operations))
    assert.equal(idempotent, ['set-plugin', 'mount', 'unmount', 'configure'].includes(name) ? true : undefined, name);
});

test('get carries the one copy of the shared definitions (node scripts/sync-work-environment.mjs)', () => {
  assert.deepEqual(environment.operations.get.result.$defs, resultDefs(environment, common));
});

test('spec: a name, what is written of each plugin, what is mounted below', () => {
  const plugins = value => ({ name: 'x', config: { plugins: value } }), mounts = value => ({ name: 'x', mounts: value });
  const [project, child] = fullSpec.mounts, setting = item => plugins({ feishu: { settings: { 'feishu.x': item } } });
  cases('spec', environment.spec, [
    { name: '空白' }, { name: 'x', config: {} }, fullSpec, plugins(inherited), plugins({ memory: {} }), plugins({ memory: { enabled: false } }), mounts([]), mounts([child, project]),
    ...[{ value: null }, { value: ['a'] }, { secret: true }, { entries: {} }].map(setting),
    // no limit of its own on how many plugins a machine has
    plugins(Object.fromEntries(Array.from({ length: 100 }, (_, i) => ['p' + i, { enabled: true }]))),
  ], [
    without(fullSpec, 'name'), {}, { name: '  ' }, { name: 'a\nb' },
    // a bare value, a secret's text beside its flag, a flag that says nothing
    ...['egg', { value: 'x', secret: true }, { secret: false }, { secret: 'sk-live' }, { entries: { a: 1 } }, {}].map(setting),
    plugins({ memory: { enabled: null } }), plugins({ Memory: {} }), plugins({ memory: { tags: ['x'] } }), plugins([]), plugins({ feishu: { settings: { bad: { value: 1 } } } }),
    mounts([child, child]), mounts([project, { ...project, id: 'p-2' }]), mounts([{ ...child, kind: 'coda/work-environment@2' }]), mounts([{ ...child, holder: uuid(3) }]), mounts([{ ...project, path: '/x' }]), mounts([{ kind: 'coda/thread@1', id: 't-1' }]),
    // nothing says what kind of environment it is
    { name: 'x', fileSource: { kind: 'directory', project: 'p-1' } }, ex({ capabilities: { mode: 'explicit' } }), { name: 'x', tags: ['a'] }, { name: 'x', parents: [] },
    // the execution definition is in its own place
    { name: 'x', role: '你是编辑。' }, { name: 'x', legacy: { project: 'p-1' } }, { name: 'x', legacy: { environmentId: uuid(5), base: {} } },
  ]);
});

test('execution definition: secrets are declared by key alone, bindings live in local', () => {
  const { local, ...portable } = fullSpec, agentRef = `coda://agents/${uuid(6)}`;
  const slots = value => ex({ slots: [{ id: 'token', plugin: 'drafts', field: 'drafts.token', purpose: '令牌', ...value }] });
  cases('execution', environment.spec, [
    portable, ex({}), slots({}),
    { name: 'x', origin: { kind: 'directory', path: '/Users/me/env', adoptedDigest: digest } },
    ex({ selectionMode: 'free' }),
    ex({ selectionMode: 'preset', presets: [{ presetId: 'a', title: 'A' }], defaultPresetId: 'a' }),
  ], [
    // a secret value in a secret slot, or in a slot binding
    slots({ value: 'sk-live' }), slots({ secret: 'sk-live' }), { name: 'x', local: { slots: [{ slot: 'token', secret: 'sk-live' }] } },
    // presets qualify the agent, the local execution binding lives in local only
    ex({ presets: [{ presetId: 'a', title: 'A', agent: { agentRef } }] }), ex({ presets: [{ presetId: 'a', title: 'A', binding: { agentRef } }] }),
    { name: 'x', local: { presets: [{ presetId: 'a' }] } }, { name: 'x', local: { presets: [{ presetId: 'a', agentRef }] } }, { name: 'x', local: { presets: [{ presetId: 'a', binding: {} }] } },
    // a preset environment names its seats and the default one
    ex({ selectionMode: 'preset' }), ex({ selectionMode: 'preset', presets: [{ presetId: 'a', title: 'A' }] }),
    ex({ selectionMode: 'preset', defaultPresetId: 'a' }), ex({ selectionMode: 'preset', presets: [], defaultPresetId: 'a' }),
    ex({ plugins: [{ plugin: 'drafts', scope: 'private' }] }), ex({ plugins: [{ plugin: 'drafts', scope: 'machine', sharedFrom: uuid(3) }] }),
    ex({ capabilities: { allowedOperations: [{ protocol: 'coda/session@1', operation: 'post', recordId: uuid(4) }] } }),
    { name: 'x', origin: { kind: 'git', repo: 'https://example.com/a.git', path: '', ref: 'main' } },
    ex({ minimumIsolation: 'app-sealed' }),
  ]);
});

test('execution definition: the operations and private plugins an environment may hold, up to their limits', () => {
  const [grant] = vectors.allowedOperations, full = Array.from({ length: 32 }, (_, i) => ({ ...grant, operation: 'op-' + i }));
  const allowing = allowedOperations => ex({ capabilities: { allowedOperations } });
  cases('allowedOperations', environment.spec, [[], vectors.allowedOperations, full].map(allowing),
    [...vectors.invalidOperations, [...full, grant], [{ ...grant, protocol: 'notes/notebook@0' }], ...Object.keys(grant).map(key => [without(grant, key)])].map(allowing));
  const gitLock = { kind: 'git', repo: 'https://example.org/plugins.git', path: 'tools/mail', commit: 'a'.repeat(40) };
  const locked = source => ex({ plugins: [{ plugin: 'mail', scope: 'private', source }] });
  cases('plugin locks', environment.spec, [locked(npmLock), ...['', 'one', '.hidden/a-b'].map(path => locked({ ...gitLock, path }))], [
    { version: 'latest' }, { integrity: 'sha512-invalid' }, { path: '' }, { kind: 'local' },
  ].map(patch => locked({ ...npmLock, ...patch })).concat([
    ...['.', '..', '../a', './a', 'a/..', 'a/.', 'a/b/c', '/a', 'a/', 'a\\b'].map(path => ({ path })), { commit: 'main' },
    ...['http://host/x', 'https://user@host/x', 'https://user:pass@host/x', 'https://host/x y', 'https://host/x?y', 'https://host/x#y', 'https://host/x\0'].map(repo => ({ repo })),
  ].map(patch => locked({ ...gitLock, ...patch }))));
  const own = { plugin: 'mail', protocol: 'mail/box@1', operation: 'read' };
  const granting = grants => ex({ plugins: locked(gitLock).config.execution.plugins, capabilities: { grants } });
  cases('plugin grants', environment.spec, [granting([own, { ...own, recordId: grant.recordId }])],
    [[own, own], [{ ...own, protocol: 'coda/thread@1' }], [{ ...own, protocol: 'remote-exec/machine@2' }]].map(granting));
  cases('the rest', environment.spec, [ex({ harness: { minimumIsolation: 'os-sandbox' } })],
    [{ harness: { minimumIsolation: 'none' } }, { preferredAgents: ['codex', 'codex'] }, { settings: { notes: { bad: true } } }, { secrets: [] }, { credentials: {} }].map(value => ex(value)));
});

test('status: state and setup alone', () => {
  cases('status', environment.status, [{ state: 'active' }, { state: 'retired' }, { state: 'disabled', setup: 'incomplete' }],
    [{}, { state: 'deleted' }, { state: 'active', setup: 'partial' }, { state: 'active', drafts: [] }, { state: 'active', publication: {} }]);
});

test('get(manage): the definition, both sides of it and each plugin as it is, ready to draw, secrets only as set', () => {
  const { get } = environment.operations, bare = { ...manageView, spec: { name: '空白' }, status: { state: 'disabled' }, parents: [], below: [], plugins: [], secrets: [] };
  cases('get input', get.input, [{ projection: 'use' }, { projection: 'manage' }, { projection: 'manage', plugin: 'feishu' }],
    [{}, { projection: 'full' }, { projection: 'use', plugin: 'feishu' }, { projection: 'manage', plugin: '' }, { projection: 'use', requestId: 'r-1' }]);
  const [parent] = manageView.parents;
  cases('get(manage)', get.result, [manageView, bare, { ...bare, machine: true }], [
    ...['revision', 'spec', 'status', 'gaps', 'secrets', 'parents', 'below', 'plugins'].map(key => without(manageView, key)),
    { ...manageView, projection: 'use' }, { ...manageView, record: { kind: 'coda/work-environment@2', id: uuid(1) } }, { ...manageView, machine: false },
    { ...manageView, spec: without(fullSpec, 'name') }, { ...manageView, status: { state: 'deleted' } },
    { ...manageView, secrets: [{ slot: 'token', set: true, value: 'sk-live' }] }, { ...manageView, secrets: [{ slot: 'token', value: 'sk-live' }] },
    { ...manageView, secrets: [{ slot: 'token', set: 'yes' }] }, { ...manageView, gaps: [{ kind: 'secret', id: 'token', value: 'sk-live' }] },
    { ...manageView, parents: [without(parent, 'name')] }, { ...manageView, parents: [{ kind: 'coda/project@1', id: 'p-1', name: 'x', path: '/x', empty: false }] },
    { ...manageView, extra: true }, { ...manageView, runtimes: [candidate] },
  ]);
});

test('get(manage): plugins, one plugin and the listed rows hold to the shared vectors', () => {
  const { get, 'set-plugin': set } = environment.operations;
  const one = plugin => ({ projection: 'manage', record, revision, plugin });
  const rows = new Ajv({ strict: true, allowUnionTypes: true }).addSchema(common).getSchema(common.$id + '#/$defs/environmentRow');
  for (const [name, check, wrap] of [
    ['environmentPlugins', ajv.compile(get.result), plugin => ({ ...manageView, plugins: [plugin] })],
    ['pluginDetails', ajv.compile(get.result), one],
    ['setPluginInputs', ajv.compile(set.input), input => input],
    ['workspaces', ajv.compile(get.result), workspace => ({ ...plain, workspace })],
    ['environmentRows', rows, row => row],
  ]) {
    for (const [index, value] of vectors[name].accepted.entries()) assert.ok(check(wrap(value)), `${name} #${index}`);
    for (const [label, value] of Object.entries(vectors[name].rejected)) assert.ok(!check(wrap(value)), `${name} ${label}`);
  }
  // One plugin is all there is beside the record: no definition, no plugin list.
  cases('get(manage, plugin)', get.result, [], [{ ...manageView, plugin: vectors.pluginDetails.accepted[0] }, without(one(vectors.pluginDetails.accepted[0]), 'revision')]);
  // The rows make one tree of one machine: whatever is below is a row of it or a directory, named alike.
  const { accepted } = vectors.environmentRows, byId = new Map(accepted.map(row => [row.record.id, row]));
  assert.equal(accepted.filter(row => row.machine).length, 1);
  for (const { below } of accepted) for (const { kind, id, name } of below) if (kind === environment.name) assert.equal(byId.get(id).name, name);
  // Where each opens: its own directory; else, active, itself with a definition to run, the one directory below it, itself for none, or how many there are.
  const directories = ({ below }) => new Set(below.flatMap(({ kind, id }) => kind === environment.name ? [...directories(byId.get(id))] : [id]));
  for (const row of accepted) {
    const own = row.below.find(({ kind }) => kind !== environment.name), all = [...directories(row)], at = id => ({ opens: { kind: 'coda/project@1', id } });
    const expected = own ? at(own.id) : row.state !== 'active' ? {} : row.setup || !all.length ? { opens: row.record } : all.length === 1 ? at(all[0]) : { gathers: all.length };
    assert.deepEqual({ ...(row.opens ? { opens: row.opens } : {}), ...(row.gathers ? { gathers: row.gathers } : {}) }, expected, row.name);
  }
});

test('the snapshot and the changes carry the environments, and each directory names its own', () => {
  const client = new Ajv({ strict: true, allowUnionTypes: true }).addSchema(common);
  const [snapshot, changes] = ['snapshot', 'changes'].map(id => client.compile(http.operations.find(op => op.id === id).response.schema));
  const { accepted, rejected } = vectors.environmentRows, listed = { epoch: 'e', revision: 1, itemCursor: 0, threads: [] }, changed = { epoch: 'e', revision: 2 };
  assert.ok(snapshot({ ...listed, environments: accepted }));
  assert.ok(changes({ ...changed, sections: { environments: accepted }, records: { 'coda/work-environment@3': [uuid(1)] } }));
  for (const row of Object.values(rejected)) assert.ok(!snapshot({ ...listed, environments: [row] }) && !changes({ ...changed, sections: { environments: [row] } }));
  const project = { id: 'p-1', environment: record, plugins: ['workflows'] };
  assert.ok(snapshot({ ...listed, projects: [project, { id: 'p-2', ephemeral: true, plugins: [] }, { id: 'p-3' }] }));
  for (const bad of [{ environment: record.id }, { environment: { ...record, kind: 'coda/work-environment@2' } }, { plugins: [{ id: 'workflows' }] }, { plugins: ['a', 'a'] }])
    assert.ok(!snapshot({ ...listed, projects: [{ ...project, ...bad }] }), JSON.stringify(bad));
  const { environments, projects } = http.operations.find(op => op.id === 'snapshot').examples.find(e => e.response.body?.environments).response.body;
  for (const { id, environment: own } of projects.filter(row => row.environment && !row.ephemeral)) {
    const row = environments.find(each => each.record.id === own.id);
    assert.deepEqual([row.opens.id, row.below[0].id], [id, id]);
  }
  // A composition expanded from an environment names it, and has its name.
  const expanded = projects.find(row => row.ephemeral && row.environment), of = environments.find(each => each.record.id === expanded.environment.id);
  assert.deepEqual([of.name, of.gathers, of.opens], [expanded.name, 2, undefined]);
});

test('get(manage) may list the Agents each seat may be bound to, off an inactive environment too; get(use) never does', () => {
  const { accepted, rejected } = vectors.seatAgents, { get } = environment.operations;
  cases('get(manage) seatAgents', get.result, accepted.flatMap(seatAgents => [{ ...manageView, seatAgents },
    { ...manageView, status: { state: 'disabled', setup: 'incomplete' }, gaps: [{ kind: 'preset', id: 'editor' }], seatAgents }]),
  Object.values(rejected).map(seatAgents => ({ ...manageView, seatAgents })));
  cases('get(use)', get.result, [plain, sealed], accepted.flatMap(seatAgents => [{ ...plain, seatAgents }, { ...sealed, seatAgents }]));
  // Only of an environment of seats.
  const [seatAgents] = accepted;
  cases('get(manage) without seats', get.result, [{ ...manageView, spec: { name: '写作' } }],
    [[], seatAgents].flatMap(value => [{ name: '写作' }, ex({}), ex({ selectionMode: 'free' })].map(spec => ({ ...manageView, spec, seatAgents: value }))));
  // An Agent's catalog is the one shape a free environment's candidates have.
  const { seatAgent: { properties }, runtimeChoice } = get.result.$defs;
  for (const key of ['agentRef', 'title', 'models', 'defaultModel', 'efforts']) assert.deepEqual(properties[key], runtimeChoice.properties[key], key);
});

test('get(use): the workspace of an environment gathering directories, of one active and with no seats alone', () => {
  const [workspace] = vectors.workspaces.accepted;
  cases('get(use) workspace', environment.operations.get.result, [{ ...plain, workspace }],
    [{ ...sealed, workspace }, { ...plain, state: 'disabled', runtimes: [], workspace }, { ...manageView, workspace }]);
});

test('get(use): what a session is started by, Agent candidates or seats, never the definition', () => {
  cases('get(use)', environment.operations.get.result, [
    plain, { ...plain, legacy: { environmentId: uuid(5) } }, { ...sealed, legacy: { environmentId: uuid(5) } }, sealed, { ...sealed, icon: 'pencil', setup: 'incomplete' },
    { ...plain, runtimes: [] }, { ...plain, state: 'retired', runtimes: [down] },
    { ...plain, runtimes: [{ ...candidate, ...vectors.probing }, { ...candidate, defaultModel: '' }, { ...down, defaultModel: 'stale' }] },
  ], [
    ...[plain, sealed].flatMap(view => [{ ...view, spec: { name: '写作' } }, { ...view, config: {} }, { ...view, gaps: [] }, { ...view, below: [] }, without(view, 'name'), without(view, 'state'), without(view, 'selectionMode')]),
    // neither, or both
    without(plain, 'runtimes'), { ...plain, presets: seats, defaultPresetId: 'editor' }, { ...sealed, runtimes: [candidate] }, { ...sealed, runtimes: [] },
    // a preset row gives seat summaries and the default seat only
    without(sealed, 'defaultPresetId'), without(sealed, 'presets'), { ...sealed, presets: [] },
    { ...sealed, presets: [{ ...seats[0], role: '你是编辑。' }] }, { ...sealed, presets: [{ ...seats[0], binding: { agentRef: `coda://agents/${uuid(6)}` } }] },
    { ...sealed, presets: [{ ...seats[0], model: 'gpt-x' }] }, { ...sealed, presets: [{ presetId: 'writer', title: '写手', available: false }] }, { ...sealed, selectionMode: 'free' },
    // candidates: well formed, none available off an inactive environment
    ...badCandidates.map(bad => ({ ...plain, runtimes: [bad] })), { ...plain, runtimes: candidate }, { ...plain, state: 'disabled', runtimes: [candidate] },
  ]);
});

test('writes answer the revision; those over a whole definition or a binding say which one they are of', () => {
  const { save, bind, configure, create, remove, mount, unmount, 'set-plugin': set } = environment.operations;
  cases('save input', save.input, [{ expectedRevision: revision, spec: fullSpec }],
    [{ spec: fullSpec }, { expectedRevision: revision }, { expectedRevision: null, spec: fullSpec }, { expectedRevision: revision, draftId: uuid(7), digest }]);
  const binding = { agentRef: `coda://agents/${uuid(6)}`, effort: 'high' };
  cases('bind input', bind.input, [
    { expectedRevision: revision, presets: [{ presetId: 'editor', binding }] },
    { expectedRevision: revision, presets: [{ presetId: 'editor', binding: null }], slots: [{ slot: 'board', record: null }, { slot: 'folder', value: null }] },
    { expectedRevision: revision, slots: [{ slot: 'board', record: { recordId: uuid(4), holder: uuid(3) } }] },
  ], [
    { presets: [{ presetId: 'editor', binding }] }, { expectedRevision: revision },
    { expectedRevision: revision, presets: [{ presetId: 'editor', binding: { model: 'x' } }] },
    { expectedRevision: revision, slots: [{ slot: 'token', secret: 'sk-live' }] }, { expectedRevision: revision, slots: [{ slot: 'board', record: null, value: 'x' }] },
  ]);
  for (const [name, { result }] of Object.entries({ save, bind, set, mount, unmount })) cases(name + ' result', result, [{ revision }], [{}, { revision, spec: fullSpec }]);
  cases('configure input', configure.input, [{ state: 'disabled' }, { state: 'active' }], [{}, { state: 'retired' }]);
  cases('configure result', configure.result, [{ revision, state: 'disabled' }], [{ revision, state: 'retired' }, { state: 'active' }]);
  const other = { ...record, id: uuid(2) }, project = { kind: 'coda/project@1', id: 'p-1' };
  cases('mount input', mount.input, [{ record }, { record, before: other }], [{}, { record: project }, { record, before: project }, { record, before: null }, { record: { ...record, holder: uuid(3) } }]);
  cases('unmount input', unmount.input, [{ record }], [{}, { record: project }]);
  cases('create input', create.input, [{ name: '新' }, { name: '新', icon: 'star', config: fullSpec.config, origin: fullSpec.origin, state: 'disabled' }],
    [{}, { name: ' ' }, { name: '新', state: 'retired' }, { name: '新', mounts: [] }, { name: '新', legacy: fullSpec.legacy }, { name: '新', local: {} }]);
  cases('create result', create.result, [{ record, revision }], [{ record }, { revision }]);
  cases('remove input', remove.input, [{}], [{ files: true }]);
  cases('remove result', remove.result, [{ revision, state: 'retired' }], [{ revision, state: 'disabled' }, { revision }]);
});

test('an old reference names the environment it became', () => {
  const { legacy, same, different } = vectors.environmentReferences;
  for (const [pairs, expected] of [[same, true], [different, false]]) for (const [a, b] of pairs) {
    assert.equal(sameWorkEnvironment(a, b, legacy), expected, JSON.stringify([a, b]));
    assert.equal(sameWorkEnvironment(b, a, legacy), expected, JSON.stringify([b, a]));
  }
  // Not knowing the old IDs, an @1 reference is only itself.
  assert.ok(!sameWorkEnvironment(...same.find(([{ kind }, other]) => kind.endsWith('@1') && other.kind.endsWith('@3'))));
});

test('record semantics', () => {
  const problem = spec => workEnvironmentRecordProblem({ spec, status: { state: 'active' } }, { holder: uuid(3) });
  assert.equal(problem(fullSpec), null);
  assert.equal(problem({ name: '空白' }), null);
  const { local, ...rest } = fullSpec;
  const run = change => ({ ...fullSpec, config: { ...fullSpec.config, execution: { ...fullExecution, ...change } } });
  const at = (path, value) => ({ ...rest, local: { ...local, [path]: value } });
  const secret = { slot: 'token', value: 'sk-live' };
  // the schema takes a value binding; only the declaration tells token is a secret slot
  assert.ok(check(environment.spec)(at('slots', [...local.slots, secret])));
  for (const [spec, expected] of [
    [at('slots', [...local.slots, secret]), '密文槽位不能绑定，值只经只写通道'],
    [at('slots', [...local.slots, { slot: 'token', record: { recordId: uuid(4) } }]), '密文槽位不能绑定，值只经只写通道'],
    [run({ defaultPresetId: 'writer' }), '默认席位不存在'],
    [run({ presets: [...fullExecution.presets, { presetId: 'editor', title: '另一个编辑' }] }), '重复的席位 ID'],
    [{ ...rest, config: { execution: { ...fullExecution, selectionMode: 'free', defaultPresetId: undefined } } }, 'free 环境不能带成品席位'],
    [run({ plugins: [...fullExecution.plugins, { plugin: 'notes', scope: 'private', source: npmLock }] }), '重复的环境插件 ID'],
    [run({ slots: [...fullExecution.slots, { id: 'key', plugin: 'ghost', field: 'ghost.key', purpose: '钥匙' }] }), '槽位引用了未绑定的插件'],
    [run({ settings: { ...fullExecution.settings, drafts: { 'drafts.token': 'sk-live' } } }), '密文槽位不能写进普通设置'],
    [run({ settings: { ghost: {} } }), '设置引用了未声明的插件'],
    [run({ settings: { notes: { 'notes.root': '/tmp' } } }), '设置槽位的取值只在 local.slots'],
    [run({ presets: [{ ...fullExecution.presets[0], tools: { slots: ['folder'] } }] }), '席位工具子集超出环境范围'],
    [at('slots', [{ slot: 'board', value: 'x' }]), '槽位绑定与槽位类型不符'],
    [at('slots', [{ slot: 'ghost', value: 'x' }]), '绑定的槽位不存在'],
    [at('slots', [...local.slots, { slot: 'board', record: { recordId: uuid(5) } }]), '重复的绑定目标'],
    [at('slots', [{ slot: 'board', record: { recordId: uuid(4), holder: uuid(9) } }, local.slots[1]]), '记录槽位只能绑定本机持有的记录'],
    [at('presets', [{ presetId: 'writer', binding: local.presets[0].binding }]), '绑定的席位不存在'],
    [run({ capabilities: { ...fullExecution.capabilities, allowedOperations: [] } }), '已绑定的记录槽位未物化进 allowedOperations'],
    [run({ capabilities: { ...fullExecution.capabilities, allowedOperations: [...fullExecution.capabilities.allowedOperations, { protocol: 'acme/board@1', operation: 'write', recordId: uuid(4) }] } }),
      'Git 来源环境的 allowedOperations 只能来自记录槽位绑定'],
    [run({ capabilities: { ...fullExecution.capabilities, grants: [{ ...fullExecution.capabilities.grants[0], recordId: uuid(4) }] } }), 'Git 来源环境的插件授权不能指定 recordId'],
    [at('approved', undefined), 'Git 来源环境缺少批准上限'],
    [at('approved', { ...local.approved, grants: [] }), '采用的配方超出机主批准上限'],
    [at('approved', { ...local.approved, plugins: [] }), '采用的配方超出机主批准上限'],
    [{ ...fullSpec, origin: { ...fullSpec.origin, repo: 'https://[:::]/a' } }, 'Git 仓库地址无效'],
    [ex({ plugins: [{ plugin: 'mail', scope: 'private', source: { kind: 'git', repo: 'https://host:99999/x', path: '', commit: 'a'.repeat(40) } }] }), 'Git 仓库地址无效'],
  ]) assert.equal(problem(JSON.parse(JSON.stringify(spec))), expected);
  assert.match(workEnvironmentRecordProblem({ spec: ex({ selectionMode: 'preset' }) }), /^spec/);
  assert.match(workEnvironmentRecordProblem({ spec: { name: 'x' }, status: { state: 'deleted' } }), /^status/);
});
