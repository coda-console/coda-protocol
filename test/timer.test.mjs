// A timer's settings: every shared sample is written and read as it says, and what is no target or cycle is refused.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as exported from '@coda-console/protocol/timer';
import { formatTimerTarget, parseTimerTarget, timerCycleProblem, timerTargetProblem } from '@coda-console/protocol/timer';
import vector from '@coda-console/protocol/vectors/timer-target.json' with { type: 'json' };

test('each target has one text, and is read back from it', () => {
  for (const { name, instanceId, workflow, text } of vector.targets) {
    assert.equal(formatTimerTarget(instanceId, workflow), text, name);
    assert.equal(timerTargetProblem(text), null, name);
    assert.deepEqual(parseTimerTarget(text), { instanceId, workflow }, name);
  }
  assert.equal(new Set(vector.targets.map(({ text }) => text)).size, vector.targets.length);
  // One name from two sources is two targets.
  assert.notEqual(formatTimerTarget('inst-1', 'clean-uploads'), formatTimerTarget('inst-2', 'clean-uploads'));
});

test('what is no target is refused, another spelling of one too', () => {
  for (const { name, text } of vector.refusedTargets) {
    assert.match(timerTargetProblem(text) ?? '', /^定时的目标/, name);
    assert.equal(parseTimerTarget(text), null, name);
  }
  for (const value of [undefined, null, 1, ['inst-1', 'clean-uploads'], {}]) assert.equal(parseTimerTarget(value), null);
  for (const [instanceId, workflow] of [['', 'a'], [1, 'a'], ['\ud800', 'a'], ['inst-1', ''], ['inst-1', 'A'], ['inst-1', undefined], [undefined, 'a']]) assert.equal(formatTimerTarget(instanceId, workflow), null);
});

test('a cycle repeats without end, five minutes apart at least', () => {
  for (const text of vector.cycles) assert.equal(timerCycleProblem(text), null, text);
  for (const { name, text } of vector.refusedCycles) assert.match(timerCycleProblem(text) ?? '', /^定时的周期/, name);
  assert.equal(timerCycleProblem('R/P500000Y'), '定时的周期 的间隔太长，算不出下一次的日期：R/P500000Y');
  for (const value of [undefined, null, 300000, {}]) assert.match(timerCycleProblem(value), /^定时的周期 须为 ISO 8601 重复间隔/);
});

test('the types name the same exports and hold up under strict TypeScript', () => {
  const types = new URL('../timer.d.mts', import.meta.url);
  assert.deepEqual([...readFileSync(types, 'utf8').matchAll(/^export function (\w+)/gm)].map(([, name]) => name).sort(), Object.keys(exported).sort());
  execFileSync(process.execPath, [fileURLToPath(import.meta.resolve('typescript/bin/tsc')), '--strict', '--noEmit', '--module', 'nodenext', fileURLToPath(types)], { stdio: 'inherit' });
});
