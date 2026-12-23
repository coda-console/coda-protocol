// What the holder derives from an environment's execution definition, and the two owner calls on coda/machine@1.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { workEnvironmentCallProblem, workEnvironmentRecordProblem, workEnvironmentRequirementsProblem } from '../validate.mjs';
import { effectiveEnvironment, environmentApproval } from '../client/environment-definition.mjs';
import http from '../client/http.json' with { type: 'json' };
import vectors from '../vectors/work-environment.json' with { type: 'json' };

const { examples } = http.operations.find(op => op.id === 'work-environments');
const example = operation => structuredClone(examples.find(e => e.request.body.operation === operation));
const holder = '11111111-1111-1111-1111-111111111111', recordId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const npm = { kind: 'npm', package: '@example/notes', version: '1.2.3', integrity: `sha512-${'A'.repeat(86)}==` };
const git = { kind: 'git', repo: 'https://example.org/plugins.git', path: 'tools/mail', commit: 'a'.repeat(40) };
const operations = (...names) => names.map(operation => ({ protocol: 'issues/tracker@1', operation, recordId }));
const binding = { agentRef: 'coda://agents/44444444-4444-4444-4444-444444444444', model: 'model-a' };
// Two private plugins from two sources, two slots bound to one record, a grant written by hand and one seat.
const base = {
  role: '你在评审台工作。', selectionMode: 'preset', defaultPresetId: 'reviewer',
  harness: { minimumIsolation: 'app-sealed' }, requires: { mcpReload: 'cold-reload' },
  plugins: [{ plugin: 'notes', scope: 'private', source: npm }, { plugin: 'mail', scope: 'private', source: git }],
  capabilities: {
    allowedOperations: operations('read', 'comment', 'write'),
    grants: [{ plugin: 'notes', protocol: 'notes/notebook@1', operation: 'append' }, { plugin: 'mail', protocol: 'mail/box@1', operation: 'read' }],
  },
  settings: { notes: { 'notes.language': 'zh' } },
  slots: [
    { id: 'tracker', kind: 'issues/tracker@1', operations: ['read', 'comment'] }, { id: 'duplicate', kind: 'issues/tracker@1', operations: ['read'] },
    { id: 'notes-account', plugin: 'notes', setting: 'notes.account' },
  ],
  presets: [{ presetId: 'reviewer', title: '评审', role: '只看改动。', requires: { modalities: { imageInput: true } } }],
};
const local = {
  slots: [{ slot: 'tracker', record: { recordId } }, { slot: 'duplicate', record: { recordId } }, { slot: 'notes-account', value: 'account-1' }],
  presets: [{ presetId: 'reviewer', binding }], approved: environmentApproval({ config: { execution: base } }),
};
const of = (execution, rest = { local }) => ({ name: '评审台', config: { execution }, ...rest });
const spec = of(base);

test('the effective definition composes role, settings, requirements and binding, and leaves declarations and local out', () => {
  assert.equal(workEnvironmentRecordProblem({ spec, status: { state: 'active' } }, { holder }), null);
  const effective = effectiveEnvironment(spec);
  assert.deepEqual(effective, {
    plugins: base.plugins, capabilities: base.capabilities, harness: base.harness,
    requires: { mcpReload: 'cold-reload', modalities: { imageInput: true } },
    settings: { notes: { 'notes.language': 'zh', 'notes.account': 'account-1' } }, role: '你在评审台工作。\n\n只看改动。', binding,
  });
  assert.throws(() => effectiveEnvironment(spec, 'absent'), TypeError);
  // Without the owner's approval nothing private is in effect; what was written by hand is.
  const unapproved = effectiveEnvironment({ ...spec, local: { ...local, approved: { plugins: [], grants: [], slots: [] } } });
  assert.equal(unapproved.plugins, undefined);
  assert.deepEqual([unapproved.capabilities.grants, unapproved.capabilities.allowedOperations], [[], operations('write')]);
});

test('seat subsets, including two sources of one operation and a handwritten one', () => {
  for (const { tools, plugins, allowed } of [
    { plugins: ['notes', 'mail'], allowed: ['read', 'comment', 'write'] },
    { tools: {}, plugins: [], allowed: [] },
    { tools: { plugins: [], slots: [] }, plugins: [], allowed: [] },
    { tools: { plugins: ['notes'] }, plugins: ['notes'], allowed: [] },
    { tools: { slots: ['duplicate'] }, plugins: [], allowed: ['read'] },
    { tools: { slots: ['tracker', 'duplicate'], plugins: ['mail'] }, plugins: ['mail'], allowed: ['read', 'comment'] },
  ]) {
    const seated = of({ ...base, presets: [{ ...base.presets[0], ...(tools && { tools }) }] });
    assert.equal(workEnvironmentRecordProblem({ spec: seated }, { holder }), null);
    const result = effectiveEnvironment(seated);
    assert.deepEqual((result.plugins ?? []).map(item => item.plugin), plugins);
    assert.deepEqual(result.capabilities.allowedOperations, operations(...allowed));
    assert.deepEqual(result.capabilities.grants.map(item => item.plugin), plugins);
  }
});

test('the effective definition keeps the shared requirement and operation vectors', () => {
  for (const { minimumIsolation = 'app-sealed', requires, capabilities, ok } of vectors.requirements) {
    const effective = effectiveEnvironment(of({ harness: { minimumIsolation }, requires, capabilities: { allowedOperations: vectors.allowedOperations } }, {}));
    assert.deepEqual(effective.capabilities.allowedOperations, vectors.allowedOperations);
    const actual = workEnvironmentRequirementsProblem({ ...effective.harness, requires: effective.requires }, { ...vectors.runtime.spec.capabilities, ...capabilities });
    assert.equal(actual === null, ok);
  }
});

test('machine calls restrict target kinds, input, holder and result', () => {
  const workEnvironment = { kind: 'coda/work-environment@3', holder, id: recordId };
  const read = example('read-blueprint'), { source } = read.request.body.input, blueprint = read.response.body.result;
  const changes = [
    ...blueprint.changes, { change: 'removed', slot: { slot: 'tracker', protocol: 'issues/tracker@1', operation: 'read' } },
    { change: 'removed', presetId: 'reviewer' }, { change: 'removed', slot: 'tracker' },
  ];
  for (const [operation, input, result] of [
    ['read-blueprint', { source }, { ...blueprint, changes }],
    ['read-blueprint', { workEnvironment, expectedRevision: '1:2' }, blueprint],
    ['set-environment-secrets', { workEnvironment, plugin: 'notes', patch: { 'notes.token': 'new', 'notes.old': null } }, {}],
  ]) {
    const request = { ...read.request.body, operation, input };
    assert.equal(workEnvironmentCallProblem(request, { result }), null);
    assert.equal(workEnvironmentCallProblem(request, { result }, { holder }), null);
    assert.ok(workEnvironmentCallProblem(request, undefined, { holder: recordId }));
    assert.ok(workEnvironmentCallProblem({ ...request, parent: { kind: 'plugin', id: 'test' } }));
    for (const bad of [{ ...input, extra: true }, { ...input, workEnvironment: { ...workEnvironment, holder: recordId } },
      { ...input, workEnvironment: { ...workEnvironment, kind: 'coda/work-environment@2' } }]) assert.ok(workEnvironmentCallProblem({ ...request, input: bad }));
    assert.ok(workEnvironmentCallProblem(request, { result: { ...result, patch: {} } }));
    assert.ok(workEnvironmentCallProblem(request, { result: operation === 'read-blueprint' ? {} : blueprint }));
    if (operation === 'read-blueprint') {
      for (const bad of [{ changes: ['grants'] }, { origin: source }, { spec: { ...result.spec, name: '' } }])
        assert.ok(workEnvironmentCallProblem(request, { result: { ...result, ...bad } }));
    }
  }
  assert.ok(workEnvironmentCallProblem({ ...read.request.body, input: { source: { ...source, ref: 'next' } } }, read.response.body), 'another source than asked');
  for (const retired of ['list', 'get', 'configure', 'import', 'refresh', 'approve', 'bind', 'restore'])
    assert.ok(workEnvironmentCallProblem({ ...read.request.body, operation: `${retired}-work-environment${retired === 'list' ? 's' : ''}`, input: {} }), retired);
});

test('a pull is held to the environment it names and the source that one tracks, whatever commit or digest it now reads', () => {
  const workEnvironment = { kind: 'coda/work-environment@3', holder, id: recordId }, other = { ...workEnvironment, id: '22222222-2222-2222-2222-222222222222' };
  const read = example('read-blueprint'), blueprint = read.response.body.result;
  const request = { ...read.request.body, input: { workEnvironment, expectedRevision: '1:2' } };
  const from = origin => ({ ...blueprint, origin, spec: { ...blueprint.spec, origin } });
  const directory = { kind: 'directory', path: '/work/desk', adoptedDigest: `sha256:${'a'.repeat(64)}` };
  for (const [origin, again, elsewhere] of [
    [blueprint.origin, { adoptedCommit: 'f'.repeat(40) }, [{ ref: 'next' }, { repo: 'https://example.org/other.git' }, { path: 'elsewhere' }]],
    [directory, { adoptedDigest: `sha256:${'b'.repeat(64)}` }, [{ path: '/work/other' }]],
  ]) {
    const current = { workEnvironment, revision: '1:2', ...from(origin), status: { state: 'active' } };
    const check = (answer, context) => workEnvironmentCallProblem(request, { result: from({ ...origin, ...answer }) }, { holder, ...context });
    assert.equal(check({}, { current }), null);
    assert.equal(check(again, { current }), null, 'another commit or digest of the same source');
    assert.equal(check(again, { workEnvironment }), null);
    for (const bad of elsewhere) {
      assert.equal(check(bad, { current }), '配方来源与请求不符', JSON.stringify(bad));
      assert.equal(check(bad), null, 'nothing to hold the source to');
    }
    assert.equal(workEnvironmentCallProblem(request, { result: from(origin === directory ? blueprint.origin : directory) }, { holder, current }), '配方来源与请求不符');
    // The pull keeps what the environment mounts, hands down and was once called; an import has none of it.
    const placed = { mounts: [{ kind: 'coda/work-environment@3', id: other.id }], legacy: { environmentId: other.id } }, handed = { memory: { enabled: true } };
    const whole = { ...current.spec, ...placed, config: { ...current.spec.config, plugins: handed } }, mine = { holder, current: { ...current, spec: whole } };
    const pulled = value => workEnvironmentCallProblem(request, { result: { ...blueprint, origin, spec: value } }, mine);
    assert.equal(pulled(whole), null);
    for (const bad of [{ ...whole, mounts: undefined }, { ...whole, legacy: undefined }, { ...whole, config: { ...whole.config, plugins: {} } }])
      assert.equal(pulled(JSON.parse(JSON.stringify(bad))), '配方不能改挂载、继承的插件配置与旧编号');
    // Another environment than the one named is refused before anything is sent.
    for (const context of [{ current: { ...current, workEnvironment: other } }, { workEnvironment: other }])
      assert.equal(workEnvironmentCallProblem(request, undefined, { holder, ...context }), '调用目标与持有机不符');
  }
});

test('a secret patch addresses top-level fields and table rows, and its answer returns nothing', () => {
  const { request } = example('set-environment-secrets');
  const check = patch => workEnvironmentCallProblem({ ...request.body, input: { ...request.body.input, patch } }, { result: {} });
  for (const value of ['new', 'replacement', null]) {
    assert.equal(check({ 'mail.token': value }), null);
    assert.equal(check({ 'mail.accounts': { primary: { '.row': 'primary', password: value } } }), null);
  }
  for (const bad of [{}, { 'mail.token': '' }, { 'mail.accounts': { primary: { password: 'x' } } },
    { 'mail.accounts': { primary: { '.row': 'other', password: 'x' } } }, { 'mail.accounts': { primary: { '.row': 'primary' } } },
    { 'mail.accounts': { '': { '.row': '', password: 'x' } } }, { 'mail.accounts': { ['x'.repeat(129)]: { '.row': 'x'.repeat(129), password: 'x' } } },
    { 'mail.accounts': { primary: { '.row': 'primary', 'bad-name': 'x' } } }])
    assert.ok(check(bad), JSON.stringify(bad));
});
