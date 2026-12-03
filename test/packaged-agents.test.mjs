// Packaged agents (docs/plugins.md「封装 Agent」): `contributes.packagedAgents` and an agent's `packaged`, as the manifest's
// schemas check them. What is never granted is refused here, at install; a grant of a write stream is accepted here, and what
// becomes of it (dropped when expanded, refused when called) is Coda's own, not a rule of this package.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contributionProblem, manifestProblem, SCHEMAS } from '../validate.mjs';

const agent = { id: 'claude', displayName: 'Claude', icon: { light: 'icon.pdf' }, command: 'run' };
const butler = {
  id: 'butler',
  displayName: '空间管家',
  description: '现场核查空间里的机器、插件、设置、目录、会话与流程',
  agents: ['claude', 'opencode'],
  skills: ['space-butler'],
  grants: [
    'tool:search', 'tool:read_thread', 'capability:ask-user/ask-user',
    'group:control/console@1:read', 'group:control/console@1:invoke', 'control:coda/project@1:create-thread',
  ],
};
// The packaged agents are the `packagedAgents` key, checked by its own schema in the whole manifest (as Coda's registry does).
const check = (entry, list = [{ ...butler, ...entry }]) => contributionProblem(SCHEMAS['packaged-agents.json'],
  { name: 'space-butler', contributes: { packagedAgents: list } }, 'packagedAgents');

test('a packaged agent of the butler shape, and an empty grant list (only chat), are accepted', () => {
  assert.equal(check({}), null);
  assert.equal(check({ grants: [] }), null);
  assert.equal(check({ instructions: '只读现场。' }), null);
  assert.equal(check({ instructions: { command: 'cat notes.md' } }), null);
  assert.equal(check({ agents: ['claude'] }), null);
});

test('every form a grant is written in is accepted when it names no fixed refusal', () => {
  for (const grant of ['tool:read_thread', 'group:control/console@1:read', 'operation:kit/tasks@2:list', 'capability:kit/review', 'control:coda/project@1:create-thread'])
    assert.equal(check({ grants: [grant] }), null, grant);
});

test('a missing required field, or one of the wrong type, is refused where it is', () => {
  for (const key of ['id', 'displayName', 'description', 'agents', 'grants']) {
    const { [key]: _, ...rest } = butler;
    assert.match(check(undefined, [rest]), new RegExp(`缺 ${key}`), key);
  }
  for (const [key, value] of [['id', 'Butler'], ['displayName', ''], ['description', 1], ['agents', []], ['agents', 'claude'], ['grants', 'tool:search'], ['grants', null], ['skills', 'space-butler']])
    assert.notEqual(check({ [key]: value }), null, `${key} ${JSON.stringify(value)}`);
  assert.notEqual(check({ grants: ['tool:search', 'tool:search'] }), null);
  assert.notEqual(check({ extra: true }), null);
});

test('a grant in none of the forms is refused', () => {
  for (const grant of ['search', 'tool:', 'tool:Search', 'group:control@1:read', 'group:control/console:read', 'operation:kit/tasks@2', 'capability:kit', 'control:kit/files@1', 'run:kit/x'])
    assert.notEqual(check({ grants: [grant] }), null, grant);
});

test('fixed refusals are refused at install: Coda\'s own tools, protocols and capabilities that are never granted', () => {
  for (const grant of [
    'tool:spawn', 'tool:new_session', 'tool:send', 'tool:answer_card', 'tool:workflow_run', 'tool:workflow_resume', 'tool:plugin_check', 'tool:workflow_check',
    'group:coda/thread@1:read', 'operation:coda/session@1:post',
    'group:remote-exec/machine@1:exec', 'operation:remote-exec/machine@1:exec', 'control:remote-exec/machine@1:exec',
    'capability:approve-command/approve-command', 'capability:host/run-held',
  ]) assert.notEqual(check({ grants: [grant] }), null, grant);
  assert.match(check({ grants: ['tool:send'] }), /^contributes\.packagedAgents\[0\]\.grants\[0\]/);
});

test('a write stream of a protocol is accepted in a grant: its being dropped or refused is Coda\'s, at expansion and at call', () => {
  assert.equal(check({ grants: ['group:kit/files@1:write-files'] }), null);
  assert.equal(check({ grants: ['operation:kit/files@1:upload'] }), null);
  assert.equal(check({ grants: ['group:kit/files@1:read', 'operation:kit/files@1:upload'] }), null);
});

test('a packaged agent names skills and agents; an unknown key is refused', () => {
  assert.match(check({ skills: ['Bad Name'] }), /^contributes\.packagedAgents\[0\]\.skills/);
  assert.notEqual(check({ agents: [] }), null);
  assert.notEqual(check({ agents: ['Claude'] }), null);
  assert.notEqual(check({ extra: 1 }), null);
});

test('two packaged agents of one plugin are not the same id', () => {
  assert.notEqual(check(undefined, [butler, { ...butler, displayName: '副本' }]), null);
  assert.equal(check(undefined, [butler, { ...butler, id: 'reader' }]), null);
});

test('agents[].packaged is written only as true; any other value is refused, and an agent without it is unchanged', () => {
  for (const value of [false, 1, 'true', null]) {
    const manifest = { name: 'x', contributes: { agents: [{ ...agent, packaged: value }] } };
    assert.match(contributionProblem(SCHEMAS['agents.json'], manifest, 'agents') ?? '', /^contributes\.agents\[0\]\.packaged：/, JSON.stringify(value));
  }
  assert.equal(contributionProblem(SCHEMAS['agents.json'], { contributes: { agents: [{ ...agent, packaged: true }] } }, 'agents'), null);
  assert.equal(manifestProblem({ name: 'x', contributes: { agents: [agent] } }), null);
});

test('ordinary manifests with no packaged keys still pass, and packagedAgents is not a general type of the manifest', () => {
  assert.equal(manifestProblem({ name: 'kit', engines: { coda: 12 }, contributes: { agents: [agent] } }), null);
  assert.equal(manifestProblem({ name: 'kit', contributes: { skills: ['x'] } }), null);
  assert.equal(manifestProblem({ name: 'kit', contributes: { packagedAgents: [butler] } }), null);
});
