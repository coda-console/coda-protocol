// Protocol definitions, names and the invocation envelope; no live store, scheduler or provider is involved.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import Ajv from 'ajv/dist/2020.js';
import { agentMessageProblem } from '../agent.mjs';
import { manifestProblem } from '../validate.mjs';
import {
  AGENT_GATEWAY_PROTOCOL, AGENT_PROTOCOL, AGENT_SANDBOX_PROTOCOL, CARD_PROTOCOL, CORE_PROTOCOLS, ENVIRONMENT_PROTOCOL, RUN_PROTOCOL, RESOURCE_GRANT_PROTOCOL, RESOURCE_PROTOCOL, RUN_STATES,
  RUN_TERMINAL_STATES, SESSION_PROTOCOL,
  compileFriendConditions, definitionProblem, formatProtocolName, invocationRequestProblem, invocationResponseProblem,
  ownedProtocolsProblem, parseProtocolName, protocolHasRecords, protocolNameProblem, protocolShortName, runStatusProblem,
} from '../protocol.mjs';

const reference = (kind = 'coda/run@1', id = 'run-1') => ({ kind, id });
const { permissions: _, ...runDefinition } = RUN_PROTOCOL;
const own = { ...runDefinition, name: 'my-plugin/thing@1' };
// The vector the backend and the clients check friend delegation, friend capabilities and Resource Grants against (vectors/README.md).
const friendResourceGrant = JSON.parse(readFileSync(new URL('../vectors/friend-resource-grant.json', import.meta.url), 'utf8'));

test('protocol names are parsed, formatted and validated as namespace/name@major', () => {
  const parsed = parseProtocolName('my-plugin/tool-2@10');
  assert.deepEqual(parsed, { namespace: 'my-plugin', name: 'tool-2', major: 10 });
  assert.equal(formatProtocolName(parsed), 'my-plugin/tool-2@10');
  for (const name of ['coda/run@1', 'a/b@1', 'a-/b-@9', 'my-plugin/x-y@42'])
    assert.equal(formatProtocolName(parseProtocolName(name)), name);
  for (const name of ['coda/run@1', 'a/b@1']) assert.equal(protocolNameProblem(name), null);

  for (const value of [undefined, null, 1, {}, [], '', 'coda', 'coda/run', '@1', 'coda/run@', 'coda/run@0',
    'coda/run@-1', 'coda/run@1.5', 'coda/run@01', 'Coda/run@1', 'coda/Run@1', 'coda/ru_n@1', 'coda/run@1\n',
    'coda//run@1', 'coda/run/extra@1', 'coda/run@1@2', `${'a'.repeat(41)}/b@1`]) {
    assert.equal(parseProtocolName(value), null, String(value));
    assert.equal(typeof protocolNameProblem(value), 'string', String(value));
    assert.equal(formatProtocolName(value), null);
  }
  assert.equal(protocolNameProblem('Coda/run@1', '名字'), '名字：须为「命名空间/名字@大版本」：命名空间以小写字母开头，名字以小写字母或数字开头，两者只用小写字母、数字和「-」（各至多 40 个字符），大版本是正整数，短名至多 63 个字符');
  assert.equal(formatProtocolName({ namespace: 'coda', name: 'run', major: 0 }), null);
  assert.equal(formatProtocolName({ namespace: 'coda', name: 'run', major: Number.MAX_SAFE_INTEGER + 1 }), null);
});

test('short names are deterministic, DNS-safe and keep every canonical name apart', () => {
  assert.equal(protocolShortName('coda/run@1'), 'coda-1run-21');
  assert.equal(protocolShortName('my-plugin/tool@2'), 'my-0plugin-1tool-22');
  assert.equal(protocolShortName('a-/b-@9'), 'a-0-1b-0-29');
  for (const name of ['coda/run@1', 'my-plugin/tool@2', 'a-/b-@9', 'a/v1@1', 'a/v@1', 'xn--a/b@1']) {
    const short = protocolShortName(name);
    assert.match(short, /^[a-z][a-z0-9-]*[0-9]$/, name);
    assert.ok(short.length <= 63, name);
  }
  const names = ['a-b/c@1', 'a/b-c@1', 'a-/b@1', 'a/b-@1', 'a/v1@1', 'a/v@1', 'a/1@1', 'a-1/b@1'];
  assert.equal(new Set(names.map(protocolShortName)).size, names.length);
  assert.equal(protocolShortName('not a name'), null);

  const longest = `${'a'.repeat(29)}/${'b'.repeat(29)}@1`;
  assert.equal(protocolShortName(longest).length, 63);
  assert.equal(protocolNameProblem(longest), null);
  assert.equal(definitionProblem({ ...own, name: longest }), null);
  const tooLong = `${'a'.repeat(29)}/${'b'.repeat(30)}@1`;
  assert.equal(protocolShortName(tooLong), null);
  assert.equal(parseProtocolName(tooLong), null);
  assert.equal(formatProtocolName({ namespace: 'a'.repeat(29), name: 'b'.repeat(30), major: 1 }), null);
  assert.equal(typeof protocolNameProblem(tooLong), 'string');
  assert.equal(typeof definitionProblem({ ...own, name: tooLong }), 'string');
  const expandedTooLong = `${'a'.repeat(29)}/${'b'.repeat(28)}-@1`;
  assert.equal(protocolShortName(expandedTooLong), null);
  assert.equal(typeof definitionProblem({ ...own, name: expandedTooLong }), 'string');
});

test('core definitions validate, and definitions reject malformed names, operations and schemas', () => {
  for (const protocol of Object.values(CORE_PROTOCOLS)) assert.equal(definitionProblem(protocol), null, protocol.name);
  assert.deepEqual(Object.keys(CORE_PROTOCOLS),
    ['coda/run@1', 'coda/agent@1', 'coda/agent-gateway@1', 'coda/session@1', 'coda/environment@1', 'coda/card@1', 'coda/resource@1']);
  assert.equal(definitionProblem(own), null);
  assert.deepEqual(Object.keys(RUN_PROTOCOL.operations), ['cancel']);
  assert.equal(AGENT_PROTOCOL.operations.spawn.run, true);
  const safe = Object.values(CORE_PROTOCOLS).flatMap(protocol =>
    Object.entries(protocol.operations).filter(([, operation]) => operation.safe).map(([name]) => `${protocol.name} ${name}`));
  assert.deepEqual(safe, ['coda/agent-gateway@1 catalog', 'coda/session@1 read', 'coda/environment@1 list', 'coda/environment@1 read']);
  const idempotent = Object.values(CORE_PROTOCOLS).flatMap(protocol =>
    Object.entries(protocol.operations).filter(([, operation]) => operation.idempotent).map(([name]) => `${protocol.name} ${name}`));
  assert.deepEqual(idempotent, ['coda/agent@1 forget', 'coda/session@1 draft']);

  const without = (value, key) => Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
  for (const definition of [null, [], {}, without(own, 'spec'), without(own, 'status'), without(own, 'operations'),
    { ...own, future: true }, { ...own, name: 'my-plugin/thing' }, { ...own, name: 'My-Plugin/thing@1' },
    { ...own, name: 'my-plugin/thing@0' }, { ...own, spec: null }, { ...own, status: 1 }])
    assert.equal(typeof definitionProblem(definition), 'string', JSON.stringify(definition));

  for (const definition of [
    { ...own, operations: { Do: { input: {}, result: {} } } },
    { ...own, operations: { do: {} } },
    { ...own, operations: { do: { input: {}, result: {}, run: true } } },
    { ...own, operations: { do: { input: {}, run: false } } },
    { ...own, operations: { do: { input: {}, run: true, safe: true } } },
    { ...own, operations: { do: { input: {}, result: {}, safe: false } } },
    { ...own, operations: { do: { input: {}, run: true, idempotent: true } } },
    { ...own, operations: { do: { input: {}, result: {}, idempotent: false } } },
    { ...own, operations: { do: { input: {}, result: {}, safe: true, idempotent: true } } },
    ...[0, -1, 1.5, '30000', null].map(timeout => ({ ...own, operations: { do: { input: {}, result: {}, timeout } } })),
    { ...own, operations: { do: { input: { type: 'not-a-type' }, result: {} } } },
    { ...own, operations: { do: { input: { $ref: '#/$defs/missing' }, result: {} } } },
  ]) assert.equal(typeof definitionProblem(definition), 'string', JSON.stringify(definition));
  assert.equal(definitionProblem({ ...own, operations: { start: { input: {}, run: true } } }), null);
  assert.equal(definitionProblem({ ...own, operations: { peek: { input: {}, result: {}, safe: true } } }), null);
  assert.equal(definitionProblem({ ...own, operations: { set: { input: {}, result: {}, idempotent: true } } }), null);
  for (const timeout of [undefined, 1, 30000])
    assert.equal(definitionProblem({ ...own, operations: { ask: { input: {}, result: {}, safe: true, timeout } } }), null, String(timeout));

  for (const plural of ['agents', 'a', 'my-things2', `a${'b'.repeat(62)}`]) assert.equal(definitionProblem({ ...own, plural }), null, plural);
  for (const plural of ['', 'Agents', '1agents', '-agents', 'my_things', 'a.b', `a${'b'.repeat(63)}`, 1, null])
    assert.match(definitionProblem({ ...own, plural }), /^协议定义\.plural：给人寻址的复数名/, String(plural));

  assert.match(definitionProblem(own, { namespace: 'other' }), /命名空间须为「other」/);
  assert.equal(definitionProblem(own, { namespace: 'my-plugin' }), null);
});

// A definition is read again and again as new objects (the backend reads the store's every round): what was compiled to check one
// goes with it.
test('a checked definition is not held on to, its schemas and what was compiled of them with it', async () => {
  setFlagsFromString('--expose-gc');
  const gc = runInNewContext('gc');
  const checked = () => {
    const definition = structuredClone({ ...own, operations: { do: { input: { type: 'object' }, result: { type: 'string' } } } });
    assert.equal(definitionProblem(definition), null);
    return [new WeakRef(definition.spec), new WeakRef(definition.operations.do.input)];
  };
  const schemas = Array.from({ length: 40 }, checked).flat();
  for (let i = 0; i < 5; i++) { await new Promise(resolve => setImmediate(resolve)); gc(); }
  assert.equal(schemas.filter(schema => schema.deref()).length, 0);
});

test('core protocols are addressed by plurals of their own: coda/agent@1 by agents, coda/card@1 by cards, coda/resource@1 by resource-types, the rest by their short names', () => {
  const plurals = Object.values(CORE_PROTOCOLS).map(protocol => protocol.plural ?? protocolShortName(protocol.name));
  assert.equal(new Set(plurals).size, plurals.length, plurals.join(', '));
  assert.equal(AGENT_PROTOCOL.plural, 'agents');
  assert.equal(AGENT_GATEWAY_PROTOCOL.plural, 'agent-gateways');
  assert.equal(CARD_PROTOCOL.plural, 'cards');
  assert.equal(RESOURCE_PROTOCOL.plural, 'resource-types');
});

test('a plugin owns definitions only in its own namespace', () => {
  const manifest = protocols => ({ id: 'my-plugin', name: 'my-plugin', contributes: { protocols } });
  assert.equal(ownedProtocolsProblem(manifest([own])), null);
  assert.equal(ownedProtocolsProblem({ name: 'my-plugin', contributes: {} }), null);
  assert.match(ownedProtocolsProblem(manifest([RUN_PROTOCOL])), /contributes\.protocols\[0\]\.name/);
  assert.match(ownedProtocolsProblem({ name: 'coda', contributes: { protocols: [own] } }), /coda.*保留/);
  assert.match(ownedProtocolsProblem({ contributes: { protocols: [own] } }), /id 或 name/);
  assert.match(ownedProtocolsProblem({ id: 'my-plugin', contributes: { protocols: {} } }), /须为数组/);
});

test('the manifest has the two protocol keys, with names and definitions checked', () => {
  assert.equal(manifestProblem({ id: 'my-plugin', contributes: { protocols: [own], protocolImplementations: ['coda/run@1', 'my-plugin/thing@1'] } }), null);
  assert.equal(manifestProblem({ id: 'my-plugin', contributes: { protocols: [], protocolImplementations: [] } }), null);
  for (const protocolImplementations of [[1], ['Coda/run@1'], ['coda/run@0'], ['coda/run@1', 'coda/run@1'], { name: 'coda/run@1' }])
    assert.match(manifestProblem({ contributes: { protocolImplementations } }), /protocolImplementations/);
  for (const protocols of [null, {}, [own, own], [{ ...own, name: 'bad name' }]])
    assert.match(manifestProblem({ id: 'my-plugin', contributes: { protocols } }), /protocols/);
});

test('run status is legal only when its state, result and awaiting reference agree', () => {
  const working = { state: 'working' };
  const waiting = { state: 'input-required', awaiting: reference('card', 'card-1') };
  const waitingOnCard = { state: 'input-required', awaiting: reference('coda/card@1', 'card-1') };
  const completed = { state: 'completed', result: { ok: true } };
  const failed = { state: 'failed', result: { code: 'failed' } };
  const canceled = { state: 'canceled' };
  const canceledWithResult = { state: 'canceled', result: { left: ['timer'] } };
  for (const status of [working, waiting, waitingOnCard, completed, failed, canceled, canceledWithResult])
    assert.equal(runStatusProblem(working, status), null, JSON.stringify(status));
  for (const status of [{ state: 'unknown' }, {}, { state: 'working', result: 1 },
    { state: 'input-required' }, { state: 'input-required', awaiting: reference(), result: 1 },
    { state: 'input-required', awaiting: null }, { state: 'completed' }, { state: 'failed' },
    { state: 'working', awaiting: reference() }, { state: 'completed', result: 1, awaiting: reference() }])
    assert.equal(typeof runStatusProblem(working, status), 'string', JSON.stringify(status));
  assert.deepEqual(RUN_STATES, ['working', 'input-required', 'completed', 'failed', 'canceled']);
  assert.deepEqual(RUN_TERMINAL_STATES, ['completed', 'failed', 'canceled']);
});

test('_coda/wait awaited is optional and must be a boolean', () => {
  const wait = { sessionId: 's1', waitId: 'build-1', state: 'waiting' };
  assert.equal(agentMessageProblem('_coda/wait', wait), null);
  for (const awaited of [true, false]) assert.equal(agentMessageProblem('_coda/wait', { ...wait, awaited }), null);
  for (const awaited of [null, 'false', 0, [], {}])
    assert.equal(typeof agentMessageProblem('_coda/wait', { ...wait, awaited }), 'string', JSON.stringify(awaited));
});

test('a terminal run cannot change again', () => {
  const working = { state: 'working' };
  const waiting = { state: 'input-required', awaiting: reference() };
  const completed = { state: 'completed', result: { ok: true } };
  const failed = { state: 'failed', result: { code: 'failed' } };
  const canceled = { state: 'canceled' };
  assert.equal(runStatusProblem(working, waiting), null);
  assert.equal(runStatusProblem(waiting, working), null);
  assert.equal(runStatusProblem(working, completed), null);
  for (const terminal of [completed, failed, canceled]) {
    assert.match(runStatusProblem(terminal, working), /终态/);
    assert.match(runStatusProblem(terminal, completed), /终态/);
    assert.match(runStatusProblem(terminal, terminal), /终态/);
  }
});

test('the invocation envelope answers with exactly one of result and run', () => {
  const request = { record: reference('coda/session@1', 'chat'), operation: 'post', input: { text: 'hi' },
    requestId: 'request-1', parent: reference('coda/run@1', 'caller-run'), awaited: true };
  const without = (value, key) => Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
  assert.equal(invocationRequestProblem(request), null);
  for (const value of [null, {}, { ...request, record: null }, { ...request, record: { kind: 'coda/session@1' } },
    { ...request, operation: 'Post' }, { ...request, operation: '' }, { ...request, requestId: '' },
    { ...request, requestId: 1 }, { ...request, future: true }, without(request, 'parent'), without(request, 'awaited'),
    { ...request, parent: null }, { ...request, parent: { kind: 'coda/run@1' } }, { ...request, awaited: 'true' }])
    assert.equal(typeof invocationRequestProblem(value), 'string', JSON.stringify(value));

  for (const deadline of [1, 1795000000000]) assert.equal(invocationRequestProblem({ ...request, deadline }), null, String(deadline));
  for (const deadline of ['1795000000000', -1, 0, 1.5, null])
    assert.equal(typeof invocationRequestProblem({ ...request, deadline }), 'string', JSON.stringify(deadline));

  assert.equal(invocationResponseProblem({ result: { ok: true } }), null);
  assert.equal(invocationResponseProblem({ result: null }), null);
  assert.equal(invocationResponseProblem({ run: reference() }), null);
  for (const value of [null, {}, { result: 1, run: reference() }, { run: null },
    { run: reference(), result: 1 }, { result: 1, future: true }])
    assert.equal(typeof invocationResponseProblem(value), 'string', JSON.stringify(value));
  for (const run of [{}, { kind: 'coda/run@1' }, { kind: 'coda/run@1', id: '' }, { kind: 'coda/run@1', id: 'x', future: true }])
    assert.equal(typeof invocationResponseProblem({ run }), 'string', JSON.stringify(run));
});

// Each schema of a definition, compiled on its own: spec, status and every operation's input and result.
function checks(protocol) {
  const ajv = new Ajv({ strict: false });
  const operations = Object.fromEntries(Object.entries(protocol.operations).map(([name, operation]) =>
    [name, { input: ajv.compile(operation.input), result: operation.result && ajv.compile(operation.result) }]));
  return { spec: ajv.compile(protocol.spec), status: ajv.compile(protocol.status), operations };
}

test('agent records name the plugin of their program, and spawn takes a child\'s project, thread, settings and first task', () => {
  const { spec, status, operations: { spawn } } = checks(AGENT_PROTOCOL);
  assert.deepEqual(Object.keys(AGENT_PROTOCOL.operations), ['spawn', 'forget']);
  const record = { agent: 'codex', title: 'Codex', defaultModel: 'gpt-5', models: [{ id: 'gpt-5', efforts: [], options: [] }],
    modes: [{ id: 'auto', name: '自动' }] };
  for (const value of [record, { ...record, plugin: 'codex' }, { ...record, plugin: 'my-agent-2' }]) assert.equal(spec(value), true, JSON.stringify(value));
  for (const plugin of ['', 'Codex', '1codex', 'my_agent', 'a'.repeat(41), 1])
    assert.equal(spec({ ...record, plugin }), false, JSON.stringify(plugin));
  assert.equal(spec({ ...record, provider: 'codex' }), false);
  // On purpose: the tiers are the plugin's declaration and `modes` is what the Agent reported, and the two are not checked against each other (`modes` is empty until the catalog is read).
  const tiers = { manual: 'default', auto: 'acceptEdits', full: null, safe: ['plan'], default: 'manual' };
  for (const value of [null, tiers, { ...tiers, safe: [], default: null }, { manual: null, auto: null, full: null, safe: [], default: 'safe' }])
    assert.equal(spec({ ...record, tiers: value }), true, JSON.stringify(value));
  assert.equal(spec({ ...record, modes: [], tiers }), true, 'modes not read yet, tiers already declared');
  const { safe, ...noSafe } = tiers;
  for (const value of [{}, noSafe, { ...tiers, extra: 1 }, { ...tiers, manual: '' }, { ...tiers, auto: 1 }, { ...tiers, safe: [''] }, { ...tiers, safe: 'plan' },
    { ...tiers, default: 'root' }, { ...tiers, default: undefined }, 'manual', []])
    assert.equal(spec({ ...record, tiers: value }), false, JSON.stringify(value));
  assert.equal(status({}), true);

  const input = { projectId: 'p1', threadId: 't1', title: '修 bug', text: '先读 README', parentTitle: '主会话', parentUnattended: false };
  const { parentUnattended, ...bare } = input;
  for (const value of [input, { ...input, settings: { model: 'gpt-5', effort: 'high' }, checkout: { branch: 'main' } },
    { ...input, parentApproval: 'manual' }, ...['safe', 'manual', 'auto', 'full'].map(parentApproval => ({ ...bare, parentApproval }))])
    assert.equal(spawn.input(value), true, JSON.stringify(value));
  const without = key => Object.fromEntries(Object.entries(input).filter(([name]) => name !== key));
  for (const value of [{}, bare, ...Object.keys(input).filter(key => key !== 'parentUnattended').map(without), { ...input, agent: 'codex' }, { ...input, parentUnattended: 'no' },
    { ...input, parentApproval: 'root' }, { ...input, parentApproval: null }, { ...bare, parentApproval: 'ask' },
    { ...input, settings: 'gpt-5' }, { ...input, checkout: [] }, { ...input, threadId: 1 }])
    assert.equal(spawn.input(value), false, JSON.stringify(value));
});

test('coda/agent@1 has the streams acp-out (read, frames) and acp-in (write, frames), each taking UUID parameters, and in no group but lend; spawn and the groups read and spawn stay as they were', () => {
  assert.deepEqual(Object.keys(AGENT_PROTOCOL.streams), ['acp-out', 'acp-in', 'project-in', 'project-out', 'attachment-in', 'file-out']);
  const { 'acp-out': out, 'acp-in': inn } = AGENT_PROTOCOL.streams;
  assert.deepEqual({ shape: out.shape, frames: out.frames }, { shape: 'read', frames: true });
  assert.deepEqual({ shape: inn.shape, frames: inn.frames }, { shape: 'write', frames: true });
  assert.equal(definitionProblem(AGENT_PROTOCOL), null);
  const [one, two] = ['3f2a9c1e-5b7d-4e8a-9c01-2d4f6a8b0c1e', '3F2A9C1E-5B7D-4E8A-9C01-2D4F6A8B0C1F'];
  const ajv = new Ajv({ strict: false });
  const acceptOut = ajv.compile(out.input), acceptIn = ajv.compile(inn.input);
  for (const query of [{ participant: one, connection: two }, { participant: two, connection: one }]) assert.equal(acceptOut(query), true, JSON.stringify(query));
  for (const query of [{}, { participant: one }, { connection: one }, { participant: one, connection: 'not-a-uuid' }, { participant: '', connection: one },
    { participant: one, connection: two, extra: 'x' }, { participant: 1, connection: one }, { participant: one, connection: `${two}0`, }])
    assert.equal(acceptOut(query), false, JSON.stringify(query));
  assert.equal(acceptIn({ connection: one }), true);
  for (const query of [{}, { connection: 'x' }, { connection: 1 }, { participant: one, connection: two }, { connection: one, extra: 'x' }]) assert.equal(acceptIn(query), false, JSON.stringify(query));
  // the groups read and spawn are what they were; the streams are in lend only
  for (const name of ['read', 'spawn']) assert.equal(AGENT_PROTOCOL.permissions[name].streams, undefined);
  assert.deepEqual(AGENT_PROTOCOL.permissions.spawn.operations, ['spawn']);
  // records written before the streams were declared, and ones with tiers, still pass
  const { spec } = checks(AGENT_PROTOCOL);
  const record = { agent: 'codex', title: 'Codex', defaultModel: 'gpt-5', models: [], modes: [] };
  assert.equal(spec(record), true);
  assert.equal(spec({ ...record, plugin: 'codex', tiers: null }), true);
});

test('coda/agent@1 has the streams project-in (write) and project-out (read), bytes not frames, each taking a participant and a turn, both UUIDs', () => {
  const { 'project-in': inn, 'project-out': out } = AGENT_PROTOCOL.streams;
  assert.deepEqual({ shape: inn.shape, frames: inn.frames }, { shape: 'write', frames: undefined });
  assert.deepEqual({ shape: out.shape, frames: out.frames }, { shape: 'read', frames: undefined });
  assert.equal(definitionProblem(AGENT_PROTOCOL), null);
  assert.deepEqual(inn.input, out.input);
  const [one, two] = ['3f2a9c1e-5b7d-4e8a-9c01-2d4f6a8b0c1e', '3F2A9C1E-5B7D-4E8A-9C01-2D4F6A8B0C1F'];
  const accept = new Ajv({ strict: false }).compile(inn.input);
  for (const query of [{ participant: one, turn: two }, { participant: two, turn: one }]) assert.equal(accept(query), true, JSON.stringify(query));
  for (const query of [{}, { participant: one }, { turn: one }, { participant: one, turn: 'not-a-uuid' }, { participant: '', turn: one }, { participant: 1, turn: one },
    { participant: one, turn: `${two}0` }, { participant: one, turn: two, connection: one }, { participant: one, turn: two, extra: 'x' }])
    assert.equal(accept(query), false, JSON.stringify(query));
});

test('coda/agent@1 has the stream attachment-in (write, bytes): a participant, an attachment and a file name, an optional grant, and a name that is a file name', () => {
  const stream = AGENT_PROTOCOL.streams['attachment-in'];
  assert.deepEqual({ shape: stream.shape, frames: stream.frames }, { shape: 'write', frames: undefined });
  assert.deepEqual(Object.keys(stream.input.properties), ['participant', 'attachment', 'name', 'grant']);
  assert.deepEqual(stream.input.required, ['participant', 'attachment', 'name']);
  assert.equal(stream.input.additionalProperties, false);
  assert.equal(definitionProblem(AGENT_PROTOCOL), null);
  const UUID = '3f2a9c1e-5b7d-4e8a-9c01-2d4f6a8b0c1e', OTHER = '3F2A9C1E-5B7D-4E8A-9C01-2D4F6A8B0C1F';
  const accept = new Ajv({ strict: false }).compile(stream.input), query = { participant: UUID, attachment: OTHER, name: 'photo.png' };
  assert.equal(accept(query), true);
  assert.equal(accept({ ...query, grant: OTHER }), true);
  // a file name: what the schema can say of it; the 255 bytes of UTF-8 is not among them (a code point is one to four bytes), so the bound
  // here is the 255 characters that no name of more than 255 bytes can be under
  for (const name of ['a', 'photo.png', '图片 1.png', '.hidden', '...', 'a b', 'a\\b', "it's", 'a'.repeat(255)]) assert.equal(accept({ ...query, name }), true, JSON.stringify(name));
  for (const name of ['', '.', '..', '/', 'a/b', '/a', 'a/', 'a\u0000b', 'a\nb', 'a\tb', 'a\r', '\u001f', 'a\u007f', 'a'.repeat(256), '图'.repeat(256), 1, null, ['a'], { a: 1 }])
    assert.equal(accept({ ...query, name }), false, JSON.stringify(name));
  const without = key => Object.fromEntries(Object.entries(query).filter(([name]) => name !== key));
  for (const value of [{}, without('participant'), without('attachment'), without('name'), { ...query, participant: 'x' }, { ...query, attachment: 'x' }, { ...query, attachment: '' }, { ...query, attachment: 1 },
    { ...query, grant: 'x' }, { ...query, grant: '' }, { ...query, target: UUID }, { ...query, connection: UUID }, { ...query, turn: UUID }, { ...query, extra: 'x' }])
    assert.equal(accept(value), false, JSON.stringify(value));
});

test('coda/agent@1 has the stream file-out (read, bytes): a participant and a path, an optional grant, no connection, and a path that is an absolute one', () => {
  const stream = AGENT_PROTOCOL.streams['file-out'];
  assert.deepEqual({ shape: stream.shape, frames: stream.frames, subprotocol: stream.subprotocol }, { shape: 'read', frames: undefined, subprotocol: undefined });
  assert.deepEqual(Object.keys(stream.input.properties), ['participant', 'path', 'grant']);
  assert.deepEqual(stream.input.required, ['participant', 'path']);
  assert.equal(stream.input.additionalProperties, false);
  assert.equal(definitionProblem(AGENT_PROTOCOL), null);
  const UUID = '3f2a9c1e-5b7d-4e8a-9c01-2d4f6a8b0c1e', OTHER = '3F2A9C1E-5B7D-4E8A-9C01-2D4F6A8B0C1F';
  const accept = new Ajv({ strict: false }).compile(stream.input), query = { participant: UUID, path: '/tmp/photo.png' };
  assert.equal(accept(query), true);
  assert.equal(accept({ ...query, grant: OTHER }), true);
  // a path: what the schema can say of it; the 4096 bytes of UTF-8 is not among them, so the bound here is the 4096 characters that no path
  // of more than 4096 bytes can be under
  for (const path of ['/', '/a', '/tmp/a b.png', '/图/片.png', '/a/../b', '//a', "/it's", '/a\\b', `/${'a'.repeat(4095)}`]) assert.equal(accept({ ...query, path }), true, JSON.stringify(path).slice(0, 40));
  for (const path of ['', 'a', 'a/b', './a', '../a', '~/a', ' /a', '/a\u0000b', '/a\nb', '/a\tb', '/a\r', '/\u001f', '/a\u007f', `/${'a'.repeat(4096)}`, 1, null, ['/a'], { a: 1 }])
    assert.equal(accept({ ...query, path }), false, JSON.stringify(path).slice(0, 40));
  const without = key => Object.fromEntries(Object.entries(query).filter(([name]) => name !== key));
  for (const value of [{}, without('participant'), without('path'), { ...query, participant: 'x' }, { ...query, participant: '' }, { ...query, grant: 'x' }, { ...query, grant: '' },
    { ...query, connection: UUID }, { ...query, attachment: UUID }, { ...query, name: 'a' }, { ...query, target: UUID }, { ...query, extra: 'x' }])
    assert.equal(accept(value), false, JSON.stringify(value));
});

test('coda/agent@1: grant is optional on the six streams, forget takes a grant, lend holds those seven and the groups read and spawn are as before', () => {
  const UUID = '3f2a9c1e-5b7d-4e8a-9c01-2d4f6a8b0c1e', OTHER = '3F2A9C1E-5B7D-4E8A-9C01-2D4F6A8B0C1F';
  const ajv = new Ajv({ strict: false });
  const queries = { 'acp-out': { participant: UUID, connection: OTHER }, 'acp-in': { connection: UUID }, 'project-in': { participant: UUID, turn: OTHER }, 'project-out': { participant: UUID, turn: OTHER },
    'attachment-in': { participant: UUID, attachment: OTHER, name: 'photo.png' }, 'file-out': { participant: UUID, path: '/tmp/photo.png' } };
  for (const [name, query] of Object.entries(queries)) {
    const accept = ajv.compile(AGENT_PROTOCOL.streams[name].input);
    assert.deepEqual(AGENT_PROTOCOL.streams[name].input.required, Object.keys(query), name);
    assert.equal(accept(query), true, name);
    assert.equal(accept({ ...query, grant: OTHER }), true, `${name} with a grant`);
    for (const grant of ['', 'not-a-uuid', 1, null]) assert.equal(accept({ ...query, grant }), false, `${name} grant ${JSON.stringify(grant)}`);
    assert.equal(accept({ ...query, extra: 'x' }), false, name);
  }
  const { forget } = checks(AGENT_PROTOCOL).operations;
  assert.equal(AGENT_PROTOCOL.operations.forget.run, undefined);
  for (const input of [{ grant: UUID }, { grant: OTHER }]) assert.equal(forget.input(input), true, JSON.stringify(input));
  for (const input of [{}, { grant: '' }, { grant: 'x' }, { grant: 1 }, { grant: UUID, extra: 1 }, { participant: UUID }]) assert.equal(forget.input(input), false, JSON.stringify(input));
  assert.equal(forget.result({}), true);
  assert.equal(forget.result({ forgotten: true }), false);
  const { lend, ...others } = AGENT_PROTOCOL.permissions;
  assert.deepEqual([...lend.operations, ...lend.streams].sort(), ['acp-in', 'acp-out', 'attachment-in', 'file-out', 'forget', 'project-in', 'project-out']);
  assert.deepEqual(others, { read: { title: '查看机器上装着哪些 Agent，以及它们的模型与模式', trial: true, read: true },
    spawn: { title: '用 Agent 开一个新会话并交给它任务', trial: true, operations: ['spawn'] } });
  assert.equal(definitionProblem(AGENT_PROTOCOL), null);
  // records of before pass as they did
  const { spec } = checks(AGENT_PROTOCOL);
  assert.equal(spec({ agent: 'codex', title: 'Codex', defaultModel: 'gpt-5', models: [], modes: [] }), true);
});

test('coda/agent-gateway@1 is a source of lendable agents: an empty spec, a revision, the query catalog, and the six streams of coda/agent@1 each with a target', () => {
  const UUID = '3f2a9c1e-5b7d-4e8a-9c01-2d4f6a8b0c1e', OTHER = '3F2A9C1E-5B7D-4E8A-9C01-2D4F6A8B0C1F';
  assert.equal(AGENT_GATEWAY_PROTOCOL.name, 'coda/agent-gateway@1');
  assert.equal(definitionProblem(AGENT_GATEWAY_PROTOCOL), null);
  assert.equal(AGENT_GATEWAY_PROTOCOL.permissions, undefined);
  const { spec, status, operations: { catalog } } = checks(AGENT_GATEWAY_PROTOCOL);
  assert.deepEqual(Object.keys(AGENT_GATEWAY_PROTOCOL.operations), ['catalog']);
  assert.equal(spec({}), true);
  assert.equal(spec({ extra: 1 }), false);
  for (const value of [{ catalogRevision: 'r1' }, { catalogRevision: 'x'.repeat(200) }]) assert.equal(status(value), true, JSON.stringify(value));
  for (const value of [{}, { catalogRevision: '' }, { catalogRevision: 'x'.repeat(201) }, { catalogRevision: 1 }, { catalogRevision: 'r', extra: 1 }]) assert.equal(status(value), false, JSON.stringify(value));

  assert.equal(catalog.input({}), true);
  for (const input of [{ extra: 1 }, { target: UUID }]) assert.equal(catalog.input(input), false, JSON.stringify(input));
  const agent = { agent: 'codex', title: 'Codex', defaultModel: 'gpt-5', models: [{ id: 'gpt-5', efforts: [{ id: 'high' }], options: [{ id: 'fast', type: 'boolean' }] }], modes: [{ id: 'auto' }] };
  const target = { id: UUID, location: '好友 · 小明 · 工作站', spec: agent };
  // the target numbers are unique, said in the description only: the keyword for it is not one of a strict Ajv, which the host compiles with
  const ids = n => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
  for (const value of [{ targets: [] }, { targets: [target] }, { targets: [target, { ...target, id: OTHER, spec: { ...agent, plugin: 'codex', tiers: null } }] },
    { targets: ids(500).map(id => ({ ...target, id })) }]) assert.equal(catalog.result(value), true, JSON.stringify(value).slice(0, 80));
  const without = key => Object.fromEntries(Object.entries(target).filter(([name]) => name !== key));
  for (const value of [{}, { targets: 'x' }, { targets: [{}] }, { targets: [without('id')] }, { targets: [without('location')] }, { targets: [without('spec')] },
    { targets: [{ ...target, id: 'x' }] }, { targets: [{ ...target, location: '' }] }, { targets: [{ ...target, location: 'x'.repeat(201) }] },
    { targets: [{ ...target, extra: 1 }] }, { targets: [{ ...target, spec: { ...agent, provider: 'x' } }] }, { targets: [{ ...target, spec: { ...agent, models: [{ id: 'm' }] } }] },
    { targets: [{ ...target, spec: { ...agent, models: [{ id: 'm', efforts: [], options: [{ id: 'o', type: 'select' }] }] } }] },
    { targets: ids(501).map(id => ({ ...target, id })) }, { targets: [target], extra: 1 }])
    assert.equal(catalog.result(value), false, JSON.stringify(value).slice(0, 80));
  // its target spec is the spec of coda/agent@1: followed from the result's items through the references to what they name, the same
  // properties, and every reference inside it names there what it names in the spec of coda/agent@1
  const root = AGENT_GATEWAY_PROTOCOL.operations.catalog.result;
  const pointed = (schema, ref) => { assert.match(ref, /^#\//); return ref.slice(2).split('/').reduce((node, key) => node[key], schema); };
  const targetSchema = pointed(root, root.properties.targets.items.$ref), specSchema = pointed(root, targetSchema.properties.spec.$ref);
  const { $schema, $defs, ...agentSpec } = AGENT_PROTOCOL.spec;
  assert.deepEqual(specSchema, agentSpec);
  const refsOf = node => node === null || typeof node !== 'object' ? [] : Object.entries(node).flatMap(([key, value]) => key === '$ref' ? [value] : refsOf(value));
  const seen = new Set(), pending = refsOf(specSchema);
  for (let ref; (ref = pending.pop()) !== undefined;) {
    if (seen.has(ref)) continue;
    seen.add(ref);
    assert.deepEqual(pointed(root, ref), pointed(AGENT_PROTOCOL.spec, ref), ref);
    pending.push(...refsOf(pointed(root, ref)));
  }
  assert.deepEqual([...seen].sort(), ['#/$defs/level', '#/$defs/option']);

  // the six streams: those of coda/agent@1 by name and shape, each with a required target and no grant
  assert.deepEqual(Object.keys(AGENT_GATEWAY_PROTOCOL.streams), ['acp-out', 'acp-in', 'project-in', 'project-out', 'attachment-in', 'file-out']);
  const ajv = new Ajv({ strict: false });
  for (const [name, { shape, frames, input }] of Object.entries(AGENT_GATEWAY_PROTOCOL.streams)) {
    const own = AGENT_PROTOCOL.streams[name];
    assert.deepEqual({ shape, frames }, { shape: own.shape, frames: own.frames }, name);
    const { grant, ...params } = own.input.properties;
    assert.deepEqual(Object.keys(input.properties), ['target', ...Object.keys(params)], name);
    for (const [key, schema] of Object.entries(params)) assert.deepEqual(input.properties[key], schema, `${name} ${key}`);
    const { description, ...uuid } = AGENT_PROTOCOL.streams['acp-in'].input.properties.connection;
    assert.deepEqual(input.properties.target, uuid, `${name} target`);
    assert.deepEqual(input.required, ['target', ...own.input.required], name);
    const accept = ajv.compile(input);
    const query = Object.fromEntries(input.required.map(key => [key, key === 'path' ? '/tmp/photo.png' : key === 'name' ? 'photo.png' : UUID]));
    assert.equal(accept(query), true, name);
    for (const key of input.required) assert.equal(accept(Object.fromEntries(Object.entries(query).filter(([k]) => k !== key))), false, `${name} without ${key}`);
    assert.equal(accept({ ...query, target: 'x' }), false, name);
    assert.equal(accept({ ...query, grant: UUID }), false, `${name}: no grant`);
    assert.equal(accept({ ...query, extra: 'x' }), false, name);
  }
});

test('session records, messages, posts and drafts follow coda/session@1', () => {
  const { spec, status, operations: { read, post, draft } } = checks(SESSION_PROTOCOL);
  assert.deepEqual(Object.keys(SESSION_PROTOCOL.operations), ['read', 'post', 'draft']);
  assert.equal(SESSION_PROTOCOL.operations.post.run, true);
  assert.equal(SESSION_PROTOCOL.operations.post.result, undefined);
  assert.equal(SESSION_PROTOCOL.operations.read.run, undefined);
  assert.equal(SESSION_PROTOCOL.operations.draft.run, undefined);

  const record = { title: '项目群', container: { id: 'wx-1', title: '我的微信' } };
  assert.equal(spec(record), true);
  assert.equal(spec({ ...record, environment: { kind: 'coda/environment@1', id: 'box-1' } }), true);
  for (const value of [{ title: '项目群' }, { ...record, container: { kind: 'wx', id: 'wx-1' } },
    { ...record, environment: { kind: 'coda/run@1', id: 'box-1' } }, { ...record, future: true }])
    assert.equal(spec(value), false, JSON.stringify(value));

  const participants = [{ id: 'u1', name: '小王', kind: 'person' }, { id: 'bot', name: 'Coda', kind: 'bot', self: true }];
  assert.equal(status({ participants: [] }), true);
  assert.equal(status({ head: 'c9', participants, state: 'unreachable', reason: '掉线了' }), true);
  for (const value of [{}, { head: '', participants }, { participants: [{ id: 'u1', name: '小王', kind: 'robot' }] },
    { participants: [{ id: 'bot', name: 'Coda', kind: 'bot', self: false }] }, { participants, state: 'gone' }])
    assert.equal(status(value), false, JSON.stringify(value));
  assert.equal(status({ participants, activity: { participant: 'u1', text: '正在搜索代码' } }), true);
  assert.equal(status({ participants, activity: { participant: 'u1', text: '字'.repeat(200) } }), true);
  for (const activity of [null, [], {}, { participant: 'u1' }, { participant: '', text: '搜索' },
    { participant: 'u1', text: '' }, { participant: 'u1', text: '字'.repeat(201) },
    ...['\n', '\r', '\u2028', '\u2029'].flatMap(line => ['搜索'+line, `搜索${line}代码`].map(text => ({ participant: 'u1', text })))])
    assert.equal(status({ participants, activity }), false, JSON.stringify(activity));
  // A participant's avatar is a picture in the provider's own streaming service, as a media part's file is.
  const pictured = avatar => ({ participants: [{ id: 'u1', name: '小王', kind: 'person', avatar }] });
  assert.equal(status(pictured({ service: 'media', path: 'avatar/u1/ab12' })), true);
  for (const avatar of [{}, { service: 'media' }, { path: 'avatar/u1' }, { service: '', path: 'a' }, { service: 'media', path: '' },
    { service: 'media', path: 'a', url: 'https://x' }, 'https://x/a.jpg'])
    assert.equal(status(pictured(avatar)), false, JSON.stringify(avatar));
  for (const accepts of [{}, { audio: {} }, { audio: { maxDuration: 60 } }, { audio: { maxDuration: 0.5 } }])
    assert.equal(status({ participants, accepts }), true, JSON.stringify(accepts));
  for (const accepts of [['audio'], { audio: true }, { audio: { maxDuration: 0 } }, { audio: { maxDuration: '60' } },
    { audio: { maxSize: 1 } }, { image: {} }, { video: {} }, { file: {} }, { text: {} }, { thinking: {} }])
    assert.equal(status({ participants, accepts }), false, JSON.stringify(accepts));
  // notify is an optional boolean: only true asks the observer to alert the user.
  for (const notify of [true, false]) assert.equal(status({ participants, notify }), true, JSON.stringify(notify));
  for (const notify of ['true', 1, null, {}]) assert.equal(status({ participants, notify }), false, JSON.stringify(notify));

  for (const input of [{}, { limit: 20 }, { after: 'c1', limit: 1 }, { before: 'c9' }, { before: 'c9', limit: 100 }])
    assert.equal(read.input(input), true, JSON.stringify(input));
  for (const input of [{ limit: 0 }, { limit: 101 }, { limit: 1.5 }, { after: '' }, { before: '' }, { since: 'c1' },
    { after: 'c1', before: 'c9' }, { after: 'c1', before: 'c9', limit: 10 }])
    assert.equal(read.input(input), false, JSON.stringify(input));

  const message = { id: 'm1', cursor: 'c1', sender: 'u1', text: '你好 @Coda' };
  assert.equal(read.result({ messages: [{ ...message, senderName: '小王' }], cursor: 'c1', more: true }), true);
  const rich = { ...message, id: 'm2', cursor: 'c2', replyTo: 'm0', mentions: ['bot'], createdAt: '2026-11-07T08:00:00Z',
    parts: [{ type: 'text', text: '你好' }, { type: 'image', name: 'a.png', size: 10, mime: 'image/png', service: 'media' },
      { type: 'thinking', text: '想一想' }, { type: 'tool', text: 'ls' }] };
  const recall = { id: 'm3', cursor: 'c3', sender: 'u1', text: '', about: { message: 'm1', change: 'recall' } };
  const reaction = { id: 'm4', cursor: 'c4', sender: 'u1', text: '👍', about: { message: 'm2', change: 'reaction', value: '👍' } };
  assert.equal(read.result({ messages: [message, rich, recall, reaction], cursor: 'c4', more: false }), true);
  assert.equal(read.result({ messages: [], cursor: null, more: false }), true);
  const photo = { type: 'image', name: 'IMG_0412.jpg', size: 2310144, mime: 'image/jpeg', width: 3024, height: 4032,
    thumb: '/9j/'.repeat(2048), service: 'media', path: 'msg/m7/IMG_0412.jpg' };
  const clip = { type: 'video', name: 'a.mov', width: 1, height: 1, duration: 0, thumb: '/9j/', service: 'media', path: 'a.mov' };
  const previewed = { ...photo, preview: 'msg/m7/IMG_0412.preview.jpg' };
  const voice = { type: 'audio', name: 'voice.m4a', size: 8123, mime: 'audio/mp4', duration: 5, service: 'media', path: 'msg/m8/voice.m4a' };
  const media = { ...message, id: 'm5', cursor: 'c5', parts: [photo, clip, { type: 'video', name: 'b.mp4', duration: 12.5 }, previewed,
    { type: 'video', name: 'c.mp4', service: 'media', preview: 'c.jpg' }, voice] };
  assert.equal(read.result({ messages: [media], cursor: 'c5', more: false }), true);
  const badMedia = [{ ...photo, service: undefined }, { ...photo, thumb: 'x'.repeat(8193) }, { ...photo, width: 0 },
    { ...photo, height: 1.5 }, { ...clip, duration: -1 }, { ...photo, path: '' }, { ...photo, path: 'x'.repeat(2049) },
    { type: 'image', name: 'a.jpg', preview: 'a.jpg' }, { ...previewed, preview: '' }, { ...previewed, preview: 'x'.repeat(2049) },
    { ...voice, duration: -1 }, { type: 'voice', name: 'a.m4a' }];
  const uploaded = { type: 'audio', name: 'voice.m4a', mime: 'audio/mp4', duration: 5, upload: 'up_1' };
  for (const part of [...badMedia, uploaded])
    assert.equal(read.result({ messages: [{ ...message, parts: [part] }], cursor: 'c1', more: false }), false, JSON.stringify(part));
  for (const bad of [{ ...message, sender: undefined }, { ...message, senderName: 1 }, { ...message, senderName: 'x'.repeat(201) }, { ...message, parts: [{ type: 'image' }] },
    { ...message, parts: [{ type: 'text', text: 'x', name: 'a' }] }, { ...message, parts: [{ type: 'audio' }] },
    { ...message, about: { message: 'm0', change: 'delete' } }, { ...message, about: { change: 'edit' } }])
    assert.equal(read.result({ messages: [bad], cursor: 'c1', more: false }), false, JSON.stringify(bad));
  for (const value of [{ messages: [], more: false }, { messages: [], cursor: '', more: false }, { messages: [], cursor: null }])
    assert.equal(read.result(value), false, JSON.stringify(value));

  assert.equal(post.input({ text: '收到' }), true);
  assert.equal(post.input({ text: '看图', parts: [{ type: 'file', name: 'a.zip' }], replyTo: 'm1', mentions: ['u1'] }), true);
  assert.equal(post.input({ text: '看图', parts: [photo, clip, previewed] }), true);
  assert.equal(post.input({ text: '[语音] 5″', parts: [voice, uploaded, { ...uploaded, upload: 'x'.repeat(200) }] }), true);
  const badUploads = [{ ...uploaded, upload: '' }, { ...uploaded, upload: 'x'.repeat(201) }, { ...uploaded, upload: 1 },
    { ...uploaded, service: 'media' }, { ...uploaded, service: 'media', path: 'a.m4a' }, { ...uploaded, service: 'media', preview: 'a.jpg' }];
  for (const input of [...badUploads.map(part => ({ text: 'x', parts: [part] })), {}, { text: 1 }, { text: 'x', sender: 'u1' }, { text: 'x', parts: [{ type: 'file' }] }, { text: 'x', mentions: [''] },
    ...badMedia.map(part => ({ text: 'x', parts: [part] }))])
    assert.equal(post.input(input), false, JSON.stringify(input));

  for (const input of [{ text: '', version: 0 }, { text: '收到', version: 1762675200000 },
    { text: '收到', version: 2, steps: [{ text: '收', delayMs: 0 }, { text: '收到', delayMs: 180 }] }, { text: '', version: 3, steps: [] }])
    assert.equal(draft.input(input), true, JSON.stringify(input));
  for (const input of [{}, { text: '收到' }, { version: 1 }, { text: '收到', version: -1 }, { text: '收到', version: 1.5 },
    { text: '收到', version: '1' }, { text: 1, version: 1 }, { text: 'x'.repeat(65537), version: 1 }, { text: 'x', version: 1, parts: [] },
    { text: 'x', version: 1, steps: [{ text: 'x' }] }, { text: 'x', version: 1, steps: [{ text: 'x', delayMs: -1 }] },
    { text: 'x', version: 1, steps: [{ text: 'x', delayMs: 600001 }] }, { text: 'x', version: 1, steps: [{ text: 'x', delayMs: 1, at: 0 }] },
    { text: 'x', version: 1, steps: Array.from({ length: 1001 }, () => ({ text: 'x', delayMs: 0 })) }])
    assert.equal(draft.input(input), false, JSON.stringify(input));
  assert.equal(draft.result({}), true);
  assert.equal(draft.result({ accepted: true }), false);
});

test('a file part of coda/session@1 may carry reply, read and posted alike; no other media part may', () => {
  const { operations: { read, post } } = checks(SESSION_PROTOCOL);
  const source = { kind: 'coda/thread@1', id: 'thread-1', holder: '9f0c0a9e-6d0b-4a4c-9a36-0c4b8ae7e0d1' };
  const bare = { title: '修登录超时', agent: 'Codex', at: '2027-01-02T08:00:00Z' };
  const file = { type: 'file', name: '回复.md', mime: 'text/markdown' };
  const accepts = {
    read: part => read.result({ messages: [{ id: 'm1', cursor: 'c1', sender: 'u1', text: '回复', parts: [part] }], cursor: 'c1', more: false }),
    post: part => post.input({ text: '回复', parts: [part] }),
  };
  for (const [part, expected] of [
    [file, true],
    [{ ...file, reply: { ...bare, source } }, true],
    [{ ...file, reply: bare }, true],
    ...['image', 'video', 'audio'].map(type => [{ ...file, type, reply: bare }, false]),
    ...['kind', 'id', 'holder'].map(key => [{ ...file, reply: { ...bare, source: { ...source, [key]: undefined } } }, false]),
    [{ ...file, reply: { ...bare, source: { ...source, grant: 'g1' } } }, false],
  ])
    for (const [side, accept] of Object.entries(accepts)) assert.equal(accept(part), expected, `${side} ${JSON.stringify(part)}`);
});

test('environment records, listings and reads follow the read-only coda/environment@1', () => {
  const { spec, status, operations: { list, read } } = checks(ENVIRONMENT_PROTOCOL);
  assert.deepEqual(Object.keys(ENVIRONMENT_PROTOCOL.operations), ['list', 'read']);

  assert.equal(spec({ title: '云主机', actions: ['read'] }), true);
  assert.equal(spec({ title: '云主机', container: { id: 'acct', title: '账号' }, actions: ['read', 'checkout', 'delete', 'exec'] }), true);
  for (const value of [{ title: '云主机' }, { title: '云主机', actions: ['write'] }, { title: '云主机', actions: ['read', 'read'] },
    { title: '云主机', actions: ['read'], container: { id: 'acct' } }])
    assert.equal(spec(value), false, JSON.stringify(value));
  assert.equal(status({ state: 'available' }), true);
  assert.equal(status({ state: 'unreachable', reason: '已停机' }), true);
  for (const value of [{}, { state: 'active' }]) assert.equal(status(value), false, JSON.stringify(value));

  assert.equal(list.input({ path: '' }), true);
  assert.equal(list.input({ path: 'src', after: 'p2' }), true);
  for (const input of [{}, { path: 'src', after: '' }, { path: 'src', limit: 10 }]) assert.equal(list.input(input), false, JSON.stringify(input));
  assert.equal(list.result({ entries: [{ name: 'a.txt', type: 'file', size: 3 }, { name: 'src', type: 'dir' }, { name: 'l', type: 'link' }], next: 'p2' }), true);
  assert.equal(list.result({ entries: [], next: null }), true);
  for (const value of [{ entries: [] }, { entries: [{ name: 'x', type: 'socket' }], next: null }, { entries: [{ type: 'file' }], next: null }])
    assert.equal(list.result(value), false, JSON.stringify(value));

  assert.equal(read.input({ path: 'a.txt' }), true);
  assert.equal(read.input({ path: 'a.txt', offset: 10, length: 1048576 }), true);
  for (const input of [{}, { path: '' }, { path: 'a.txt', length: 1048577 }, { path: 'a.txt', offset: -1 }])
    assert.equal(read.input(input), false, JSON.stringify(input));
  assert.equal(read.result({ path: 'a.txt', size: 3, base64: 'YWJj', more: false }), true);
  for (const value of [{ path: 'a.txt', size: 3, base64: 'YWJj' }, { path: 'a.txt', size: 3, base64: '不是', more: false }])
    assert.equal(read.result(value), false, JSON.stringify(value));
});

test('card records follow coda/card@1 and have no operations', () => {
  const { spec, status } = checks(CARD_PROTOCOL);
  assert.deepEqual(CARD_PROTOCOL.operations, {});

  const record = { kind: 'workflow_task', title: '确认发布', thread: 't1', answers: 'user' };
  for (const value of [record, { ...record, answers: 'any', location: 'Mac mini', shown: { text: '要发布吗？' } }, { ...record, title: '' }])
    assert.equal(spec(value), true, JSON.stringify(value));
  const without = key => Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));
  for (const value of [...Object.keys(record).map(without), { ...record, answers: 'agent' }, { ...record, answers: ['user'] },
    { ...record, kind: '' }, { ...record, thread: '' }, { ...record, shown: 'text' }, { ...record, schema: {} }, { ...record, future: true }])
    assert.equal(spec(value), false, JSON.stringify(value));

  for (const value of [{ state: 'pending' }, { state: 'pending', holder: 'user', reason: 'assigned', note: '先看', toldAlong: true, setAside: true },
    ...['submitting', 'answered', 'expired', 'unknown'].map(state => ({ state }))])
    assert.equal(status(value), true, JSON.stringify(value));
  for (const value of [{}, { state: 'open' }, { state: 'pending', holder: { kind: 'coda/thread@1', id: 't1' } }, { state: 'pending', holder: '' },
    { state: 'pending', toldAlong: false }, { state: 'pending', setAside: false }, { state: 'pending', future: true }])
    assert.equal(status(value), false, JSON.stringify(value));
});

test('core protocols compile in a strict Ajv with no extra keywords or formats, as the host does', () => {
  for (const protocol of Object.values(CORE_PROTOCOLS)) {
    const ajv = new Ajv({ logger: { log() {}, error: message => { throw new Error(message); }, warn: message => { throw new Error(message); } } });
    const schemas = [protocol.spec, protocol.status, ...Object.values(protocol.operations).flatMap(({ input, result }) => [input, result])];
    for (const schema of schemas.filter(Boolean)) assert.doesNotThrow(() => ajv.compile(schema), protocol.name);
  }
});

test('resource records follow coda/resource@1: one plugin type on one machine, with its limits', () => {
  const ajv = new Ajv({ strict: false });
  const { spec, status, operations: { act, 'sign-in': signIn, install } } = (protocol => ({
    spec: ajv.compile(protocol.spec), status: ajv.compile(protocol.status),
    operations: Object.fromEntries(Object.entries(protocol.operations).map(([name, operation]) =>
      [name, { input: ajv.compile(operation.input), result: ajv.compile(operation.result) }])),
  }))(RESOURCE_PROTOCOL);
  assert.deepEqual(Object.keys(RESOURCE_PROTOCOL.operations), ['act', 'sign-in', 'install']);
  assert.deepEqual(Object.values(RESOURCE_PROTOCOL.operations).map(operation => operation.timeout), [600000, 900000, 600000]);

  const button = { label: '移除', action: 'remove', args: { id: 'a1' }, confirm: '确定移除？', disabled: false };
  const value = { label: '5 小时', value: '80%', fraction: 0.8, time: '2026-11-20T08:00:00.000Z' };
  const resource = { name: 'leavan', identity: 'acct-1', values: [value], error: '登录过期', buttons: [button] };
  const record = { type: 'claude', title: 'Claude', resources: [resource] };
  const methods = [{ id: 'account', title: '用户登录', note: '自动续期' }, { id: 'long-lived', title: '长期登录' }];
  const at = (base, path, change) => {
    const copy = structuredClone(base), parent = path.slice(0, -1).reduce((node, key) => node[key], copy);
    if (change === undefined) delete parent[path.at(-1)]; else parent[path.at(-1)] = change;
    return copy;
  };
  const good = [
    record,
    { type: 'github', title: 'GitHub', resources: [] },
    { ...record, signIn: { installed: false, installable: true } },
    { ...record, signIn: { installed: true, installable: false, input: 'authorizationCode', note: '浏览器里登录\n再把码贴回来' } },
    { ...record, signIn: { installed: true, installable: false, methods } },
    { ...record, resources: [{ values: [{ value: '3' }], buttons: [] }, { name: '账号', values: [], buttons: [] }] },
    { ...record, resources: [{ name: 'a', values: [{ fraction: 0 }, { fraction: 1 }, { value: 'x', time: '2026-11-20' }], buttons: [] }] },
    at(record, ['resources', 0, 'buttons'], [{ label: '视图', view: 'accounts', args: {} }, { label: '官网', url: 'https://example.com/a?b=1' }, { label: '禁用', action: 'x', disabled: true }]),
    at(record, ['title'], '字'.repeat(40)),
    at(record, ['resources', 0, 'buttons'], [{ label: 'x', url: `https://e.com/${'a'.repeat(1986)}` }]),
  ];
  for (const sample of good) assert.equal(spec(sample), true, JSON.stringify(sample));

  const full = (count, make) => Array.from({ length: count }, make);
  const bad = [
    ['缺 type', at(record, ['type'])],
    ['type 不合名字', at(record, ['type'], 'Claude')],
    ['缺 title', at(record, ['title'])],
    ['title 41 字', at(record, ['title'], '字'.repeat(41))],
    ['title 多行', at(record, ['title'], '一\n二')],
    ['缺 resources', at(record, ['resources'])],
    ['resources 51 项', at(record, ['resources'], full(51, () => resource))],
    ['多余的键', { ...record, future: true }],
    ['旧键 actions', at(record, ['resources', 0, 'actions'], [])],
    ['缺 values', at(record, ['resources', 0, 'values'])],
    ['缺 buttons', at(record, ['resources', 0, 'buttons'])],
    ['没有 name 也没有 values', { ...record, resources: [{ values: [], buttons: [] }] }],
    ['values 9 项', at(record, ['resources', 0, 'values'], full(9, () => value))],
    ['buttons 9 项', at(record, ['resources', 0, 'buttons'], full(9, () => button))],
    ['name 81 字', at(record, ['resources', 0, 'name'], 'a'.repeat(81))],
    ['identity 201 字', at(record, ['resources', 0, 'identity'], 'a'.repeat(201))],
    ['error 81 字', at(record, ['resources', 0, 'error'], 'a'.repeat(81))],
    ['读数没有 value 也没有 fraction', at(record, ['resources', 0, 'values', 0], { label: 'x', time: '2026-11-20' })],
    ['fraction 超过 1', at(record, ['resources', 0, 'values', 0, 'fraction'], 1.01)],
    ['fraction 小于 0', at(record, ['resources', 0, 'values', 0, 'fraction'], -0.1)],
    ['fraction 是 null', at(record, ['resources', 0, 'values', 0, 'fraction'], null)],
    ['time 不是 ISO 8601', at(record, ['resources', 0, 'values', 0, 'time'], '明天')],
    ['按钮没有 label', at(record, ['resources', 0, 'buttons', 0, 'label'])],
    ['按钮什么都不做', { ...record, resources: [{ ...resource, buttons: [{ label: '空' }] }] }],
    ['按钮 action 与 view', at(record, ['resources', 0, 'buttons', 0, 'view'], 'accounts')],
    ['按钮 action 与 url', at(record, ['resources', 0, 'buttons', 0, 'url'], 'https://example.com')],
    ['按钮 action 与 url，没有 args', { ...record, resources: [{ ...resource, buttons: [{ label: 'x', action: 'a', url: 'https://example.com' }] }] }],
    ['按钮 action、view 与 url', { ...record, resources: [{ ...resource, buttons: [{ label: 'x', action: 'a', view: 'v', url: 'https://example.com' }] }] }],
    ['按钮 view 与 url', { ...record, resources: [{ ...resource, buttons: [{ label: 'x', view: 'a', url: 'https://example.com' }] }] }],
    ['url 是 http', { ...record, resources: [{ ...resource, buttons: [{ label: 'x', url: 'http://example.com' }] }] }],
    ['url 是 javascript', { ...record, resources: [{ ...resource, buttons: [{ label: 'x', url: 'javascript:alert(1)' }] }] }],
    ['url 带空白', { ...record, resources: [{ ...resource, buttons: [{ label: 'x', url: 'https://exa mple.com' }] }] }],
    ['url 2001 字', { ...record, resources: [{ ...resource, buttons: [{ label: 'x', url: `https://e.com/${'a'.repeat(1987)}` }] }] }],
    ['url 带 args', { ...record, resources: [{ ...resource, buttons: [{ label: 'x', url: 'https://example.com', args: {} }] }] }],
    ['url 带 confirm', { ...record, resources: [{ ...resource, buttons: [{ label: 'x', url: 'https://example.com', confirm: '真的？' }] }] }],
    ['args 不是对象', at(record, ['resources', 0, 'buttons', 0, 'args'], [])],
    ['confirm 201 字', at(record, ['resources', 0, 'buttons', 0, 'confirm'], '问'.repeat(201))],
    ['按钮 action 不合名字', at(record, ['resources', 0, 'buttons', 0, 'action'], 'Remove')],
    ['signIn 缺 installed', { ...record, signIn: { installable: true } }],
    ['signIn 缺 installable', { ...record, signIn: { installed: true } }],
    ['signIn 是命令的旧写法', { ...record, signIn: { command: 'login.sh', installed: true, installable: false } }],
    ['signIn 的 installed 不是布尔', { ...record, signIn: { installed: 'yes', installable: false } }],
    ['signIn 的 input 不认识', { ...record, signIn: { installed: true, installable: false, input: 'password' } }],
    ['signIn 的 note 201 字', { ...record, signIn: { installed: true, installable: false, note: '问'.repeat(201) } }],
    ...[['空的', []], ['只有一项', methods.slice(0, 1)], ['6 项', full(6, (_, i) => ({ id: `m${i}`, title: 'x' }))], ['缺 id', [methods[0], { title: 'x' }]],
      ['缺 title', [methods[0], { id: 'x' }]], ['id 不合名字', [methods[0], { id: 'Long', title: 'x' }]], ['title 41 字', [methods[0], { id: 'x', title: '字'.repeat(41) }]],
      ['note 201 字', [methods[0], { id: 'x', title: 'x', note: '问'.repeat(201) }]], ['多余的键', [methods[0], { id: 'x', title: 'x', input: 'authorizationCode' }]],
      ['不是数组', {}]].map(([what, value]) => [`signIn 的 methods ${what}`, { ...record, signIn: { installed: true, installable: false, methods: value } }]),
    ['signIn 是 false', { ...record, signIn: false }],
  ];
  for (const [what, sample] of bad) assert.equal(spec(sample), false, what);

  assert.equal(status({}), true);
  for (const value of [{ state: 'ok' }, []]) assert.equal(status(value), false, JSON.stringify(value));

  for (const input of [{ action: 'select', args: { id: 'a1' } }, { action: 'reset', args: {} }])
    assert.equal(act.input(input), true, JSON.stringify(input));
  for (const input of [{}, { action: 'remove' }, { args: {} }, { action: 'Remove', args: {} }, { action: '', args: {} }, { action: 'x', args: [] }, { action: 'x', args: {}, extra: 1 }])
    assert.equal(act.input(input), false, JSON.stringify(input));
  for (const operation of [act, signIn, install]) {
    assert.equal(operation.result({}), true);
    assert.equal(operation.result({ ok: true }), false);
  }
  for (const operation of [signIn, install]) {
    assert.equal(operation.input({}), true);
    assert.equal(operation.input({ action: 'x' }), false);
  }
  assert.equal(signIn.input({ method: 'long-lived' }), true);
  for (const input of [{ method: '' }, { method: 'Long' }, { method: 1 }, { method: null }]) assert.equal(signIn.input(input), false, JSON.stringify(input));
  assert.equal(install.input({ method: 'long-lived' }), false);
  // Which of them the record lists its schema cannot say: the holder's to refuse, before the command.
  assert.match(RESOURCE_PROTOCOL.operations['sign-in'].description, /没写 methods、或其中没有这个 id 时，持有机在交给命令之前拒绝/);
  assert.match(RESOURCE_PROTOCOL.operations['sign-in'].description, /\{ url, code\? \}.*\{ input: "authorizationCode" \}.*\{ code \}/);
});

test('a protocol is implemented by the module (a name) or in part by commands (an object), once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'coda-protocol-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'bin', 'sub'), { recursive: true });
  writeFileSync(join(dir, 'bin', 'cancel.sh'), '');
  const check = protocolImplementations => manifestProblem({ contributes: { protocolImplementations } }, dir);
  const commands = { cancel: 'bin/cancel.sh' };
  assert.equal(check(['coda/run@1', { kind: 'my-plugin/thing@1', commands }, { kind: 'coda/card@1', commands: { 'a-1': 'bin/cancel.sh', b: 'bin/cancel.sh' } }]), null);
  assert.equal(check(Array.from({ length: 100 }, (_, i) => `my-plugin/t${i}@1`)), null);
  assert.match(check(Array.from({ length: 101 }, (_, i) => `my-plugin/t${i}@1`)), /protocolImplementations/);
  for (const bad of [
    { kind: 'coda/run@1', commands: {} }, { kind: 'coda/run@1' }, { commands }, { kind: 'Coda/run@1', commands },
    { kind: 'coda/run@1', commands, extra: 1 }, { kind: 'coda/run@1', commands: { Cancel: 'bin/cancel.sh' } },
    { kind: 'coda/run@1', commands: { '1cancel': 'bin/cancel.sh' } }, { kind: 'coda/run@1', commands: { cancel: 1 } },
    { kind: 'coda/run@1', commands: { cancel: '../cancel.sh' } }, { kind: 'coda/run@1', commands: { cancel: '/bin/cancel.sh' } },
    { kind: 'coda/run@1', commands: { cancel: 'bin/none.sh' } }, { kind: 'coda/run@1', commands: { cancel: 'bin/sub' } },
  ]) assert.match(check([bad]), /protocolImplementations\[0\]/, JSON.stringify(bad));
  for (const bad of [1, true, null, ['coda/run@1']]) assert.match(check([bad]), /protocolImplementations\[0\] 须为对象：不是协议名时须为 \{ kind, commands \}/, JSON.stringify(bad));
  const thing = { kind: 'coda/run@1', commands };
  for (const twice of [['coda/run@1', 'coda/run@1'], ['coda/run@1', thing], [thing, 'coda/run@1'], [thing, { ...thing, commands: { other: 'bin/cancel.sh' } }]])
    assert.equal(check(twice), 'contributes.protocolImplementations：不能重复：coda/run@1');
});

test('an operation sits in at most one permission group; core groups follow the rule', () => {
  const ops = { start: { input: {}, run: true }, peek: { input: {}, result: {}, safe: true } };
  const grouped = permissions => ({ ...own, operations: ops, permissions });
  for (const permissions of [
    { go: { title: '开始任务', operations: ['start', 'peek'] } },
    { read: { title: '读取任务', read: true, operations: ['peek'] }, start: { title: '开始任务', trial: true, operations: ['start'] } },
    { read: { title: '读取任务', read: true, operations: ['start', 'peek'] } },
  ]) assert.equal(definitionProblem(grouped(permissions)), null, JSON.stringify(permissions));
  assert.equal(definitionProblem({ ...own, operations: {}, permissions: { read: { title: '读取任务', read: true } } }), null);
  assert.equal(definitionProblem({ ...own, operations: ops }), null);
  const groups = ({ permissions }) => Object.fromEntries(Object.entries(permissions).map(([name, { title, ...rest }]) => [name, rest]));
  assert.deepEqual(groups(RUN_PROTOCOL), { read: { trial: true, read: true }, cancel: { trial: true, operations: ['cancel'] } });
  assert.deepEqual(groups(AGENT_PROTOCOL), { read: { trial: true, read: true }, spawn: { trial: true, operations: ['spawn'] },
    lend: { trial: true, operations: ['forget'], streams: ['acp-out', 'acp-in', 'project-in', 'project-out', 'attachment-in', 'file-out'] } });
  assert.deepEqual(groups(SESSION_PROTOCOL), { read: { trial: true, read: true, operations: ['read'] }, post: { trial: true, operations: ['post'] } });
  assert.deepEqual(groups(ENVIRONMENT_PROTOCOL), { read: { trial: true, read: true, operations: ['list', 'read'] } });
  assert.deepEqual(groups(RESOURCE_PROTOCOL), { read: { trial: true, read: true }, act: { trial: true, operations: ['act', 'sign-in', 'install'] } });
  assert.ok(!Object.values(SESSION_PROTOCOL.permissions).some(group => group.operations?.includes('draft')));
  assert.equal(definitionProblem(grouped({ read: { title: '读取任务', operations: ['peek'] } })), null);

  assert.match(definitionProblem(grouped({ all: { title: '全部', operations: ['start', 'peek', 'stop'] } })), /^协议定义\.permissions\.all\.operations：没有操作「stop」$/);
  assert.match(definitionProblem(grouped({ a: { title: 'A', operations: ['start', 'peek'] }, b: { title: 'B', operations: ['peek'] } })),
    /^协议定义\.permissions\.b\.operations：操作「peek」已经属于权限组「a」/);
  for (const empty of [{ title: '空' }, { title: '空', read: false }, { title: '空', operations: [] }])
    assert.match(definitionProblem(grouped({ a: { title: 'A', operations: ['start', 'peek'] }, b: empty })), /^协议定义\.permissions\.b：至少管一样东西/, JSON.stringify(empty));
  for (const permissions of [[], null, { A: { title: 'A', operations: ['start', 'peek'] } }, { a: { operations: ['start', 'peek'] } },
    { a: { title: '', operations: ['start', 'peek'] } }, { a: { title: 'A', operations: ['start', 'start', 'peek'] } },
    { a: { title: 'A', operations: ['start', 'peek'], future: true } }, { a: { title: 'A', operations: ['start', 'peek'], read: 'yes' } }, { a: { title: 'A', operations: ['start', 'peek'], write: true } },
    { a: { title: 'A', operations: ['start', 'peek'], trial: 1 } }, { a: { title: 'A', operations: ['Start'] } }])
    assert.equal(typeof definitionProblem(grouped(permissions)), 'string', JSON.stringify(permissions));
});

test('streams are declared per definition and permission groups cover them like operations', () => {
  const ops = { start: { input: {}, run: true } };
  const streams = { log: { description: '一个步骤的日志', input: { type: 'object', properties: { job: { type: 'string' } }, required: ['job'] } }, diff: { input: true } };
  const def = permissions => ({ ...own, operations: ops, streams, permissions });
  for (const permissions of [
    undefined,
    { logs: { title: '读取日志', streams: ['log', 'diff'] } },
    { logs: { title: '读取日志', streams: ['log'] }, diffs: { title: '读取变更', streams: ['diff'] } },
    { all: { title: '全部', operations: ['start'], streams: ['log'], read: true }, diffs: { title: '读取变更', trial: true, streams: ['diff'] } },
  ]) assert.equal(definitionProblem(def(permissions)), null, JSON.stringify(permissions));
  assert.equal(definitionProblem({ ...own, operations: {}, streams, permissions: { logs: { title: '读取日志', streams: ['log'] } } }), null);
  assert.equal(definitionProblem({ ...own, operations: ops }), null);
  assert.equal(definitionProblem({ ...own, operations: ops, streams: {} }), null);

  assert.match(definitionProblem(def({ a: { title: 'A', streams: ['log', 'none'] } })), /^协议定义\.permissions\.a\.streams：没有流「none」$/);
  assert.match(definitionProblem({ ...own, operations: ops, permissions: { a: { title: 'A', streams: ['log'] } } }), /^协议定义\.permissions\.a\.streams：没有流「log」$/);
  assert.match(definitionProblem(def({ a: { title: 'A', streams: ['log'] }, b: { title: 'B', streams: ['diff', 'log'] } })),
    /^协议定义\.permissions\.b\.streams：流「log」已经属于权限组「a」，一个流只能属于一组$/);
  assert.match(definitionProblem(def({ a: { title: 'A', streams: ['log'] }, b: { title: 'B', streams: [] } })), /^协议定义\.permissions\.b：至少管一样东西/);
  // a stream and an operation may share a name; each is owned on its own
  assert.equal(definitionProblem({ ...own, operations: { log: { input: {}, result: {} } }, streams, permissions: { a: { title: 'A', operations: ['log'], streams: ['log'] } } }), null);

  for (const bad of [{ log: {} }, { log: { input: 1 } }, { log: { input: {}, extra: 1 } }, { Log: { input: {} } }, { log: { description: '', input: {} } }, [], null])
    assert.equal(typeof definitionProblem({ ...own, operations: ops, streams: bad }), 'string', JSON.stringify(bad));
  assert.match(definitionProblem({ ...own, operations: ops, streams: { log: { input: { type: 'nope' } } } }), /^协议定义\.streams\.log\.input：不是可用的 JSON Schema/);
  for (const permissions of [{ a: { title: 'A', streams: ['log', 'log'] } }, { a: { title: 'A', streams: ['Log'] } }, { a: { title: 'A', streams: 'log' } }])
    assert.equal(typeof definitionProblem(def(permissions)), 'string', JSON.stringify(permissions));
});

test('a stream says its shape, whether it is frames, and the subprotocol of plain HTTP', () => {
  const problem = stream => definitionProblem({ ...own, streams: { x: { input: {}, ...stream } } });
  for (const stream of [{}, { shape: 'read' }, { shape: 'write' }, { frames: true }, { shape: 'read', frames: true }, { shape: 'write', frames: true },
    { shape: 'http', subprotocol: 'git-smart-http/2' }, { shape: 'http', subprotocol: 'a/10' }])
    assert.equal(problem(stream), null, JSON.stringify(stream));

  for (const shape of ['duplex', 'READ', '', null, true]) assert.match(problem({ shape }), /^协议定义\.streams\.x\.shape：形状，只能是 read、write、http/, String(shape));
  for (const frames of [false, 'true', 1, null, {}]) for (const shape of [{}, { shape: 'read' }, { shape: 'write' }])
    assert.match(problem({ ...shape, frames }), /^协议定义\.streams\.x\.frames：只能写 true/, String(frames));
  for (const frames of [true, false])
    assert.equal(problem({ shape: 'http', subprotocol: 'git-smart-http/2', frames }), '协议定义.streams.x.frames：shape 为 http 的流不能写 frames，内容由子协议规定');
  assert.match(problem({ shape: 'http' }), /^协议定义\.streams\.x\.subprotocol：带版本的子协议名.*shape 为 http 时必须写$/);
  for (const shape of [{}, { shape: 'read' }, { shape: 'write' }])
    assert.equal(problem({ ...shape, subprotocol: 'git-smart-http/2' }), '协议定义.streams.x.subprotocol：只有 shape 为 http 的流才写 subprotocol');
  for (const subprotocol of ['', 'git', 'git/', '/2', 'git/v2', 'git/2.0', 'git/2/3', 'Git/2', '2git/2', '-git/2', 'git_http/2', 'git http/2', 'git/2\n', 'git@2', 2, null])
    assert.match(problem({ shape: 'http', subprotocol }), /^协议定义\.streams\.x\.subprotocol：带版本的子协议名/, JSON.stringify(subprotocol));

  // the manifest checks its own definitions with the same schema
  const manifest = stream => ({ id: 'my-plugin', name: 'my-plugin', version: '1.0.0', contributes: { protocols: [{ ...own, streams: { x: { input: {}, ...stream } } }] } });
  assert.equal(manifestProblem(manifest({ shape: 'http', subprotocol: 'git-smart-http/2' })), null);
  assert.equal(manifestProblem(manifest({ shape: 'http' })), 'contributes.protocols[0].streams.x 缺 subprotocol：shape 为 http 的流必须写 subprotocol，不能写 frames');
  assert.equal(manifestProblem(manifest({ subprotocol: 'a/1' })), 'contributes.protocols[0].streams.x.subprotocol：只有 shape 为 http 的流才写 subprotocol');
});

test('coda/session@1 has the stream draft: frames written, no parameters, open to no plugin; the operation draft stays, marked as retiring', () => {
  assert.deepEqual(Object.keys(SESSION_PROTOCOL.streams), ['draft', 'friend-read']);
  const { shape, frames, input, description } = SESSION_PROTOCOL.streams.draft;
  assert.deepEqual({ shape, frames }, { shape: 'write', frames: true });
  assert.match(description, /\{ text, version, steps\? \}/);
  assert.match(description, /至多 1 MiB.*去掉 steps，只发 text 和 version/);
  const check = new Ajv().compile(input);
  assert.equal(check({}), true);
  for (const query of [{ text: 'x' }, { version: '1' }, { after: '' }]) assert.equal(check(query), false, JSON.stringify(query));
  for (const group of Object.values(SESSION_PROTOCOL.permissions)) assert.equal(group.streams, undefined);
  assert.match(SESSION_PROTOCOL.operations.draft.description, /^将退役，改用流 draft。/);
});

test('coda/session@1 shares sessions read-only with friends: the stream friend-read in the capability session-read, in no permission group', () => {
  assert.equal(definitionProblem(SESSION_PROTOCOL), null);
  const { shape, subprotocol, frames, input, description } = SESSION_PROTOCOL.streams['friend-read'];
  assert.deepEqual({ shape, subprotocol, frames }, { shape: 'http', subprotocol: 'friend-session-read/1', frames: undefined });
  for (const word of [/宿主统一接管/, /只读/, /白名单 GET/, /会话、历史、消息与附件/, /provider 无须实现/, /不在任何权限组里/]) assert.match(description, word);
  const check = new Ajv().compile(input);
  assert.equal(check({}), true);
  assert.equal(check({ path: 'messages' }), false);
  assert.deepEqual(SESSION_PROTOCOL.friendCapabilities, { 'session-read': { title: '查看会话（只读）', streams: ['friend-read'] } });
  // Sharing with friends opens nothing to plugins: the groups are as they were.
  assert.deepEqual(Object.keys(SESSION_PROTOCOL.permissions), ['read', 'post']);
  for (const group of Object.values(SESSION_PROTOCOL.permissions)) assert.ok(!group.streams?.includes('friend-read') && !group.operations?.includes('friend-read'));
  const { 'friend-read': _, ...streams } = SESSION_PROTOCOL.streams;
  assert.equal(definitionProblem({ ...SESSION_PROTOCOL, streams }), '协议定义.friendCapabilities.session-read.streams[0]：没有流「friend-read」');
});

test('friendCapabilities name the definition\'s own operations and streams, each with a title, and conditions a schema that answers now', () => {
  const ops = { start: { input: {}, run: true }, peek: { input: {}, result: {}, safe: true } };
  const streams = { log: { input: {} } };
  const shared = friendCapabilities => ({ ...own, operations: ops, streams, friendCapabilities });
  const tree = { $defs: { node: { type: 'object', properties: { children: { type: 'array', items: { $ref: '#/$defs/node' } } } } }, $ref: '#/$defs/node' };
  const dirs = { type: 'object', properties: { dirs: { type: 'array', items: { type: 'string' } } }, required: ['dirs'], additionalProperties: false };
  for (const friendCapabilities of [
    {},
    { look: { title: '查看', operations: ['peek'] } },
    { tail: { title: '看日志', streams: ['log'] } },
    { all: { title: '全部', operations: ['start', 'peek'], streams: ['log'], conditions: dirs } },
    { look: { title: '查看', operations: ['peek'] }, again: { title: '再看', operations: ['peek'], streams: ['log'] } },
    { deep: { title: '按树限定', operations: ['peek'], conditions: tree } },
    { any: { title: '任意条件', streams: ['log'], conditions: true } },
    Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`c${i}`, { title: 'C', operations: ['peek'] }])),
  ]) assert.equal(definitionProblem(shared(friendCapabilities)), null, JSON.stringify(friendCapabilities));
  // apart from permissions: a capability may name what no group has, and a group what no capability has
  assert.equal(definitionProblem({ ...shared({ look: { title: '查看', operations: ['peek'] } }), permissions: { go: { title: '开始', operations: ['start'], streams: ['log'] } } }), null);

  // its shape: a title, at least one of operations and streams, each non-empty and without repeats, nothing else
  for (const entry of [{ title: '空' }, { title: '空', operations: [] }, { title: '空', streams: [] }, { title: '空', operations: [], streams: [] }, { operations: ['peek'] },
    { title: '', operations: ['peek'] }, { title: 'A', operations: ['peek', 'peek'] }, { title: 'A', streams: ['log', 'log'] }, { title: 'A', operations: ['peek'], future: true },
    { title: 'A', operations: 'peek' }, { title: 'A', operations: ['Peek'] }, { title: 'A', operations: ['peek'], conditions: 1 }, { title: 'A', operations: ['peek'], conditions: null }, 'peek', null])
    assert.match(definitionProblem(shared({ a: entry })) ?? '', /^协议定义\.friendCapabilities\.a/, JSON.stringify(entry));
  for (const bad of [[], null, 'look', { Look: { title: 'A', operations: ['peek'] } }, { '1look': { title: 'A', operations: ['peek'] } },
    Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`c${i}`, { title: 'C', operations: ['peek'] }]))])
    assert.match(definitionProblem(shared(bad)) ?? '', /^协议定义\.friendCapabilities/, JSON.stringify(bad));

  // every item is the definition's own, named by capability and place; an operation's name is not a stream's
  assert.equal(definitionProblem(shared({ a: { title: 'A', operations: ['peek', 'stop'] } })), '协议定义.friendCapabilities.a.operations[1]：没有操作「stop」');
  assert.equal(definitionProblem(shared({ a: { title: 'A', operations: ['peek'] }, b: { title: 'B', operations: ['start'], streams: ['log', 'diff'] } })),
    '协议定义.friendCapabilities.b.streams[1]：没有流「diff」');
  assert.equal(definitionProblem(shared({ a: { title: 'A', streams: ['peek'] } })), '协议定义.friendCapabilities.a.streams[0]：没有流「peek」');
  assert.equal(definitionProblem(shared({ a: { title: 'A', operations: ['log'] } })), '协议定义.friendCapabilities.a.operations[0]：没有操作「log」');
  assert.equal(definitionProblem({ ...own, friendCapabilities: { a: { title: 'A', streams: ['log'] } } }), '协议定义.friendCapabilities.a.streams[0]：没有流「log」');
  assert.equal(definitionProblem({ ...own, friendCapabilities: { a: { title: 'A', operations: ['constructor'] } } }), '协议定义.friendCapabilities.a.operations[0]：没有操作「constructor」');

  // conditions: standard JSON Schema 2020-12 that the host's Ajv compiles, refers only to its own subschemas by $ref, and answers now;
  // the declaration check and the holder compile them by one entry, compileFriendConditions, which says what definitionProblem says
  const at = '协议定义.friendCapabilities.a.conditions';
  const conditioned = conditions => definitionProblem(shared({ a: { title: 'A', operations: ['peek'], conditions } }));
  const refused = (conditions, problem) => {
    assert.equal(conditioned(conditions), problem, JSON.stringify(conditions));
    assert.throws(() => compileFriendConditions(conditions, at), { name: 'TypeError', message: problem }, JSON.stringify(conditions));
  };
  // taken by both, and the check compiled judges values: these it takes, those it does not
  const taken = (conditions, valid = [], invalid = []) => {
    assert.equal(conditioned(conditions), null, JSON.stringify(conditions));
    const check = compileFriendConditions(conditions, at);
    for (const value of valid) assert.equal(check(value), true, `${JSON.stringify(conditions)} takes ${JSON.stringify(value)}`);
    for (const value of invalid) assert.equal(check(value), false, `${JSON.stringify(conditions)} refuses ${JSON.stringify(value)}`);
  };
  assert.match(conditioned({ type: 'nope' }), /^协议定义\.friendCapabilities\.a\.conditions：不是可用的 JSON Schema/);
  assert.throws(() => compileFriendConditions({ type: 'nope' }, at), { name: 'TypeError', message: /^协议定义\.friendCapabilities\.a\.conditions：不是可用的 JSON Schema/ });
  assert.throws(() => compileFriendConditions({ $async: true }), { name: 'TypeError', message: 'conditions.$async：conditions 只收标准 JSON Schema 2020-12 的关键字，不收「$async」；注解请用 description、examples、$comment' });
  // each call compiles the conditions as they are then: the same object tightened in place is judged by its new rule
  const limited = { type: 'object', properties: { limit: { type: 'integer', maximum: 10 } }, required: ['limit'] };
  assert.equal(compileFriendConditions(limited)({ limit: 8 }), true);
  limited.properties.limit.maximum = 5;
  const tightened = compileFriendConditions(limited);
  assert.equal(tightened({ limit: 8 }), false);
  assert.equal(tightened({ limit: 5 }), true);
  // every $ref of a subschema, also in a $defs nothing refers to, is # or a JSON Pointer to a subschema of the conditions
  const outside = (place, ref) => `${at}${place}：只能引用 conditions 自身（# 或 #/…），不能引用「${ref}」`;
  const nowhere = (place, ref) => `${at}${place}：conditions 里没有「${ref}」指向的子 schema`;
  refused({ $ref: 'https://json-schema.org/draft/2020-12/schema' }, outside('.$ref', 'https://json-schema.org/draft/2020-12/schema'));
  refused({ type: 'object', $defs: { unused: { $ref: 'https://example.com/conditions.json' } } }, outside('.$defs.unused.$ref', 'https://example.com/conditions.json'));
  refused({ $ref: 'https://example.com/conditions.json' }, outside('.$ref', 'https://example.com/conditions.json'));
  refused({ type: 'object', properties: { dirs: { $ref: 'other.json#/$defs/dirs' } } }, outside('.properties.dirs.$ref', 'other.json#/$defs/dirs'));
  refused({ type: 'object', properties: { default: { allOf: [true, { $ref: 'x.json' }] } } }, outside('.properties.default.allOf[1].$ref', 'x.json'));
  refused({ $ref: '' }, outside('.$ref', ''));
  refused({ dependencies: { a: { $ref: 'https://json-schema.org/draft/2020-12/schema' } } }, outside('.dependencies.a.$ref', 'https://json-schema.org/draft/2020-12/schema'));
  // no anchors to refer to: #<name> is no reference of theirs
  refused({ type: 'object', $defs: { unused: { $ref: '#nowhere' } } }, outside('.$defs.unused.$ref', '#nowhere'));
  refused({ $ref: '#/$defs/missing' }, nowhere('.$ref', '#/$defs/missing'));
  refused({ type: 'object', $defs: { unused: { items: { $ref: '#/$defs/gone' } } } }, nowhere('.$defs.unused.items.$ref', '#/$defs/gone'));
  refused({ type: 'object', $defs: { unused: { $ref: '#/%zz' } } }, nowhere('.$defs.unused.$ref', '#/%zz'));
  // a pointer names a subschema, not any value: not a keyword's value, nor data, nor a map of subschemas
  refused({ type: 'object', $defs: { unused: { $ref: '#/type' } } }, nowhere('.$defs.unused.$ref', '#/type'));
  for (const ref of ['#/default', '#/default/a', '#/$defs'])
    refused({ type: 'object', default: { a: {} }, $defs: { unused: { $ref: ref } } }, nowhere('.$defs.unused.$ref', ref));
  // no dynamic reference nor anchor, wherever it points ($dynamicRef to #/$defs/… Ajv compiles, and then refuses a value it should take)
  const dynamic = place => `${at}${place}：conditions 是自包含的一份 schema，不用动态引用与锚点，引用请用 $ref 写 # 或指向自身子 schema 的 #/…（如 #/$defs/…）`;
  const quota = { type: 'integer', minimum: 1 };
  refused({ $defs: { quota }, type: 'object', properties: { quota: { $dynamicRef: '#/$defs/quota' } }, required: ['quota'] }, dynamic('.properties.quota.$dynamicRef'));
  refused({ $defs: { quota: { $dynamicAnchor: 'quota', ...quota } }, type: 'object', properties: { quota: { $dynamicRef: '#quota' } } }, dynamic('.$defs.quota.$dynamicAnchor'));
  refused({ type: 'object', properties: { quota: { $dynamicRef: '#quota' } } }, dynamic('.properties.quota.$dynamicRef'));
  refused({ definitions: { a: { $dynamicRef: 'https://example.com/meta#meta' } } }, dynamic('.definitions.a.$dynamicRef'));
  refused({ $defs: { dirs: { $anchor: 'dirs', type: 'array' } }, type: 'object', properties: { dirs: { $ref: '#dirs' } } }, dynamic('.$defs.dirs.$anchor'));
  refused({ type: 'object', $defs: { unused: { $anchor: 'unused' } } }, dynamic('.$defs.unused.$anchor'));
  refused({ $recursiveRef: '#' }, dynamic('.$recursiveRef'));
  // only standard keywords, in every subschema, also in a $defs nothing refers to: no x-… (Coda's own manifest keywords among them)
  const unknown = (place, key) => `${at}${place}.${key}：conditions 只收标准 JSON Schema 2020-12 的关键字，不收「${key}」；注解请用 description、examples、$comment`;
  const meta = { $ref: 'https://json-schema.org/draft/2020-12/schema' };
  refused({ type: 'object', 'x-example': {} }, unknown('', 'x-example'));
  refused({ type: 'object', 'x-example': { $ref: 'other.json' } }, unknown('', 'x-example'));
  refused({ type: 'object', 'x-example': { $id: 'x.json', $ref: '#/nowhere' } }, unknown('', 'x-example'));
  refused({ type: 'object', properties: { dirs: { type: 'array', 'x-example': ['/tmp'] } } }, unknown('.properties.dirs', 'x-example'));
  refused({ type: 'object', $defs: { unused: { 'x-note': '没被引用到' } } }, unknown('.$defs.unused', 'x-note'));
  refused({ type: 'object', definitions: { unused: { items: { 'x-example': 1 } } } }, unknown('.definitions.unused.items', 'x-example'));
  refused({ type: 'object', future: true }, unknown('', 'future'));
  // nor a key that is empty, nor Ajv's own keywords, which the host's Ajv knows but the standard does not
  refused({ type: 'object', $defs: { unused: { '': true } } }, unknown('.$defs.unused', ''));
  refused({ type: 'string', nullable: true }, unknown('', 'nullable'));
  refused({ type: 'object', 'x-max-contains': { match: meta, max: 1 } }, unknown('', 'x-max-contains'));
  refused({ type: 'string', 'x-ref': { pointer: '/a', match: meta } }, unknown('', 'x-ref'));
  refused({ type: 'string', 'x-placeholders': { config: meta } }, unknown('', 'x-placeholders'));
  refused({ type: 'array', 'x-unique-by': ['id'] }, unknown('', 'x-unique-by'));
  refused({ type: 'string', 'x-file': { type: 'file' } }, unknown('', 'x-file'));
  refused({ type: 'object', $defs: { unused: { 'x-max-contains': { match: meta, max: 0 } } } }, unknown('.$defs.unused', 'x-max-contains'));
  // one schema: no $id below its root
  refused({ type: 'object', $defs: { item: { $id: 'item.json', type: 'string' } } }, `${at}.$defs.item.$id：conditions 是自包含的一份 schema，根以下的子 schema 不能写 $id`);
  refused({ type: 'object', properties: { a: { items: { $id: 'https://example.com/item.json' } } } }, `${at}.properties.a.items.$id：conditions 是自包含的一份 schema，根以下的子 schema 不能写 $id`);
  // strict as the host is: a tuple says how long it is
  assert.match(conditioned({ type: 'object', properties: { pair: { prefixItems: [{ type: 'string' }] } } }), /^协议定义\.friendCapabilities\.a\.conditions：不是可用的 JSON Schema：strict mode/);
  // they answer now: $async is Ajv's, not the standard's, true or false
  for (const conditions of [{ $async: true }, { $async: true, type: 'object', properties: { dirs: { type: 'array' } } }, { $async: false, type: 'object' }])
    refused(conditions, unknown('', '$async'));

  // $ref to their own $defs, and recursively
  const quotas = { $defs: { quota }, type: 'object', properties: { quota: { $ref: '#/$defs/quota' } }, required: ['quota'] };
  taken(quotas, [{ quota: 1 }, { quota: 7 }], [{ quota: '1' }, { quota: 0 }, { quota: 1.5 }, {}]);
  taken(tree, [{}, { children: [{ children: [] }] }], [{ children: [1] }, { children: [{ children: 'x' }] }]);
  taken({ type: 'object', $defs: { unused: { properties: { child: { $ref: '#' } } } } }, [{}]);
  taken({ $defs: { a: { $defs: { 'b/c': { type: 'string' } } }, unused: { $ref: '#/$defs/a/$defs/b~1c' } }, $ref: '#/$defs/a/$defs/b~1c' }, ['x'], [1]);
  taken({ type: 'object', $defs: { unused: { $ref: '#/$defs/unused' } } }, [{}]);
  taken({ $defs: { a: { $defs: { 'a b': { type: 'string' } } } }, type: 'object',
    properties: { x: { $ref: '#/$defs/a/$defs/a%20b' }, y: { prefixItems: [{ $ref: '#/properties/x' }], items: false, minItems: 1 } } }, [{ x: 'a', y: ['b'] }], [{ x: 1 }, { y: [1] }, { y: ['a', 'b'] }]);
  // standard annotations, and data that holds a $ref, are no keywords of their own and no references
  taken({ title: '额度', description: '好友每天能调几次', $comment: '至少一次', examples: [{ quota: 1 }], default: { quota: 1 }, type: 'object',
    properties: { quota: { $ref: '#/$defs/quota', description: '次数', examples: [1, 10] } }, required: ['quota'], $defs: { quota: { ...quota, title: '次数', $comment: '整数' } } },
  [{ quota: 1 }, { quota: 10 }], [{ quota: 0 }, { quota: '1' }, {}]);
  taken({ type: 'object', const: { $ref: 'https://example.com/x.json' }, default: { $ref: 'x.json' }, examples: [{ $ref: 'x.json' }], enum: [{ $ref: 'x.json' }] },
    [], [{ $ref: 'x.json' }, {}]);
  taken(true, [{}, 1]);

  // a protocol of events only has no records to share
  const only = { name: 'my-plugin/pulls@1', events: { 'a.b': { payload: true } } };
  for (const definition of [{ ...only, friendCapabilities: {} }, { ...only, operations: {}, friendCapabilities: { a: { title: 'A', operations: ['peek'] } } }])
    assert.equal(definitionProblem(definition), '协议定义.friendCapabilities：没有记录的协议（没写 spec、status）不能有好友共享能力，要它须同时写 spec 和 status');
  assert.equal(definitionProblem(only), null);
});

test('a third-party manifest declares friendCapabilities in the definitions it contributes, checked as any definition is', () => {
  const definition = { ...own, streams: { log: { input: {} } }, friendCapabilities: { tail: { title: '看日志', streams: ['log'], conditions: { type: 'object', properties: { job: { type: 'string' } } } } } };
  const manifest = protocols => ({ id: 'my-plugin', name: 'my-plugin', version: '1.0.0', contributes: { protocols } });
  assert.equal(ownedProtocolsProblem(manifest([definition])), null);
  assert.equal(manifestProblem(manifest([definition])), null);
  const changed = friendCapabilities => manifest([own, { ...definition, friendCapabilities }]);
  assert.equal(ownedProtocolsProblem(changed({ tail: { title: '看日志', streams: ['none'] } })), 'contributes.protocols[1].friendCapabilities.tail.streams[0]：没有流「none」');
  assert.equal(ownedProtocolsProblem(changed({ tail: { title: '看日志', streams: ['log'], conditions: { $async: true } } })),
    'contributes.protocols[1].friendCapabilities.tail.conditions.$async：conditions 只收标准 JSON Schema 2020-12 的关键字，不收「$async」；注解请用 description、examples、$comment');
  assert.match(ownedProtocolsProblem(changed({ tail: { title: '看日志' } })), /^contributes\.protocols\[1\]\.friendCapabilities\.tail/);
  // manifestProblem checks the shape alone: what the capability names, and whether its conditions compile, is ownedProtocolsProblem's
  for (const friendCapabilities of [{ tail: { title: '看日志', streams: ['none'] } }, { tail: { title: '看日志', streams: ['log'], conditions: { $async: true } } }]) {
    assert.equal(manifestProblem(manifest([{ ...definition, friendCapabilities }])), null, JSON.stringify(friendCapabilities));
    assert.match(ownedProtocolsProblem(manifest([{ ...definition, friendCapabilities }])), /^contributes\.protocols\[0\]\.friendCapabilities\.tail\./);
  }
  assert.match(manifestProblem(changed({ tail: { title: '看日志' } })), /^contributes\.protocols\[1\]\.friendCapabilities\.tail/);
  assert.match(manifestProblem(changed({ tail: { title: '看日志', streams: ['log'], extra: 1 } })), /^contributes\.protocols\[1\]\.friendCapabilities\.tail/);
});

test('coda/agent-sandbox@1 is host-registered and only exposes record reads to plugins', () => {
  const sandbox = AGENT_SANDBOX_PROTOCOL;
  assert.equal(sandbox.name, 'coda/agent-sandbox@1');
  assert.equal(sandbox.plural, 'agent-sandboxes');
  assert.equal(definitionProblem(sandbox), null);
  assert.ok(!Object.hasOwn(CORE_PROTOCOLS, sandbox.name) && !Object.values(CORE_PROTOCOLS).includes(sandbox));
  for (const key of ['friendCapabilities', 'streams', 'events']) assert.ok(!Object.hasOwn(sandbox, key), key);
  assert.deepEqual(sandbox.permissions, { read: { title: '读取本机 Agent 沙箱状态', read: true } });
  assert.deepEqual(Object.keys(sandbox.operations), ['recheck', 'init']);
  const ajv = new Ajv({ strict: true });
  for (const operation of Object.values(sandbox.operations)) {
    assert.equal(operation.safe, undefined);
    const input = ajv.compile(operation.input);
    assert.equal(input({}), true);
    assert.equal(input({ command: 'setup' }), false);
    assert.equal(input(null), false);
  }
});

test('agent sandbox specs distinguish built-in MCP, missing packages and executable artifacts', () => {
  const spec = new Ajv({ strict: true }).compile(AGENT_SANDBOX_PROTOCOL.spec);
  const builtin = { implementation: 'mcp', interface: 'mcp-builtin', isolation: 'app-sealed', workspace: 'mcp-tools', platform: 'any', features: [] };
  const external = { implementation: 'nocturne', interface: 'lend@1', isolation: 'process-sandbox', workspace: 'native-fs', platform: 'linux/x64', features: ['fuse', 'pidfd'] };
  const artifact = { manifest: 'dist/lend.json', version: '1.0.0', manifestSha256: 'ab'.repeat(32) };
  for (const value of [builtin, external, { ...external, artifact },
    { ...external, isolation: 'vm', platform: 'darwin/arm64', artifact: { ...artifact, package: '@example/lend' } }])
    assert.equal(spec(value), true, JSON.stringify(value));

  assert.equal(spec({ ...builtin, artifact }), false);
  for (const key of Object.keys(builtin))
    assert.equal(spec(Object.fromEntries(Object.entries(builtin).filter(([name]) => name !== key))), false, key);
  for (const change of [{ implementation: 'MCP' }, { interface: 'lend@2' }, { isolation: 'os-sandbox' }, { workspace: 'host' },
    { platform: 'linux' }, { features: ['fuse', 'fuse'] }, { features: ['Bad'] }, { features: Array.from({ length: 65 }, (_, i) => String(i)) },
    { extra: true }, { artifact: null }, { artifact: { manifest: 'lend.json' } }])
    assert.equal(spec({ ...external, ...change }), false, JSON.stringify(change));
  for (const change of [
    ...['', '/lend.json', 'C:/lend.json', '..', '../lend.json', 'dist/../lend.json', 'dist/..', 'dist\\lend.json', 'a\0b', 'a'.repeat(257)].map(manifest => ({ manifest })),
    { version: '' }, { version: 'a'.repeat(65) }, { manifestSha256: 'ab' }, { manifestSha256: 'A'.repeat(64) },
    { package: 'pkg@1' }, { command: 'setup' },
  ]) assert.equal(spec({ ...external, artifact: { ...artifact, ...change } }), false, JSON.stringify(change));
});

test('agent sandbox recheck returns the full status and init shares only its diagnostic fields', () => {
  const { status, operations: { recheck, init } } = AGENT_SANDBOX_PROTOCOL;
  assert.deepEqual(recheck.result, status);
  for (const key of ['reasonCode', 'message']) assert.deepEqual(init.result.properties[key], status.properties[key]);
  const ajv = new Ajv({ strict: true });
  const ready = { state: 'ready', enabled: false, checkedAt: '2026-12-21T08:00:00Z' };
  const missing = { item: 'fuse', state: 'missing' };
  const setup = { state: 'needs-setup', enabled: true, checkedAt: '2026-12-21T08:00:00.123Z', reasonCode: 'fuse-unavailable',
    message: '本机尚未完成系统初始化', setupRequirements: [missing, { item: 'dedicated-uid', state: 'present' }] };
  for (const check of [ajv.compile(status), ajv.compile(recheck.result)]) {
    for (const value of [ready, setup, { ...ready, state: 'checking', checkedAt: '2028-02-29T12:00:00Z' }, { ...ready, state: 'unavailable', reasonCode: 'artifact-missing' }])
      assert.equal(check(value), true, JSON.stringify(value));
    for (const change of [{ state: 'failed' }, { enabled: 1 }, { checkedAt: '2026-02-29T08:00:00Z' },
      { checkedAt: '2026-12-21T08:00:00+08:00' }, { reasonCode: 'other' },
      { message: '' }, { message: 'a\nb' }, { message: 'a\r' }, { message: 'a'.repeat(201) }, { extra: true },
      { setupRequirements: [{ ...missing, item: 'kernel' }] }, { setupRequirements: [{ ...missing, state: 'failed' }] },
      { setupRequirements: [{ ...missing, path: '/tmp' }] }, { setupRequirements: [missing, { ...missing, state: 'conflict' }] }])
      assert.equal(check({ ...setup, ...change }), false, JSON.stringify(change));
  }
  const result = ajv.compile(init.result);
  for (const state of ['completed', 'unchanged', 'failed', 'unsupported']) assert.equal(result({ state }), true);
  assert.equal(result({ state: 'failed', reasonCode: 'probe-failed', message: '检查失败' }), true);
  for (const value of [{}, { state: 'ready' }, { state: 'failed', reasonCode: 'other' }, { state: 'completed', enabled: true }])
    assert.equal(result(value), false, JSON.stringify(value));
});

test('coda/resource-grant@1 is a whole definition, not a core protocol: three writes by requestId, three reads, and only an inspect group', () => {
  const grants = RESOURCE_GRANT_PROTOCOL;
  assert.equal(grants.name, 'coda/resource-grant@1');
  assert.equal(definitionProblem(grants), null);
  assert.ok(!Object.hasOwn(CORE_PROTOCOLS, grants.name) && !Object.values(CORE_PROTOCOLS).includes(grants));
  assert.deepEqual(Object.keys(grants.operations), ['issue', 'update-scope', 'revoke', 'get', 'list', 'lookup-request']);
  for (const [name, operation] of Object.entries(grants.operations)) {
    const write = ['issue', 'update-scope', 'revoke'].includes(name);
    assert.equal(operation.safe, write ? undefined : true, name);
    assert.ok(!Object.hasOwn(operation, 'idempotent') && !Object.hasOwn(operation, 'run') && operation.result, name);
    if (write) for (const word of [/requestId/, /幂等保留窗口内/, /超窗一律禁止/, /无法确认仍在窗口内.*不得自动重发，须先/, /lookup-request 只读查回，不受窗口限制/]) assert.match(operation.description, word, name);
  }
  assert.match(grants.operations['lookup-request'].description, /不受幂等保留窗口限制/);
  assert.deepEqual(grants.permissions, { inspect: { title: '查看资源授权与写请求的结局', trial: true, operations: ['get', 'list', 'lookup-request'] } });
  const strict = new Ajv({ logger: { log() {}, error: message => { throw new Error(message); }, warn: message => { throw new Error(message); } } });
  for (const schema of [grants.spec, grants.status, ...Object.values(grants.operations).flatMap(({ input, result }) => [input, result])])
    assert.doesNotThrow(() => strict.compile(schema));

  const { spec, status, operations: { issue, 'update-scope': update, revoke, get, list, 'lookup-request': lookup } } = checks(grants);
  assert.equal(spec({}), true);
  assert.equal(status({}), true);
  assert.equal(spec({ grants: [] }), false);
  assert.equal(status({ grants: [] }), false);

  const key = `ed25519:${'0a'.repeat(32)}`;
  const resource = { kind: 'coda/session@1', id: 'chat-1', holder: '9f0c0a9e-6d0b-4a4c-9a36-0c4b8ae7e0d1' };
  const subject = { kind: 'rootAuthor', key };
  const grant = { grantId: 'grant-1', resource, subject, capability: 'session-read', state: 'active', createdAt: 0, updatedAt: 1795000000000 };
  // session-read declares no conditions; a grant with them is of demo/exec@1, the vector's kind for testing, whose restricted-exec declares them
  const EXEC = friendResourceGrant.testProtocols.find(({ name }) => name === 'demo/exec@1');
  const exec = { kind: EXEC.name, id: 'm-1', holder: resource.holder };
  const full = { ...grant, grantId: 'grant-2', resource: exec, capability: 'restricted-exec', conditions: { dirs: ['/Users/a'] }, expiresAt: Number.MAX_SAFE_INTEGER,
    state: 'revoked', revokedAt: 1795000000001, display: { resourceTitle: '构建机', resourceKindTitle: '受限执行', capabilityTitle: '在指定目录里执行', scopeSummary: '只在 /Users/a 里' } };
  const without = (value, name) => Object.fromEntries(Object.entries(value).filter(([key]) => key !== name));
  const badGrants = [
    ...['grantId', 'resource', 'subject', 'capability', 'state', 'createdAt', 'updatedAt'].map(name => without(grant, name)),
    { ...grant, grantId: '' }, { ...grant, grantId: 'x'.repeat(2049) }, { ...grant, grantId: 1 },
    { ...grant, resource: without(resource, 'holder') }, { ...grant, resource: { ...resource, holder: '' } }, { ...grant, resource: { ...resource, id: '' } },
    { ...grant, resource: { ...resource, kind: 'threads' } }, { ...grant, resource: { ...resource, kind: 'Coda/session@1' } }, { ...grant, resource: { ...resource, extra: 1 } },
    { ...grant, subject: { kind: 'machine', key } }, { ...grant, subject: { kind: 'rootAuthor', key: key.toUpperCase() } }, { ...grant, subject: { kind: 'rootAuthor', key: key.slice(0, -1) } },
    { ...grant, subject: { kind: 'rootAuthor', key: '0a'.repeat(32) } }, { ...grant, subject: { ...subject, extra: 1 } },
    { ...grant, capability: 'Session-read' }, { ...grant, capability: '' }, { ...grant, state: 'pending' },
    ...['createdAt', 'updatedAt', 'expiresAt', 'revokedAt'].flatMap(name => [-1, 1.5, '1', Number.MAX_SAFE_INTEGER + 1].map(value => ({ ...grant, [name]: value }))),
    { ...grant, display: { title: '项目群' } }, { ...grant, display: { resourceTitle: 1 } }, { ...grant, display: 'x' }, { ...grant, future: true },
  ];
  for (const operation of [issue, update, revoke, get]) {
    for (const value of [grant, full]) assert.equal(operation.result(value), operation !== revoke || value.state === 'revoked', JSON.stringify(value));
    for (const value of badGrants) assert.equal(operation.result(value), false, JSON.stringify(value));
  }
  // a revoke that succeeded answers the grant revoked, never still active nor expired
  const revoked = { ...grant, state: 'revoked', revokedAt: 1795000000001 };
  assert.equal(revoke.result(revoked), true);
  for (const value of [grant, { ...grant, state: 'expired' }, { ...full, state: 'active' }, { ...full, state: 'expired' }]) assert.equal(revoke.result(value), false, JSON.stringify(value));

  // the writes: what each changes, and no requestId of their own (it is the envelope's)
  const issued = [{ resource, subject, capability: 'session-read' }, { resource: exec, subject, capability: 'restricted-exec', conditions: { dirs: ['/tmp'] }, expiresAt: 1795000000000 }];
  for (const input of issued) assert.equal(issue.input(input), true, JSON.stringify(input));
  for (const input of [{}, { subject, capability: 'session-read' }, { resource, capability: 'session-read' }, { resource, subject }, { resource, subject, capability: 'session-read', requestId: 'r-1' },
    { resource, subject, capability: 'session-read', grantId: 'grant-1' }, { resource, subject, capability: 'session-read', expiresAt: -1 }, { resource: { kind: 'coda/session@1', id: 'chat-1' }, subject, capability: 'session-read' }])
    assert.equal(issue.input(input), false, JSON.stringify(input));
  const updates = [{ grantId: 'grant-1' }, { grantId: 'grant-2', conditions: { dirs: [] } }, { grantId: 'grant-1', expiresAt: 0 }, { grantId: 'grant-2', expiresAt: 0 }];
  for (const input of updates) assert.equal(update.input(input), true, JSON.stringify(input));
  for (const input of [{}, { grantId: '' }, { grantId: 'grant-1', expiresAt: 1.5 }, { grantId: 'grant-1', capability: 'exec' }, { grantId: 'grant-1', subject }, { grantId: 'grant-1', requestId: 'r-2' }])
    assert.equal(update.input(input), false, JSON.stringify(input));
  for (const operation of [revoke, get]) {
    assert.equal(operation.input({ grantId: 'grant-1' }), true);
    for (const input of [{}, { grantId: '' }, { grantId: 'x'.repeat(2049) }, { grantId: 'grant-1', reason: '不用了' }]) assert.equal(operation.input(input), false, JSON.stringify(input));
  }

  for (const input of [{}, { resource: { kind: 'coda/session@1' } }, { resource: { id: 'chat-1' } }, { resource: { kind: 'remote-exec/machine@1', id: 'm-1' } },
    { subject, state: 'active', limit: 1, cursor: 'c1' }, { state: 'expired', limit: 100 }])
    assert.equal(list.input(input), true, JSON.stringify(input));
  for (const input of [{ resource: { holder: 'm' } }, { resource: { kind: 'threads' } }, { resource: { id: '' } }, { subject: { kind: 'rootAuthor' } }, { subject: { kind: 'machine', key } },
    { state: 'pending' }, { limit: 0 }, { limit: 101 }, { limit: 1.5 }, { cursor: '' }, { future: 1 }])
    assert.equal(list.input(input), false, JSON.stringify(input));
  for (const value of [{ grants: [] }, { grants: [grant, full], nextCursor: 'c2' }]) assert.equal(list.result(value), true, JSON.stringify(value));
  for (const value of [{}, { grants: [{}] }, { grants: [badGrants[0]] }, { grants: [], nextCursor: '' }, { grants: [], cursor: 'c2' }])
    assert.equal(list.result(value), false, JSON.stringify(value));

  // looking a write up by its requestId: found with its result or its failure, or plainly not found
  for (const input of [{ requestId: 'r-1' }, { requestId: 'x'.repeat(2048) }]) assert.equal(lookup.input(input), true);
  for (const input of [{}, { requestId: '' }, { requestId: 'x'.repeat(2049) }, { grantId: 'grant-1' }, { requestId: 'r-1', operation: 'issue' }])
    assert.equal(lookup.input(input), false, JSON.stringify(input));
  const failure = { code: 'forbidden', message: '不是机主', retryable: false, effects: 'none' };
  for (const value of [{ status: 'not-found' }, ...['issue', 'update-scope'].map(operation => ({ status: 'found', operation, outcome: { result: grant } })),
    { status: 'found', operation: 'revoke', outcome: { result: full } }, { status: 'found', operation: 'revoke', outcome: { result: revoked } },
    { status: 'found', operation: 'revoke', outcome: { error: failure } }, { status: 'found', operation: 'issue', outcome: { error: failure } },
    { status: 'found', operation: 'update-scope', outcome: { error: { code: 'unknown', message: '' } } }])
    assert.equal(lookup.result(value), true, JSON.stringify(value));
  for (const value of [{}, { status: 'pending' }, { status: 'not-found', operation: 'issue' }, { status: 'not-found', outcome: { result: grant } },
    { status: 'found', operation: 'get', outcome: { result: grant } }, { status: 'found', operation: 'issue' }, { status: 'found', outcome: { result: grant } },
    { status: 'found', operation: 'issue', outcome: {} }, { status: 'found', operation: 'issue', outcome: { result: grant, error: failure } },
    { status: 'found', operation: 'issue', outcome: { result: badGrants[0] } }, { status: 'found', operation: 'issue', outcome: { result: grant }, extra: 1 },
    // a revoke found with its result: the grant revoked, never active nor expired
    ...[grant, { ...grant, state: 'expired' }, { ...full, state: 'active' }].map(result => ({ status: 'found', operation: 'revoke', outcome: { result } })),
    ...[without(failure, 'code'), without(failure, 'message'), { ...failure, code: '' }, { ...failure, effects: 'all' }, { ...failure, retryable: 'no' }, { ...failure, future: 1 }]
      .map(error => ({ status: 'found', operation: 'issue', outcome: { error } }))])
    assert.equal(lookup.result(value), false, JSON.stringify(value));

  // A model service of the host's own is granted by its interface name, its id the record's lowercase UUID (coda://<name>/<UUID>); a
  // protocol name stays as it was, and an unversioned name that is none of the three, or a model one with an id that is no UUID, is refused.
  const uuid = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';
  for (const kind of ['openai-completions', 'openai-responses', 'anthropic-messages', 'openai-speech']) {
    const model = { kind, id: uuid, holder: resource.holder };
    const held = { ...grant, grantId: 'grant-m', resource: model, capability: 'model-use' }, gone = { ...held, state: 'revoked', revokedAt: 1795000000001 };
    assert.equal(issue.input({ resource: model, subject, capability: 'model-use' }), true, kind);
    for (const operation of [issue, update, get]) assert.equal(operation.result(held), true, kind);
    assert.equal(revoke.result(gone), true, kind);
    for (const filter of [{ kind }, { kind, id: uuid }]) assert.equal(list.input({ resource: filter }), true, kind);
    assert.equal(list.result({ grants: [held, grant] }), true, kind);
    for (const [operation, result] of [['issue', held], ['update-scope', held], ['revoke', gone]]) assert.equal(lookup.result({ status: 'found', operation, outcome: { result } }), true, kind);
    for (const id of ['chat-1', uuid.toUpperCase(), uuid.replaceAll('-', ''), `{${uuid}}`, `${uuid}-0`]) {
      const bad = { ...model, id };
      assert.equal(issue.input({ resource: bad, subject, capability: 'model-use' }), false, `${kind} ${id}`);
      for (const operation of [issue, update, get]) assert.equal(operation.result({ ...held, resource: bad }), false, `${kind} ${id}`);
      assert.equal(revoke.result({ ...gone, resource: bad }), false, `${kind} ${id}`);
      assert.equal(list.input({ resource: { kind, id } }), false, `${kind} ${id}`);
      assert.equal(list.result({ grants: [{ ...held, resource: bad }] }), false, `${kind} ${id}`);
      assert.equal(lookup.result({ status: 'found', operation: 'issue', outcome: { result: { ...held, resource: bad } } }), false, `${kind} ${id}`);
    }
  }
  // a protocol name keeps any id, a UUID too
  assert.equal(issue.input({ resource: { ...resource, id: uuid }, subject, capability: 'session-read' }), true);
  for (const kind of ['gemini-generate', 'OpenAI-completions', 'openai-completions@1', 'model', 'coda/openai-completions']) {
    const bad = { kind, id: uuid, holder: resource.holder };
    const held = { ...grant, resource: bad, capability: 'model-use' };
    assert.equal(issue.input({ resource: bad, subject, capability: 'model-use' }), false, kind);
    for (const operation of [issue, update, get]) assert.equal(operation.result(held), false, kind);
    assert.equal(revoke.result({ ...held, state: 'revoked' }), false, kind);
    assert.equal(list.input({ resource: { kind } }), false, kind);
    assert.equal(list.result({ grants: [held] }), false, kind);
    assert.equal(lookup.result({ status: 'found', operation: 'issue', outcome: { result: held } }), false, kind);
  }

  // The wire is one check; what the kind declares is the holder's other: its friendCapabilities has the capability, and conditions are
  // given where, and only where, that capability declares them, fitting their schema. An update-scope input is of the grant with its
  // grantId, and may leave the conditions out: they stay as they were; an issue input and a whole grant may not.
  assert.equal(definitionProblem(EXEC), null);
  const kinds = { [SESSION_PROTOCOL.name]: SESSION_PROTOCOL, [EXEC.name]: EXEC }, byId = { [grant.grantId]: grant, [full.grantId]: full };
  const fits = value => {
    const change = !Object.hasOwn(value, 'resource');
    const { resource: { kind }, capability } = change ? byId[value.grantId] : value;
    const declared = kinds[kind].friendCapabilities;
    if (!Object.hasOwn(declared, capability)) return false;
    const { conditions } = declared[capability];
    if (!Object.hasOwn(value, 'conditions')) return conditions === undefined || change;
    return conditions !== undefined && compileFriendConditions(conditions)(value.conditions);
  };
  for (const value of [grant, full, revoked, ...issued, ...updates]) assert.equal(fits(value), true, JSON.stringify(value));
  // on the wire, yet refused: session-read with conditions, a capability coda/session@1 does not declare, conditions that do not fit,
  // restricted-exec issued or held without the conditions it declares
  for (const [check, value] of [[issue.input, { resource, subject, capability: 'session-read', conditions: { dirs: ['/tmp'] } }], [issue.result, { ...grant, conditions: { dirs: ['/Users/a'] } }],
    [update.input, { grantId: 'grant-1', conditions: { dirs: [] } }], [issue.input, { resource, subject, capability: 'exec' }], [issue.input, { resource, subject, capability: 'restricted-exec' }],
    [issue.input, { resource: exec, subject, capability: 'restricted-exec', conditions: { dirs: '/tmp' } }], [issue.input, { resource: exec, subject, capability: 'restricted-exec' }],
    [get.result, without(full, 'conditions')]]) {
    assert.equal(check(value), true, `the wire: ${JSON.stringify(value)}`);
    assert.equal(fits(value), false, `the kind: ${JSON.stringify(value)}`);
  }
});

test('the shared vector friend-resource-grant holds of these definitions: closed by default, admitted as declared, declarations checked, grants by their schemas', () => {
  const { friendCapabilities: { closed, admit, declare }, resourceGrant } = friendResourceGrant;
  const definitions = { ...CORE_PROTOCOLS, [RESOURCE_GRANT_PROTOCOL.name]: RESOURCE_GRANT_PROTOCOL };
  assert.deepEqual(Object.keys(definitions).filter(kind => definitions[kind].friendCapabilities === undefined), closed);
  // admitted exactly when the kind declares the capability and the capability lists the operation or the stream, which are the kind's own
  for (const { name, kind, capability, operation, stream, admitted } of admit) {
    const { friendCapabilities = {}, operations = {}, streams = {} } = definitions[kind];
    assert.ok(operation === undefined ? Object.hasOwn(streams, stream) : Object.hasOwn(operations, operation), name);
    const declared = Object.hasOwn(friendCapabilities, capability) ? friendCapabilities[capability] : {};
    assert.equal(((operation === undefined ? declared.streams : declared.operations) ?? []).includes(operation ?? stream), admitted, name);
  }
  assert.ok(admit.some(({ admitted }) => admitted) && admit.some(({ admitted }) => !admitted));
  // a declaration is checked where the definition is, and where a manifest contributes it
  const under = (problem, place) => ['：', '.', '['].some(next => problem?.startsWith(`${place}${next}`));
  const manifest = definition => ({ id: 'my-plugin', name: 'my-plugin', version: '1.0.0', contributes: { protocols: [definition] } });
  for (const { name, friendCapabilities } of declare.valid) {
    assert.equal(definitionProblem({ ...declare.definition, friendCapabilities }), null, name);
    assert.equal(ownedProtocolsProblem(manifest({ ...declare.definition, friendCapabilities })), null, name);
  }
  for (const { name, friendCapabilities, at } of declare.invalid) {
    const definition = { ...declare.definition, friendCapabilities };
    assert.ok(under(definitionProblem(definition), `协议定义.${at}`), `${name}: ${definitionProblem(definition)}`);
    assert.ok(under(ownedProtocolsProblem(manifest(definition)), `contributes.protocols[0].${at}`), name);
  }
  // each operation of coda/resource-grant@1 takes every valid value and no invalid one; a revoke that succeeded is revoked
  const { operations } = checks(RESOURCE_GRANT_PROTOCOL);
  assert.deepEqual(Object.keys(resourceGrant), Object.keys(operations));
  for (const [operation, sides] of Object.entries(resourceGrant)) for (const side of ['input', 'result']) {
    for (const { name, value } of sides[side].valid) assert.equal(operations[operation][side](value), true, `${operation}.${side}: ${name}`);
    for (const { name, value } of sides[side].invalid) assert.equal(operations[operation][side](value), false, `${operation}.${side}: ${name}`);
  }
  assert.ok(resourceGrant.revoke.result.valid.every(({ value }) => value.state === 'revoked'));
  for (const state of ['active', 'expired']) {
    assert.ok(resourceGrant.revoke.result.invalid.some(({ value }) => value.state === state), state);
    assert.ok(resourceGrant['lookup-request'].result.invalid.some(({ value }) => value.operation === 'revoke' && value.outcome?.result?.state === state), state);
  }
  const found = resourceGrant['lookup-request'].result.valid.map(({ value }) => value);
  assert.ok(found.some(({ status }) => status === 'not-found'));
  assert.ok(found.some(({ operation, outcome }) => operation === 'revoke' && outcome.error) && found.some(({ operation, outcome }) => operation === 'revoke' && outcome.result));
});

test('events are declared per definition; a protocol of events only has no records, and permission groups cover events alone', () => {
  const pr = { description: '一个 PR 关闭了', payload: { type: 'object', properties: { number: { type: 'integer' } }, required: ['number'] }, starts: false, ends: true };
  const events = { 'pull_request.opened': { payload: { type: 'object' } }, 'pull_request.closed': pr, 'push.received': { payload: true } };
  const only = { name: 'my-plugin/pulls@1', events };
  const withGroups = permissions => ({ ...only, permissions });
  for (const definition of [only, { ...only, title: 'PR', permissions: { pulls: { title: '收到 PR 的通知', trial: true, events: ['pull_request.opened', 'pull_request.closed'] },
    pushes: { title: '收到推送', events: ['push.received'] } } }, { ...own, events }, { ...own, events, permissions: { pulls: { title: 'PR', events: ['pull_request.closed'] },
    all: { title: '全部', operations: ['cancel'], read: true } } }]) assert.equal(definitionProblem(definition, { namespace: 'my-plugin' }), null, JSON.stringify(definition));
  // spec, status and operations are written together unless there are events; without events all three are still required
  for (const key of ['spec', 'status', 'operations']) {
    const { [key]: _gone, ...rest } = own;
    assert.equal(typeof definitionProblem(rest), 'string', key);
    if (key !== 'operations') assert.equal(typeof definitionProblem({ ...rest, events }), 'string', key);
    else assert.equal(definitionProblem({ ...rest, events }), null);
  }
  assert.equal(typeof definitionProblem({ name: 'my-plugin/pulls@1' }), 'string');
  assert.equal(typeof definitionProblem({ name: 'my-plugin/pulls@1', events: {} }), 'string');
  assert.equal(protocolHasRecords(only), false);
  assert.equal(protocolHasRecords({ ...only, operations: {} }), false);
  assert.equal(protocolHasRecords({ ...only, spec: {}, status: {} }), true);
  assert.equal(protocolHasRecords(own), true);

  // the name: dotted words of lower-case letters, digits and "_", at most 100 characters
  for (const name of ['a.b', 'pull_request.closed', 'a1.b_2.c', `a.${'b'.repeat(98)}`, 'sessions.opened', 'workflows.done'])
    assert.equal(definitionProblem({ ...only, events: { [name]: { payload: {} } } }), null, name);
  for (const name of ['a', 'a.', '.a', 'a..b', 'A.b', 'a.B', '1a.b', 'a.b-c', 'a b.c', `a.${'b'.repeat(99)}`, ''])
    assert.equal(typeof definitionProblem({ ...only, events: { [name]: { payload: {} } } }), 'string', name);
  // Coda's own domains belong to coda/ alone
  for (const name of ['workflow.dispatch', 'session.opened', 'user.answered']) {
    assert.match(definitionProblem({ ...only, events: { [name]: { payload: {} } } }), new RegExp(`^协议定义\\.events\\.${name.replace('.', '\\.')}：事件名的域不能是`), name);
    assert.equal(definitionProblem({ ...only, name: 'coda/thread@1', events: { [name]: { payload: {} } } }), null, name);
  }
  // the event: payload required; starts and ends are booleans; no other key
  for (const bad of [{}, { payload: 1 }, { payload: {}, starts: 'no' }, { payload: {}, ends: 1 }, { payload: {}, extra: 1 }, { payload: {}, description: '' }, 1, null])
    assert.equal(typeof definitionProblem({ ...only, events: { 'a.b': bad } }), 'string', JSON.stringify(bad));
  for (const bad of [[], null, 'a.b']) assert.equal(typeof definitionProblem({ ...only, events: bad }), 'string', JSON.stringify(bad));
  assert.equal(typeof definitionProblem({ ...only, events: Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`a.b${i}`, { payload: {} }])) }), 'string');
  assert.match(definitionProblem({ ...only, events: { 'a.b': { payload: { type: 'nope' } } } }), /^协议定义\.events\.a\.b\.payload：不是可用的 JSON Schema/);

  // the payload leaves the top-level `coda` to the host
  assert.match(definitionProblem({ ...only, events: { 'a.b': { payload: { type: 'object', properties: { coda: {} } } } } }), /^协议定义\.events\.a\.b\.payload：顶层不能定义 coda/);
  assert.equal(definitionProblem({ ...only, events: { 'a.b': { payload: { type: 'object', properties: { data: { type: 'object', properties: { coda: {} } } } } } } }), null);

  // groups: the events exist, one event in at most one group, and a group of events holds only events
  assert.match(definitionProblem(withGroups({ a: { title: 'A', events: ['pull_request.opened', 'none.here'] } })), /^协议定义\.permissions\.a\.events：没有事件「none\.here」$/);
  assert.match(definitionProblem(withGroups({ a: { title: 'A', events: ['pull_request.opened'] }, b: { title: 'B', events: ['pull_request.closed', 'pull_request.opened'] } })),
    /^协议定义\.permissions\.b\.events：事件「pull_request\.opened」已经属于权限组「a」，一个事件只能属于一组$/);
  for (const mixed of [{ operations: ['cancel'] }, { streams: ['log'] }, { read: true }, { operations: [] }, { streams: [] }, { read: false }])
    assert.match(definitionProblem({ ...own, streams: { log: { input: {} } }, events, permissions: { a: { title: 'A', events: ['pull_request.opened'], ...mixed } } }),
      /^协议定义\.permissions\.a：有 events 的组只放事件/, JSON.stringify(mixed));
  for (const bad of [{ events: [] }, { events: [], read: true }]) assert.equal(typeof definitionProblem(withGroups({ a: { title: 'A', ...bad } })), 'string', JSON.stringify(bad));
  assert.equal(typeof definitionProblem({ ...own, events, permissions: { a: { title: 'A', events: [], read: true } } }), 'string');

  // without records (no spec, status) there is nothing to address by record: no operations, streams or reads
  const { spec, status, ...bare } = { ...own, events };
  assert.equal(definitionProblem({ ...bare, operations: {} }), null);
  assert.equal(definitionProblem({ ...bare, operations: {}, streams: {} }), null);
  assert.match(definitionProblem({ ...bare }), /^协议定义\.operations：没有记录的协议/);
  assert.match(definitionProblem({ ...bare, operations: { go: { input: {}, run: true } } }), /^协议定义\.operations：没有记录的协议/);
  assert.match(definitionProblem({ ...bare, operations: {}, streams: { log: { input: {} } } }), /^协议定义\.streams：没有记录的协议/);
  assert.match(definitionProblem({ ...bare, operations: {}, permissions: { a: { title: 'A', read: true } } }), /^协议定义\.permissions\.a\.read：没有记录的协议/);
  assert.equal(definitionProblem({ ...bare, spec, status, operations: { go: { input: {}, run: true } }, streams: { log: { input: {} } }, permissions: { a: { title: 'A', read: true } } }), null);
  for (const permissions of [{ a: { title: 'A', events: ['pull_request.opened', 'pull_request.opened'] } }, { a: { title: 'A', events: ['Pull'] } }, { a: { title: 'A', events: 'pull_request.opened' } }])
    assert.equal(typeof definitionProblem(withGroups(permissions)), 'string', JSON.stringify(permissions));
  // an event in no group is not open to plugins, and is still valid
  assert.equal(definitionProblem(withGroups({ a: { title: 'A', events: ['pull_request.opened'] } })), null);
  assert.match(definitionProblem({ ...only, permissions: { a: { title: 'A', events: ['x.y'] } } }), /^协议定义\.permissions\.a\.events：没有事件「x\.y」$/);
  assert.match(definitionProblem({ ...own, permissions: { a: { title: 'A', events: ['x.y'] } } }), /^协议定义\.permissions\.a\.events：没有事件「x\.y」$/);
});

test('a manifest\'s engines.coda is a positive integer and other engines keys are ignored', () => {
  for (const engines of [{ coda: 1 }, { coda: 12 }, { coda: 3, node: '>=24' }, { node: '>=24' }, {}, { vscode: '^1.0.0' }])
    assert.equal(manifestProblem({ id: 'my-plugin', engines }), null, JSON.stringify(engines));
  for (const engines of [undefined, null, 'node', ['coda']])
    assert.equal(manifestProblem({ id: 'my-plugin', engines }), null, JSON.stringify(engines));
  for (const coda of [0, -1, 1.5, '3', null, true])
    assert.match(manifestProblem({ id: 'my-plugin', engines: { coda } }), /engines\.coda/, JSON.stringify(coda));
});

test('a manifest\'s uses maps versioned protocol names to non-empty lists of distinct group names', () => {
  for (const uses of [{}, { 'coda/thread@1': ['location'] }, { 'coda/session@1': ['read', 'post'], 'my-plugin/task@2': ['go'] }])
    assert.equal(manifestProblem({ id: 'my-plugin', uses }), null, JSON.stringify(uses));
  for (const uses of [{ 'coda/thread@1': [] }, { 'coda/thread@1': ['read', 'read'] }, { 'coda/thread@1': ['Read'] }, { 'coda/thread@1': [1] },
    { 'coda/thread@1': 'read' }, { 'coda/thread': ['read'] }, { 'Coda/thread@1': ['read'] }, { threads: ['read'] }, ['coda/thread@1'], null])
    assert.match(manifestProblem({ id: 'my-plugin', uses }), /uses/, JSON.stringify(uses));
  assert.equal(manifestProblem({ id: 'my-plugin', contributes: { uses: ['whatever'] } }), null);
});

test('resource: columns are scalar top-level fields of spec', () => {
  const spec = {
    type: 'object',
    properties: {
      name: { type: 'string' }, port: { type: ['integer', 'null'] }, on: { type: 'boolean' }, ratio: { type: 'number', title: '比例' },
      tags: { type: 'array' }, meta: { type: 'object' }, kind: { enum: ['a', 'b'] }, either: { type: ['string', 'number'] }, any: true,
    },
  };
  const withResource = resource => ({ ...own, spec, resource });
  for (const resource of [{ columns: ['name'] }, { columns: ['name', 'port', 'on', 'ratio'], symbol: 'server.rack' }, { columns: ['port'] }])
    assert.equal(definitionProblem(withResource(resource)), null, JSON.stringify(resource));
  assert.equal(definitionProblem({ ...own, spec }), null);
  assert.equal(definitionProblem(withResource({ columns: ['nope'] })), '协议定义.resource.columns[0]：spec 里没有字段「nope」');
  assert.equal(definitionProblem(withResource({ columns: ['name', 'nope'] })), '协议定义.resource.columns[1]：spec 里没有字段「nope」');
  for (const column of ['tags', 'meta', 'kind', 'either', 'any'])
    assert.match(definitionProblem(withResource({ columns: ['name', column] })), new RegExp(`^协议定义\\.resource\\.columns\\[1\\]：字段「${column}」不是标量`), column);
  assert.match(definitionProblem({ ...own, spec: true, resource: { columns: ['name'] } }), /^协议定义\.resource\.columns\[0\]：spec 里没有字段/);
  assert.match(definitionProblem({ name: 'my-plugin/pulls@1', events: { 'a.b': { payload: true } }, resource: { columns: ['name'] } }), /^协议定义\.resource：没有记录的协议/);
  for (const resource of [{ columns: [] }, { columns: ['name', 'name'] }, { columns: Array.from({ length: 9 }, (_, i) => `f${i}`) }, { columns: [''] }, { columns: ['a'.repeat(65)] },
    { columns: [1] }, {}, { columns: ['name'], symbol: '' }, { columns: ['name'], symbol: 'a'.repeat(65) }, { columns: ['name'], extra: true }, 'name', null])
    assert.equal(typeof definitionProblem(withResource(resource)), 'string', JSON.stringify(resource));
});

test('events declare an optional scope: project or machine', () => {
  const only = { name: 'my-plugin/pulls@1', events: { 'a.b': { payload: { type: 'object' } } } };
  const withScope = scope => ({ ...only, events: { 'a.b': { payload: { type: 'object' }, ...(scope === undefined ? {} : { scope }) } } });
  for (const scope of [undefined, 'project', 'machine']) assert.equal(definitionProblem(withScope(scope)), null, String(scope));
  for (const scope of ['space', '', null, 1, ['machine'], 'Machine']) assert.equal(typeof definitionProblem(withScope(scope)), 'string', JSON.stringify(scope));
  assert.equal(typeof definitionProblem({ ...only, events: { 'a.b': { payload: {}, scopes: 'machine' } } }), 'string');
  const manifest = protocols => ({ id: 'my-plugin', name: 'my-plugin', contributes: { protocols } });
  for (const scope of ['project', 'machine']) assert.equal(ownedProtocolsProblem(manifest([withScope(scope)])), null, scope);
  for (const scope of ['space', '', null, 1]) assert.equal(typeof ownedProtocolsProblem(manifest([withScope(scope)])), 'string', JSON.stringify(scope));
  assert.equal(typeof ownedProtocolsProblem(manifest([{ ...only, events: { 'a.b': { payload: {}, extra: 1 } } }])), 'string');
});

test('permission group sessions: for groups with an operation or a stream, never with events', () => {
  const ops = { start: { input: {}, run: true }, peek: { input: {}, result: {}, safe: true } };
  const streams = { log: { input: {} } };
  const events = { 'pull_request.opened': { payload: true } };
  const def = permissions => ({ ...own, operations: ops, streams, permissions });
  for (const permissions of [
    { go: { title: '开始', operations: ['start'], sessions: true } },
    { go: { title: '看日志', streams: ['log'], sessions: true } },
    { go: { title: '看日志', streams: ['log'], read: true, sessions: true } },
    { go: { title: '开始', operations: ['start'], sessions: false }, logs: { title: '看日志', streams: ['log'], sessions: false } },
  ]) assert.equal(definitionProblem(def(permissions)), null, JSON.stringify(permissions));
  for (const sessions of [true, false])
    assert.match(definitionProblem({ ...own, events, permissions: { a: { title: 'A', events: ['pull_request.opened'], sessions } } }),
      /^协议定义\.permissions\.a：有 events 的组只放事件/, String(sessions));
  assert.match(definitionProblem(def({ a: { title: 'A', read: true, sessions: true } })), /^协议定义\.permissions\.a\.sessions：写了 sessions 的组至少要有一个操作或一条流/);
  assert.match(definitionProblem(def({ a: { title: 'A', read: true, sessions: false } })), /^协议定义\.permissions\.a\.sessions：写了 sessions 的组至少要有一个操作或一条流/);
  assert.match(definitionProblem(def({ a: { title: 'A', read: true, operations: [], streams: [], sessions: true } })), /^协议定义\.permissions\.a\.sessions：/);
  assert.equal(typeof definitionProblem(def({ a: { title: 'A', operations: ['start'], sessions: 'yes' } })), 'string');
});
