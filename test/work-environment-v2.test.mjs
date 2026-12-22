// coda/work-environment@2 and its anchor coda/environment-manager@1: the record model and the operations, valid and invalid.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import {
  CORE_PROTOCOLS, ENVIRONMENT_MANAGER_PROTOCOL as manager, WORK_ENVIRONMENT_V2_PROTOCOL as v2,
  definitionProblem,
} from '@coda-console/protocol/protocol';
import { workEnvironmentV2RecordProblem } from '@coda-console/protocol/validate';
import { managed, runtimeChoice, sharedDefs } from '../scripts/sync-work-environment-v2.mjs';
import vectors from '../vectors/work-environment.json' with { type: 'json' };

// The configuration the host compiles a protocol's schemas with (backend/src/components/protocols/types.mjs).
const ajv = new Ajv({ allErrors: true, addUsedSchema: false, strict: true, strictTypes: false, strictRequired: false, allowUnionTypes: true });
const check = schema => { const validate = ajv.compile(schema); return value => validate(value); };
const uuid = n => `0000000${n}-0000-4000-8000-00000000000${n}`;
const revision = '12:3', requestId = 'r-1';
const digest = `sha256:${'a'.repeat(64)}`;
const record = { kind: 'coda/work-environment@2', id: uuid(1) };
const npmLock = { kind: 'npm', package: '@acme/drafts', version: '1.2.3', integrity: `sha512-${'A'.repeat(86)}==` };
const without = (value, key) => Object.fromEntries(Object.entries(value).filter(([k]) => k !== key));

const fullSpec = {
  name: '写作', icon: 'pencil',
  fileSource: { kind: 'directory', project: uuid(2) },
  plugins: [
    { plugin: 'notes', scope: 'machine' },
    { plugin: 'drafts', scope: 'private', source: npmLock },
    { plugin: 'shared-tool', sharedFrom: uuid(3) },
  ],
  capabilities: {
    mode: 'explicit',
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
  origin: { kind: 'git', repo: 'https://example.com/acme/envs.git', path: 'writing', ref: 'main', adoptedCommit: 'b'.repeat(40) },
  legacy: { environmentId: uuid(5), base: { legacy: '3:1', migrated: revision } },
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
const manageView = { projection: 'manage', record, revision, spec: fullSpec, status: { state: 'active', setup: 'ready' }, gaps: [], secrets: [{ slot: 'token', set: true }] };
// Agent candidates of a free environment: one ready, one down with its reason; then malformed ones.
const candidate = {
  agentRef: `coda://agents/${uuid(6)}`, runtime: { kind: 'coda/agent-runtime@1', holder: uuid(3), id: uuid(8) }, title: 'Codex', available: true,
  models: [{ id: 'gpt-x', efforts: [{ id: 'high' }] }], defaultModel: 'gpt-x',
};
const down = { ...candidate, available: false, reason: '未登录' };
const badCandidates = [
  without(candidate, 'agentRef'), { ...candidate, agentRef: 'codex' }, without(candidate, 'runtime'),
  { ...candidate, runtime: { ...candidate.runtime, kind: 'coda/agent@1' } }, { ...candidate, runtime: { ...candidate.runtime, extra: 1 } },
  without(candidate, 'title'), { ...candidate, available: 'yes' }, without(down, 'reason'), { ...candidate, models: [{ name: 'x' }] },
  { ...candidate, models: [{ id: 'gpt-x', efforts: [{ id: '' }] }] }, { ...candidate, efforts: [{ id: 'high', extra: true }] },
];
// What both save inputs refuse whatever their expectedRevision: a full spec and a draft at once, or half a draft.
const mixed = spec => [{ spec, draftId: uuid(7) }, { spec, digest }, { spec, draftId: uuid(7), digest }, { draftId: uuid(7) }, { digest }];

// [label, schema, valid values, invalid values]
function cases(label, schema, valid, invalid) {
  const validate = check(schema);
  for (const [index, value] of valid.entries()) assert.ok(validate(value), `${label} valid #${index}`);
  for (const [index, value] of invalid.entries()) assert.ok(!validate(value), `${label} invalid #${index}`);
}

test('both kinds are valid definitions, kept apart from the core protocols, with no host flags', () => {
  for (const definition of [v2, manager]) {
    assert.equal(definitionProblem(definition), null);
    assert.equal(CORE_PROTOCOLS[definition.name], undefined);
    for (const key of ['local', 'listed', 'nativeOnly', 'codaOnly', 'spaceProjection', 'permissions', 'friendCapabilities', 'streams', 'resource'])
      assert.equal(definition[key], undefined, `${definition.name} ${key}`);
    for (const operation of Object.values(definition.operations)) assert.equal(operation.codaOnly, undefined);
  }
  assert.equal(v2.name, 'coda/work-environment@2');
  assert.equal(manager.name, 'coda/environment-manager@1');
  assert.deepEqual(Object.keys(manager.operations), ['list', 'draft', 'save', 'migrate']);
  assert.deepEqual(Object.keys(v2.operations), ['get', 'draft', 'save', 'bind', 'configure', 'retire', 'admit']);
});

test('one resource capability per outward operation, none for admit or migrate', () => {
  for (const definition of [v2, manager]) {
    const covered = Object.values(definition.resourceCapabilities).map(({ operations: [name] }) => name);
    const outward = Object.keys(definition.operations).filter(name => name !== 'admit' && name !== 'migrate');
    assert.deepEqual(covered.toSorted(), outward.toSorted(), definition.name);
  }
  assert.deepEqual(Object.keys(v2.resourceCapabilities),
    ['read-environment', 'draft-environment', 'save-environment', 'bind-environment', 'configure-environment', 'retire-environment']);
  assert.deepEqual(Object.keys(manager.resourceCapabilities), ['list-environments', 'draft-new-environment', 'create-environment']);
  for (const name of ['get', 'admit']) assert.equal(v2.operations[name].safe, true);
  assert.equal(manager.operations.list.safe, true);
});

test('@2 spec: only name is required, secrets are declared by key alone, file source is one of three', () => {
  const { local, ...portable } = fullSpec;
  cases('spec', v2.spec, [
    { name: '空白' }, fullSpec, portable,
    { name: 'x', fileSource: { kind: 'composition', project: 'p-1' } },
    { name: 'x', capabilities: { mode: 'directory' } },
    { name: 'x', origin: { kind: 'directory', path: '/Users/me/env', adoptedDigest: digest } },
    { name: 'x', legacy: { project: 'p-1' } },
    { name: 'x', selectionMode: 'free' },
    { name: 'x', selectionMode: 'preset', presets: [{ presetId: 'a', title: 'A' }], defaultPresetId: 'a' },
  ], [
    without(fullSpec, 'name'), {}, { name: '  ' }, { name: 'a\nb' },
    // a secret value in a secret slot, or in a slot binding
    { name: 'x', slots: [{ id: 'token', plugin: 'drafts', field: 'drafts.token', purpose: '令牌', value: 'sk-live' }] },
    { name: 'x', slots: [{ id: 'token', plugin: 'drafts', field: 'drafts.token', purpose: '令牌', secret: 'sk-live' }] },
    { name: 'x', local: { slots: [{ slot: 'token', secret: 'sk-live' }] } },
    // file source
    { name: 'x', fileSource: { kind: 'git', project: 'p-1' } },
    { name: 'x', fileSource: { kind: 'none' } },
    { name: 'x', fileSource: { kind: 'directory' } },
    { name: 'x', fileSource: { kind: 'directory', project: 'p-1', path: '/tmp' } },
    // presets qualify the agent, the local execution binding lives in local only
    { name: 'x', presets: [{ presetId: 'a', title: 'A', agent: { agentRef: `coda://agents/${uuid(6)}` } }] },
    { name: 'x', presets: [{ presetId: 'a', title: 'A', binding: { agentRef: `coda://agents/${uuid(6)}` } }] },
    { name: 'x', local: { presets: [{ presetId: 'a' }] } },
    { name: 'x', local: { presets: [{ presetId: 'a', agentRef: `coda://agents/${uuid(6)}` }] } },
    { name: 'x', local: { presets: [{ presetId: 'a', binding: {} }] } },
    // a preset environment names its seats and the default one
    { name: 'x', selectionMode: 'preset' },
    { name: 'x', selectionMode: 'preset', presets: [{ presetId: 'a', title: 'A' }] },
    { name: 'x', selectionMode: 'preset', defaultPresetId: 'a' },
    { name: 'x', selectionMode: 'preset', presets: [], defaultPresetId: 'a' },
    { name: 'x', plugins: [{ plugin: 'drafts', scope: 'private' }] },
    { name: 'x', plugins: [{ plugin: 'drafts', scope: 'machine', sharedFrom: uuid(3) }] },
    { name: 'x', capabilities: { mode: 'tags' } },
    { name: 'x', capabilities: { mode: 'explicit', allowedOperations: [{ protocol: 'coda/session@1', operation: 'post', recordId: uuid(4) }] } },
    { name: 'x', origin: { kind: 'git', repo: 'https://example.com/a.git', path: '', ref: 'main' } },
    { name: 'x', legacy: { environmentId: uuid(5), project: 'p-1' } },
    { name: 'x', legacy: {} },
    { name: 'x', minimumIsolation: 'app-sealed' },
  ]);
});

test('@2 spec: the operations and private plugins an environment may hold, up to their limits', () => {
  const [grant] = vectors.allowedOperations, full = Array.from({ length: 32 }, (_, i) => ({ ...grant, operation: 'op-' + i }));
  const allowing = allowedOperations => ({ name: 'x', capabilities: { mode: 'explicit', allowedOperations } });
  cases('allowedOperations', v2.spec, [[], vectors.allowedOperations, full].map(allowing),
    [...vectors.invalidOperations, [...full, grant], [{ ...grant, protocol: 'notes/notebook@0' }], ...Object.keys(grant).map(key => [without(grant, key)])].map(allowing));
  const gitLock = { kind: 'git', repo: 'https://example.org/plugins.git', path: 'tools/mail', commit: 'a'.repeat(40) };
  const locked = source => ({ name: 'x', plugins: [{ plugin: 'mail', scope: 'private', source }] });
  cases('plugin locks', v2.spec, [locked(npmLock), ...['', 'one', '.hidden/a-b'].map(path => locked({ ...gitLock, path }))], [
    { version: 'latest' }, { integrity: 'sha512-invalid' }, { path: '' }, { kind: 'local' },
  ].map(patch => locked({ ...npmLock, ...patch })).concat([
    ...['.', '..', '../a', './a', 'a/..', 'a/.', 'a/b/c', '/a', 'a/', 'a\\b'].map(path => ({ path })), { commit: 'main' },
    ...['http://host/x', 'https://user@host/x', 'https://user:pass@host/x', 'https://host/x y', 'https://host/x?y', 'https://host/x#y', 'https://host/x\0'].map(repo => ({ repo })),
  ].map(patch => locked({ ...gitLock, ...patch }))));
  const own = { plugin: 'mail', protocol: 'mail/box@1', operation: 'read' };
  const granting = grants => ({ name: 'x', plugins: locked(gitLock).plugins, capabilities: { mode: 'explicit', grants } });
  cases('plugin grants', v2.spec, [granting([own, { ...own, recordId: grant.recordId }])],
    [[own, own], [{ ...own, protocol: 'coda/thread@1' }], [{ ...own, protocol: 'remote-exec/machine@2' }]].map(granting));
  cases('the rest', v2.spec, [{ name: 'x', harness: { minimumIsolation: 'os-sandbox' } }],
    [{ name: 'x', harness: { minimumIsolation: 'none' } }, { name: 'x', preferredAgents: ['codex', 'codex'] }, { name: 'x', settings: { notes: { bad: true } } },
      { name: 'x', secrets: [] }, { name: 'x', credentials: {} }]);
});

test('@2 status: state, setup, draft summaries and publication', () => {
  cases('status', v2.status, [
    { state: 'active' }, { state: 'retired' },
    { state: 'disabled', setup: 'incomplete', drafts: [{ draftId: uuid(7), digest, source: 'editor', base: revision, createdAt: 1 }], publication: { commit: 'd'.repeat(40), publishedAt: 2 } },
  ], [
    {}, { state: 'deleted' }, { state: 'active', setup: 'partial' }, { state: 'active', sync: {} },
    { state: 'active', drafts: [{ draftId: uuid(7), digest, source: 'stranger', createdAt: 1 }] },
    { state: 'active', drafts: [{ draftId: uuid(7), source: 'editor', createdAt: 1 }] },
  ]);
});

test('anchor record is empty', () => {
  cases('manager spec', manager.spec, [{}], [{ name: 'x' }]);
  cases('manager status', manager.status, [{}], [{ count: 1 }]);
});

test('anchor list, draft and save', () => {
  const { list, draft, save } = manager.operations;
  cases('list input', list.input, [
    { projection: 'use' }, { projection: 'manage', fileSource: { kind: 'none' } }, { projection: 'manage', fileSource: { kind: 'directory', project: 'p-1' } },
  ], [{}, { projection: 'all' }, { projection: 'use', fileSource: { kind: 'none', project: 'p-1' } }, { projection: 'use', fileSource: { kind: 'git' } }]);
  const row = { record, revision, name: '写作', state: 'active' };
  cases('list result', list.result, [
    { environments: [] },
    { environments: [row, { ...row, setup: 'incomplete', fileSource: { kind: 'directory', project: 'p-1' } }] },
    { environments: [{ ...row, presets: [{ presetId: 'editor', title: '编辑', available: false, reason: 'setup-incomplete' }] }] },
    { environments: [{ ...row, runtimes: [{ ...candidate, ...vectors.probing }, { ...candidate, defaultModel: '' }, { ...down, defaultModel: 'stale' }] }] },
    { environments: [{ ...row, runtimes: [candidate, down] }, { ...row, runtimes: [] }, { ...row, state: 'disabled', runtimes: [down] }] },
  ], [
    {}, { environments: [without(row, 'revision')] }, { environments: [{ ...row, record: { kind: 'coda/work-environment@1', id: uuid(1) } }] },
    { environments: [{ ...row, presets: [{ presetId: 'editor', title: '编辑', available: false }] }] },
    { environments: [{ ...row, presets: [{ presetId: 'editor', title: '编辑', available: true, model: 'gpt-x' }] }] },
    ...badCandidates.map(bad => ({ environments: [{ ...row, runtimes: [bad] }] })),
    { environments: [{ ...row, runtimes: {} }] },
    // a preset row carries no candidates, and an inactive environment none available
    { environments: [{ ...row, presets: [{ presetId: 'editor', title: '编辑', available: true }], runtimes: [candidate] }] },
    { environments: [{ ...row, state: 'disabled', runtimes: [candidate] }] },
  ]);
  assert.deepEqual(list.result.$defs, { runtimeChoice }, 'list: node scripts/sync-work-environment-v2.mjs');
  cases('anchor draft input', draft.input, [{ requestId, spec: { name: '新' } }], [{ spec: { name: '新' } }, { requestId }, { requestId, spec: { name: '新' }, base: revision }]);
  cases('anchor draft result', draft.result, [{ draftId: uuid(7), digest, changes: [{ path: 'name', change: 'added' }] }],
    [{ draftId: uuid(7), digest }, { draftId: 'd', digest, changes: [] }, { draftId: uuid(7), digest, changes: [{ path: 'name', change: 'moved' }] }]);
  cases('anchor save input', save.input, [
    { requestId, expectedRevision: null, draftId: uuid(7), digest, state: 'disabled' },
    { requestId, expectedRevision: null, spec: { name: '新' } }, { requestId, expectedRevision: null, draftId: uuid(7), digest },
  ], [
    { requestId, expectedRevision: null, spec: { name: '新' }, state: 'retired' },
    { expectedRevision: null, spec: { name: '新' } }, { requestId, spec: { name: '新' } }, { requestId, expectedRevision: revision, spec: { name: '新' } },
    { requestId, expectedRevision: null }, { requestId, expectedRevision: null, spec: { name: '新' }, draftId: uuid(7), digest },
    ...mixed({ name: '新' }).map(value => ({ requestId, expectedRevision: null, ...value })),
  ]);
});

test('get(manage), @2 save and anchor save answer the one manage view, secrets only as set', () => {
  const exits = { 'get(manage)': v2.operations.get.result, '@2 save': v2.operations.save.result, 'anchor save': manager.operations.save.result };
  const shared = sharedDefs(v2);
  for (const [label, schema] of Object.entries(exits)) {
    assert.deepEqual(schema.$defs, shared, `${label}: node scripts/sync-work-environment-v2.mjs`);
    cases(label, schema, [manageView, { ...manageView, spec: { name: '空白' }, status: { state: 'disabled' }, secrets: [] }], [
      without(manageView, 'revision'), without(manageView, 'spec'), without(manageView, 'status'), without(manageView, 'gaps'), without(manageView, 'secrets'),
      { ...manageView, projection: 'use' },
      { ...manageView, record: { kind: 'coda/work-environment@1', id: uuid(1) } },
      { ...manageView, spec: without(fullSpec, 'name') },
      { ...manageView, spec: { name: 'x', slots: [{ id: 'token', plugin: 'drafts', field: 'drafts.token', purpose: '令牌', value: 'sk-live' }] } },
      { ...manageView, status: { state: 'deleted' } },
      { ...manageView, secrets: [{ slot: 'token', set: true, value: 'sk-live' }] },
      { ...manageView, secrets: [{ slot: 'token', value: 'sk-live' }] },
      { ...manageView, secrets: [{ slot: 'token', set: 'yes' }] },
      { ...manageView, gaps: [{ kind: 'secret', id: 'token', value: 'sk-live' }] },
      { ...manageView, extra: true },
      { ...manageView, runtimes: [candidate] },
    ]);
  }
  assert.deepEqual(v2.operations.admit.result.$defs, shared);
  for (const schema of [v2.operations.save.result, manager.operations.save.result]) assert.equal(schema.$ref, '#/$defs/manage');
  assert.deepEqual(v2.operations.get.result.oneOf[0], managed(shared.manage));
});

test('get(manage) may list the Agents each seat may be bound to, off an inactive environment too; get(use) never does', () => {
  const { accepted, rejected } = vectors.seatAgents, { get } = v2.operations;
  cases('get(manage) seatAgents', get.result, accepted.flatMap(seatAgents => [{ ...manageView, seatAgents },
    { ...manageView, status: { state: 'disabled', setup: 'incomplete' }, gaps: [{ kind: 'preset', id: 'editor' }], seatAgents }]),
  Object.values(rejected).map(seatAgents => ({ ...manageView, seatAgents })));
  const use = { projection: 'use', record, revision, state: 'active' };
  const seats = { name: '写作', selectionMode: 'preset', presets: [{ presetId: 'editor', title: '编辑', available: true }], defaultPresetId: 'editor' };
  cases('get(use)', get.result, [{ ...use, spec: { name: '写作' } }, { ...use, ...seats }],
    accepted.flatMap(seatAgents => [{ ...use, spec: { name: '写作' }, seatAgents }, { ...use, ...seats, seatAgents }]));
  // Given by get alone, and only of an environment of seats.
  const [seatAgents] = accepted, free = { name: '写作' };
  for (const [label, save] of [['@2 save', v2.operations.save], ['anchor save', manager.operations.save]])
    cases(label, save.result, [manageView], accepted.map(value => ({ ...manageView, seatAgents: value })));
  cases('get(manage) without seats', get.result, [{ ...manageView, spec: free }],
    [[], seatAgents].flatMap(value => [free, { ...free, selectionMode: 'free' }].map(spec => ({ ...manageView, spec, seatAgents: value }))));
  // An Agent's catalog is the one shape a free environment's candidates have.
  const { properties } = get.result.oneOf[0].properties.seatAgents.items;
  for (const key of ['agentRef', 'title', 'models', 'defaultModel', 'efforts']) assert.deepEqual(properties[key], runtimeChoice.properties[key], key);
});

test('@2 get(use): a free environment gives its sanitized spec, a preset one only its seats, never both or neither', () => {
  const { get } = v2.operations;
  cases('get input', get.input, [{ projection: 'use' }, { projection: 'manage' }], [{}, { projection: 'full' }, { projection: 'use', requestId }]);
  const { local, legacy, presets, selectionMode, defaultPresetId, ...free } = fullSpec;
  const plain = { projection: 'use', record, revision, state: 'active', spec: free };
  const seats = [{ presetId: 'editor', title: '编辑', available: true }, { presetId: 'writer', title: '写手', available: false, reason: 'unavailable' }];
  const sealed = { projection: 'use', record, revision, name: '写作', state: 'active', selectionMode: 'preset', presets: seats, defaultPresetId: 'editor' };
  cases('get result', get.result, [
    plain, { ...plain, legacy: { environmentId: uuid(5) } }, { ...sealed, legacy: { environmentId: uuid(5) } }, { ...plain, setup: 'ready', spec: { name: '写作', selectionMode: 'free' } }, sealed, { ...sealed, icon: 'pencil', setup: 'incomplete' },
    { ...plain, runtimes: [candidate, down] }, { ...plain, runtimes: [] }, { ...plain, state: 'retired', runtimes: [down] },
  ], [
    { ...plain, legacy }, { ...sealed, legacy }, { ...plain, spec: { ...free, legacy } },
    // neither, or both
    without(plain, 'spec'), { ...sealed, spec: free }, { ...plain, presets: seats, defaultPresetId: 'editor' },
    // the spec carries no seat definition and no local part
    { ...plain, spec: { ...free, presets } },
    { ...plain, spec: { ...free, presets: [{ presetId: 'editor', title: '编辑', role: '你是编辑。' }] } },
    { ...plain, spec: { ...free, selectionMode: 'preset' } },
    { ...plain, spec: { ...free, defaultPresetId: 'editor' } },
    { ...plain, spec: { ...free, local } },
    { ...plain, spec: { ...free, extra: true } },
    // a preset row gives seat summaries and the default seat only
    without(sealed, 'defaultPresetId'), without(sealed, 'presets'), { ...sealed, presets: [] },
    { ...sealed, presets: [{ ...seats[0], role: '你是编辑。' }] }, { ...sealed, presets: [{ ...seats[0], binding: { agentRef: `coda://agents/${uuid(6)}` } }] },
    { ...sealed, presets: [{ presetId: 'writer', title: '写手', available: false }] },
    { ...sealed, selectionMode: 'free' }, { ...sealed, gaps: [] }, without(sealed, 'name'),
    without(plain, 'state'), { ...plain, gaps: [] },
    // candidates: well formed, none available off an inactive environment, never on a preset row
    ...badCandidates.map(bad => ({ ...plain, runtimes: [bad] })), { ...plain, runtimes: candidate },
    { ...plain, state: 'disabled', runtimes: [candidate] },
    { ...sealed, runtimes: [candidate] }, { ...sealed, runtimes: [] },
  ]);
});

test('@2 writes carry requestId, and expectedRevision on save, bind, configure and retire', () => {
  const { draft, save, bind, configure, retire } = v2.operations;
  cases('draft input', draft.input, [{ requestId, base: revision, spec: { name: '改' } }],
    [{ base: revision, spec: { name: '改' } }, { requestId, spec: { name: '改' } }, { requestId, base: 'r', spec: { name: '改' } }]);
  cases('save input', save.input, [{ requestId, expectedRevision: revision, spec: fullSpec }, { requestId, expectedRevision: revision, draftId: uuid(7), digest }],
    [{ expectedRevision: revision, spec: fullSpec }, { requestId, spec: fullSpec }, { requestId, expectedRevision: null, spec: fullSpec }, { requestId, expectedRevision: revision },
      ...mixed(fullSpec).map(value => ({ requestId, expectedRevision: revision, ...value }))]);
  const binding = { agentRef: `coda://agents/${uuid(6)}`, effort: 'high' };
  cases('bind input', bind.input, [
    { requestId, expectedRevision: revision, presets: [{ presetId: 'editor', binding }] },
    { requestId, expectedRevision: revision, presets: [{ presetId: 'editor', binding: null }], slots: [{ slot: 'board', record: null }, { slot: 'folder', value: null }] },
    { requestId, expectedRevision: revision, slots: [{ slot: 'board', record: { recordId: uuid(4), holder: uuid(3) } }] },
  ], [
    { expectedRevision: revision, presets: [{ presetId: 'editor', binding }] },
    { requestId, presets: [{ presetId: 'editor', binding }] },
    { requestId, expectedRevision: revision },
    { requestId, expectedRevision: revision, presets: [{ presetId: 'editor', binding: { model: 'x' } }] },
    { requestId, expectedRevision: revision, slots: [{ slot: 'token', secret: 'sk-live' }] },
    { requestId, expectedRevision: revision, slots: [{ slot: 'board', record: null, value: 'x' }] },
  ]);
  cases('bind result', bind.result, [{ revision }], [{}]);
  cases('configure input', configure.input, [{ requestId, expectedRevision: revision, state: 'disabled' }, { requestId, expectedRevision: revision, state: 'active' }],
    [{ expectedRevision: revision, state: 'disabled' }, { requestId, state: 'disabled' }, { requestId, expectedRevision: revision, state: 'retired' }]);
  cases('configure result', configure.result, [{ revision, state: 'disabled' }], [{ revision, state: 'retired' }, { state: 'active' }]);
  cases('retire input', retire.input, [{ requestId, expectedRevision: revision }], [{ expectedRevision: revision }, { requestId }]);
  cases('retire result', retire.result, [{ revision, state: 'retired' }], [{ revision, state: 'disabled' }, { revision }]);
});

test('admit: entries, participant and principal in; allow with a snapshot or deny with a listed reason out', () => {
  const { admit } = v2.operations;
  const input = { requestId, entry: 'first', session: uuid(8), participant: { agentRef: `coda://agents/${uuid(6)}`, runtime: { kind: 'coda/agent-runtime@1', holder: uuid(3), id: uuid(9) }, model: 'gpt-x' }, principal: { kind: 'owner' } };
  cases('admit input', admit.input, [
    input, ...['continue', 'restore', 'switch', 'child', 'workflow'].map(entry => ({ ...input, entry })),
    { ...input, entry: 'workflow', principal: { kind: 'origin', root: { kind: 'workflow-run', id: 'run-1' } }, preset: 'editor' },
  ], [
    without(input, 'requestId'), without(input, 'participant'), without(input, 'principal'), without(input, 'session'),
    { ...input, entry: 'resume' }, { ...input, principal: { kind: 'guest' } }, { ...input, principal: { kind: 'origin' } },
    { ...input, participant: { model: 'gpt-x' } },
  ]);
  const { fileSource, plugins, capabilities, harness, requires, preferredAgents, settings, role, instructions } = fullSpec;
  const effective = { fileSource, plugins, capabilities, harness, requires, preferredAgents, settings, role, instructions, binding: fullSpec.local.presets[0].binding };
  const allow = { decision: 'allow', revision, effective };
  cases('admit result', admit.result, [
    allow, { decision: 'allow', revision, effective: {} }, { decision: 'allow', revision, effective: { capabilities: { mode: 'directory' } } },
    ...['retired', 'disabled', 'setup-incomplete', 'not-permitted', 'invalid'].map(reason => ({ decision: 'deny', reason })),
  ], [
    { decision: 'deny', reason: 'unavailable' }, { decision: 'deny', reason: 'service_unavailable' }, { decision: 'deny' },
    { decision: 'deny', reason: 'disabled', revision }, without(allow, 'effective'), { ...allow, reason: 'invalid' },
    { ...allow, effective: { local: {} } }, { decision: 'unavailable' },
    // the snapshot has the record's own shapes
    { ...allow, effective: { ...effective, fileSource: { kind: 'git' } } },
    { ...allow, effective: { ...effective, plugins: [null] } },
    { ...allow, effective: { ...effective, binding: {} } },
    { ...allow, effective: { ...effective, plugins: [{ plugin: 'drafts', scope: 'private' }] } },
    { ...allow, effective: { ...effective, capabilities: { disabled: {} } } },
    { ...allow, effective: { ...effective, binding: { agentRef: 'codex', model: 'gpt-x' } } },
  ]);
});

test('@2 record semantics', () => {
  const problem = spec => workEnvironmentV2RecordProblem({ spec, status: { state: 'active' } }, { holder: uuid(3) });
  assert.equal(problem(fullSpec), null);
  assert.equal(problem({ name: '空白' }), null);
  const { local, ...rest } = fullSpec;
  const at = (path, value) => ({ ...rest, local: { ...local, [path]: value } });
  const secret = { slot: 'token', value: 'sk-live' };
  // the schema takes a value binding; only the declaration tells token is a secret slot
  assert.ok(check(v2.spec)(at('slots', [...local.slots, secret])));
  for (const [spec, expected] of [
    [at('slots', [...local.slots, secret]), '密文槽位不能绑定，值只经只写通道'],
    [at('slots', [...local.slots, { slot: 'token', record: { recordId: uuid(4) } }]), '密文槽位不能绑定，值只经只写通道'],
    [{ ...fullSpec, defaultPresetId: 'writer' }, '默认席位不存在'],
    [{ ...fullSpec, presets: [...fullSpec.presets, { presetId: 'editor', title: '另一个编辑' }] }, '重复的席位 ID'],
    [{ ...rest, selectionMode: 'free', defaultPresetId: undefined }, 'free 环境不能带成品席位'],
    [{ ...fullSpec, plugins: [...fullSpec.plugins, { plugin: 'notes', scope: 'private', source: npmLock }] }, '重复的环境插件 ID'],
    [{ ...fullSpec, slots: [...fullSpec.slots, { id: 'key', plugin: 'ghost', field: 'ghost.key', purpose: '钥匙' }] }, '槽位引用了未绑定的插件'],
    [{ ...fullSpec, settings: { ...fullSpec.settings, drafts: { 'drafts.token': 'sk-live' } } }, '密文槽位不能写进普通设置'],
    [{ ...fullSpec, settings: { ghost: {} } }, '设置引用了未声明的插件'],
    [{ ...fullSpec, settings: { notes: { 'notes.root': '/tmp' } } }, '设置槽位的取值只在 local.slots'],
    [{ ...fullSpec, presets: [{ ...fullSpec.presets[0], tools: { slots: ['folder'] } }] }, '席位工具子集超出环境范围'],
    [at('slots', [{ slot: 'board', value: 'x' }]), '槽位绑定与槽位类型不符'],
    [at('slots', [{ slot: 'ghost', value: 'x' }]), '绑定的槽位不存在'],
    [at('slots', [...local.slots, { slot: 'board', record: { recordId: uuid(5) } }]), '重复的绑定目标'],
    [at('slots', [{ slot: 'board', record: { recordId: uuid(4), holder: uuid(9) } }, local.slots[1]]), '记录槽位只能绑定本机持有的记录'],
    [at('presets', [{ presetId: 'writer', binding: local.presets[0].binding }]), '绑定的席位不存在'],
    [{ ...fullSpec, capabilities: { ...fullSpec.capabilities, allowedOperations: [] } }, '已绑定的记录槽位未物化进 allowedOperations'],
    [{ ...fullSpec, capabilities: { ...fullSpec.capabilities, allowedOperations: [...fullSpec.capabilities.allowedOperations, { protocol: 'acme/board@1', operation: 'write', recordId: uuid(4) }] } },
      'Git 来源环境的 allowedOperations 只能来自记录槽位绑定'],
    [{ ...fullSpec, capabilities: { ...fullSpec.capabilities, grants: [{ ...fullSpec.capabilities.grants[0], recordId: uuid(4) }] } }, 'Git 来源环境的插件授权不能指定 recordId'],
    [at('approved', undefined), 'Git 来源环境缺少批准上限'],
    [at('approved', { ...local.approved, grants: [] }), '采用的配方超出机主批准上限'],
    [at('approved', { ...local.approved, plugins: [] }), '采用的配方超出机主批准上限'],
    [{ ...fullSpec, origin: { ...fullSpec.origin, repo: 'https://[:::]/a' } }, 'Git 仓库地址无效'],
    [{ name: 'x', plugins: [{ plugin: 'mail', scope: 'private', source: { kind: 'git', repo: 'https://host:99999/x', path: '', commit: 'a'.repeat(40) } }] }, 'Git 仓库地址无效'],
  ]) assert.equal(problem(JSON.parse(JSON.stringify(spec))), expected);
  assert.match(workEnvironmentV2RecordProblem({ spec: { name: 'x', selectionMode: 'preset' } }), /^v2Spec/);
  assert.match(workEnvironmentV2RecordProblem({ spec: { name: 'x' }, status: { state: 'deleted' } }), /^v2Status/);
});
