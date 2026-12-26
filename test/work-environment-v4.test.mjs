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
  assert.deepEqual(Object.keys(environment.operations), ['list', 'contents', 'act', 'write', 'remove', 'write-secrets', 'sources']);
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
