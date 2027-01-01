// The wire contract, independently of a running Coda session or an ACP SDK version.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { AGENT_METHODS, AGENT_SCHEMAS, agentCapabilitiesProblem, agentMessageProblem, agentResultProblem, agentValueProblem } from '../agent.mjs';

const wait = { sessionId: 's1', waitId: 'build-1', state: 'waiting' };
const checkWait = value => agentMessageProblem('_coda/wait', value, '活动');
const without = (value, key) => Object.fromEntries(Object.entries(value).filter(([k]) => k !== key));
const valueProblem = (ref, value) => agentValueProblem(ref, value, '值');

test('every wait constraint reports the field and the original checker description', () => {
  for (const value of [undefined, null, false, 1, 'x', []]) assert.equal(checkWait(value), '活动：params 须为对象');
  for (const key of ['sessionId', 'waitId']) {
    for (const value of [undefined, '', null, 2, false, [], {}])
      assert.equal(checkWait(value === undefined ? without(wait, key) : { ...wait, [key]: value }), `活动.${key}：缺 ${key}`);
  }
  for (const key of ['state']) for (const value of [undefined, 'running', '__proto__', 'constructor', null, {}, []])
    assert.equal(checkWait(value === undefined ? without(wait, key) : { ...wait, [key]: value }), `活动.state：state 只能是 waiting、handling、done、failed、cancelled`);
  const limits = { sessionId: 200, waitId: 200, kind: 50, title: 500, detail: 4000, childSessionId: 200, model: 200, outputFile: 4096, toolCallId: 200 };
  for (const [key, max] of Object.entries(limits)) {
    for (const value of ['x'.repeat(max + 1), '😀'.repeat(Math.floor(max / 2)) + 'x'])
      assert.equal(checkWait({ ...wait, [key]: value }), `活动.${key}：${key} 须为不超过 ${max} 字的文本`);
    for (const value of ['x'.repeat(max), '😀'.repeat(Math.floor(max / 2))]) assert.equal(checkWait({ ...wait, [key]: value }), null);
    if (!['sessionId', 'waitId'].includes(key)) {
      for (const value of [null, false, 1, [], {}]) assert.equal(checkWait({ ...wait, [key]: value }), `活动.${key}：${key} 须为不超过 ${max} 字的文本`);
      assert.equal(checkWait({ ...wait, [key]: '' }), null);
    }
  }
  for (const key of ['stoppable', 'recurring']) {
    for (const value of [null, 0, 'true', {}, []]) assert.equal(checkWait({ ...wait, [key]: value }), `活动.${key}：${key} 须为 true 或 false`);
    for (const value of [true, false]) assert.equal(checkWait({ ...wait, [key]: value }), null);
  }
  for (const at of ['not a time', '', null, 123, {}, []]) assert.equal(checkWait({ ...wait, at }), '活动.at：at 读不出时间');
  // Date.parse compatibility is intentional; replacing this with strict date-time would reject existing messages.
  for (const at of ['2026-10-12T10:00:00Z', '2026-10-12', 'October 12, 2026']) assert.equal(checkWait({ ...wait, at }), null);
  for (const state of ['waiting', 'handling', 'done', 'failed', 'cancelled']) assert.equal(checkWait({ ...wait, state }), null);
  for (const kind of ['task', 'subagent', 'timer', 'observation', 'future', 'constructor', '__proto__']) assert.equal(checkWait({ ...wait, kind }), null);
});

test('unrecognized reports need session, kind, name and lost; malformed ones are rejected whole', () => {
  const report = { sessionId: 's1', kind: 'output', name: 'item:agentMessage.delivery=async', lost: true };
  const check = value => agentMessageProblem('_coda/unrecognized', value, '上报');
  for (const value of [undefined, null, false, 1, 'x', []]) assert.equal(check(value), '上报：params 须为对象');
  for (const key of ['sessionId', 'name']) for (const value of [undefined, '', null, 2, false, [], {}])
    assert.equal(check(value === undefined ? without(report, key) : { ...report, [key]: value }), `上报.${key}：缺 ${key}`);
  for (const kind of [undefined, 'input', 'future', '__proto__', 'constructor', null, {}, []])
    assert.equal(check(kind === undefined ? without(report, 'kind') : { ...report, kind }), '上报.kind：kind 只能是 output 或 tool');
  for (const lost of [undefined, null, 0, 'true', {}, []])
    assert.equal(check(lost === undefined ? without(report, 'lost') : { ...report, lost }), '上报.lost：lost 须为 true 或 false');
  for (const [key, max] of Object.entries({ sessionId: 200, name: 200, detail: 2000 })) {
    for (const value of ['x'.repeat(max + 1), '😀'.repeat(Math.floor(max / 2)) + 'x'])
      assert.equal(check({ ...report, [key]: value }), `上报.${key}：${key} 须为不超过 ${max} 字的文本`);
    for (const value of ['x'.repeat(max), '😀'.repeat(Math.floor(max / 2))]) assert.equal(check({ ...report, [key]: value }), null);
  }
  for (const detail of [null, 1, false, [], {}]) assert.equal(check({ ...report, detail }), '上报.detail：detail 须为不超过 2000 字的文本');
  for (const kind of ['output', 'tool']) for (const lost of [true, false]) assert.equal(check({ ...report, kind, lost, detail: '', future: 1 }), null);
});

test('quota notifications carry the account window readings; every other shape is rejected whole', () => {
  const window = { id: 'five_hour', label: '5 小时', usedFraction: 0.42, resetsAt: '2026-11-28T10:00:00Z' };
  const quota = { sessionId: 's1', resourceType: 'limits', accountId: 'a'.repeat(32), windows: [window] };
  const check = value => agentMessageProblem('_coda/quota', value, '额度');
  assert.equal(AGENT_METHODS['_coda/quota'].kind, 'notification');
  assert.equal(AGENT_METHODS['_coda/quota'].direction, 'agent-to-client');
  assert.equal(check(quota), null);
  assert.equal(check({ ...quota, windows: [window, { id: 'seven_day', label: '7 天', usedFraction: 1, resetsAt: '2026-12-01T00:00:00.5Z' }, { ...window, id: 'zero', usedFraction: 0 }] }), null);
  for (const value of [undefined, null, false, 1, 'x', []]) assert.equal(check(value), '额度：params 须为对象，且只带 sessionId、resourceType、accountId、windows');
  for (const key of ['sessionId', 'resourceType', 'accountId', 'windows']) assert.ok(check(without(quota, key)), key);
  assert.equal(check(without(quota, 'sessionId')), '额度.sessionId：缺 sessionId');
  assert.equal(check({ ...quota, extra: 1 }), '额度：params 须为对象，且只带 sessionId、resourceType、accountId、windows');
  // Strings: 1..max UTF-16 characters, no NUL; sessionId follows the other messages (200).
  for (const [key, max] of Object.entries({ sessionId: 200, resourceType: 256, accountId: 128 })) {
    assert.equal(check({ ...quota, [key]: 'x'.repeat(max) }), null, key);
    for (const value of ['x'.repeat(max + 1), '😀'.repeat(Math.floor(max / 2)) + 'x']) assert.ok(check({ ...quota, [key]: value }), key);
    for (const value of ['', null, 1, {}]) assert.ok(check({ ...quota, [key]: value }), key);
  }
  for (const key of ['resourceType', 'accountId']) assert.ok(check({ ...quota, [key]: 'a\u0000b' }), key);
  const at = value => check({ ...quota, windows: [value] });
  for (const key of ['id', 'label']) {
    assert.equal(at({ ...window, [key]: 'x'.repeat(64) }), null);
    for (const value of ['x'.repeat(65), '', 'a\u0000b', null, 1]) assert.ok(at({ ...window, [key]: value }), key);
  }
  for (const key of Object.keys(window)) assert.ok(at(without(window, key)), `window ${key}`);
  assert.ok(at({ ...window, extra: 1 }));
  for (const value of [null, 'x', 1, []]) assert.ok(at(value));
  for (const usedFraction of [-0.1, 1.1, 2, -1, '0.5', null, NaN, Infinity, -Infinity]) assert.equal(at({ ...window, usedFraction }), '额度.windows[0].usedFraction：usedFraction 须为 0 到 1 的数', String(usedFraction));
  for (const usedFraction of [0, 1, 0.5, 1e-9]) assert.equal(at({ ...window, usedFraction }), null);
  for (const resetsAt of ['not a time', '', null, 123, {}, [], '2026-11-28', 'October 12, 2026', '2026-13-01T00:00:00Z', '2026-02-30T00:00:00Z', '2026-11-28T25:00:00Z', '2026-11-28T10:00:00', '2026-11-28 10:00:00Z', '2026-11-28T18:00:00+08:00', '2026-11-28T10:00:00z', '2026-11-28T10:00:00.1234567890Z', '2026-11-28T10:00:00.Z'])
    assert.equal(at({ ...window, resetsAt }), '额度.windows[0].resetsAt：resetsAt 须为 YYYY-MM-DDTHH:MM:SS，可带 1–9 位小数秒，以 Z 结尾，不接受时区偏移', String(resetsAt));
  for (const resetsAt of ['2026-11-28T10:00:00Z', '2026-11-28T10:00:00.123Z', '2026-11-28T10:00:00.123456789Z', '2028-02-29T00:00:00Z']) assert.equal(at({ ...window, resetsAt }), null);
  // 1..16 windows.
  assert.equal(check({ ...quota, windows: [] }), '额度.windows：windows 须为 1 到 16 项的数组');
  for (const windows of [undefined, null, {}, 'x']) assert.ok(check({ ...quota, windows }));
  assert.equal(check({ ...quota, windows: Array.from({ length: 16 }, (_, i) => ({ ...window, id: `w${i}` })) }), null);
  assert.equal(check({ ...quota, windows: Array.from({ length: 17 }, (_, i) => ({ ...window, id: `w${i}` })) }), '额度.windows：windows 须为 1 到 16 项的数组');
  // Uniqueness of ids, the 16 KiB cap and finiteness beyond JSON are the host's checks, not the schema's.
  assert.equal(check({ ...quota, windows: [window, window] }), null);
});

test('a live usage is a whole total or null, taken under the rules of a batch usage or not at all', () => {
  const check = value => valueProblem('live-usage.json', value);
  const usage = { service: 'coda://anthropic-messages/0f0e0d0c-0b0a-4908-8706-050403020100', breakdown: [{ model: 'sonnet', at: '2026-12-31T23:58:41Z', inputTokens: 1 }] };
  for (const value of [usage, null, { outputTokens: 0 }]) assert.equal(check(value), null, JSON.stringify(value));
  // What is not null is held to prompt-usage.json itself: the same values pass and fail, for the same reason.
  const most = 9007199254740991;
  for (const value of [undefined, {}, [], 0, false, 'x', { totalTokens: 1 }, { inputTokens: -1 }, { breakdown: [] }, { breakdown: [{ inputTokens: 1 }] },
    { breakdown: [{ model: 'sonnet', asked: 'sonnet', inputTokens: 1 }] }, { service: 'coda://agents/x', inputTokens: 1 },
    { breakdown: [{ model: 'sonnet', inputTokens: most }, { model: 'sonnet', inputTokens: 1 }] }]) {
    const batch = valueProblem('prompt-usage.json', value);
    assert.notEqual(batch, null, JSON.stringify(value));
    assert.equal(check(value), batch, JSON.stringify(value));
  }
});

const messages = [
  ['_coda/wait/stop', { sessionId: 's1', waitId: 'w' }, {}],
  ['_coda/session/compact', { sessionId: 's1' }, { compacted: true, before: 100000, after: 20000 }],
  ['_coda/session/state', { sessionId: 's1' }, { execution: 'idle' }],
  ['_coda/remote/code', { sessionId: 's1' }, { code: 'once', expiresAt: '2026-10-31T10:10:00Z', addresses: [] }],
  ['_coda/remote', { sessionId: 's1', method: 'talk', params: { text: 'hi' } }, { accepted: true }],
  ['_session/steering', { sessionId: 's1', prompt: [{ type: 'text', text: '先别改测试，只看实现' }], _meta: { steering: { idleBehavior: 'promptRequired' } } }, { outcome: 'injected' }],
];
test('the registry covers every request and notification; both sides validate without mutation', () => {
  assert.deepEqual(Object.keys(AGENT_METHODS).sort(), ['_coda/wait', '_coda/unrecognized', '_coda/quota', ...messages.map(([method]) => method)].sort());
  for (const [method, params, result] of messages) {
    const before = structuredClone({ params, result });
    assert.equal(agentMessageProblem(method, params), null);
    assert.equal(agentResultProblem(method, result), null);
    assert.deepEqual({ params, result }, before);
    for (const bad of [null, 0, 'x', []]) assert.ok(agentMessageProblem(method, bad));
    for (const key of Object.keys(params)) assert.ok(agentMessageProblem(method, without(params, key)), `${method} requires ${key}`);
    assert.ok(agentMessageProblem(method, { ...params, sessionId: '' }));
  }
  assert.equal(agentResultProblem('_coda/wait', {}), '_coda/wait result：通知没有答复');
  assert.equal(agentResultProblem('_coda/unrecognized', {}), '_coda/unrecognized result：通知没有答复');
  assert.equal(agentResultProblem('_coda/quota', {}), '_coda/quota result：通知没有答复');
  for (const method of ['session/prompt', '_coda/future', '__proto__', 'constructor', 'toString']) {
    assert.equal(agentMessageProblem(method, {}), `${method} params：没有这个 Coda 扩展方法`);
    assert.equal(agentResultProblem(method, {}), `${method} result：没有这个 Coda 扩展方法`);
  }
  for (const ref of ['constructor', '__proto__', 'missing.json', 'wait.json#/properties/constructor',
    'wait.json#/properties/__proto__', 'wait.json#/properties/toString', 'wait.json#/%', 'wait.json#/description',
    'wait.json#/properties/~bad', 'wait.json#/$defs/missing']) assert.equal(valueProblem(ref, {}), '值：没有这个 Agent schema');
});

test('compact answers retain finite numbers and long reasons; normalization belongs to Coda', () => {
  const method = '_coda/session/compact', check = value => agentResultProblem(method, value, '答复');
  for (const value of [null, 1, 'x', []]) assert.equal(check(value), '答复：压缩答复须为对象');
  for (const compacted of [undefined, 0, 'true', null]) assert.equal(check(compacted === undefined ? {} : { compacted }), '答复.compacted：compacted 须为 true 或 false');
  assert.equal(check({ compacted: false, reason: 1 }), '答复.reason：没压的原因，给人看');
  for (const key of ['before', 'after']) {
    for (const value of [null, '12', [], {}, Infinity, -Infinity, NaN]) assert.equal(check({ compacted: true, [key]: value }), `答复.${key}：${key} 须为有限数`);
    for (const value of [0, -1, 1.5]) assert.equal(check({ compacted: false, [key]: value }), null);
  }
  assert.equal(check({ compacted: false, reason: 'x'.repeat(5000), future: true }), null);
  assert.equal(agentResultProblem('_coda/wait/stop', null, '答复'), '答复：Agent 回 {}；回复只表示收到');
  assert.equal(agentResultProblem('_coda/wait/stop', { future: true }), null);
});

test('session state requests are read-only reconciliation queries with distinct wait outcomes', () => {
  const method = '_coda/session/state', request = value => agentMessageProblem(method, value, '请求'), answer = value => agentResultProblem(method, value, '答复');
  assert.equal(AGENT_METHODS[method].kind, 'request');
  assert.equal(AGENT_METHODS[method].direction, 'client-to-agent');
  assert.equal(request({ sessionId: 's1', handlingWaitIds: [] }), null);
  assert.equal(request({ sessionId: 's1', handlingWaitIds: ['a', 'b'], future: true }), null);
  assert.equal(request({ sessionId: 's1', handlingWaitIds: Array.from({ length: 200 }, (_, i) => `w${i}`) }), null);
  assert.equal(request({ sessionId: 's1', handlingWaitIds: Array.from({ length: 201 }, (_, i) => `w${i}`) }), '请求.handlingWaitIds：handlingWaitIds 须为至多 200 项、不重复的 waitId 数组');
  assert.equal(request({ sessionId: 's1', handlingWaitIds: ['a', 'a'] }), '请求.handlingWaitIds：handlingWaitIds 须为至多 200 项、不重复的 waitId 数组');
  assert.equal(request({ sessionId: 'x'.repeat(200) }), null);
  assert.equal(request({ sessionId: 'x'.repeat(201) }), '请求.sessionId：sessionId 须为不超过 200 字的文本');
  assert.equal(request({}), '请求.sessionId：缺 sessionId');
  assert.equal(request({ sessionId: 's1', handlingWaitIds: [''] }), '请求.handlingWaitIds[0]：缺 waitId');
  assert.equal(request({ sessionId: 's1', handlingWaitIds: ['x'.repeat(201)] }), '请求.handlingWaitIds[0]：waitId 须为不超过 200 字的文本');
  for (const value of [null, 'a', {}, [1]]) assert.ok(request({ sessionId: 's1', handlingWaitIds: value }), String(value));
  for (const execution of ['running', 'requires_action', 'idle', 'unknown']) assert.equal(answer({ execution }), null, execution);
  for (const execution of [undefined, '', 'busy', 'done', null, 1]) assert.ok(answer(execution === undefined ? {} : { execution }), String(execution));
  assert.equal(answer({}), '答复.execution：execution 只能是 running、requires_action、idle、unknown');
  for (const state of ['handling', 'waiting', 'done', 'failed', 'cancelled', 'ended_unknown', 'unknown'])
    assert.equal(answer({ execution: 'idle', waits: [{ waitId: 'a', state }] }), null, state);
  for (const state of [undefined, '', 'running', 'ended', null]) assert.ok(answer({ execution: 'idle', waits: [{ waitId: 'a', ...(state === undefined ? {} : { state }) }] }), String(state));
  assert.equal(answer({ execution: 'idle', waits: [{ state: 'done' }] }), '答复.waits[0].waitId：缺 waitId');
  assert.equal(answer({ execution: 'idle', waits: [{ waitId: 'x'.repeat(201), state: 'done' }] }), '答复.waits[0].waitId：waitId 须为不超过 200 字的文本');
  assert.equal(answer({ execution: 'idle', waits: [{ waitId: 'a', state: 'waiting', at: '2026-10-12T10:00:00Z', detail: 'x'.repeat(4000), future: 1 }] }), null);
  assert.equal(answer({ execution: 'idle', waits: [{ waitId: 'a', state: 'waiting', at: 'soon' }] }), '答复.waits[0].at：at 读不出时间');
  assert.equal(answer({ execution: 'idle', waits: [{ waitId: 'a', state: 'ended_unknown', detail: 'x'.repeat(4001) }] }), '答复.waits[0].detail：detail 须为不超过 4000 字的文本');
  assert.equal(answer({ execution: 'idle', waits: Array.from({ length: 200 }, (_, i) => ({ waitId: `w${i}`, state: 'done' })) }), null);
  assert.ok(answer({ execution: 'idle', waits: Array.from({ length: 201 }, (_, i) => ({ waitId: `w${i}`, state: 'done' })) }));
  assert.equal(answer({ execution: 'idle', waits: [{ waitId: 'a', state: 'done' }, { waitId: 'a', state: 'failed' }] }), '答复.waits：waits 须为至多 200 项的数组，waitId 不能重复');
  for (const value of [null, 'x', [], 1]) assert.equal(answer(value), '答复：对账答复须为对象');
  assert.ok(answer({ execution: 'idle', waits: 'x' }));
  assert.equal(answer({ execution: 'unknown', future: true }), null);
});

test('remote messages describe the bridge, not the agent-defined method or payload', () => {
  const check = value => agentMessageProblem('_coda/remote', value, '请求');
  const params = messages.find(([method]) => method === '_coda/remote')[1];
  for (const method of ['', 1, null, [], 'x'.repeat(201)]) assert.equal(check({ ...params, method }), '请求.method：请求须为 {method, params}');
  for (const method of ['constructor', '__proto__', 'x'.repeat(200), '😀'.repeat(100)]) assert.equal(check({ ...params, method }), null);
  for (const value of [null, [], 1, 'x']) assert.equal(check({ ...params, params: value }), '请求.params：请求须为 {method, params}');
  for (const result of [null, true, 2, 'text', ['a', {}], { result: null }]) assert.equal(agentResultProblem('_coda/remote', result), null);
  const result = messages.find(([method]) => method === '_coda/remote/code')[2], code = value => agentResultProblem('_coda/remote/code', value, '答复');
  for (const value of [null, [], 1, 'x']) assert.equal(code(value), '答复：绑定码答复须为对象');
  for (const [key, invalid, description] of [
    ['code', ['', 1, null, {}], '一次性的绑定码'], ['expiresAt', ['', 1, null, 'invalid'], 'expiresAt 读不出时间'],
    ['addresses', [null, {}, 'url'], 'addresses 须为入口地址的数组；不在 tailnet 时为空'],
  ]) {
    assert.equal(code(without(result, key)), `答复.${key}：${description}`);
    for (const value of invalid) assert.equal(code({ ...result, [key]: value }), `答复.${key}：${description}`);
  }
  assert.equal(code({ ...result, addresses: [1] }), '答复.addresses[0]：入口地址须为文本');
  assert.equal(code({ ...result, addresses: ['http://100.64.0.1:8080'] }), null);
});

test('capabilities are optional, extensible declarations; each known declaration must be an object', () => {
  for (const side of ['agent', 'client']) {
    for (const value of [undefined, {}, { future: true }, { coda: {} }]) assert.equal(agentCapabilitiesProblem(value, side), null);
    for (const value of [null, 0, [], 'x']) assert.equal(agentCapabilitiesProblem(value, side, '能力'), '能力：_meta 须为对象');
    for (const coda of [null, 0, [], 'x']) assert.equal(agentCapabilitiesProblem({ coda }, side, '能力'), '能力.coda：_meta.coda 须为对象');
    for (const key of side === 'agent' ? ['waits', 'remote', 'compact', 'probe', 'sessionState'] : ['waits', 'remote', 'unrecognized', 'liveUsage']) {
      assert.equal(agentCapabilitiesProblem({ coda: { [key]: { future: true } } }, side), null);
      for (const value of [null, 1, true, [], 'yes']) assert.equal(agentCapabilitiesProblem({ coda: { [key]: value } }, side, '能力'), `能力.coda.${key}：${key} 能力用对象声明（通常为 {}）`);
    }
  }
  assert.equal(agentCapabilitiesProblem({}, '__proto__', '能力'), '能力：能力声明方只能是 agent 或 client');
  assert.equal(valueProblem('default.json', { default: true }), null);
  assert.equal(valueProblem('default.json', {}), null);
  assert.equal(valueProblem('default.json', { default: 1 }), '值.default：default 须为 true 或 false；true 表示交给 Agent 自己的默认');
  assert.equal(valueProblem('default.json', []), '值：_meta.coda 须为对象');
});

test('the probe marker is optional _meta.coda.probe: true, extensible and never rewritten', () => {
  for (const value of [{}, { coda: {} }, { coda: { probe: true } }, { future: 1, coda: { probe: true, future: [] } }, { coda: { future: null } }])
    assert.equal(valueProblem('probe.json', value), null);
  for (const probe of [false, 0, 1, '', 'true', null, {}, [], { probe: true }])
    assert.equal(valueProblem('probe.json', { coda: { probe } }), '值.coda.probe：probe 只能为 true；普通会话省略此字段');
  for (const meta of [null, true, 1, 'x', []]) assert.equal(valueProblem('probe.json', meta), '值：_meta 须为对象');
  for (const coda of [null, true, 1, 'x', []]) assert.equal(valueProblem('probe.json', { coda }), '值.coda：_meta.coda 须为对象');
  const meta = { coda: { probe: true, other: { a: [1] } } }, before = structuredClone(meta);
  assert.equal(valueProblem('probe.json', meta), null);
  assert.deepEqual(meta, before);
  const cycle = { coda: { probe: true } }; cycle.self = cycle;
  assert.equal(valueProblem('probe.json', cycle), '值：' + AGENT_SCHEMAS['json.json'].description);
  assert.equal(valueProblem('probe.json', { coda: { probe: true }, n: NaN }), '值：' + AGENT_SCHEMAS['json.json'].description);
  assert.ok(!Object.hasOwn(AGENT_METHODS, 'session/new'));
});

test('compact display names are optional metadata beside defaults and never change option identity', () => {
  for (const value of [{}, { shortName: '审批' }, { shortName: 'Opus 4.6 [1m]', default: true, future: 1 }]) {
    assert.equal(valueProblem('display.json', value), null);
  }
  for (const shortName of ['', '   ', null, 1, [], {}]) assert.notEqual(valueProblem('display.json', { shortName }), null);
  for (const value of [null, [], 1]) assert.notEqual(valueProblem('display.json', value), null);
});

test('a host-denied form result carries _meta.coda.reason only on decline, as a non-empty string', () => {
  const check = value => valueProblem('elicitation-denial.json', value);
  for (const value of [{ action: 'decline', _meta: { coda: { reason: '这个流程由上层主控' } } }, { action: 'decline' }, { action: 'accept', content: {} }, { action: 'decline', _meta: { coda: {} } }])
    assert.equal(check(value), null);
  assert.equal(check({ action: 'decline', _meta: { coda: { reason: '' } } }), '值._meta.coda.reason：reason 须为非空字符串，只出现在 action 为 decline 的表单结果里；宿主没拦、用户也没写原因的 decline 不带它');
  for (const reason of [null, 1, {}]) assert.notEqual(check({ action: 'decline', _meta: { coda: { reason } } }), null);
  for (const action of ['accept', 'cancel', undefined]) assert.notEqual(check({ ...(action && { action }), _meta: { coda: { reason: 'x' } } }), null);
});

test('what a form takes beside its answers: said in its params, brought back with an accept alone, its words first', () => {
  const params = value => valueProblem('elicitation-supplement.json#/$defs/params', value), result = value => valueProblem('elicitation-supplement.json#/$defs/result', value);
  const coda = supplement => ({ _meta: { coda: { supplement } } }), words = { type: 'text', text: '保留网格' }, image = { type: 'image', mimeType: 'image/png', data: 'AA==' };
  for (const value of [{}, { _meta: { coda: { holdsTurn: false } } }, coda({}), coda({ images: true }), coda({ images: false, later: 1 })]) assert.equal(params(value), null);
  for (const value of [coda(true), coda([]), coda(null)]) assert.equal(params(value), '值._meta.coda.supplement：supplement 须为对象：{} 收一段文字，images 为 true 时另收图片内容');
  assert.equal(params(coda({ images: 'yes' })), '值._meta.coda.supplement.images：images 须为 true 或 false');
  for (const value of [{ action: 'accept', content: {} }, { action: 'decline' }, { action: 'accept', ...coda([words]) }, { action: 'accept', ...coda([words, image, image]) }]) assert.equal(result(value), null);
  for (const blocks of [[], [image], [{ type: 'text', text: '' }], [words, { type: 'audio' }]]) assert.match(result({ action: 'accept', ...coda(blocks) }), /supplement 须有一块非空文字，其余是文字或图片$/);
  for (const action of ['decline', 'cancel']) assert.equal(result({ action, ...coda([words]) }), '值.action：action 须为 accept：_meta.coda.supplement 只出现在 accept 的表单结果里');
});

test('failure categories match agentFailure, including quota retryAfterMs that is deliberately ignored', () => {
  const check = value => valueProblem('failure.json', value);
  for (const value of [null, [], 'x', 2]) assert.equal(check(value), '值：执行失败须为对象');
  for (const kind of [undefined, null, 'unknown', '__proto__', 'constructor', {}]) assert.equal(check(kind === undefined ? {} : { kind }), '值.kind：kind 只能是 quota_exhausted、service_unavailable、auth_required 或 session_ended');
  for (const input of [undefined, null, true, 'unknown', {}]) assert.equal(check({ kind: 'service_unavailable', ...(input === undefined ? {} : { input }) }), '值.input：input 只能是 accepted 或 not_accepted');
  for (const retryAfterMs of [-1, Infinity, NaN, -Infinity, '1', null, {}]) assert.equal(check({ kind: 'service_unavailable', input: 'accepted', retryAfterMs }), '值.retryAfterMs：retryAfterMs 须为非负有限数');
  for (const input of ['accepted', 'not_accepted']) for (const retryAfterMs of [0, 0.5, 60001, Number.MAX_VALUE]) assert.equal(check({ kind: 'service_unavailable', input, retryAfterMs }), null);
  for (const value of [{ kind: 'quota_exhausted' }, { kind: 'quota_exhausted', input: 'accepted' }, { kind: 'quota_exhausted', input: 'not_accepted', retryAfterMs: -1 }, { kind: 'service_unavailable', input: 'accepted' }]) assert.equal(check(value), null);
  for (const input of [null, true, 'unknown', {}]) assert.equal(check({ kind: 'quota_exhausted', input }), '值.input：input 只能是 accepted 或 not_accepted');
});

test('session_ended takes an optional input and checks no other category\'s fields', () => {
  const check = value => valueProblem('failure.json', value);
  for (const value of [{ kind: 'session_ended' }, { kind: 'session_ended', input: 'accepted' }, { kind: 'session_ended', input: 'not_accepted' },
    { kind: 'session_ended', retryAfterMs: -1, resetAt: 'unknown', login: 1 }]) assert.equal(check(value), null);
  for (const input of [null, true, 'unknown', {}]) assert.equal(check({ kind: 'session_ended', input }), '值.input：input 只能是 accepted 或 not_accepted');
});

test('auth_required is a bare category with an optional login description and ignores other categories\' fields', () => {
  const check = value => valueProblem('failure.json', value);
  for (const value of [{ kind: 'auth_required' }, { kind: 'auth_required', login: 'ChatGPT 账号' }, { kind: 'auth_required', login: 'x'.repeat(200) }, { kind: 'auth_required', login: '😀'.repeat(100) },
    { kind: 'auth_required', input: 'unknown', retryAfterMs: -1, resetAt: 'unknown', future: 1 }])
    assert.equal(check(value), null);
  for (const login of ['', null, 1, true, [], {}, 'x'.repeat(201), '😀'.repeat(101)])
    assert.equal(check({ kind: 'auth_required', login }), '值.login：login 须为 1 到 200 字的文本，说明要重新登录的账号或登录方式');
  // login belongs to auth_required only; the other categories do not check it.
  for (const value of [{ kind: 'quota_exhausted', login: 1 }, { kind: 'service_unavailable', input: 'accepted', login: '' }]) assert.equal(check(value), null);
});

test('quota resetAt is optional and requires a UTC ISO 8601 timestamp', () => {
  const check = resetAt => agentValueProblem('failure.json', { kind: 'quota_exhausted', resetAt }, '值');
  for (const resetAt of ['2026-11-11T19:00:00Z', '2026-11-11T19:00:00.000Z', '2026-11-11T19:00:00.123456789Z'])
    assert.equal(check(resetAt), null);
  for (const resetAt of [null, 1, true, [], {}, '', 'not a time', '2026-11-11', 'November 11, 2026',
    '2026-11-11T19:00:00', '2026-11-11T19:00:00+08:00', '2026-11-11T19:00:00+00:00',
    '2026-13-11T19:00:00Z', '2026-11-32T19:00:00Z', '2026-11-11T24:00:00Z',
    '2026-11-11T19:60:00Z', '2026-11-11T19:00:60Z', '2026-11-11T19:00:00.1234567890Z',
    '2026-11-11T19:00:00Z\n'])
    assert.equal(check(resetAt), '值.resetAt：resetAt 须为 UTC ISO 8601 时间字符串（以 Z 结尾），表示上游给出的额度预计重置时间；没有确切时间时不写');
  assert.equal(agentValueProblem('failure.json', { kind: 'quota_exhausted' }), null);
  // This extension does not constrain unknown fields on service failures.
  for (const input of ['accepted', 'not_accepted'])
    assert.equal(agentValueProblem('failure.json', { kind: 'service_unavailable', input, resetAt: 'unknown' }), null);
});

test('review accepts unknown risks but exposes the known risk schema for host projection', () => {
  const check = value => valueProblem('review.json', value);
  for (const value of [null, [], true, 1]) assert.equal(check(value), '值：审核须为对象');
  for (const state of [undefined, null, 'unknown', '__proto__', {}]) assert.equal(check(state === undefined ? {} : { state }), '值.state：state 只能是 reviewing、approved、denied');
  for (const reason of [null, 1, {}, 'x'.repeat(4001), '😀'.repeat(2001)]) assert.equal(check({ state: 'denied', reason }), '值.reason：reason 须为不超过 4000 字的文本');
  for (const state of ['reviewing', 'approved', 'denied']) for (const risk of ['low', 'medium', 'high', 'critical', 'unknown', {}, null]) assert.equal(check({ state, risk, reason: '😀'.repeat(2000) }), null);
  for (const risk of ['low', 'medium', 'high', 'critical']) assert.equal(valueProblem('review.json#/$defs/risk', risk), null);
  assert.equal(valueProblem('review.json#/$defs/risk', 'unknown'), '值：risk 只能是 low、medium、high 或 critical');
});

test('steering validates only the Coda convention; ACP still owns prompt content blocks', () => {
  const params = messages.find(([method]) => method === '_session/steering')[1], check = value => agentMessageProblem('_session/steering', value, '插话');
  for (const value of [{ ...params, _meta: {} }, { ...params, _meta: { steering: {} } }, { ...params, _meta: { steering: { idleBehavior: 'startNewTurn' } } }]) assert.ok(check(value));
  assert.equal(check({ ...params, _meta: { steering: { idleBehavior: false } } }), '插话._meta.steering.idleBehavior：idleBehavior 须为 promptRequired');
  for (const outcome of ['injected', 'promptRequired']) assert.equal(agentResultProblem('_session/steering', { outcome, reason: 'noRunningTurn' }), null);
  for (const outcome of [undefined, 'startedNewTurn', 'failed', null, {}]) assert.equal(agentResultProblem('_session/steering', outcome === undefined ? {} : { outcome }, '插话'), '插话.outcome：插话须回答 injected 或 promptRequired；其他结果的投递状态未知');
  for (const meta of [{}, { steering: {} }, { steering: { supported: true } }, { steering: { supported: false } }]) assert.equal(valueProblem('steering.json#/$defs/capabilities', meta), null);
  assert.equal(valueProblem('steering.json#/$defs/capabilities', { steering: { supported: 1 } }), '值.steering.supported：supported 须为 true 或 false');
});

test('prompt usage is a per-turn increment with non-negative integer counts', () => {
  const check = value => valueProblem('prompt-usage.json', value), model = 'claude-sonnet-5-5';
  assert.ok(Object.hasOwn(AGENT_SCHEMAS, 'prompt-usage.json'));
  assert.ok(!Object.hasOwn(AGENT_METHODS, 'session/prompt'));
  for (const value of [{ inputTokens: 0 }, { cachedWriteTokens: 9007199254740991 }, { inputTokens: 1, outputTokens: null, cachedReadTokens: null },
    { outputTokens: 2, totalTokens: 5, thoughtTokens: 1 }, { inputTokens: 1, extra: true },
    { breakdown: [{ model, outputTokens: 0 }] }, { breakdown: [{ model, totalTokens: 3, inputTokens: 3 }, { model: 'x'.repeat(198) + '😀', outputTokens: 1, thoughtTokens: 1 }], inputTokens: null },
    { breakdown: [{ model, inputTokens: 9007199254740991 }, { model: 'other', inputTokens: 1 }, { model, outputTokens: 1 }, { model, inputTokens: 0 }] },
    { inputTokens: 3, breakdown: [{ model, inputTokens: 1, cachedReadTokens: null }, { model: 'gpt 5', inputTokens: 2 }] }]) assert.equal(check(value), null, JSON.stringify(value));
  const none = '值.breakdown：usage 须为对象，并至少带一个非 null 的 inputTokens、outputTokens、cachedReadTokens、cachedWriteTokens 或一份 breakdown；只记本轮增量';
  for (const value of [{}, { inputTokens: null, outputTokens: null, cachedReadTokens: null, cachedWriteTokens: null }, { totalTokens: 3 }, { thoughtTokens: 3 }]) assert.equal(check(value), none, JSON.stringify(value));
  for (const value of [null, [], 1, 'x']) assert.equal(check(value), none.replace('.breakdown', ''), JSON.stringify(value));
  const count = 'token 计数须为 0 到 9007199254740991 的整数，或省略、null 表示未报告';
  for (const bad of [-1, 1.5, 9007199254740992, '1', true, [], {}]) {
    assert.equal(check({ inputTokens: bad }), `值.inputTokens：${count}`);
    assert.equal(check({ breakdown: [{ model, inputTokens: 1, totalTokens: bad }] }), `值.breakdown[0].totalTokens：${count}`);
  }
  const merged = '值.breakdown：breakdown 须为至少一项的数组，同一身份的 inputTokens、outputTokens、cachedReadTokens、cachedWriteTokens 各自合计不超过 9007199254740991';
  assert.equal(check({ breakdown: [{ model, inputTokens: 9007199254740991 }, { model, inputTokens: 1 }] }), merged);
  assert.equal(check({ breakdown: [{ model, outputTokens: 1 }, { model: 'other', outputTokens: 9007199254740991 }, { model, inputTokens: 9007199254740991 }, { model, outputTokens: 9007199254740991 }] }), merged);
  assert.equal(check({ breakdown: [{ model, cachedWriteTokens: 9007199254740991 }, { model, cachedReadTokens: 1, cachedWriteTokens: 1 }] }), merged);
  assert.equal(check({ breakdown: [{ model, inputTokens: 1, totalTokens: 9007199254740991, thoughtTokens: 9007199254740991, extra: 9007199254740991 }, { model, inputTokens: 1, totalTokens: 1, thoughtTokens: 1, extra: 1 }] }), null);
  assert.equal(check({ breakdown: [] }), merged);
  assert.equal(check({ breakdown: {} }), merged);
  const entry = '写明身份并带至少一个非 null 的 inputTokens、outputTokens、cachedReadTokens 或 cachedWriteTokens';
  for (const item of [{ model }, { model, inputTokens: null }, { model, totalTokens: 3 }, { model, thoughtTokens: 3 }, { model, inputTokens: null, totalTokens: 3, thoughtTokens: 3 }, 1, null, 'x']) assert.ok(check({ breakdown: [item] }).endsWith(entry), JSON.stringify(item));
  for (const name of ['model', 'asked', 'served']) for (const bad of ['', ' ', ' \t\n', 'a\u0000', 'x'.repeat(201), 'x'.repeat(199) + '😀', 1]) assert.equal(check({ breakdown: [{ [name]: bad, inputTokens: 1 }] }), `值.breakdown[0].${name}：model、asked、served 须为 1 到 200 个 UTF-16 字符、不含 NUL、不全是空白的模型 ID`, JSON.stringify(bad));
});

test('a breakdown item is of a label or of its layers, never both, and says when it was used without risking the counts', () => {
  const check = value => valueProblem('prompt-usage.json', value), service = 'coda://anthropic-messages/0f0e0d0c-0b0a-4908-8706-050403020100', most = 9007199254740991;
  for (const layers of [{ service }, { asked: 'sonnet' }, { served: 'claude-sonnet-5-5' }, { service, asked: 'sonnet', served: 'claude-sonnet-5-5' }, { model: null, asked: 'sonnet' }, { model: 'sonnet', service: null, asked: null, served: null }])
    assert.equal(check({ breakdown: [{ ...layers, inputTokens: 1 }] }), null, JSON.stringify(layers));
  assert.equal(check({ service, asked: 'sonnet', inputTokens: 1 }), null);
  assert.equal(check({ service, asked: 'sonnet', breakdown: [{ service, asked: 'sonnet', served: 'claude-sonnet-5-5', inputTokens: 1 }] }), null);
  const identity = '：breakdown 的每一项要么只写 model（未分层的标签），要么写 service、asked、served 中的至少一样，两种不能混用';
  for (const layers of [{}, { model: null }, { service: null, asked: null }, { model: 'sonnet', service }, { model: 'sonnet', asked: 'sonnet' }, { model: 'sonnet', served: 'sonnet' }]) {
    const said = check({ breakdown: [{ ...layers, inputTokens: 1 }] });
    assert.ok(said.startsWith('值.breakdown[0]') && said.endsWith(identity), JSON.stringify(layers));
  }
  for (const bad of ['', 'sonnet', 'coda://threads/0f0e0d0c-0b0a-4908-8706-050403020100', 'coda://anthropic-messages/1', `${service}?id=other`, `${service}?kind=x`, `${service}?options=1`, `${service}?%69d=other`, `${service}?Model=x`, `${service}?option.=1`, `${service}?model=%zz`, `${service}#x`, service.replace('coda://', 'coda+space://'), service.replace('anthropic-messages', 'coda.model/source'), 1]) {
    assert.ok(check({ service: bad, inputTokens: 1 }).startsWith('值.service：service 须为 coda://<模型接口种类>/<UUID>'), JSON.stringify(bad));
    assert.ok(check({ breakdown: [{ service: bad, inputTokens: 1 }] }).startsWith('值.breakdown[0].service：'), JSON.stringify(bad));
  }
  // What using the service takes is taken as Coda takes it, and dropped: only a name a reference says of itself costs the usage.
  for (const taken of ['?model=sonnet', '?option.effort=high&model=a%2Fb', '?', '?id=', '?id'])
    for (const usage of [{ service: `${service}${taken}`, inputTokens: 1 }, { breakdown: [{ service: `${service}${taken}`, inputTokens: 1 }] }]) assert.equal(check(usage), null, taken);
  assert.ok(check({ asked: ' ', inputTokens: 1 }).startsWith('值.asked：'));
  for (const at of ['2026-12-31T23:50:00Z', '2026-12-31T23:50:00.000+08:00', '昨天', '2026-12-31', '', null, 5, {}]) assert.equal(check({ breakdown: [{ model: 'sonnet', at, inputTokens: 1 }] }), null, JSON.stringify(at));
  // One identity's items are added up whatever their times are; another's are its own.
  const at = ['2026-12-31T23:50:00Z', '2027-01-01T00:00:00Z'], layers = { service, asked: 'sonnet' };
  assert.ok(check({ breakdown: at.map(at => ({ ...layers, at, inputTokens: most })) }).startsWith('值.breakdown：breakdown 须为至少一项的数组，同一身份'));
  assert.ok(check({ breakdown: [{ ...layers, inputTokens: most }, { ...layers, service: `${service}?model=sonnet`, inputTokens: 1 }] }).startsWith('值.breakdown：'));
  assert.equal(check({ breakdown: [{ ...layers, inputTokens: most }, { ...layers, served: 'other', inputTokens: most }, { model: 'sonnet', inputTokens: most }, { asked: 'sonnet', inputTokens: most }] }), null);
});

test('a usage in a report of an activity is never a reason to drop the report', () => {
  for (const usage of [{ breakdown: [{ model: 'sonnet', at: '2026-12-31T23:50:00Z', inputTokens: 1 }] }, { inputTokens: -1 }, {}, null, [], 'x', 1]) assert.equal(checkWait({ ...wait, usage }), null, JSON.stringify(usage));
  assert.ok(AGENT_SCHEMAS['wait.json'].properties.usage.description.includes('不影响这条报告'));
});

test('usage is an opaque JSON object, bounded by serialized UTF-8 bytes', () => {
  const check = value => valueProblem('usage.json', value), bad = '值：须为不超过 4096 字节的 JSON 对象';
  for (const value of [null, [], '{}', false, 1, { a: '界'.repeat(1400) }, { a: Infinity }, { a: 1n }]) assert.equal(check(value), bad);
  const boundary = { x: 'x'.repeat(4088) };
  assert.equal(Buffer.byteLength(JSON.stringify(boundary)), 4096);
  assert.equal(check(boundary), null);
  assert.equal(check({ x: boundary.x + 'x' }), bad);
  for (const text of ['"', '\\', '\n', '😀', '\ud800']) {
    let value = '';
    while (Buffer.byteLength(JSON.stringify({ x: value + text })) <= 4096) value += text;
    assert.equal(check({ x: value }), null);
    assert.equal(check({ x: value + text }), bad);
  }
});

test('prototype names, deep objects, wide arrays and non-JSON values cannot bypass checks or crash', () => {
  const ownNames = JSON.parse('{"__proto__":{"ok":true},"constructor":{},"toString":42}');
  assert.equal(checkWait({ ...wait, ...ownNames }), null);
  assert.equal(valueProblem('usage.json', ownNames), null);
  assert.equal(agentCapabilitiesProblem({ coda: ownNames }), null);
  const inherited = Object.create(wait);
  assert.equal(checkWait(inherited), '活动.sessionId：缺 sessionId');
  let deep = {};
  for (let i = 0; i < 20000; i++) deep = { next: deep };
  assert.equal(agentResultProblem('_coda/remote', deep), null);
  assert.equal(checkWait({ ...wait, extra: deep }), null);
  assert.equal(checkWait({ ...wait, title: deep }), '活动.title：title 须为不超过 500 字的文本');
  assert.equal(valueProblem('usage.json', deep), '值：须为不超过 4096 字节的 JSON 对象');
  const wide = Array(200000).fill(0);
  assert.equal(agentResultProblem('_coda/remote', wide), null);
  assert.equal(valueProblem('usage.json', { wide }), '值：须为不超过 4096 字节的 JSON 对象');
  const cycle = {}; cycle.self = cycle;
  for (const value of [cycle, Infinity, NaN, -Infinity, undefined, 1n, new Date(), { a: undefined }, { a: () => {} }])
    assert.equal(agentResultProblem('_coda/remote', value, '答复'), '答复：须为 JSON 值（数字须有限，不能循环引用）');
  assert.equal(valueProblem('usage.json', cycle), '值：须为不超过 4096 字节的 JSON 对象');
  const shared = { x: 1 };
  assert.equal(agentResultProblem('_coda/remote', [shared, shared]), null);
});

test('documentation wire examples remain valid for the extension parts', () => {
  const doc = readFileSync(new URL('../docs/agent-protocol.md', import.meta.url), 'utf8');
  let checked = 0;
  for (const line of doc.split('\n')) {
    if (!line.startsWith('{"jsonrpc"')) continue;
    const message = JSON.parse(line);
    if (Object.hasOwn(AGENT_METHODS, message.method ?? '')) { assert.equal(agentMessageProblem(message.method, message.params), null); checked++; }
    if (message.method === 'session/new' && message.params._meta !== undefined) { assert.equal(valueProblem('probe.json', message.params._meta), null); checked++; }
    const capabilities = message.result?.agentCapabilities?._meta;
    if (capabilities) { assert.equal(agentCapabilitiesProblem(capabilities), null); checked++; }
    const failure = message.error?.data?._meta?.coda?.failure;
    if (failure) { assert.equal(valueProblem('failure.json', failure), null); checked++; }
    for (const usage of [message.result?.usage, message.error?.data?._meta?.coda?.usage, message.method === '_coda/wait' ? message.params.usage : undefined])
      if (usage) { assert.equal(valueProblem('prompt-usage.json', usage), null); checked++; }
    const update = message.params?.update;
    if (update?.sessionUpdate === 'session_info_update' && update._meta?.coda && Object.hasOwn(update._meta.coda, 'liveUsage')) {
      assert.equal(valueProblem('live-usage.json', update._meta.coda.liveUsage), null); checked++;
    } else if (update?._meta?.coda) { assert.equal(valueProblem(update.sessionUpdate === 'usage_update' ? 'usage.json' : 'review.json', update.sessionUpdate === 'usage_update' ? update._meta.coda : update._meta.coda.review), null); checked++; }
  }
  assert.ok(checked >= 10);
  for (const [file, schema] of Object.entries(AGENT_SCHEMAS)) assert.equal(schema.$id, `https://coda.pub/schemas/agent/v1/${file}`);
});

test('the documentation states what the host checks and how a quota is trusted', () => {
  const doc = readFileSync(new URL('../docs/agent-protocol.md', import.meta.url), 'utf8');
  const section = doc.slice(doc.indexOf('## 账号额度'), doc.indexOf('## 远端入口'));
  for (const text of ['`coda/agent-quota@1`', '窗口按局部更新', '没带的窗口保留原值', '16 KiB', '窗口 `id` 不能重复', '有限数', '账号身份未知时不发', '替代模型服务', '会话身份建立之前',
    'Agent 注册来源', '不信任何自报', '不暂存，不补发', '丢弃', '可关联的标识，不是匿名的', '`usage`'])
    assert.ok(section.includes(text), text);
});

test('the documentation states when tokens are counted and the three places a usage is reported', () => {
  const doc = readFileSync(new URL('../docs/agent-protocol.md', import.meta.url), 'utf8');
  const part = (from, to) => doc.slice(doc.indexOf(from), doc.indexOf(to));
  for (const text of ['`at`', 'UTC 10 分钟', '记在结束时', '当没带', '绝不因此丢用量', '两种不能混用', '`service`', '`asked`', '`served`', '`error.data._meta.coda.usage`', '只计 Token，不计回合', '参数名用了 `id`、`kind`、`options`', '`±HH:MM`', '`+0800`'])
    assert.ok(part('## 每轮的用量', '## 工具调用的审核').includes(text), text);
  for (const text of ['`error.data._meta.coda.usage`', '只计 Token，不计回合']) assert.ok(part('## 执行失败', '### 额度不足').includes(text), text);
  for (const text of ['| `usage` |', '不影响这条报告', '离开 `handling`', '第一次就报 `done` 并带上 `usage`', '只计 Token，不计回合']) assert.ok(part('### `_coda/wait`', '### `_coda/wait/stop`').includes(text), text);
});

test('the documentation states how a live usage stands beside the batch reports', () => {
  const doc = readFileSync(new URL('../docs/agent-protocol.md', import.meta.url), 'utf8');
  const part = (from, to) => doc.slice(doc.indexOf(from), doc.indexOf(to));
  for (const text of ['只供显示，不入账', '`_meta.coda.liveUsage: {}`', '`update._meta.coda.liveUsage`', '`session_info_update`', '手里的不动', '子会话 ID 发的', '不要放进 `usage_update` 的 `_meta.coda`',
    '只放行固定的几个方法名', '会话就卡住', '还没随任何批量上报交出去的总数', '不是「本轮累计」', '覆盖，不累加', '压缩上下文', 'UTC 10 分钟', '收到这条的时刻', '实时与批量两处都要带 `at`', '只有身份、时间与计数',
    '三处批量上报照旧要报全', '借用结算、额度、回执只看批量上报', '入账多少，减多少', '从手里这个会话的实时数里减去同样多，剩下的留着', '总数不因入账而变', '没有入账，手里的也不动',
    '交出一批，紧接着再报一次', '带不带 `usage` 都算', '连接没了', '每秒至多一条', '手里的上一份不动'])
    assert.ok(part('## 实时用量', '## 工具调用的审核').includes(text), text);
  assert.ok(part('## 每轮的用量', '## 实时用量').includes('[实时用量](#实时用量)'));
  assert.ok(part('### 能力协商', '### `_coda/wait`').includes('`_meta.coda.liveUsage: {}`'));
});

test('the documentation states the hard constraints of session state reconciliation', () => {
  const doc = readFileSync(new URL('../docs/agent-protocol.md', import.meta.url), 'utf8');
  const section = doc.slice(doc.indexOf('### 会话状态对账'), doc.indexOf('### 规则'));
  for (const text of ['`_meta.coda.sessionState: {}`', '只读无副作用', '不发 prompt', '独立于自己 `_coda/wait` 投影', '缺省即未知', '保持占用', '`ended_unknown`', '不伪造 `end_turn` 成功',
    '前台与后台分离', '过时的答复丢弃', '只更新被问到的项', '各自的 `sessionId` 内唯一', '账上已没有任何 `handling` 项', '超过 200 项', '子会话下仍在 `handling` 的项'])
    assert.ok(section.includes(text), text);
  for (const text of ['不伪造 `cancelled` 或 `done`', '没有「结果不明」这个状态', '立即再发一次只读的 `_coda/session/state`', '立即按结果未知收尾这一轮', '没协商这项能力', '子会话的 `idle` 不能代替', '不限于只发一次', '针对剩余项重新发起只读的 `_coda/session/state`', '重查不重新计时', '不能代替父会话自身的 `idle`'])
    assert.ok(doc.includes(text), text);
});

test('the documentation states the four approval tiers and how a delegation picks one', () => {
  const doc = readFileSync(new URL('../docs/agent-protocol.md', import.meta.url), 'utf8');
  const section = doc.slice(doc.indexOf('## 权限档位'), doc.indexOf('## 配置探测'));
  for (const text of ['`safe < manual < auto < full`', '`modes.default`', '`null`', 'engines.coda', '按 `auto` 算', '保守按 `manual`', '`safe` 列表的第一个', '拒绝派出', '拒绝启动'])
    assert.ok(section.includes(text), text);
  assert.ok(readFileSync(new URL('../docs/protocol.md', import.meta.url), 'utf8').includes('`parentApproval`'));
});

test('pinned Coda and plugin-check fixtures agree on shape, independently of session state', () => {
  const corpus = JSON.parse(readFileSync(new URL('./fixtures/agent-messages.json', import.meta.url), 'utf8'));
  for (const { source, part, ref, value, problem } of corpus.cases) {
    const check = part === 'params' ? agentMessageProblem : part === 'result' ? agentResultProblem : agentValueProblem;
    assert.equal(check(ref, value, '值'), problem, `${source}: ${ref}`);
  }
});
