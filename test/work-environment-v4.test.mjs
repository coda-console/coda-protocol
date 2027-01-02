// coda/work-environment@4 and what the clients' HTTP carries of it: the definition is the client's own, every shared sample is valid
// where it is used, every changed one is refused there, and what was before it is judged as it was.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv/dist/2020.js';
import { CORE_PROTOCOLS, WORK_ENVIRONMENT_V4_PROTOCOL as environment, definitionProblem } from '@coda-console/protocol/protocol';
import { composerListingProblem, environmentCallProblem, submissionRecordProblem, submissionRequestProblem, threadChangesProblem, threadDetailProblem, threadRowProblem } from '@coda-console/protocol/validate';
import { parseTimerTarget, timerCycleProblem } from '@coda-console/protocol/timer';
import common from '../client/common.schema.json' with { type: 'json' };
import http from '../client/http.json' with { type: 'json' };
import plugin from '../schemas/plugin/plugin.json' with { type: 'json' };
import vectors from '../vectors/work-environment-v4.json' with { type: 'json' };
import { definition } from '../scripts/sync-work-environment-v4.mjs';

const ajv = new Ajv({ strict: true, allowUnionTypes: true }).addSchema(common);
const holder = '11111111-1111-1111-1111-111111111111', KIND = 'coda/work-environment@4';
const operation = id => http.operations.find(op => op.id === id);
const compiled = new Map(), valid = (schema, value) => (compiled.get(schema) ?? compiled.set(schema, ajv.compile(schema)).get(schema))(value);
const shaped = (schema, value) => valid(schema, value) ? null : ajv.errorsText(compiled.get(schema).errors);
const answer = id => value => shaped(operation(id).response.schema, value), asked = id => value => shaped(operation(id).request.schema, value);
const { invalid, ...sections } = vectors;

const call = (name, input) => ({ record: { kind: KIND, id: input.action?.layer ?? (input.revision === null || ['list', 'sources'].includes(name) ? holder : input.id) },
  operation: name, input, requestId: 'r', parent: { kind: 'devices', id: 'd' }, awaited: true });
const envelope = (section, request) => section === 'visitor' ? request : call(section, request);
// Why a sample is not valid where it is used: `part` of a scenario is what is asked, answered, or refused.
function problem(section, name, part, value) {
  const scenario = sections[section][name];
  if (section === 'visitor' && name === 'snapshot') return part === 'success' ? answer('snapshot')(value) : null;
  if (Object.hasOwn(environment.operations, section) || section === 'visitor') {
    const visitor = section === 'visitor', own = answer(visitor ? 'environment-visitor-contents' : 'environment-calls');
    if (part === 'request') return environmentCallProblem(envelope(section, value), undefined, { holder, visitor });
    return (part === 'success' ? own({ result: value }) : null)
      ?? environmentCallProblem(envelope(section, scenario.request), part === 'success' ? { result: value } : { error: value }, { holder, visitor });
  }
  if (part === 'refusals') return shaped({ $ref: common.$id + '#/$defs/env4Refusal' }, value);
  const at = { access: { list: ['access-grants'], revoke: ['access-grant-revoke'], invite: ['access-invite-create', 'body'], claim: ['access-claim', 'body'], cancelInvite: ['access-invite-cancel'] },
    submissions: { post: ['submissions', 'body'], get: ['submission-read'], deliveryRefused: ['submissions', 'body'], accepted: ['submission-read'] },
    sessions: { list: ['snapshot'], empty: ['snapshot'] }, 'session-actions': { retry: ['thread-retry'], archive: [] } }[section][name] ?? ['thread-detail'];
  const [id, body] = at;
  if (part === 'request') return !body ? null : asked(id)(value) ?? (section === 'submissions' ? submissionRequestProblem(value) : null);
  if (!id) return shaped({ $ref: common.$id + '#/$defs/threadRow' }, value);
  return answer(id)(value) ?? (section === 'submissions' ? submissionRecordProblem(value, body ? { request: scenario.request } : { requestId: scenario.request.id }) : null);
}
const steps = pointer => pointer.slice(1).split('/');

test('the definition is made of the client\'s own, compiles by itself and is no core protocol', () => {
  assert.deepEqual(environment, definition(common));
  assert.equal(definitionProblem(environment), null);
  assert.equal(environment.name, KIND);
  assert.equal(CORE_PROTOCOLS[KIND], undefined);
  assert.deepEqual(Object.keys(environment.operations), ['list', 'contents', 'act', 'write', 'remove', 'reset', 'write-secrets', 'sources']);
  assert.deepEqual(common.$defs.env4Icon, plugin.$defs.symbolIcon);
});

test('every shared sample is valid where it is used', () => {
  for (const [section, scenarios] of Object.entries(sections)) for (const [name, scenario] of Object.entries(scenarios)) {
    if (section === 'changes') { assert.equal(answer('changes')(scenario), null, name); continue; }
    for (const part of ['request', 'success']) if (Object.hasOwn(scenario, part)) assert.equal(problem(section, name, part, scenario[part]), null, `${section}/${name}/${part}`);
    for (const [said, refusal] of Object.entries(scenario.refusals ?? {})) assert.equal(problem(section, name, 'refusals', refusal), null, `${section}/${name}/${said}`);
    const own = environment.operations[section];
    if (own) {
      assert.equal(shaped(own.input, scenario.request), null, `${section}/${name}`);
      if (scenario.success) assert.equal(shaped(own.result, scenario.success), null, `${section}/${name}`);
    }
  }
});

test('every changed sample is refused, saying nothing of the value', () => {
  for (const { name, at, path, value } of invalid) {
    const [section, scenario, part, said] = steps(at), base = said ? sections[section][scenario][part][said] : sections[section][scenario][part];
    const changed = structuredClone(base), keys = steps(path), last = keys.pop(), parent = keys.reduce((object, key) => object[key], changed);
    if (value === undefined) { assert.ok(Object.hasOwn(parent, last), name); Array.isArray(parent) ? parent.splice(last, 1) : delete parent[last]; } else parent[last] = value;
    assert.notDeepEqual(changed, base, name);
    const why = problem(section, scenario, part, changed);
    assert.equal(typeof why, 'string', `${at} ${name}`);
    assert.ok(!why.includes('DEMO_PLACEHOLDER'), name);
  }
});

test('what a schema cannot say: targets named twice, repeated IDs, and answers of something else', () => {
  const harbor = sections.contents['env-harbor'], request = call('contents', harbor.request), { success } = harbor;
  const refused = (request, response, context) => assert.equal(typeof environmentCallProblem(request, response, context), 'string');
  refused({ ...request, record: { ...request.record, id: 'env-notes' } });
  refused(call('list', {}), undefined, { holder: 'another' });
  refused(request, { result: { ...success, layer: 'env-notes' } });
  // A guest is answered in their own shape alone, never the owner's, though either is a result of the operation.
  assert.equal(environmentCallProblem(request, { result: success }), null);
  refused(request, { result: success }, { visitor: true });
  refused(request, { result: sections.visitor.contents.success });
  const { request: add } = sections.write.addChoice, twice = structuredClone(add);
  twice.spec.parameters[0].options[1].id = twice.spec.parameters[0].options[0].id;
  refused(call('write', twice));
  refused(call('sources', { id: 'source-map' }), { result: sections.sources.list.success });
  refused(request, { error: sections.remove.blocked.refusals.environment_in_use });
  const { post } = sections.submissions;
  assert.equal(typeof submissionRequestProblem({ ...post.request, composer: 'new-environment:env-notes' }), 'string');
  assert.equal(typeof submissionRecordProblem(post.success, { request: { ...post.request, text: 'other' } }), 'string');
});

test('the whole answer is held to its shape, not what is inside `result` or `error` alone', () => {
  const { spec } = sections.contents['env-harbor'].success, own = sections.contents['env-harbor'], guest = sections.visitor.contents;
  for (const [id, request, result, visitor] of [['environment-calls', call('contents', own.request), own.success, false], ['environment-visitor-contents', guest.request, guest.success, true]]) {
    const said = response => environmentCallProblem(request, response, { holder, visitor }), error = { code: 'not_found', message: '环境不存在' };
    assert.equal(said({ result }), null);
    assert.equal(said({ error }), null);
    for (const response of [{ result, spec }, { error, spec }, { result, error }, null, [], 'text', {}]) assert.equal(typeof said(response), 'string', JSON.stringify(response)?.slice(0, 40));
    for (const response of [{ result, spec }, null]) assert.equal(typeof answer(id)(response), 'string');
    assert.equal(typeof shaped(operation(id).errors.find(each => each.code === 'not_found').schema, { error, spec }), 'string');
  }
});

test('read as the history of a session, an opening is of that session and done', () => {
  const { get, accepted, deliveryRefused } = sections.submissions, listing = record => ({ 'coda/composer@1': [], 'coda/submission@1': [record] });
  for (const problem of [submissionRecordProblem, (record, context) => composerListingProblem(listing(record), context)]) {
    for (const { success } of [get, accepted, deliveryRefused]) for (const context of [{}, { threadId: null }]) assert.equal(problem(success, context), null);
    assert.equal(problem(get.success, { threadId: 'thread-new' }), null);
    assert.equal(typeof problem(get.success, { threadId: 'thread-other' }), 'string', 'another session');
    assert.equal(typeof problem(accepted.success, { threadId: 'thread-new' }), 'string', 'no result yet');
    assert.equal(typeof problem(deliveryRefused.success, { threadId: 'thread-new' }), 'string', 'refused');
  }
});

test('an opening is not asked for from a session there is already', () => {
  const { post: { request } } = sections.submissions;
  for (const context of [{}, { threadId: null }]) assert.equal(submissionRequestProblem(request, context), null);
  assert.equal(submissionRequestProblem(request, { threadId: 'thread-new' }), '环境草稿键、目标或归属不符');
});

test('a row has nothing of the detail wherever rows are, and the detail has it', () => {
  const [row] = sections.sessions.list.success.threads, { ready, failed } = sections.sessions;
  const more = [['environment', { values: [] }], ['environment', { fields: [] }], ['workspace', { mounts: [] }], ['workspace', { error: '磁盘空间不够' }], ['workspace', { retryCommandId: 'command-failed' }]];
  const wrong = more.map(([key, added]) => ({ ...row, [key]: { ...row[key], ...added } }));
  const receipt = sections['session-actions'].retry.success, { success: snapshot } = sections.sessions.list, changes = sections.changes.machineChanged;
  for (const [name, problem] of Object.entries({
    row: threadRowProblem,
    snapshot: thread => answer('snapshot')({ ...snapshot, threads: [thread] }),
    changes: thread => answer('changes')({ ...changes, threads: [thread] }) ?? threadChangesProblem({ ...changes, threads: [thread] }),
    ...Object.fromEntries(['thread-children', 'thread-archives'].map(id => [id, thread => answer(id)({ ...operation(id).examples.find(({ response }) => response.status === 200 && !response.body.listing).response.body, threads: [thread] })])),
    ...Object.fromEntries(['thread-create', 'thread-message', 'thread-retry'].map(id => [id, thread => answer(id)({ ...receipt, thread })])),
  })) {
    assert.equal(problem(row), null, name);
    for (const thread of wrong) assert.equal(typeof problem(thread), 'string', name);
  }
  for (const { success } of [ready, failed]) assert.equal(threadDetailProblem(success), null);
  assert.equal(typeof threadDetailProblem({ ...ready.success, thread: row }), 'string');
});

test('a retry names the failed write of the detail, by the identity the holder gave for this failure', () => {
  const { failed, unattributed } = sections.sessions, { retry } = sections['session-actions'];
  const body = (id, path) => operation(id).examples.find(({ request, response }) => request.path === path && response.status === 200);
  const detail = body('thread-detail', '/v1/threads/thread-failed').response.body, sent = body('thread-retry', '/v1/threads/thread-failed/retry').request.body;
  for (const [{ thread, operation: { requestId } }, asked] of [[failed.success, retry.request.body], [unattributed.success, retry.request.body], [detail, sent]])
    assert.deepEqual(asked, { requestId, commandId: thread.workspace.retryCommandId });
  assert.equal(retry.success.operation.requestId, retry.request.body.requestId);
  // With nothing to retry, the detail may lack the operation, say null, or say a stage not known here.
  const { ready } = sections.sessions;
  for (const said of [{}, { operation: null }, { operation: { stage: 'new-stage', other: 1 } }, { operation: { requestId: 'r'.repeat(101) } }]) assert.equal(answer('thread-detail')({ ...ready.success, ...said }), null);
  assert.equal(typeof answer('thread-detail')({ ...failed.success, operation: null }), 'string');
});

test('a source with no branches has neither the worktree nor where it starts', () => {
  const [{ configuration }] = sections.sources.noBranches.success.sources;
  assert.ok(!configuration.some(({ options = [] }) => options.some(({ id }) => id === 'worktree')));
  assert.equal(configuration.length, sections.sources.list.success.sources[0].configuration.length - 1);
});

test('candidates by kind: each way of asking has its own rows, and none of the older two gets what it cannot read', () => {
  const { list, mountable, noneOfKind } = sections.sources, said = (request, result) => environmentCallProblem(call('sources', request), { result }, { holder });
  assert.equal(typeof said({}, mountable.success), 'string');
  assert.equal(typeof said({ path: '/demo/repos/shore-map' }, mountable.success), 'string');
  assert.equal(typeof said(mountable.request, list.success), 'string');
  // None is none, however asked.
  for (const request of [{}, mountable.request, noneOfKind.request]) assert.equal(said(request, { sources: [] }), null);
  assert.deepEqual([...new Set(mountable.success.sources.map(({ kind }) => kind))].sort(), [...mountable.request.kinds].sort());
  assert.deepEqual(common.$defs.env4SourceKind.enum, mountable.request.kinds);
  // A draft says its source, whatever its kind: refused without by the schema alone and by the check.
  const row = { $ref: common.$id + '#/$defs/env4SourceRow' };
  for (const { instance: { source, ...instance }, ...rest } of mountable.success.sources) {
    assert.equal(shaped(row, { ...rest, instance: { ...instance, source } }), null, rest.id);
    assert.equal(typeof shaped(row, { ...rest, instance }), 'string', rest.id);
    assert.equal(typeof said(mountable.request, { sources: [{ ...rest, instance }] }), 'string', rest.id);
    // Another kind's source is refused by the schema too.
    const other = mountable.success.sources.find(({ kind }) => kind !== rest.kind && !['directory', 'repository'].includes(kind)).instance.source;
    assert.equal(typeof shaped(row, { ...rest, instance: { ...instance, source: other } }), 'string', rest.id);
  }
});

test('the older rows are as they were: a draft is open, a `source` of its own meaning too', () => {
  for (const name of ['list', 'lookup', 'noBranches']) {
    const { request, success } = sections.sources[name];
    for (const source of ['extension', { kind: 'extension' }, 1, null]) {
      const sources = success.sources.map(row => ({ ...row, instance: { ...row.instance, source, hint: [1] } }));
      assert.equal(environmentCallProblem(call('sources', request), { result: { sources } }, { holder }), null, `${name} ${JSON.stringify(source)}`);
      assert.equal(shaped(environment.operations.sources.result, { sources }), null, name);
    }
  }
});

// What an older client got it sends back as it is, as it always could; a `source` that is an object is held to what it says.
test('an older draft goes into a layer with a `source` of its own meaning, and an object there is still judged', () => {
  const { spec } = sections.contents['env-harbor'].success, written = instance => ({ id: 'env-harbor', revision: '1', spec: { ...spec, instances: [...spec.instances, instance] } });
  const said = instance => {
    const input = written(instance), stored = { ...input, revision: '2', spec: { ...input.spec, instances: [...spec.instances, { ...instance, id: 'new' }] } };
    const problem = environmentCallProblem(call('write', input));
    // The published definition, both ways, and the check agree.
    assert.equal(shaped(environment.operations.write.input, input) === null, problem === null);
    assert.equal(environmentCallProblem(call('write', written({ plugin: 'a' })), { result: stored }) === null, problem === null);
    return problem;
  };
  for (const name of ['list', 'lookup']) for (const { instance } of sections.sources[name].success.sources) {
    for (const source of ['legacy-extension', '', 1, true, null, ['a']]) assert.equal(said({ ...instance, source }), null, JSON.stringify(source));
    for (const source of [{}, { kind: 'legacy-extension' }, { kind: 'directory' }, { kind: 'builtin', type: 'timer', extra: 1 }]) assert.equal(typeof said({ ...instance, source }), 'string', JSON.stringify(source));
  }
  // A row with a kind is no older one: its draft's source is an object, always.
  const { mountable } = sections.sources;
  for (const row of mountable.success.sources) assert.equal(typeof environmentCallProblem(call('sources', mountable.request), { result: { sources: [{ ...row, instance: { ...row.instance, source: 'legacy-extension' } }] } }), 'string', row.id);
});

// A draft has the defaults alone: what is `required` and has none is filled in first, the timer's workflow for one.
test('a draft goes into a layer once what it requires is filled in', () => {
  const { spec } = sections.contents['env-harbor'].success, { sources } = sections.sources.mountable.success;
  const missing = ({ instance, configuration }) => configuration.filter(({ key, required }) => required && !Object.hasOwn(instance.config, key)).map(({ key }) => key);
  assert.deepEqual(sources.filter(row => missing(row).length).map(row => [row.id, missing(row)]), [['timer', ['flow']]]);
  const drafts = sources.map(({ instance, configuration }) => ({ ...instance, config: { ...instance.config,
    ...Object.fromEntries(missing({ instance, configuration }).map(key => [key, { value: configuration.find(each => each.key === key).options[0].id }])) } }));
  assert.ok(parseTimerTarget(drafts.at(-1).config.flow.value));
  assert.equal(environmentCallProblem(call('write', { id: 'env-harbor', revision: '1', spec: { ...spec, instances: [...spec.instances, ...drafts] } })), null);
});

test('a timer is an instance like any other: a cycle and a target among its settings, one for each it starts', () => {
  const { mount } = sections.write, timers = mount.success.spec.instances.filter(({ plugin }) => plugin === 'timer');
  const { configuration } = sections.sources.mountable.success.sources.find(({ kind }) => kind === 'builtin'), choices = configuration.find(({ key }) => key === 'flow').options;
  assert.equal(timers.length, 2);
  const targets = timers.map(({ config }) => { assert.equal(timerCycleProblem(config.time.value), null); assert.ok(choices.some(({ id }) => id === config.flow.value)); return parseTimerTarget(config.flow.value); });
  assert.equal(new Set(targets.map(({ workflow }) => workflow)).size, 1);
  for (const { instanceId } of targets) assert.ok(mount.success.spec.instances.some(({ id }) => id === instanceId));
  assert.equal(new Set(targets.map(({ instanceId }) => instanceId)).size, 2);
});

test('an instance in use is told of to an update of its layer alone, and is one taken out', () => {
  const { unmount, create } = sections.write, error = unmount.refusals.instance_in_use, refused = (request, response = { error }) => assert.equal(typeof environmentCallProblem(request, response, { holder }), 'string');
  assert.equal(environmentCallProblem(call('write', unmount.request), { error }, { holder }), null);
  refused(call('write', create.request));
  refused(call('remove', sections.remove.blocked.request));
  refused(call('write', { ...unmount.request, spec: sections.contents['env-harbor'].success.spec }));
  // What holds it was in the layer and still is as sent; were it taken out by the same write, nothing would hold.
  const { mount, unmountTogether } = sections.write, ids = ({ spec }) => spec.instances.map(({ id }) => id), before = ids(mount.success);
  const gone = ({ request }) => before.filter(id => !ids(request).includes(id)), { instanceId, blockers } = error.details;
  assert.deepEqual(gone(unmount), [instanceId]);
  const using = blockers.filter(({ kind }) => kind === 'in_use'), requiring = blockers.filter(({ kind }) => kind === 'required');
  assert.ok(using.length && requiring.length);
  for (const { id, name } of using) {
    const user = unmount.request.spec.instances.find(each => each.id === id);
    assert.equal(user?.name, name);
    assert.equal(parseTimerTarget(user.config.flow.value).instanceId, instanceId);
  }
  for (const { id } of requiring) { assert.equal(id, unmount.request.id); assert.ok(unmount.request.spec.requires.includes(instanceId)); }
  assert.deepEqual(gone(unmountTogether).sort(), [instanceId, ...using.map(({ id }) => id)].sort());
  const example = operation('environment-calls').examples.find(({ response }) => response.body.error?.code === 'instance_in_use');
  assert.deepEqual([example.request.body.input, example.response.body.error], [unmount.request, error]);
  // The other refusal keeps its own details, and neither takes the other's.
  refused(call('write', unmount.request), { error: { ...error, details: sections.remove.blocked.refusals.environment_in_use.details } });
});

test('a reset is a write that asks for approval: asked as a removal is, answered as a write is', () => {
  const { reset, remove, write } = environment.operations;
  // Neither mark, and nothing that spares it approval: so it is a write, not sent again by itself, and approved.
  assert.deepEqual(Object.keys(reset), ['description', 'input', 'result']);
  assert.deepEqual(common.$defs.env4ResetInput, common.$defs.env4RemoveInput);
  assert.deepEqual(common.$defs.env4ResetInput.required, ['id', 'revision']);
  assert.equal(common.$defs.env4ResetInput.additionalProperties, false);
  assert.deepEqual(reset.result, write.result);
  assert.match(remove.description, /机器根和跟随已登记目录的环境层不能单独删除（invalid_state）/);

  const { plain, directory, blocked, root } = sections.reset, request = call('reset', plain.request);
  assert.equal(request.record.id, plain.request.id);
  assert.equal(environmentCallProblem({ ...request, record: { ...request.record, id: holder } }), '调用目标与输入不符');
  assert.equal(environmentCallProblem(request, { result: plain.success }, { holder }), null);
  assert.equal(typeof environmentCallProblem(request, { result: { id: plain.success.id, revision: '2' } }), 'string', 'no layer');
  assert.equal(typeof environmentCallProblem(request, undefined, { holder, visitor: true }), 'string');
  assert.equal(environmentCallProblem(call('reset', root.request), { error: root.refusals.invalid_state }, { holder }), null);
  const [mounted] = directory.success.spec.instances, twice = { ...directory.success, spec: { ...directory.success.spec, instances: [mounted, mounted] } };
  assert.equal(environmentCallProblem(call('reset', directory.request), { result: twice }), '重复的实例 ID');

  // An instance in use is told of to a reset too, and to neither a removal nor a creation; a removal's own refusal is not a reset's.
  const { instance_in_use: inUse } = blocked.refusals, asked = call('reset', blocked.request);
  assert.equal(environmentCallProblem(asked, { error: inUse }, { holder }), null);
  assert.equal(typeof environmentCallProblem(call('remove', blocked.request), { error: inUse }), 'string');
  assert.equal(typeof environmentCallProblem(asked, { error: sections.remove.blocked.refusals.environment_in_use }), 'string');
});

test('unknown keys of a layer are kept: valid as sent and as answered', () => {
  const { request, success } = sections.write.preserveUnknown;
  assert.deepEqual(success.spec.viewHints, request.spec.viewHints);
  assert.equal(environmentCallProblem(call('write', { ...request, spec: { ...request.spec, instances: request.spec.instances.map(each => ({ ...each, hint: { a: [1] } })) } })), null);
});

test('the types take every shared sample', () => {
  const directory = mkdtempSync(join(tmpdir(), 'work-environment-v4-')), file = join(directory, 'samples.mts');
  const samples = [], takes = (type, value) => { if (value !== undefined) samples.push(`const _${samples.length}: ${type} = ${JSON.stringify(value)};`); };
  for (const [section, scenarios] of Object.entries(sections)) for (const { request, success, refusals = {}, result = success } of Object.values(scenarios)) {
    if (environment.operations[section]) { takes(`T.Operations['${section}']['input']`, request); takes(`T.Operations['${section}']['result']`, result); }
    for (const refusal of Object.values(refusals)) takes('T.Refusal', refusal);
  }
  const { list, lookup, branches, unregistered, mountable, noneOfKind, noBranches } = sections.sources;
  for (const each of [list, lookup, branches, unregistered, mountable, noneOfKind, noBranches]) takes('T.SourcesExchange', { input: each.request, result: each.success });
  takes('T.SourcesResult<{ id: string }>', branches.success);
  takes("T.SourcesResult<{ environmentId: string; kinds: T.SourceKind[] }>['sources']", mountable.success.sources);
  takes("T.SourcesResult<{ path: string }>['sources']", lookup.success.sources);
  samples.push('declare const draft: T.SourceDraft; const _draft: T.SpecInstance = draft;');
  // And what is no such thing is an error of its own.
  const refuses = (type, value) => samples.push(`// @ts-expect-error\nconst _${samples.length}: ${type} = ${JSON.stringify(value)};`);
  const { instance_in_use: inUse } = sections.write.unmount.refusals, { effects, ...noEffects } = inUse, { details, ...noDetails } = inUse;
  for (const value of [noEffects, noDetails, { ...inUse, effects: 'some' }, { ...inUse, details: { parameter: 'a', field: 'b' } }, { ...inUse, details: sections.remove.blocked.refusals.environment_in_use.details }]) refuses('T.Refusal', value);
  refuses('T.SourcesExchange', { input: branches.request, result: { sources: [] } });
  refuses('T.SourcesExchange', { input: mountable.request, result: branches.success });
  refuses('T.SourcesResult<{ id: string }>', list.success);
  for (const { instance: { source, ...instance }, ...row } of mountable.success.sources) refuses('T.SourceRow', { ...row, instance });
  refuses("T.Operations['reset']['input']", { id: sections.reset.plain.request.id });
  refuses("T.Operations['reset']['input']", { ...sections.reset.plain.request, spec: {} });
  refuses("T.Operations['reset']['result']", { id: 'env-patrol', revision: '2' });
  takes('T.VisitorContents', sections.visitor.contents.success);
  takes('T.OpenRequest', sections.submissions.post.request);
  for (const { success: { thread } } of Object.values(sections.sessions).filter(({ success }) => success.thread)) {
    takes('T.SessionEnvironmentDetail', thread.environment);
    takes('T.SessionWorkspaceDetail', thread.workspace);
  }
  for (const { environment, workspace } of sections.sessions.list.success.threads) { takes('T.SessionEnvironment', environment); takes('T.SessionWorkspace', workspace); }
  takes('T.AccessEnvironmentGrant[]', sections.access.list.success.environmentGrants);
  try {
    writeFileSync(file, `import type * as T from ${JSON.stringify(fileURLToPath(new URL('../work-environment-v4.d.mts', import.meta.url)).replace(/\.d\.mts$/, '.mjs'))};\n${samples.join('\n')}\n`);
    execFileSync(process.execPath, [fileURLToPath(import.meta.resolve('typescript/bin/tsc')), '--strict', '--noEmit', '--skipLibCheck', '--module', 'nodenext', file], { stdio: 'pipe', encoding: 'utf8' });
  } catch (error) { assert.fail(error.stdout || error.message); } finally { rmSync(directory, { recursive: true, force: true }); }
});
