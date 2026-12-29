// The checker against manifests of every kind of mistake, one at a time: each is said where it is, in what the schema says
// there; its five keywords, each as it means the same thing wherever it is written; and a schema given to pointProblem.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import { contributionProblem, manifestProblem, pointProblem, SCHEMAS, TYPES, valueProblem } from '../validate.mjs';

// What Coda checks of a manifest: the general keys by the manifest's schema, then each other key whose schema is kept here
// (`composerModes`: composer-modes.json) by that, in the whole manifest, as Coda's registry of contribution points does.
const checked = (manifest, dir) => manifestProblem(manifest, dir) ?? Object.keys(manifest.contributes ?? {})
  .map(key => [key, `${key.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}.json`])
  .filter(([key, file]) => !TYPES.includes(key) && Object.hasOwn(SCHEMAS, file))
  .map(([key, file]) => contributionProblem(SCHEMAS[file], manifest, key, dir)).find(Boolean) ?? null;

const dirs = [];
test('plugin channel requirements are optional, nonempty and name distinct backend channels', () => {
  for (const coda of [undefined, {}, { channels: ['preview'] }, { channels: ['stable'] }, { channels: ['stable', 'preview'] }])
    assert.equal(checked({ name: 'kit', ...(coda === undefined ? {} : { coda }) }), null);
  for (const coda of [null, [], 'preview', { channels: [] }, { channels: 'preview' }, { channels: ['beta'] }, { channels: ['preview', 'preview'] }, { channel: 'preview' }])
    assert.match(checked({ name: 'kit', coda }), /coda/);
});

test('a view may say how it is framed: document or canvas, or nothing to keep the current frame', () => {
  const view = { id: 'desk', title: '桌面', entry: 'desk.html' };
  for (const frame of [undefined, 'document', 'canvas'])
    assert.equal(checked({ contributes: { views: [frame === undefined ? view : { ...view, frame }] } }), null);
  for (const frame of ['page', 'side', 'Document', '', null, true])
    assert.match(checked({ contributes: { views: [{ ...view, frame }] } }), /^contributes\.views\[0\]\.frame：/);
});

test('a view may provide the part types a session accepts, the same words as status.accepts', () => {
  const view = { id: 'say', title: '合成语音', entry: 'say.html' };
  assert.equal(checked({ contributes: { views: [{ ...view, provides: ['audio'] }] } }), null);
  for (const provides of [[], ['audio', 'audio'], ['image'], 'audio', null])
    assert.match(checked({ contributes: { views: [{ ...view, provides }] } }), /^contributes\.views\[0\]\.provides/);
  const schema = file => JSON.parse(readFileSync(new URL(`../schemas/${file}`, import.meta.url), 'utf8'));
  assert.deepEqual(schema('plugin/views.json').items.properties.provides.items.enum,
    Object.keys(schema('protocol/v1/session.json').status.properties.accepts.properties));
});

test('a view may ask for device permissions, for itself: microphone is the only one', () => {
  const view = { id: 'say', title: '语音输入', entry: 'say.html' };
  assert.equal(checked({ contributes: { views: [view] } }), null);
  assert.equal(checked({ contributes: { views: [{ ...view, permissions: ['microphone'] }, { ...view, id: 'desk' }] } }), null);
  for (const permissions of [[], ['microphone', 'microphone'], ['camera'], ['microphone', 'camera'], 'microphone', {}, null])
    assert.match(checked({ contributes: { views: [{ ...view, permissions }] } }),
      /^contributes\.views\[0\]\.permissions/, JSON.stringify(permissions));
});

test('fileActions: actions on files by suffix, each handled by one of the plugin\'s own views, up to 10', () => {
  const view = { id: 'desk', title: '桌面', entry: 'desk.html' };
  const action = { id: 'open-board', view: 'desk', suffixes: ['md', 'board.json'] };
  const actions = fileActions => checked({ contributes: { views: [view], fileActions } });
  const one = fields => actions([{ ...action, ...fields }]);
  const refused = /^contributes\.fileActions/;

  assert.equal(actions([]), null);
  assert.equal(actions([action]), null);
  assert.equal(one({ title: '看板', icon: 'rectangle.3.group', needs: ['path', 'write'] }), null);
  for (const suffixes of [['md'], ['board.json'], ['7z', 'tar.gz', 'a_b-c'], ['a'.repeat(16) + '.' + 'b'.repeat(16)],
    Array.from({ length: 20 }, (_, i) => `s${i}`)])
    assert.equal(one({ suffixes }), null, JSON.stringify(suffixes));
  for (const needs of [['path'], ['write']]) assert.equal(one({ needs }), null, JSON.stringify(needs));
  assert.equal(actions(Array.from({ length: 10 }, (_, i) => ({ ...action, id: `a${i}` }))), null);

  for (const suffix of ['a.b.c', '.md', 'MD', 'board.JSON', 'md.', '', '-md', '_md', 'a b', '*.md', 'a'.repeat(17), 1])
    assert.match(one({ suffixes: [suffix] }), /^contributes\.fileActions\[0\]\.suffixes\[0\]/, JSON.stringify(suffix));
  for (const suffixes of [[], ['md', 'md'], Array.from({ length: 21 }, (_, i) => `s${i}`), 'md'])
    assert.match(one({ suffixes }), /^contributes\.fileActions\[0\]\.suffixes/, JSON.stringify(suffixes));
  for (const needs of [[], ['read'], ['path', 'path'], 'path'])
    assert.match(one({ needs }), /^contributes\.fileActions\[0\]\.needs/, JSON.stringify(needs));
  for (const title of ['', ' ', '两\n行', 'x'.repeat(41), 1])
    assert.match(one({ title }), /^contributes\.fileActions\[0\]\.title/, JSON.stringify(title));
  for (const icon of ['', 'Key.Fill', 'key fill', 1])
    assert.match(one({ icon }), /^contributes\.fileActions\[0\]\.icon/, JSON.stringify(icon));
  assert.match(one({ id: 'Open' }), /^contributes\.fileActions\[0\]\.id/);

  assert.equal(actions([action, action]), 'contributes.fileActions：id 不能重复：open-board');
  assert.match(one({ view: 'other' }), /^contributes\.fileActions\[0\]\.view/);
  assert.match(checked({ contributes: { fileActions: [action] } }), /^contributes\.fileActions\[0\]\.view/);
  for (const key of ['extensions', 'default']) assert.match(one({ [key]: ['md'] }), refused, key);
  for (const key of ['id', 'view', 'suffixes']) {
    const { [key]: _, ...rest } = action;
    assert.match(actions([rest]), refused, key);
  }
  for (const fileActions of [{}, null, ['open-board'], Array.from({ length: 11 }, (_, i) => ({ ...action, id: `a${i}` }))])
    assert.match(actions(fileActions), refused, JSON.stringify(fileActions)?.slice(0, 80));
});

test('fileViewers and directoryViews each accept zero to ten entries', () => {
  // Check each point directly so the limit on views itself cannot mask a missing limit here.
  const views = Array.from({ length: 11 }, (_, i) => ({ id: `v${i}`, in: ['page'] }));
  for (const [key, file, entries] of [
    ['fileViewers', 'file-viewers.json', views.map(({ id }) => ({ view: id, extensions: ['md'] }))],
    ['directoryViews', 'directory-views.json', views.map(({ id }) => id)],
  ]) {
    const check = value => contributionProblem(SCHEMAS[file], { contributes: { views, [key]: value } }, key);
    assert.equal(check([]), null);
    assert.equal(check(entries.slice(0, 10)), null);
    assert.equal(check(entries), `contributes.${key}：${SCHEMAS[file].description}`);
    assert.match(check({}), /须为数组/);
  }
});

test('fileViewers: one entry per declared view, with one to twenty distinct single extensions', () => {
  const view = { id: 'desk', title: '桌面', entry: 'desk.html' };
  const viewer = { view: 'desk', extensions: ['md'] };
  const check = fileViewers => checked({ contributes: { views: [view], fileViewers } });
  const one = extensions => check([{ ...viewer, extensions }]);
  const many = n => Array.from({ length: n }, (_, i) => `x${i}`);
  assert.equal(one(['7z', 'a_b-c', 'a'.repeat(16)]), null);
  assert.equal(one(many(20)), null);
  for (const extension of ['tar.gz', '.md', 'MD', '', '-md', '_md', 'a'.repeat(17), 1])
    assert.match(one([extension]), /^contributes\.fileViewers\[0\]\.extensions\[0\]/, JSON.stringify(extension));
  for (const extensions of [[], ['md', 'md'], many(21), 'md'])
    assert.match(one(extensions), /^contributes\.fileViewers\[0\]\.extensions/, JSON.stringify(extensions));
  assert.equal(check([viewer, { ...viewer, extensions: ['txt'] }]), 'contributes.fileViewers：view 不能重复：desk');
  assert.equal(check([{ ...viewer, view: 'other' }]), 'contributes.fileViewers[0].view：本插件 contributes.views 里声明过的一个视图 ID');
  assert.match(check(['desk']), /^contributes\.fileViewers\[0\] 须为对象/);
  assert.equal(check([{}]), 'contributes.fileViewers[0] 缺 view');
  assert.equal(check([{ view: 'desk' }]), 'contributes.fileViewers[0] 缺 extensions');
  assert.equal(check([{ ...viewer, extra: true }]), 'contributes.fileViewers[0] 里有不认识的键：extra');
});

test('directoryViews: each ID must name a distinct view whose in includes page', () => {
  const view = { id: 'desk', title: '桌面', entry: 'desk.html' };
  const views = [view, { ...view, id: 'side', in: ['side'] }, { ...view, id: 'both', in: ['side', 'page'] }];
  const check = directoryViews => checked({ contributes: { views, directoryViews } });
  assert.equal(check(['both']), null);
  for (const id of ['desk', 'side', 'missing'])
    assert.equal(check(['both', id]), `contributes.directoryViews[1]：${SCHEMAS['directory-views.json'].description}`, id);
  assert.equal(check(['both', 'both']), `contributes.directoryViews：${SCHEMAS['directory-views.json'].description}`);
});

test('settingsFloat: one declared view, which need not have in', () => {
  const view = { id: 'prefs', title: '设置', entry: 'prefs.html' };
  const check = settingsFloat => checked({ contributes: { views: [view], settingsFloat } });
  assert.equal(check({ view: 'prefs' }), null);
  assert.equal(check({ view: 'other' }), 'contributes.settingsFloat.view：本插件 contributes.views 里声明过的一个视图 ID');
  assert.equal(check({}), 'contributes.settingsFloat 缺 view');
  assert.equal(check({ view: 'prefs', extra: true }), 'contributes.settingsFloat 里有不认识的键：extra');
  assert.match(check([{ view: 'prefs' }]), /^contributes\.settingsFloat 须为对象/);
});

test('directoryViews and settingsFloat check ID syntax even when the referenced ID exists', () => {
  for (const id of ['Desk', 'a_b', 'a'.repeat(41), 1]) {
    const contributes = { views: [{ id, in: ['page'] }], directoryViews: [id], settingsFloat: { view: id } };
    assert.match(contributionProblem(SCHEMAS['directory-views.json'], { contributes }, 'directoryViews'), /^contributes\.directoryViews\[0\]/);
    assert.match(contributionProblem(SCHEMAS['settings-float.json'], { contributes }, 'settingsFloat'), /^contributes\.settingsFloat\.view/);
  }
});

test('a command may not take Coda\'s own name `coda`; the old `coda-run`, `coda-event`, `coda-resources` are free', () => {
  const commands = name => ({ contributes: { commands: [{ name, command: 'run.sh' }] } });
  for (const name of ['coda-run', 'coda-event', 'coda-resources', 'coda-x', 'codas'])
    assert.equal(checked(commands(name)), null);
  assert.match(checked(commands('coda')), /^contributes\.commands\[0\]\.name/);
});

test('a model service may speak the OpenAI speech API', () => {
  assert.equal(checked({ contributes: { modelProviders: [{ id: 'p', title: 'P', api: 'openai-speech', url: 'https://p' }] } }), null);
});

test('a model service may speak the Gemini generateContent API; unknown interfaces stay refused', () => {
  const provider = api => ({ contributes: { modelProviders: [{ id: 'p', title: 'P', api, url: 'https://p' }] } });
  assert.equal(checked(provider('gemini-generate')), null);
  assert.match(checked(provider('gemini')), /api/);
  const setting = modelApis => ({ type: 'array', items: { type: 'string', format: 'coda-model-provider', modelApis } });
  for (const modelApis of [['gemini-generate'], ['openai-completions', 'gemini-generate']]) {
    assert.equal(valueProblem('setting.json', setting(modelApis), '设置'), null);
    assert.equal(checked({ contributes: { configuration: { properties: { 'kit.model': setting(modelApis) } } } }), null);
  }
  assert.equal(typeof valueProblem('setting.json', setting(['gemini']), '设置'), 'string');
});

after(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }); });
// A plugin's directory holding `files`.
function directory(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'coda-protocol-'));
  dirs.push(dir);
  for (const [name, content] of Object.entries(files)) { mkdirSync(join(dir, name, '..'), { recursive: true }); writeFileSync(join(dir, name), content); }
  return dir;
}
const settings = { properties: { 'kit.size': { type: 'string' }, 'kit.count': { type: 'integer', default: 1 }, 'kit.key': { type: 'string', writeOnly: true } } };

test('an agent no longer declares a lifecycle', () => {
  const agent = { id: 'a', displayName: 'A', icon: { light: 'icon.pdf' }, command: 'run' };
  assert.equal(checked({ contributes: { agents: [agent] } }), null);
  for (const lifecycle of ['managed', 'external'])
    assert.equal(checked({ contributes: { agents: [{ ...agent, lifecycle }] } }), 'contributes.agents[0] 里有不认识的键：lifecycle');
});

test('an agent\'s modes say a mode ID or null for manual, auto and full, a list for safe, and the default tier', () => {
  const agent = { id: 'a', displayName: 'A', icon: { light: 'icon.pdf' }, command: 'run' };
  const of = modes => checked({ contributes: { agents: [{ ...agent, modes }] } });
  for (const modes of [{}, { title: '模式', unset: '默认', note: 'n' }, { manual: 'default', auto: 'acceptEdits', full: 'bypass' },
    { manual: null, auto: null, full: null }, { manual: 'm', auto: null, full: 'f', safe: ['plan', 'ask', 'dontAsk'] }, { safe: [] }])
    assert.equal(of(modes), null, JSON.stringify(modes));
  for (const value of ['safe', 'manual', 'auto', 'full', null]) assert.equal(of({ default: value }), null, String(value));
  for (const value of ['read-only', '', 'Auto', 1, false, [], {}]) assert.match(of({ default: value }), /^contributes\.agents\[0\]\.modes\.default/, JSON.stringify(value));
  for (const tier of ['manual', 'auto', 'full'])
    for (const value of ['', ' ', 1, false, [], {}, 'x'.repeat(201), 'a\nb']) assert.match(of({ [tier]: value }), new RegExp(`^contributes\\.agents\\[0\\]\\.modes\\.${tier}`), `${tier} ${JSON.stringify(value)}`);
  for (const safe of ['plan', {}, [1], [''], ['plan', 'plan'], [null]]) assert.match(of({ safe }), /^contributes\.agents\[0\]\.modes\.safe/, JSON.stringify(safe));
  assert.match(of({ extra: 'x' }), /里有不认识的键：extra/);
});

test('an agent puts a mode ID in one tier only', () => {
  const agent = { id: 'a', displayName: 'A', icon: { light: 'icon.pdf' }, command: 'run' };
  const of = (modes, rest = {}) => checked({ ...rest, contributes: { agents: [{ ...agent, modes }] } });
  for (const [modes, said] of [[{ manual: 'm', auto: 'm' }, 'manual 和 auto'], [{ auto: 'x', full: 'x', safe: [] }, 'auto 和 full'], [{ manual: 'x', full: 'x' }, 'manual 和 full'],
    [{ auto: 'plan', safe: ['ask', 'plan'] }, 'auto 和 safe'], [{ manual: 'plan', safe: ['plan'] }, 'manual 和 safe'], [{ full: 'plan', safe: ['plan'] }, 'full 和 safe']])
    assert.match(of(modes), new RegExp(`^contributes\\.agents\\[0\\]\\.modes：模式 ID「\\w+」不能同时放在 ${said}`), JSON.stringify(modes));
  assert.match(of({ safe: ['plan', 'plan'] }), /modes\.safe/);
  // null leaves no ID to clash: all three may be null, and a tier left out of the list is no clash either.
  for (const modes of [{ manual: null, auto: null, full: null }, { manual: 'a', auto: 'b', full: 'c', safe: ['d'] }]) assert.equal(of(modes), null);
  // The same holds for every agent of the list once the manifest is of Level 21, or writes a newer key.
  const second = { ...agent, id: 'b', modes: { auto: 'x', full: 'x', safe: [] } };
  assert.match(checked({ engines: { coda: 20 }, contributes: { agents: [agent, second] } }), /^contributes\.agents\[1\]\.modes：/);
  for (const modes of [{ auto: 'x', full: 'x', manual: 'y' }, { auto: 'x', full: 'x', safe: [] }, { auto: 'x', full: 'x', default: 'auto' },
    { auto: 'x', full: 'x', manual: null }, { auto: 'x', full: 'x', safe: ['x'] }, { auto: 'x', full: null, manual: 'x' }])
    assert.match(of(modes, { engines: { coda: 20 } }), /^contributes\.agents\[0\]\.modes：/, JSON.stringify(modes));
  // An older manifest using none of the newer keys keeps its auto and full sharing one ID.
  for (const coda of [undefined, 1, 20]) assert.equal(checked({ ...(coda === undefined ? {} : { engines: { coda } }), contributes: { agents: [{ ...agent, modes: { auto: 'shared', full: 'shared' } }] } }), null, String(coda));
});

test('from API Level 21 an agent writes modes with manual, auto and full, each an ID or null', () => {
  const agent = { id: 'a', displayName: 'A', icon: { light: 'icon.pdf' }, command: 'run' };
  const full = { manual: 'default', auto: 'acceptEdits', full: 'bypass' };
  const of = (agents, coda) => checked({ ...(coda === undefined ? {} : { engines: { coda } }), contributes: { agents } });
  for (const coda of [21, 22, 100]) {
    assert.equal(of([{ ...agent, modes: full }], coda), null);
    assert.equal(of([{ ...agent, modes: { manual: null, auto: null, full: null } }], coda), null);
    assert.equal(of([{ ...agent, modes: { ...full, safe: ['plan'], default: 'safe', title: '模式' } }], coda), null);
    assert.equal(of([], coda), null);
    assert.match(of([agent], coda), /^contributes\.agents\[0\] 缺 modes：/);
    assert.match(of([{ ...agent, modes: {} }], coda), /^contributes\.agents\[0\]\.modes 缺 manual：/);
    for (const tier of Object.keys(full)) {
      const { [tier]: left, ...rest } = full;
      assert.match(of([{ ...agent, modes: rest }], coda), new RegExp(`^contributes\\.agents\\[0\\]\\.modes 缺 ${tier}：`));
    }
    // One agent short of the three keys is enough, wherever it stands in the list.
    assert.match(of([{ ...agent, modes: full }, { ...agent, id: 'b' }], coda), /^contributes\.agents\[1\] 缺 modes：/);
  }
  // Older manifests, and those saying nothing of their level, keep being right without them.
  for (const coda of [undefined, 1, 20]) for (const modes of [undefined, {}, { title: '模式' }, { auto: 'a' }, { manual: null }])
    assert.equal(of([modes === undefined ? agent : { ...agent, modes }], coda), null, `${coda} ${JSON.stringify(modes)}`);
});

test('contributionProblem keeps to the schema it is given: only the built-in agents schema gets the agents rules, and no other schema throws', () => {
  assert.equal(contributionProblem({ type: 'object' }, { engines: { coda: 21 }, contributes: { agents: {} } }, 'agents'), null);
  assert.match(contributionProblem({ type: 'array' }, { contributes: { agents: {} } }, 'agents'), /^contributes\.agents 须为数组/);
  assert.equal(contributionProblem({ type: 'array' }, { engines: { coda: 21 }, contributes: { agents: [{}] } }, 'agents'), null);
});

test('the built-in agents schema is known by its $id as by identity, and applies to the agents key only', () => {
  const agent = { id: 'a', displayName: 'A', icon: { light: 'icon.pdf' }, command: 'run' };
  const reread = JSON.parse(readFileSync(new URL('../schemas/plugin/agents.json', import.meta.url), 'utf8'));
  assert.notEqual(reread, SCHEMAS['agents.json']);
  const manifest = { engines: { coda: 21 }, contributes: { agents: [agent] } };
  assert.match(contributionProblem(reread, manifest, 'agents'), /^contributes\.agents\[0\] 缺 modes：/);
  assert.match(contributionProblem(structuredClone(SCHEMAS['agents.json']), { contributes: { agents: [{ ...agent, modes: { manual: 'x', auto: 'x' } }] } }, 'agents'), /modes：模式 ID「x」/);
  // The same schema for another key reads nothing of `contributes.agents`.
  assert.equal(contributionProblem(SCHEMAS['agents.json'], { engines: { coda: 21 }, contributes: { other: [agent] } }, 'other'), null);
  assert.equal(contributionProblem(SCHEMAS['agents.json'], { contributes: { other: [agent] } }, 'other'), null);
});

test('endpoints is no type of Coda\'s any more: no schema checks it', () => {
  assert.equal(Object.hasOwn(SCHEMAS, 'endpoints.json'), false);
  assert.equal(checked({ contributes: { endpoints: [{ id: 'check', command: 'run' }] } }), null);
  assert.equal(checked({ contributes: { endpoints: 1 } }), null);
});

test('records: one { kind, command, every? } per kind, at most 20; the command is a file of the plugin, every an ISO 8601 duration', () => {
  const dir = directory({ 'bin/a.sh': '#!/bin/sh\n', 'bin/b.sh': '#!/bin/sh\n', 'bin/sub/x': '' });
  const check = records => checked({ contributes: { records } }, dir);
  const one = { kind: 'my-plugin/account@1', command: 'bin/a.sh' };
  assert.equal(check([]), null);
  assert.equal(check([one]), null);
  for (const every of ['PT1M', 'PT5M', 'PT90S', 'PT30S', 'PT1H30M', 'PT0.5S', 'P1D', 'P1W', 'P1W1D', 'P1DT12H', 'P1W2DT3H4M5.5S'])
    assert.equal(check([{ ...one, every }]), null, every);
  assert.equal(check([one, { kind: 'my-plugin/owner@1', command: 'bin/b.sh', every: 'PT1M' }, { kind: 'coda/card@1', command: 'bin/a.sh' }]), null);
  assert.equal(check(Array.from({ length: 20 }, (_, i) => ({ kind: `my-plugin/t${i}@1`, command: 'bin/a.sh' }))), null);
  assert.match(check(Array.from({ length: 21 }, (_, i) => ({ kind: `my-plugin/t${i}@1`, command: 'bin/a.sh' }))), /records/);
  for (const bad of [
    {}, { kind: one.kind }, { command: one.command }, { ...one, extra: 1 }, { ...one, kind: 'My/account@1' }, { ...one, kind: 'my-plugin/account' },
    { ...one, kind: 1 }, { ...one, command: 1 }, { ...one, command: '' }, { ...one, command: '../a.sh' }, { ...one, command: '/bin/a.sh' },
    { ...one, command: 'bin/none.sh' }, { ...one, command: 'bin/sub' },
    ...['', 'PT1.5H', 'P1Y', 'P1M', 'P1Y2M', '5M', 'P', 'PT', 'PT5', 'P1H', 'PT1D', '1M', 'pt5m', 'PT-5M', 'PT5M ', 5, null, true].map(every => ({ ...one, every })),
  ]) assert.match(check([bad]), /records\[0\]/, JSON.stringify(bad));
  for (const bad of [1, true, null, 'my-plugin/account@1']) assert.match(check([bad]), /records\[0\]/, JSON.stringify(bad));
  assert.equal(check([one, { ...one, command: 'bin/b.sh' }]), 'contributes.records：kind 不能重复：my-plugin/account@1');
  for (const bad of [{}, 'x', 1, null]) assert.match(check(bad), /records/, JSON.stringify(bad));
});

test('extensionPoints, extensions and self are no types of Coda\'s any more: no schema checks them, they pass as any key of none', () => {
  for (const file of ['extension-points.json', 'extensions.json', 'self.json']) assert.equal(Object.hasOwn(SCHEMAS, file), false, file);
  for (const key of ['extensionPoints', 'extensions', 'self']) {
    assert.equal(TYPES.includes(key), false, key);
    for (const value of [{ x: { command: 'x' } }, { operation: 'bin/q.sh' }, [], 1, null]) assert.equal(checked({ contributes: { [key]: value } }), null, key);
  }
});

test('executors is no type of Coda\'s: no schema checks it', () => {
  assert.equal(Object.hasOwn(SCHEMAS, 'executors.json'), false);
  assert.equal(checked({ contributes: { executors: [{ id: 'x' }] } }), null);
});

test('the manifest\'s schema names only the general types; those of Coda\'s points are kept beside them, by file', () => {
  assert.deepEqual(TYPES, ['configuration', 'services', 'setup', 'environment', 'path', 'views', 'fileActions',
    'protocols', 'protocolImplementations', 'optionalProtocolImplementations', 'reservedAccordKinds', 'records']);
  for (const type of TYPES) assert.ok(SCHEMAS['plugin.json'].properties.contributes.properties[type].$ref.endsWith('.json'), type);
  assert.deepEqual(Object.keys(SCHEMAS).filter(file => !TYPES.some(type => SCHEMAS['plugin.json'].properties.contributes.properties[type].$ref === file)).sort(),
    ['agents.json', 'capabilities.json', 'commands.json', 'common.json', 'composer-modes.json', 'directory-views.json', 'file-viewers.json',
      'friend-streams.json', 'friend-tunnels.json', 'git-credentials.json', 'instructions.json', 'mcp-servers.json', 'model-providers.json', 'packaged-agents.json',
      'plugin.json', 'repositories.json', 'setting.json', 'settings-float.json', 'skills.json']);
  assert.equal(manifestProblem({ contributes: { fileViewers: {}, directoryViews: {}, settingsFloat: [] } }), null);
  for (const [file, schema] of Object.entries(SCHEMAS)) assert.equal(schema.$id, `https://coda.pub/schemas/plugin/v2/${file}`);
});

test('a key of no general type passes the manifest\'s schema, whatever its shape; its own schema checks it in the whole manifest', () => {
  const agent = { id: 'a', displayName: 'A', icon: { light: 'icon.pdf' }, command: 'run' };
  for (const agents of [[agent], {}, [{ ...agent, displayName: 1 }]]) assert.equal(manifestProblem({ name: 'kit', contributes: { agents } }), null);
  assert.match(manifestProblem({ contributes: { 'my-agents': [] } }), /^contributes「my-agents」：/);
  const manifest = { name: 'kit', contributes: { agents: [agent] } };
  assert.equal(contributionProblem(SCHEMAS['agents.json'], manifest, 'agents'), null);
  assert.match(contributionProblem(SCHEMAS['agents.json'], { contributes: { agents: {} } }, 'agents'), /^contributes\.agents 须为数组/);
  const dir = directory({ 'icon.svg': '<svg/>' });
  assert.match(contributionProblem(SCHEMAS['agents.json'], manifest, 'agents', dir), /^contributes\.agents\[0\]\.icon\.light：插件目录里没有 icon\.pdf/);
  // A pointer from the manifest's root finds the plugin's settings, as it does not in the value alone.
  const providers = { contributes: { configuration: settings, modelProviders: [{ id: 'p', title: 'P', api: 'openai-completions', url: 'https://p', key: '${config:kit.key}' }] } };
  assert.equal(contributionProblem(SCHEMAS['model-providers.json'], providers, 'modelProviders'), null);
  assert.match(pointProblem(SCHEMAS['model-providers.json'], providers.contributes.modelProviders, 'contributes.modelProviders'), /key/);
});

test('modelProviders: scope is space (by default) or local; url is required unless it is local', () => {
  const check = provider => contributionProblem(SCHEMAS['model-providers.json'], { contributes: { configuration: settings, modelProviders: [{ id: 'p', title: 'P', api: 'openai-completions', ...provider }] } }, 'modelProviders');
  assert.equal(check({ url: 'https://p' }), null, 'no scope, as before');
  assert.match(check({}), /^contributes\.modelProviders\[0\] 缺 url：/);
  assert.equal(check({ scope: 'space', url: 'https://p' }), null);
  assert.match(check({ scope: 'space' }), /^contributes\.modelProviders\[0\] 缺 url：/);
  assert.equal(check({ scope: 'local' }), null, 'bound at run time by registerLocal');
  assert.equal(check({ scope: 'local', url: 'http://127.0.0.1:8080' }), null);
  assert.equal(check({ scope: 'local', url: 'https://p', key: '${config:kit.key}' }), null, 'key is not forbidden by scope');
  for (const scope of ['remote', 'Local', '', null, 1, true, ['local']]) assert.match(check({ scope, url: 'https://p' }), /^contributes\.modelProviders\[0\]\.scope：/, JSON.stringify(scope));
  assert.match(check({ scope: 'local', extra: 1 }), /不认识的键：extra/);
  assert.deepEqual(SCHEMAS['model-providers.json'].items.properties.scope.enum, ['space', 'local']);
  assert.deepEqual(SCHEMAS['model-providers.json'].items.required, ['id', 'title', 'api'], 'url is no longer required outright');
});

test('modelProviders: ownerOnly is a boolean (false by default) and true only with scope local', () => {
  const check = provider => contributionProblem(SCHEMAS['model-providers.json'], { contributes: { configuration: settings, modelProviders: [{ id: 'p', title: 'P', api: 'anthropic-messages', ...provider }] } }, 'modelProviders');
  assert.equal(check({ ownerOnly: true, scope: 'local' }), null);
  assert.equal(check({ ownerOnly: true, scope: 'local', url: 'http://127.0.0.1:8080' }), null);
  assert.match(check({ ownerOnly: true }), /^contributes\.modelProviders\[0\] 缺 scope：ownerOnly 为 true 时须写明 scope: local$/);
  assert.match(check({ ownerOnly: true, url: 'https://p' }), /^contributes\.modelProviders\[0\] 缺 scope：/, 'scope omitted is space');
  assert.match(check({ ownerOnly: true, scope: 'space', url: 'https://p' }), /^contributes\.modelProviders\[0\]\.scope：ownerOnly 为 true 时须写明 scope: local$/);
  for (const ownerOnly of ['true', 1, 0, null, {}, [true]])
    assert.match(check({ ownerOnly, scope: 'local' }), /^contributes\.modelProviders\[0\]\.ownerOnly 须为开或关：/, JSON.stringify(ownerOnly));
  assert.equal(check({ ownerOnly: false, url: 'https://p' }), null, 'false asks nothing of scope');
  assert.equal(check({ ownerOnly: false, scope: 'space', url: 'https://p' }), null);
  assert.equal(check({ ownerOnly: false, scope: 'local' }), null);
  assert.equal(check({ url: 'https://p' }), null, 'no ownerOnly, as before');
});

test('contributes.groups is no longer Coda\'s: it is a key of no type, whatever its shape, and passes as any other', () => {
  for (const groups of [[{ name: 'host', capacity: 'host.capacity' }], {}, 'host'])
    assert.equal(checked({ name: 'kit', contributes: { configuration: settings, groups } }), null);
  assert.equal(Object.hasOwn(SCHEMAS, 'groups.json'), false);
});

test('contributes.events is no longer Coda\'s: it is a key of no type, whatever its shape, and passes as any other', () => {
  for (const events of [[{ name: 'pull_request.closed', starts: false, ends: true }], {}, 'host', [{ name: 'Workflow.x' }]])
    assert.equal(checked({ name: 'kit', contributes: { configuration: settings, events } }), null);
  assert.equal(Object.hasOwn(SCHEMAS, 'events.json'), false);
});

test('a manifest of the types it names is right; one key of no type, or of none Coda reads, is said where it is', () => {
  assert.equal(checked({ name: 'kit', contributes: { configuration: settings, instructions: '先读 README。', panels: [{ anything: 1 }] } }), null);
  assert.equal(checked({ name: 'kit', contributes: { 'my-panels': [] } }), 'contributes「my-panels」：contributes 的键：字母和数字，以小写字母开头');
  assert.equal(checked({ contributes: { composerModes: [{ id: 'go', title: '走', icon: 'bolt', colour: 'red' }] } }), 'contributes.composerModes[0] 里有不认识的键：colour');
  assert.equal(checked({ contributes: { composerModes: [{ id: 'go', icon: 'bolt' }] } }), 'contributes.composerModes[0] 缺 title');
  assert.match(checked({ contributes: { agents: {} } }), /^contributes\.agents 须为数组/);
  // A branch says what it is about when the value failing in it says nothing itself.
  assert.equal(checked({ contributes: { configuration: { properties: { 'kit.token': { type: 'integer', writeOnly: true } } } } }),
    'contributes.configuration.properties「kit.token」.type：密文设置（writeOnly）只能是没有 format、enum 与默认值的文本');
  assert.equal(checked({ contributes: { composerModes: [{ id: 'go', title: '走', icon: 'bolt', agent: 'own', in: ['new'] }] } }),
    'contributes.composerModes[0] 里有不认识的键：agent');
});

test('composer modes accept optional once and reject the removed agent field', () => {
  const mode = { id: 'go', title: '走', icon: 'bolt', hint: '提示', placeholder: '输入', sendLabel: '发送', in: ['session', 'new'] };
  const check = extra => checked({ contributes: { composerModes: [{ ...mode, ...extra }] } });
  for (const extra of [{}, { once: true }, { once: false }, { trigger: '!', once: true }])
    assert.equal(check(extra), null);
  for (const once of ['true', 1, null, [], {}]) assert.match(check({ once }), /once/);
  for (const agent of ['session', 'own', 'off']) assert.match(check({ agent }), /不认识的键：agent/);
  assert.match(check({ trigger: '!', parameters: { type: 'object', properties: { text: { type: 'string' } } } }), /trigger.*没有参数/);
  assert.match(check({ trigger: 'word' }), /trigger/);
  for (const location of [[], ['new', 'new'], ['other']]) assert.match(check({ in: location }), /in/);
});

test('presets only extend composer parameters containing object rows', () => {
  const rows = { type: 'array', items: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } };
  const presets = { from: 'composer.templates', by: 'template' };
  const check = (parameter, valid) => {
    const parameters = { type: 'object', properties: { subagents: parameter }, required: ['subagents'] };
    const manifest = { contributes: { composerModes: [{ id: 'ultra', title: 'Ultra', icon: 'bolt', parameters }] } };
    const original = structuredClone(manifest);
    const results = [checked(manifest), valueProblem('composer-modes.json#/$defs/parameters', parameters, '参数')];
    for (const result of results) {
      if (valid) assert.equal(result, null, JSON.stringify(parameter));
      else assert.equal(typeof result, 'string', JSON.stringify(parameter));
    }
    assert.deepEqual(manifest, original);
  };
  for (const parameter of [rows, { ...rows, presets }, { ...rows, presets: { from: '', by: '' } }]) check(parameter, true);
  for (const invalid of [null, true, [], 'table', {}, { from: 'table' }, { by: 'group' },
    { from: 1, by: 'group' }, { from: 'table', by: false }, { ...presets, extra: 'no' }])
    check({ ...rows, presets: invalid }, false);
  const otherTypes = [
    ...['string', 'number', 'integer', 'boolean'].map(type => ({ type })),
    { type: 'object', format: 'coda-agent' },
    { type: 'object', additionalProperties: { type: 'string' } },
    { type: 'array', items: { anyOf: [{ const: 'quick' }] } },
    { type: 'array', items: { type: 'string', format: 'coda-model-provider' } },
  ];
  for (const parameter of otherTypes) {
    check(parameter, true);
    check({ ...parameter, presets }, false);
  }
  for (const parameter of [
    { presets }, { type: 'array', presets },
    ...[null, true, {}, { properties: rows.items.properties }, { type: 'string' }, { type: 'object' }]
      .map(items => ({ type: 'array', items, presets })),
    { ...rows, presets, extra: 'no' }, { ...rows, presets, uniqueItems: true },
    { ...rows, presets, items: { ...rows.items, required: ['missing'] } },
    { ...rows, presets, items: { ...rows.items, properties: { key: { type: 'string', writeOnly: true } } } },
    { ...rows, items: { ...rows.items, presets } },
    { type: 'string', writeOnly: true },
    { type: 'object', additionalProperties: { type: 'object', properties: { key: { type: 'string', writeOnly: true } } } },
  ]) check(parameter, false);
  assert.equal(checked({ contributes: { configuration: { properties: { 'kit.rows': rows } } } }), null);
  assert.match(checked({ contributes: { configuration: { properties: { 'kit.rows': { ...rows, presets } } } } }), /presets/);
  assert.match(valueProblem('setting.json', { ...rows, presets }, '设置'), /presets/);
});

test('coda-record: a record of the space, by the protocols it may be of', () => {
  const record = { type: 'string', format: 'coda-record', recordKinds: ['feishu/account@1'] };
  const check = (setting, valid) => {
    const manifest = { contributes: { configuration: { properties: { 'kit.record': setting } } } };
    const results = [checked(manifest), valueProblem('setting.json', setting, '设置')];
    for (const result of results) {
      if (valid) assert.equal(result, null, JSON.stringify(setting));
      else assert.equal(typeof result, 'string', JSON.stringify(setting));
    }
  };
  const column = { type: 'object', properties: { account: record }, required: ['account'] };
  for (const setting of [
    record,
    { ...record, recordKinds: ['feishu/account@1', 'github/account@2'] },
    { ...record, default: '' },
    { type: 'array', items: record },
    { type: 'array', uniqueItems: true, items: record },
    { type: 'object', additionalProperties: record },
    { type: 'object', additionalProperties: column },
    { type: 'array', items: column },
    { type: 'array', items: { type: 'object', properties: { account: record } } },
  ]) check(setting, true);
  const many = Array.from({ length: 20 }, (_, i) => `kit/kind-${i}@1`);
  check({ ...record, recordKinds: many }, true);
  const { recordKinds, ...bare } = record;
  const kinds = value => ({ ...record, recordKinds: value });
  for (const setting of [
    bare,
    kinds([]), kinds(['feishu/account@1', 'feishu/account@1']), kinds([...many, 'kit/more@1']),
    kinds(['feishu/account']), kinds(['Feishu/account@1']), kinds(['feishu/Account@1']), kinds(['feishu/account@0']), kinds([1]),
    kinds('feishu/account@1'), kinds(null),
    { ...record, type: 'array' }, { ...record, type: 'object' }, { ...record, type: 'integer' },
    { ...record, enum: ['feishu/account@1'] },
    { ...record, writeOnly: true },
    { type: 'string', recordKinds: ['feishu/account@1'] },
    { type: 'string', format: 'coda-model-provider', recordKinds: ['feishu/account@1'] },
    { type: 'string', format: 'duration', recordKinds: ['feishu/account@1'] },
    { type: 'string', writeOnly: true, recordKinds: ['feishu/account@1'] },
    { type: 'array', recordKinds: ['feishu/account@1'], items: record },
    { type: 'array', format: 'coda-record', recordKinds: ['feishu/account@1'], items: record },
    { type: 'array', items: bare },
    { type: 'array', items: kinds([]) },
    { type: 'array', items: { ...record, extra: true } },
    { type: 'array', items: { ...record, enum: ['feishu/account@1'] } },
    { type: 'array', items: { ...record, type: 'integer' } },
    { type: 'array', items: { format: 'coda-record', recordKinds: record.recordKinds } },
    { type: 'array', items: { ...record, writeOnly: true } },
    { type: 'array', uniqueItems: false, items: record },
    { type: 'array', minimum: 1, items: record },
    { type: 'object', additionalProperties: bare },
    { type: 'object', additionalProperties: { ...record, enum: ['feishu/account@1'] } },
    { type: 'object', additionalProperties: { type: 'object', properties: { account: bare } } },
    { type: 'object', additionalProperties: { type: 'object', properties: { account: { ...record, writeOnly: true } } } },
    { type: 'object', additionalProperties: { type: 'object', properties: { account: { ...record, type: 'object' } } } },
    { type: 'array', items: { type: 'object', properties: { account: bare } } },
    { type: 'array', items: { type: 'object', properties: { account: { type: 'string', recordKinds: ['feishu/account@1'] } } } },
  ]) check(setting, false);
});

test('x-unique-by: a property of an array\'s objects, or a part of its texts, once', () => {
  const mode = { id: 'go', title: '走', icon: 'bolt' };
  assert.equal(checked({ contributes: { composerModes: [mode, mode] } }), 'contributes.composerModes：id 不能重复：go');
  assert.equal(checked({ contributes: { composerModes: [{ ...mode, trigger: '!' }, { ...mode, id: 'run', trigger: '!' }] } }), 'contributes.composerModes：trigger 不能重复：!');
  const dir = directory({ 'a/review/SKILL.md': '', 'b/review/SKILL.md': '' });
  assert.equal(checked({ contributes: { skills: ['a/review', 'b/review/'] } }, dir), 'contributes.skills：不能重复：review');
  assert.equal(checked({ contributes: { skills: ['a/review'] } }, dir), null);
});

test('x-max-contains: at most so many of an object\'s values are such', () => {
  const url = { type: 'string', format: 'coda-model-url' };
  assert.equal(checked({ contributes: { configuration: { properties: { 'kit.url': url } } } }), null);
  assert.match(checked({ contributes: { configuration: { properties: { 'kit.url': url, 'kit.other': url } } } }), /至多一个模型地址/);
});

test('x-ref: a name of something elsewhere in the manifest, of the kind asked, by where it is from the root or from the value', () => {
  // Relative: a row's required columns are its own.
  const row = required => ({ contributes: { configuration: { properties: { 'kit.rows': { type: 'object', additionalProperties: { type: 'object', properties: { url: { type: 'string' } }, required } } } } } });
  assert.equal(checked(row(['url'])), null);
  assert.match(checked(row(['key'])), /required\[0\]：required 是本行的列名，不重复$/);
  // A part of the text: a model service's key is one of its secrets.
  const provider = key => ({ contributes: { configuration: settings, modelProviders: [{ id: 'p', title: 'P', api: 'openai-completions', url: 'https://p', key }] } });
  assert.equal(checked(provider('${config:kit.key}')), null);
  assert.match(checked(provider('${config:kit.size}')), /^contributes\.modelProviders\[0\]\.key：/);
});

test('x-placeholders: what a text may name, its own settings among them as asked', () => {
  const env = value => ({ contributes: { configuration: settings, environment: { KIT: value } } });
  for (const value of ['${config:kit.size}', '${CODA_PLUGIN_PATH}/bin', 'plain $HOME']) assert.equal(checked(env(value)), null, value);
  for (const value of ['${config:kit.key}', '${config:kit.none}', '${HOME}']) assert.match(checked(env(value)), /^contributes\.environment\.KIT：/, value);
});

test('a plugin\'s icon is PDFs of its directory, as an agent\'s, or a symbol on a system colour; none keeps the default', () => {
  const dir = directory({ 'icon.pdf': '%PDF-1.4\n', 'dark.pdf': '%PDF-1.4\n', 'icon.svg': '<svg/>' });
  for (const icon of [undefined, { light: 'icon.pdf' }, { light: 'icon.pdf', dark: 'dark.pdf', template: true }, { symbol: 'key.fill', color: 'yellow' }, { symbol: 'gauge', color: 'indigo' }])
    assert.equal(checked(icon === undefined ? { description: '一句话' } : { icon }, dir), null, JSON.stringify(icon));
  assert.match(checked({ icon: { light: 'icon.svg' } }, dir), /^icon\.light：icon\.svg 不是 PDF/);
  assert.match(checked({ icon: { light: 'gone.pdf' } }, dir), /^icon\.light：插件目录里没有 gone\.pdf/);
  assert.equal(checked({ icon: { symbol: 'key.fill' } }, dir), 'icon 缺 color');
  assert.match(checked({ icon: { symbol: 'key.fill', color: 'magenta' } }, dir), /^icon\.color：底色/);
  for (const symbol of ['Key.Fill', 'key..fill', 'key fill', '', '.key'])
    assert.match(checked({ icon: { symbol, color: 'blue' } }, dir), /^icon\.symbol：SF Symbols/, symbol);
  assert.equal(checked({ icon: { symbol: 'key.fill', color: 'blue', light: 'icon.pdf' } }, dir), 'icon 里有不认识的键：light');
  assert.equal(checked({ icon: { dark: 'dark.pdf' } }, dir), 'icon 缺 light');
  assert.match(checked({ icon: 'icon.pdf' }, dir), /^icon 须为对象/);
  assert.match(checked({ description: ['长'] }), /^description 须为/);
});

test('x-file: a file or a directory of the plugin\'s, never leaving it, of its kind, with what it holds; or none there', () => {
  const dir = directory({ 'main.mjs': '', 'icon.pdf': '%PDF-1.4\n', 'icon.svg': '<svg/>', 'big.pdf': `%PDF-1.4\n${'x'.repeat(33 * 1024)}`,
    '.coda/capabilities/check.bpmn': '', '.coda/workflows/check.bpmn': '', '.coda/capabilities/lint.bpmn': '', 'skills/empty/.keep': '' });
  assert.equal(checked({ main: 'main.mjs', contributes: {} }, dir), null);
  assert.match(checked({ main: 'gone.mjs', contributes: {} }, dir), /^main：插件目录里没有 gone\.mjs/);
  assert.match(checked({ main: '../main.mjs', contributes: {} }, dir), /^main：\.\.\/main\.mjs 须为不离开插件目录的相对路径/);
  const agent = light => ({ contributes: { agents: [{ id: 'a', displayName: 'A', icon: { light }, command: 'x' }] } });
  assert.equal(checked(agent('icon.pdf'), dir), null);
  assert.match(checked(agent('icon.svg'), dir), /icon\.light：icon\.svg 不是 PDF/);
  assert.match(checked(agent('big.pdf'), dir), /icon\.light：big\.pdf 超过 32 KiB/);
  assert.match(checked({ contributes: { skills: ['skills/empty'] } }, dir), /skills\/empty 里没有 SKILL\.md/);
  assert.equal(checked({ contributes: { capabilities: ['lint'] } }, dir), null);
  assert.match(checked({ contributes: { capabilities: ['check'] } }, dir), /插件目录里已有 \.coda\/workflows\/check\.bpmn/);
  // Without a directory, what is in it is not asked.
  assert.equal(checked({ main: 'gone.mjs', contributes: {} }), null);
});

test('a part of a type, as a plugin gives it while it runs, is checked against the same schema', () => {
  const parameters = { type: 'object', properties: { template: { type: 'string', enum: ['quick', 'deep'] } } };
  assert.equal(valueProblem('composer-modes.json#/$defs/parameters', parameters, '插件给出的参数'), null);
  assert.equal(valueProblem('composer-modes.json#/$defs/parameters', { ...parameters, required: ['gone'] }, '插件给出的参数'),
    '插件给出的参数.required[0]：required 是本模式的参数名，不重复');
  assert.throws(() => valueProblem('nothing.json', {}, 'x'), /没有这个 schema/);
});

test('a server for Agents of another kind than one they start is told what a server is', () => {
  assert.equal(checked({ contributes: { mcpServers: { docs: { type: 'http', url: 'https://docs.example' } } } }),
    'contributes.mcpServers.docs 缺 command：一个服务器：由 Agent 在本机启动、经标准输入输出说话的程序（stdio），写 command 与 args；远程的（http、sse）现在不支持');
});

test('a schema given to pointProblem compiles beside these; what is written for it is of it', () => {
  const panels = { description: '面板的数组', type: 'array', 'x-unique-by': ['id'],
    items: { type: 'object', properties: { id: { $ref: 'common.json#/$defs/name' }, title: { $ref: 'common.json#/$defs/line40' } }, required: ['id', 'title'], additionalProperties: false } };
  const dir = directory({ 'panels.json': JSON.stringify(panels) });
  assert.equal(pointProblem(true, [{ any: 1 }], 'contributes.panels'), null);
  assert.equal(pointProblem(false, [], 'contributes.panels'), 'contributes.panels：boolean schema is false');

  assert.equal(pointProblem(panels, [{ id: 'quota', title: '额度' }], 'contributes.panels'), null);
  assert.equal(pointProblem(panels, {}, 'contributes.panels'), 'contributes.panels 须为数组：面板的数组');
  assert.equal(pointProblem(panels, [{ id: 'quota' }], 'contributes.panels'), 'contributes.panels[0] 缺 title');
  assert.equal(pointProblem(panels, [{ id: 'quota', title: ' ' }], 'contributes.panels'), 'contributes.panels[0].title：不超过 40 字的一行');
  assert.equal(pointProblem(panels, [{ id: 'quota', title: '额度' }, { id: 'quota', title: '又一个' }], 'contributes.panels'), 'contributes.panels：id 不能重复：quota');
  // The ID it gives itself is not where it is kept: one naming a schema of these takes nothing of it.
  assert.equal(pointProblem({ ...panels, $id: 'https://coda.pub/schemas/plugin/v2/common.json' }, [{ id: 'quota', title: '额度' }], 'contributes.panels'), null);
  assert.equal(valueProblem('common.json#/$defs/id', 'kit', 'x'), null);
  // The files a value names are the writing plugin's, also where a keyword's own schema names them.
  const own = { type: 'string', 'x-file': { type: 'file' } };
  assert.equal(pointProblem(own, 'panels.json', 'contributes.icon', dir), null);
  assert.equal(pointProblem(own, 'gone.json', 'contributes.icon', dir), 'contributes.icon：插件目录里没有 gone.json');
  const named = match => ({ type: 'object', properties: { icon: { description: '图标是 files 里的一个', type: 'string', 'x-ref': { pointer: '/files', match } } } });
  assert.equal(pointProblem(named(own), { files: { light: 'panels.json' }, icon: 'light' }, 'contributes.icon', dir), null);
  assert.equal(pointProblem(named(own), { files: { light: 'gone.json' }, icon: 'light' }, 'contributes.icon', dir), 'contributes.icon.icon：图标是 files 里的一个');
  const most = { type: 'object', 'x-max-contains': { match: { not: own }, max: 0 } };
  assert.equal(pointProblem(most, { light: 'panels.json' }, 'contributes.icon', dir), null);
  assert.match(pointProblem(most, { light: 'gone.json' }, 'contributes.icon', dir), /^contributes\.icon：/);
  // A keyword's schema of false takes nothing, of an object's keys or an array's elements.
  assert.equal(pointProblem(named(false), { files: { light: 'panels.json' }, icon: 'light' }, 'contributes.icon'), 'contributes.icon.icon：图标是 files 里的一个');
  assert.equal(pointProblem(named(false), { files: ['light'], icon: 'light' }, 'contributes.icon'), 'contributes.icon.icon：图标是 files 里的一个');
  assert.equal(pointProblem(named({ const: 'light' }), { files: ['light'], icon: 'light' }, 'contributes.icon'), null);
  // A keyword's schema checks the value where it is in the whole: its pointers go from there, to the whole's root.
  const chosen = { type: 'object', properties: { icon: { description: '图标是 files 里的一个', type: 'string',
    'x-ref': { pointer: '/files', match: { properties: { theme: { 'x-ref': { pointer: '/themes' } }, near: { 'x-ref': { pointer: '2/spare' } } } } } } } };
  const themed = (file, more = {}) => ({ themes: { dark: 1 }, files: { light: file, spare: { b: 1 } }, icon: 'light', ...more });
  assert.equal(pointProblem(chosen, themed({ theme: 'dark', near: 'b' }), 'contributes.icon'), null);
  assert.equal(pointProblem(chosen, themed({ theme: 'bad', themes: { dark: 1 } }), 'contributes.icon'), 'contributes.icon.icon：图标是 files 里的一个');
  assert.equal(pointProblem(chosen, themed({ theme: 'bad', themes: { bad: 1 } }), 'contributes.icon'), 'contributes.icon.icon：图标是 files 里的一个');
  assert.equal(pointProblem(chosen, themed({ near: 'c' }), 'contributes.icon'), 'contributes.icon.icon：图标是 files 里的一个');
  const counted = { type: 'object', properties: { uses: { type: 'object', 'x-max-contains': { match: { properties: { on: { 'x-ref': { pointer: '/enabled' } } }, required: ['on'] }, max: 1 } } } };
  assert.equal(pointProblem(counted, { enabled: { x: 1 }, uses: { a: { on: 'x' }, b: { on: 'y' } } }, 'contributes.uses'), null);
  assert.match(pointProblem(counted, { enabled: { x: 1 }, uses: { a: { on: 'x' }, b: { on: 'x' } } }, 'contributes.uses'), /^contributes\.uses\.uses：/);
});


// A multi-select option is { const, title, description }: workflow kinds are gone from the protocol.
test('multi-select options take no workflowKind', () => {
  const spec = extra => ({ contributes: { configuration: { properties: { 'kit.defaults': {
    type: 'array', items: { anyOf: [{ const: 'notify' }, { const: 'deploy', ...extra }] }, default: []
  } } } } });
  assert.equal(checked(spec({})), null);
  assert.ok(checked(spec({ workflowKind: 'deploy' })));
});

test('x-ref can name an array item by its own property, with each separated name satisfying match', () => {
  const schema = { type: 'object', properties: { uses: { type: 'string', description: '引用一个可用项',
    'x-ref': { pointer: '/items', key: 'id', split: '[\\s,]+', match: { properties: { enabled: { const: true } }, required: ['enabled'] } } } } };
  const items = [{ id: 'constructor', enabled: true }, { id: '__proto__', enabled: true }, { id: 'off', enabled: false }];
  for (const uses of ['', ', ', 'constructor, __proto__', '__proto__ constructor constructor'])
    assert.equal(pointProblem(schema, { items, uses }, '引用'), null);
  for (const uses of ['missing', 'off', 'constructor, off', 'toString'])
    assert.equal(pointProblem(schema, { items, uses }, '引用'), '引用.uses：引用一个可用项');
  assert.equal(pointProblem(schema, { items: [Object.create({ id: 'inherited', enabled: true })], uses: 'inherited' }, '引用'), '引用.uses：引用一个可用项');
});

test('a manifest\'s optionalUses has the same shape as uses', () => {
  const good = [{ 'coda/friend@1': ['read'] }, { 'coda/friend@1': ['read', 'write'], 'my-plugin/task@2': ['go'] }, {}];
  for (const optionalUses of good) assert.equal(manifestProblem({ id: 'my-plugin', optionalUses }), null, JSON.stringify(optionalUses));
  assert.equal(manifestProblem({ id: 'my-plugin', uses: { 'coda/session@1': ['read'] }, optionalUses: { 'coda/friend@1': ['read'] } }), null);
  for (const optionalUses of [{ 'coda/friend@1': [] }, { 'coda/friend@1': ['read', 'read'] }, { 'coda/friend@1': ['Read'] }, { 'coda/friend@1': [1] },
    { 'coda/friend@1': 'read' }, { 'coda/friend': ['read'] }, { 'Coda/friend@1': ['read'] }, ['coda/friend@1'], 'coda/friend@1', null,
    { 'coda/friend@1': Array.from({ length: 51 }, (_, i) => `g${i}`) },
    Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`p/n${i}@1`, ['read']]))])
    assert.match(manifestProblem({ id: 'my-plugin', optionalUses }), /optionalUses/, JSON.stringify(optionalUses).slice(0, 80));
  assert.equal(manifestProblem({ id: 'my-plugin', optionalUses: { 'coda/friend@1': Array.from({ length: 50 }, (_, i) => `g${i}`) } }), null);
});

test('a manifest can require distinct versioned protocols independently of uses', () => {
  const hundred = Array.from({ length: 100 }, (_, i) => `p/n${i}@1`);
  assert.equal(manifestProblem({ id: 'my-plugin' }), null);
  for (const requires of [['coda/macos@1'], ['coda/macos@1', 'my-plugin/task@2'], hundred])
    assert.equal(manifestProblem({ id: 'my-plugin', requires }), null, JSON.stringify(requires));
  assert.equal(manifestProblem({ id: 'my-plugin', requires: ['coda/session@1'], uses: { 'coda/session@1': ['read'] } }), null);
  for (const requires of [[], ['coda/macos@1', 'coda/macos@1'], ['coda/macos'], [1], { 'coda/session@1': ['read'] }, [...hundred, 'coda/macos@1']])
    assert.match(manifestProblem({ id: 'my-plugin', requires }), /requires/, JSON.stringify(requires).slice(0, 80));
});

test('optionalProtocolImplementations and reservedAccordKinds: shape, and the two rules across keys', () => {
  const check = (contributes, id = 'my-plugin') => manifestProblem({ id, contributes });
  assert.equal(check({ protocolImplementations: ['coda/run@1'], optionalProtocolImplementations: ['remote-exec/machine@1'], reservedAccordKinds: ['my-plugin/friend', 'my-plugin/x-1'] }), null);
  assert.equal(check({ optionalProtocolImplementations: [], reservedAccordKinds: [] }), null);
  assert.equal(manifestProblem({ name: 'my-plugin', contributes: { reservedAccordKinds: ['my-plugin/friend'] } }), null);
  assert.equal(check({ optionalProtocolImplementations: Array.from({ length: 100 }, (_, i) => `p/n${i}@1`), reservedAccordKinds: Array.from({ length: 32 }, (_, i) => `my-plugin/k${i}`) }), null);
  // alone, each is checked for its shape only: the rules across keys belong to the whole manifest
  assert.equal(valueProblem('reserved-accord-kinds.json', ['my-plugin/friend'], 'reservedAccordKinds'), null);
  assert.equal(valueProblem('optional-protocol-implementations.json', ['remote-exec/machine@1'], 'optionalProtocolImplementations'), null);
  // the same protocol in both, as a text or as the kind of an object
  assert.equal(check({ protocolImplementations: ['remote-exec/machine@1'], optionalProtocolImplementations: ['remote-exec/machine@1'] }),
    'contributes.optionalProtocolImplementations[0]：已写在 protocolImplementations 里，不能再写：remote-exec/machine@1');
  assert.equal(check({ protocolImplementations: ['coda/run@1', { kind: 'remote-exec/machine@1', commands: { go: 'run.sh' } }], optionalProtocolImplementations: ['coda/session@1', 'remote-exec/machine@1'] }),
    'contributes.optionalProtocolImplementations[1]：已写在 protocolImplementations 里，不能再写：remote-exec/machine@1');
  // a namespace other than the plugin's own
  assert.equal(check({ reservedAccordKinds: ['my-plugin/a', 'other/b'] }), 'contributes.reservedAccordKinds[1]：命名空间须是本插件的 ID「my-plugin」：other/b');
  assert.match(check({ reservedAccordKinds: ['my-plugin/a'] }, 'other'), /reservedAccordKinds\[0\]：命名空间须是本插件的 ID「other」/);
  // wrong shapes, one each
  for (const [key, bad] of [['reservedAccordKinds', ['my-plugin']], ['reservedAccordKinds', ['My-plugin/a']], ['reservedAccordKinds', ['my-plugin/A']],
    ['reservedAccordKinds', [`my-plugin/${'a'.repeat(65)}`]], ['reservedAccordKinds', ['my-plugin/a', 'my-plugin/a']],
    ['reservedAccordKinds', Array.from({ length: 33 }, (_, i) => `my-plugin/k${i}`)], ['reservedAccordKinds', [1]], ['reservedAccordKinds', 'my-plugin/a'],
    ['optionalProtocolImplementations', [{ kind: 'remote-exec/machine@1', commands: { go: 'run.sh' } }]], ['optionalProtocolImplementations', ['remote-exec/machine']],
    ['optionalProtocolImplementations', ['Remote/machine@1']], ['optionalProtocolImplementations', ['p/n@1', 'p/n@1']],
    ['optionalProtocolImplementations', Array.from({ length: 101 }, (_, i) => `p/n${i}@1`)], ['optionalProtocolImplementations', 'p/n@1']])
    assert.match(check({ [key]: bad }), new RegExp(key), JSON.stringify(bad).slice(0, 60));
  // a repeat is refused by uniqueItems, said with the schema's own description
  assert.equal(check({ reservedAccordKinds: ['my-plugin/a', 'my-plugin/a'] }), `contributes.reservedAccordKinds：${SCHEMAS['reserved-accord-kinds.json'].description}`);
  assert.equal(check({ optionalProtocolImplementations: ['p/n@1', 'p/n@1'] }), `contributes.optionalProtocolImplementations：${SCHEMAS['optional-protocol-implementations.json'].description}`);
});

test('friendStreams: a kind and its streams, once each, checked by its own schema and nothing across keys', () => {
  const check = (friendStreams, contributes = {}) => checked({ id: 'my-plugin', contributes: { ...contributes, friendStreams } });
  const streams = n => Array.from({ length: n }, (_, i) => `s${i}`);
  // not a general type: the manifest's schema takes it as it is, as it does the other keys of Coda's points
  assert.ok(!TYPES.includes('friendStreams'));
  assert.equal(manifestProblem({ id: 'my-plugin', contributes: { friendStreams: 'draft' } }), null);
  assert.equal(check([{ kind: 'drafts/box@1', streams: ['draft', 'lines'] }]), null);
  assert.equal(check([]), null);
  assert.equal(check([{ kind: 'drafts/box@1', streams: ['draft'] }]), null, 'no rule of its kind being implemented here');
  assert.equal(check([{ kind: 'drafts/box@1', streams: streams(64) }]), null);
  assert.equal(check(Array.from({ length: 100 }, (_, i) => ({ kind: `p/k${i}@1`, streams: ['a'] }))), null);
  assert.equal(valueProblem('friend-streams.json', [{ kind: 'drafts/box@1', streams: ['draft'] }], 'friendStreams'), null);
  for (const bad of [[{ kind: 'drafts/box@1', streams: [] }], [{ kind: 'drafts/box@1', streams: ['a', 'a'] }], [{ kind: 'drafts/box@1', streams: streams(65) }],
    [{ kind: 'drafts/box@1', streams: ['Draft'] }], [{ kind: 'drafts/box@1', streams: [1] }], [{ kind: 'drafts/box@1', streams: 'draft' }], [{ kind: 'drafts/box@1' }],
    [{ streams: ['draft'] }], [{ kind: 'drafts/box', streams: ['draft'] }], [{ kind: 'Drafts/box@1', streams: ['draft'] }], [{ kind: 'drafts/box@1', streams: ['draft'], extra: true }],
    [{ kind: 'drafts/box@1', streams: ['a'] }, { kind: 'drafts/box@1', streams: ['b'] }], Array.from({ length: 101 }, (_, i) => ({ kind: `p/k${i}@1`, streams: ['a'] })),
    ['drafts/box@1'], { kind: 'drafts/box@1', streams: ['a'] }, 'draft', null])
    assert.match(check(bad), /^contributes\.friendStreams/, JSON.stringify(bad).slice(0, 80));
  assert.equal(check([{ kind: 'p/n@1', streams: ['a'] }, { kind: 'p/n@1', streams: ['b'] }]), 'contributes.friendStreams：kind 不能重复：p/n@1');
});

test('friendTunnels: a relay or endpoints, at least one declared, checked by its own schema and nothing across keys', () => {
  const check = (friendTunnels, contributes = {}) => checked({ id: 'my-plugin', contributes: { ...contributes, friendTunnels } });
  const endpoints = n => Array.from({ length: n }, (_, i) => `e${i}`);
  assert.ok(!TYPES.includes('friendTunnels'));
  assert.equal(manifestProblem({ id: 'my-plugin', contributes: { friendTunnels: 'files' } }), null);
  for (const good of [{ relay: true }, { endpoints: ['files'] }, { relay: true, endpoints: ['a', 'b'] }, { relay: false, endpoints: ['a'] }, { endpoints: endpoints(64) }])
    assert.equal(check(good), null, JSON.stringify(good).slice(0, 80));
  assert.equal(valueProblem('friend-tunnels.json', { relay: true }, 'friendTunnels'), null);
  for (const bad of [{}, { relay: false }, { endpoints: [] }, { relay: false, endpoints: [] }, { relay: true, endpoints: [] }, { endpoints: ['a', 'a'] }, { endpoints: ['Files'] },
    { endpoints: [1] }, { endpoints: 'files' }, { endpoints: endpoints(65) }, { relay: 'yes' }, { relay: true, extra: 1 }, [], ['files'], 'files', null])
    assert.match(check(bad), /^contributes\.friendTunnels/, JSON.stringify(bad).slice(0, 80));
});

test('a contributes key of no registered type is not checked: agentEntrances, once a point of Coda\'s, is now one of them', () => {
  assert.ok(!('agent-entrances.json' in SCHEMAS));
  assert.ok(!TYPES.includes('agentEntrances'));
  const entrance = { command: 'exec "$CODA_NODE" "$CODA_PLUGIN_PATH/entrance.mjs"', via: 'relay/host@1' };
  for (const agentEntrances of [[entrance], [{ via: 'relay/host' }], 'entrance', null])
    assert.equal(manifestProblem({ id: 'my-plugin', contributes: { agentEntrances } }), null, JSON.stringify(agentEntrances));
});

test('optionalProtocolImplementations and reservedAccordKinds refuse a repeat in a plain Ajv, with no Coda keyword', () => {
  const definition = JSON.parse(readFileSync(new URL('../schemas/protocol/v1/definition.json', import.meta.url), 'utf8'));
  const ajv = new Ajv({ strict: false });
  ajv.addSchema(definition);
  for (const [file, good, repeated] of [['optional-protocol-implementations.json', ['p/n@1', 'p/n@2'], ['p/n@1', 'p/n@1']],
    ['reserved-accord-kinds.json', ['mine/k', 'mine/j'], ['mine/k', 'mine/k']]]) {
    const validate = ajv.compile(SCHEMAS[file]);
    assert.equal(validate(good), true, file);
    assert.equal(validate(repeated), false, file);
  }
});

test('the host\'s own protocols of an environment, its workflows and their runs keep to the schema of definitions, of which a changed one is refused', () => {
  const read = file => JSON.parse(readFileSync(new URL(`../schemas/protocol/v1/${file}`, import.meta.url), 'utf8'));
  const taken = new Ajv({ strict: false }).compile(read('definition.json'));
  for (const file of ['work-environment-v4.json', 'workflow-v2.json', 'workflow-run-v2.json']) {
    const definition = read(file);
    assert.ok(taken(definition), `${file} ${JSON.stringify(taken.errors)}`);
    // What only a host marks its own with is not said here: the host adds it as it registers them.
    for (const extra of [{ kind: definition.name }, { control: { read: true } }, { side: 'workflows' }]) assert.ok(!taken({ ...definition, ...extra }), `${file} ${Object.keys(extra)}`);
    // Each schema of it is compiled alone: it names only definitions of its own.
    for (const { input, result } of Object.values(definition.operations)) for (const schema of [definition.spec, definition.status, input, result]) assert.doesNotThrow(() => new Ajv({ strict: false }).compile(schema), file);
  }
});
