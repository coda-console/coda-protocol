// The snapshot session-environment-changes gives: workflow/environment-changes.json, and what environmentChangesProblem
// holds it to beyond the schema.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CODA_ACTIONS, CODA_ENVIRONMENT_CHANGES, CODA_ENVIRONMENT_CHANGES_V2, environmentChangesProblem, environmentChangesV2Problem } from '../workflow.mjs';
import shared from '../vectors/environment-changes-v2.json' with { type: 'json' };
import { readFileSync } from 'node:fs';

const FROZEN = 'a'.repeat(40), NEW = 'b'.repeat(40), OTHER = 'c'.repeat(40);
const project = id => ({ id, name: `项目 ${id}` });
const base = (mount, extra = {}) => ({
  mount, repo: `github.com/acme/${mount}`, baseRef: 'main', frozenCommit: FROZEN, expectedBranch: 'agent/x',
  mapping: 'unique', projectId: mount, candidates: [project(mount)],
  worktree: 'present', branch: 'agent/x', head: FROZEN, dirty: false, descendsFromFrozen: true, treeChanged: false,
  disposition: 'unchanged', reasons: [], ...extra,
});
const entry = (extra = {}) => base('self', { mapping: 'entry', ...extra });
const ready = (mount, extra = {}) => base(mount, { head: NEW, treeChanged: true, disposition: 'ready', ...extra });
const snapshot = (...members) => ({ version: 1, checkoutId: 'checkout-1', entryProjectId: 'self', members: members.length ? members : [entry()] });
const noProject = { mapping: 'missing', projectId: null, candidates: [], reasons: ['NO_PROJECT'] };
const ambiguous = { mapping: 'ambiguous', projectId: null, candidates: [project('p1'), project('p2')], reasons: ['AMBIGUOUS_PROJECT'] };
const gone = { branch: null, head: null, dirty: null, descendsFromFrozen: null, treeChanged: null, disposition: 'blocked' };
const blocked = (extra, reasons) => base('m', { disposition: 'blocked', ...extra, reasons });

test('the schema is registered, and the action names it', () => {
  assert.equal(CODA_ENVIRONMENT_CHANGES.$id, 'https://coda.pub/schema/bpmn/1.0/environment-changes.json');
  assert.deepEqual(CODA_ENVIRONMENT_CHANGES, JSON.parse(readFileSync(new URL('../workflow/environment-changes.json', import.meta.url), 'utf8')));
  assert.deepEqual(CODA_ACTIONS['session-environment-changes'], []);
});

test('every legitimate member state is taken', () => {
  const valid = [
    snapshot(),
    snapshot(entry(), ready('a'), base('b')),
    // The entry itself can have changed.
    snapshot(entry({ head: NEW, treeChanged: true, disposition: 'ready' })),
    // A member not changed keeps its mapping diagnostic, and is not blocked by it.
    snapshot(entry(), base('a', noProject), base('b', ambiguous)),
    snapshot(entry(), base('a', { ...noProject, head: NEW, disposition: 'no-net-change' }), base('b', { ...ambiguous, head: NEW, disposition: 'no-net-change' })),
    snapshot(entry(), base('a', { head: NEW, disposition: 'no-net-change' })),
    // Changes that cannot go on: a dirty tree, another branch, a detached head, a diverged one.
    snapshot(entry(), blocked({ dirty: true }, ['DIRTY'])),
    snapshot(entry(), blocked({ branch: 'other', head: NEW, treeChanged: true }, ['WRONG_BRANCH'])),
    snapshot(entry(), blocked({ branch: null, head: NEW, treeChanged: true }, ['DETACHED'])),
    snapshot(entry(), blocked({ head: OTHER, descendsFromFrozen: false, treeChanged: true }, ['DIVERGED'])),
    snapshot(entry(), blocked({ dirty: true, branch: 'other', head: OTHER, descendsFromFrozen: false, treeChanged: true }, ['DIRTY', 'WRONG_BRANCH', 'DIVERGED'])),
    // Changed, and no project to land it in.
    snapshot(entry(), blocked({ ...noProject, head: NEW, treeChanged: true }, ['NO_PROJECT'])),
    snapshot(entry(), blocked({ ...ambiguous, head: NEW, treeChanged: true }, ['AMBIGUOUS_PROJECT'])),
    // A tree that is not there, is another's or cannot be read is blocked, with nothing known of Git.
    snapshot(entry(), blocked({ ...gone, worktree: 'absent' }, ['TREE_ABSENT'])),
    snapshot(entry(), blocked({ ...gone, worktree: 'foreign' }, ['FOREIGN_TREE'])),
    snapshot(entry(), blocked({ ...gone, worktree: 'unreadable' }, ['READ_FAILED'])),
    snapshot(entry(), blocked({ ...gone, ...noProject, worktree: 'unreadable' }, ['READ_FAILED', 'NO_PROJECT'])),
    snapshot(entry({ ...gone, worktree: 'unreadable', disposition: 'blocked', reasons: ['READ_FAILED'] })),
  ];
  for (const [index, value] of valid.entries()) assert.equal(environmentChangesProblem(value), null, `${index}`);
});

test('a tree not seen is never "no change"', () => {
  for (const [worktree, reason] of [['unreadable', 'READ_FAILED'], ['absent', 'TREE_ABSENT'], ['foreign', 'FOREIGN_TREE']]) {
    // As unchanged, with what Git would say, or with the clean values.
    assert.match(environmentChangesProblem(snapshot(entry(), base('m', { worktree }))), /^环境改动清单 的成员 m：/, worktree);
    assert.match(environmentChangesProblem(snapshot(entry(), base('m', { ...gone, worktree, dirty: false }))), /^环境改动清单 的成员 m：/, worktree);
    assert.match(environmentChangesProblem(snapshot(entry(), base('m', { ...gone, worktree, disposition: 'unchanged', reasons: [reason] }))), /disposition 须为 blocked/, worktree);
    assert.match(environmentChangesProblem(snapshot(entry(), blocked({ ...gone, worktree }, []))), /至少一项/, worktree);
    // Without its own reason, or with those of another state or of Git.
    assert.match(environmentChangesProblem(snapshot(entry(), blocked({ ...gone, worktree }, ['NO_PROJECT']))), /至少|reasons 须含|不含 NO_PROJECT/, worktree);
    const other = ['TREE_ABSENT', 'FOREIGN_TREE', 'READ_FAILED'].find(r => r !== reason);
    for (const extra of [other, 'DIRTY', 'WRONG_BRANCH', 'DETACHED', 'DIVERGED'])
      assert.match(environmentChangesProblem(snapshot(entry(), blocked({ ...gone, worktree }, [reason, extra]))), /reasons 须含/, `${worktree} ${extra}`);
    // The unreadable and the like have no Git facts.
    assert.match(environmentChangesProblem(snapshot(entry(), blocked({ ...gone, worktree, head: NEW }, [reason]))), /null/, worktree);
    assert.match(environmentChangesProblem(snapshot(entry(), blocked({ ...gone, worktree, treeChanged: true }, [reason]))), /null/, worktree);
  }
  // A present tree has what Git said.
  assert.match(environmentChangesProblem(snapshot(entry(), base('m', { head: null }))), /^环境改动清单 的成员 m：/);
  assert.match(environmentChangesProblem(snapshot(entry(), base('m', { dirty: null }))), /^环境改动清单 的成员 m：/);
  for (const reason of ['TREE_ABSENT', 'FOREIGN_TREE', 'READ_FAILED'])
    assert.match(environmentChangesProblem(snapshot(entry(), blocked({}, [reason]))), /worktree 为 present 时 reasons 不含/, reason);
});

test('the mapping says what the project is, and the reasons say the mapping', () => {
  assert.match(environmentChangesProblem(snapshot(entry(), ready('m', { ...noProject, reasons: [] }))), /ready/);
  assert.match(environmentChangesProblem(snapshot(entry(), ready('m', { mapping: 'missing', projectId: 'x', candidates: [] }))), /projectId 须为 null/);
  assert.match(environmentChangesProblem(snapshot(entry(), ready('m', { ...noProject, projectId: 'x' }))), /projectId 须为 null/);
  assert.match(environmentChangesProblem(snapshot(entry(), ready('m', { ...ambiguous, projectId: 'p1' }))), /projectId 须为 null/);
  assert.match(environmentChangesProblem(snapshot(entry(), base('m', { ...ambiguous, candidates: [project('p1')] }))), /至少 2 项/);
  assert.match(environmentChangesProblem(snapshot(entry(), base('m', { ...noProject, candidates: [project('p1')] }))), /candidates 须为空/);
  assert.match(environmentChangesProblem(snapshot(entry(), base('m', { projectId: null }))), /projectId 须为非空文字/);
  assert.match(environmentChangesProblem(snapshot(entry(), base('m', { candidates: [] }))), /candidates 恰一项/);
  assert.match(environmentChangesProblem(snapshot(entry(), base('m', { candidates: [project('m'), project('n')] }))), /candidates 恰一项/);
  assert.match(environmentChangesProblem(snapshot(entry(), base('m', { candidates: [project('n')] }))), /candidates 须恰为 projectId/);
  assert.match(environmentChangesProblem(snapshot(entry(), base('m', { candidates: [project('p1'), project('p1')], mapping: 'ambiguous', projectId: null }))), /id 不能重复/);
  assert.match(environmentChangesProblem(snapshot(entry(), base('m', { reasons: ['NO_PROJECT'] }))), /不含 NO_PROJECT/);
  assert.match(environmentChangesProblem(snapshot(entry(), base('m', { reasons: ['AMBIGUOUS_PROJECT'] }))), /不含 NO_PROJECT、AMBIGUOUS_PROJECT/);
  assert.match(environmentChangesProblem(snapshot(entry(), base('m', { ...noProject, reasons: [] }))), /须含 NO_PROJECT/);
  assert.match(environmentChangesProblem(snapshot(entry(), base('m', { ...noProject, reasons: ['AMBIGUOUS_PROJECT'] }))), /须含 NO_PROJECT/);
  assert.match(environmentChangesProblem(snapshot(entry(), base('m', { ...noProject, reasons: ['NO_PROJECT', 'AMBIGUOUS_PROJECT'] }))), /须含 NO_PROJECT 且不含/);
  assert.match(environmentChangesProblem(snapshot(entry(), base('m', { ...ambiguous, reasons: [] }))), /须含 AMBIGUOUS_PROJECT/);
  assert.match(environmentChangesProblem(snapshot(entry(), base('m', { ...ambiguous, reasons: ['NO_PROJECT'] }))), /须含 AMBIGUOUS_PROJECT/);
});

test('each disposition means one thing', () => {
  const problem = member => environmentChangesProblem(snapshot(entry(), member));
  // unchanged: the tree is where it was, with nothing in it.
  assert.match(problem(base('m', { head: NEW })), /unchanged 须是/);
  assert.match(problem(base('m', { head: NEW, treeChanged: true })), /unchanged 须是/);
  assert.match(problem(base('m', { dirty: true, reasons: ['DIRTY'] })), /unchanged 须是/);
  assert.match(problem(base('m', { branch: 'other', reasons: ['WRONG_BRANCH'] })), /unchanged 须是/);
  assert.match(problem(base('m', { treeChanged: true })), /head 等于 frozenCommit 时 treeChanged 须为 false|unchanged 须是/);
  // no-net-change: the head moved and the tree did not.
  assert.match(problem(base('m', { disposition: 'no-net-change' })), /no-net-change 须是/);
  assert.match(problem(base('m', { head: NEW, treeChanged: true, disposition: 'no-net-change' })), /no-net-change 须是/);
  assert.match(problem(base('m', { head: NEW, dirty: true, reasons: ['DIRTY'], disposition: 'no-net-change' })), /no-net-change 须是/);
  assert.match(problem(base('m', { head: NEW, descendsFromFrozen: false, reasons: ['DIVERGED'], disposition: 'no-net-change' })), /no-net-change 须是/);
  // ready: a tree that changed, clean, on its branch, with a project.
  assert.match(problem(ready('m', { treeChanged: false })), /ready/);
  assert.match(problem(ready('m', { head: FROZEN })), /head 等于 frozenCommit 时 treeChanged|ready 须是/);
  assert.match(problem(ready('m', { reasons: ['DIRTY'] })), /dirty 为 true 当且仅当|ready/);
  assert.match(problem(ready('m', { dirty: true, reasons: ['DIRTY'] })), /ready/);
  assert.match(problem(ready('m', { branch: 'other', reasons: ['WRONG_BRANCH'] })), /ready/);
  assert.match(problem(ready('m', { descendsFromFrozen: false, reasons: ['DIVERGED'] })), /ready/);
  assert.match(problem(ready('m', { ...noProject })), /ready/);
  assert.match(problem(ready('m', { ...ambiguous })), /ready/);
  assert.match(problem(ready('m', { worktree: 'absent', ...gone })), /ready|blocked/);
  // blocked: something stops it, and nothing else is said as blocked.
  assert.match(problem(blocked({}, [])), /至少一项/);
  assert.match(problem(base('m', { disposition: 'blocked', ...noProject })), /blocked 须有阻断的原因/);
  assert.match(problem(base('m', { disposition: 'blocked', ...ambiguous })), /blocked 须有阻断的原因/);
  assert.match(problem(base('m', { disposition: 'blocked', head: NEW, ...noProject })), /blocked 须有阻断的原因/);
  assert.match(problem(blocked({ head: NEW, treeChanged: true }, [])), /至少一项/);
  // A changed clean tree whose project is unknown is blocked, not ready.
  assert.match(problem(base('m', { ...noProject, head: NEW, treeChanged: true, disposition: 'ready' })), /ready/);
  assert.match(problem(blocked({ head: NEW, treeChanged: true }, ['NO_PROJECT'])), /不含 NO_PROJECT/);
});

test('the Git facts and the reasons say each other', () => {
  const problem = member => environmentChangesProblem(snapshot(entry(), member));
  assert.match(problem(blocked({ branch: null, head: NEW, treeChanged: true }, ['WRONG_BRANCH'])), /DETACHED/);
  assert.match(problem(blocked({ branch: null, head: NEW, treeChanged: true }, ['DETACHED', 'WRONG_BRANCH'])), /DETACHED/);
  assert.match(problem(blocked({ head: NEW, treeChanged: true }, ['DETACHED'])), /DETACHED/);
  assert.match(problem(blocked({ branch: 'other', head: NEW, treeChanged: true }, ['DETACHED'])), /DETACHED/);
  assert.match(problem(blocked({ branch: 'other', head: NEW, treeChanged: true }, ['DIRTY'])), /WRONG_BRANCH|DIRTY/);
  assert.match(problem(blocked({ head: NEW, treeChanged: true }, ['WRONG_BRANCH'])), /WRONG_BRANCH/);
  assert.match(problem(blocked({ dirty: true }, ['WRONG_BRANCH'])), /WRONG_BRANCH/);
  assert.match(problem(blocked({ dirty: true }, [])), /至少一项/);
  assert.match(problem(blocked({}, ['DIRTY'])), /DIRTY/);
  assert.match(problem(blocked({ head: OTHER, descendsFromFrozen: false, treeChanged: true }, [])), /至少一项/);
  assert.match(problem(blocked({ head: OTHER, descendsFromFrozen: false, treeChanged: true }, ['DIRTY'])), /DIRTY|DIVERGED/);
  assert.match(problem(blocked({ head: NEW, treeChanged: true }, ['DIVERGED'])), /DIVERGED/);
  assert.match(problem(blocked({ head: FROZEN, treeChanged: true, dirty: true }, ['DIRTY'])), /treeChanged 须为 false/);
});

test('the entry is the first member, once, and is the entry project', () => {
  assert.match(environmentChangesProblem(snapshot(base('a'))), /恰有一个 mapping 为 entry/);
  assert.match(environmentChangesProblem(snapshot(base('a'), entry())), /恰有一个 mapping 为 entry/);
  assert.match(environmentChangesProblem(snapshot(entry(), base('a', { mapping: 'entry' }))), /恰有一个 mapping 为 entry/);
  assert.match(environmentChangesProblem(snapshot(entry({ ...noProject }))), /恰有一个 mapping 为 entry/);
  assert.match(environmentChangesProblem({ ...snapshot(), entryProjectId: 'other' }), /entryProjectId/);
  assert.match(environmentChangesProblem(snapshot(entry({ projectId: 'other', candidates: [project('other')] }))), /entryProjectId/);
  assert.match(environmentChangesProblem(snapshot(entry(), entry({ mount: 'a' }))), /恰有一个/);
});

// The managed anonymous local entry has no remote origin: `local-project:<entryProjectId>`, on the entry `self` alone.
test('the managed local entry is local-project:<entryProjectId> on self, and nowhere else', () => {
  const ID = '123e4567-e89b-42d3-a456-426614174000', OTHER_ID = '123e4567-e89b-42d3-a456-426614174001';
  const local = (extra = {}) => ({ ...snapshot(entry({ projectId: ID, candidates: [project(ID)], repo: `local-project:${ID}`, ...extra })), entryProjectId: ID });
  assert.equal(environmentChangesProblem(local()), null);
  // With remote member repositories beside it, one changed and ready.
  const withMembers = { ...local(), members: [...local().members, ready('a'), base('b', noProject)] };
  assert.equal(environmentChangesProblem(withMembers), null);
  // An entry whose repo is a remote identity stays legitimate.
  assert.equal(environmentChangesProblem({ ...snapshot(), entryProjectId: 'self' }), null);
  // Another project's UUID, or one that is not a lowercase UUID.
  assert.match(environmentChangesProblem(local({ repo: `local-project:${OTHER_ID}` })), /repo 须为 local-project: 加 entryProjectId/);
  assert.match(environmentChangesProblem(local({ repo: 'local-project:self' })), /repo 须为 local-project: 加 entryProjectId/);
  const upper = ID.toUpperCase();
  assert.match(environmentChangesProblem({ ...local({ repo: `local-project:${upper}`, projectId: upper, candidates: [project(upper)] }), entryProjectId: upper }), /小写 UUID/);
  assert.match(environmentChangesProblem({ ...local({ repo: 'local-project:self' }), entryProjectId: 'self', members: [entry({ repo: 'local-project:self' })] }), /小写 UUID/);
  // Never on a member, neither of the entry project nor of another, nor on a member mounted elsewhere than self.
  for (const repo of [`local-project:${ID}`, `local-project:${OTHER_ID}`])
    for (const member of [base('a', { repo }), ready('a', { repo }), base('a', { ...noProject, repo }), base('self2', { repo })])
      assert.match(environmentChangesProblem({ ...local(), members: [...local().members, member] }), /只能是入口 self/, `${repo} ${member.mount}`);
  // The entry mounted elsewhere than self.
  assert.match(environmentChangesProblem({ ...local(), members: [{ ...local().members[0], mount: 'entry' }] }), /只能是入口 self/);
  // A member that is not the entry cannot take it even when the entry is the managed local one.
  assert.match(environmentChangesProblem({ ...local(), members: [entry({ projectId: ID, candidates: [project(ID)] }), base('self2', { repo: `local-project:${ID}` })] }), /只能是入口 self/);
});

test('the shape: required, no extras, unique mounts, SHAs and the words', () => {
  const problem = value => environmentChangesProblem(value);
  assert.match(problem(null), /^环境改动清单：/);
  assert.match(problem([]), /^环境改动清单：/);
  assert.match(problem({ ...snapshot(), extra: 1 }), /没有 extra/);
  for (const key of ['version', 'checkoutId', 'entryProjectId', 'members']) {
    const { [key]: _, ...rest } = snapshot();
    assert.equal(problem(rest), `环境改动清单 需要 ${key}`);
  }
  assert.match(problem({ ...snapshot(), version: 2 }), /version 须为 1/);
  assert.match(problem({ ...snapshot(), checkoutId: ' ' }), /checkoutId/);
  assert.match(problem({ ...snapshot(), entryProjectId: '' }), /entryProjectId/);
  assert.match(problem({ ...snapshot(), members: [] }), /members/);
  assert.match(problem(snapshot(entry(), base('self'))), /mount 不能重复：self/);
  assert.match(problem(snapshot(entry(), { ...base('a'), extra: 1 })), /的成员 a：没有 extra/);
  for (const key of Object.keys(base('a'))) {
    const { [key]: _, ...rest } = base('a');
    assert.equal(problem(snapshot(entry(), rest)), `环境改动清单 的成员 ${key === 'mount' ? 2 : 'a'} 需要 ${key}`, key);
  }
  for (const bad of ['', 'ABC', 'a'.repeat(39), 'a'.repeat(41), 'g'.repeat(40), 'A'.repeat(40)]) {
    assert.match(problem(snapshot(entry(), base('a', { frozenCommit: bad }))), /frozenCommit/, bad);
    assert.match(problem(snapshot(entry(), base('a', { head: bad }))), /head/, bad);
  }
  assert.match(problem(snapshot(entry(), base('a', { mapping: 'both' }))), /mapping 只能是/);
  assert.match(problem(snapshot(entry(), base('a', { worktree: 'missing' }))), /worktree 只能是/);
  assert.match(problem(snapshot(entry(), base('a', { disposition: 'skipped' }))), /disposition 只能是/);
  assert.match(problem(snapshot(entry(), base('a', { reasons: ['DIRTY', 'DIRTY'] }))), /reasons/);
  assert.match(problem(snapshot(entry(), base('a', { reasons: ['OTHER'] }))), /reasons/);
  for (const key of ['mount', 'repo', 'baseRef', 'expectedBranch']) assert.match(problem(snapshot(entry(), base('a', { [key]: ' ' }))), new RegExp(key), key);
  assert.match(problem(snapshot(entry(), base('a', { candidates: [{ id: 'a' }] }))), /的成员 a 需要 name/);
  assert.match(problem(snapshot(entry(), base('a', { candidates: [{ id: 'a', name: 'a', path: '/x' }] }))), /没有 path/);
  assert.match(problem(snapshot(entry(), base('a', { dirty: 'no' }))), /dirty/);
  assert.match(problem(snapshot(entry(), base('a', { branch: '' }))), /branch/);
  assert.match(problem(snapshot(entry(), base('a', { projectId: '' }))), /projectId/);
});

// Version 2: of an environment's workspace, whose repositories are its own instances. The samples are shared (vectors/).
const edited = ({ from, set = {}, remove = [] }) => {
  const value = structuredClone(shared.valid[from]);
  const at = (pointer, change) => { const keys = pointer.slice(1).split('/'), last = keys.pop(); change(keys.reduce((object, key) => object[key], value), last); };
  for (const pointer of remove) at(pointer, (parent, key) => { assert.ok(Object.hasOwn(parent, key), pointer); delete parent[key]; });
  for (const [pointer, item] of Object.entries(set)) at(pointer, (parent, key) => { parent[key] = item; });
  return value;
};

test('version 2 is a schema of its own, and version 1 is as it was', () => {
  assert.equal(CODA_ENVIRONMENT_CHANGES_V2.$id, 'https://coda.pub/schema/bpmn/1.0/environment-changes-v2.json');
  assert.deepEqual(CODA_ENVIRONMENT_CHANGES_V2, JSON.parse(readFileSync(new URL('../workflow/environment-changes-v2.json', import.meta.url), 'utf8')));
  // Neither reads as the other.
  assert.match(environmentChangesV2Problem(snapshot()), /^环境改动清单/);
  assert.match(environmentChangesProblem(shared.valid.unchanged), /^环境改动清单/);
});

test('version 2: every shared sample is taken, and every changed one refused, saying where', () => {
  for (const [name, value] of Object.entries(shared.valid)) assert.equal(environmentChangesV2Problem(value), null, name);
  for (const each of shared.invalid) assert.match(environmentChangesV2Problem(edited(each)) ?? '', /^环境改动清单/, each.name);
  assert.equal(new Set(shared.invalid.map(({ name }) => name)).size, shared.invalid.length);
});

// What the shape alone refuses, for who holds only the schema: no address with a credential or a path of the host gets in as a repository.
test('version 2: a repository is its canonical identity or null, by the schema itself', () => {
  const { pattern, type } = CODA_ENVIRONMENT_CHANGES_V2.$defs.member.properties.repo, taken = new RegExp(pattern, 'u');
  assert.deepEqual(type, ['string', 'null']);
  for (const { repo } of shared.valid.repositories.members) assert.match(repo, taken);
  const refused = shared.invalid.filter(({ name }) => name.startsWith('仓：')).map(({ set }) => set['/members/0/repo']);
  assert.ok(refused.length >= 25);
  for (const repo of ['local-project:123e4567-e89b-42d3-a456-426614174000', 'local-project:1/a', ...refused]) assert.doesNotMatch(repo, taken);
  const long = 'a.'.repeat(50_000), started = performance.now();
  for (const repo of [long, `${long}/`, `${'a/'.repeat(50_000)} `, `${':'.repeat(50_000)}`]) assert.doesNotMatch(repo, taken);
  assert.ok(performance.now() - started < 1000, 'linear in what is given');
});

test('version 2: mounts are told apart as Unicode folds case, whichever comes first', () => {
  const two = (a, b) => { const value = structuredClone(shared.valid.mixed); value.members[0].mount = a; value.members[1].mount = b; return environmentChangesV2Problem(value); };
  for (const [a, b] of [['A', 'a'], ['Σ', 'ς'], ['σ', 'ς'], ['aΣ', 'aσ'], ['ß', 'ss'], ['ẞ', 'ß'], ['ẞ', 'SS'], ['ſ', 's'], ['\u212a', 'k'], ['Å', '\u212b'], ['ﬁ', 'FI'], ['İ', 'i\u0307'], ['É', 'e\u0301'], ['Ꭰ', 'ꭰ'], ['µ', 'Μ']])
    for (const [one, other] of [[a, b], [b, a]]) {
      assert.match(two(one, other) ?? '', /mount 不能只差大小写/, `${one} ${other}`);
      assert.match(two(one, `${other}/sub`) ?? '', /mount 不能在另一个成员/, `${one} ${other}/sub`);
      assert.match(two(`${one}/sub`, other) ?? '', /mount 不能在另一个成员/, `${one}/sub ${other}`);
    }
  for (const [a, b] of [['a', 'b'], ['e', 'é'], ['i', 'ı'], ['I', 'ı'], ['I', 'İ'], ['s', 'ss'], ['Σ', 'Σa']]) for (const [one, other] of [[a, b], [b, a]]) {
    assert.equal(two(one, other), null, `${one} ${other}`);
    assert.equal(two(one, `${other}/sub`), null, `${one} ${other}/sub`);
  }
});

test('version 2 says what is wrong and what it must be', () => {
  const said = (name, message) => assert.equal(environmentChangesV2Problem(edited(shared.invalid.find(each => each.name === name))), message, name);
  said('没有工作区', '环境改动清单 需要 workspaceId');
  said('第 1 版的 mapping', '环境改动清单 的成员 self：没有 mapping');
  said('实例 ID 重复', '环境改动清单：instanceId 不能重复：inst-self');
  said('挂载路径重复', '环境改动清单：mount 不能重复：self');
  said('挂载路径只差大小写', '环境改动清单：mount 不能只差大小写：self、Self');
  said('嵌在只差大小写的成员里', '环境改动清单 的成员 SELF/b：mount 不能在另一个成员 self 里面');
  said('外层只差大小写', '环境改动清单 的成员 backend/app：mount 不能在另一个成员 Backend 里面');
  said('没有远端却说能交付', '环境改动清单 的成员 backend：delivery.reasons 须恰为 NO_REMOTE');
  said('没改动的不因没有远端挡住', '环境改动清单 的成员 self：delivery.reasons 须为空');
  said('没有远端也没有项目，少说一个', '环境改动清单 的成员 tools：delivery.reasons 须恰为 NO_PROJECT、NO_REMOTE');
  said('挂载路径只差大小写：Σ 与 ς', '环境改动清单：mount 不能只差大小写：Σ、ς');
  said('嵌在只差大小写的成员里：Σ 与 ς', '环境改动清单 的成员 ς/sub：mount 不能在另一个成员 Σ 里面');
  said('挂载路径只差大小写：ß 与 ss', '环境改动清单：mount 不能只差大小写：straße、STRASSE');
  said('嵌在后面的成员里', '环境改动清单 的成员 backend/app：mount 不能在另一个成员 backend 里面');
  said('嵌在前面的成员里', '环境改动清单 的成员 self/a/b：mount 不能在另一个成员 self 里面');
  said('脏的却说能交付', '环境改动清单 的成员 backend：delivery.reasons 须恰为 DIRTY');
  said('干净的却说脏', '环境改动清单 的成员 dirty：delivery.reasons 须为空');
  said('提交动了却说没有改动', '环境改动清单 的成员 self：delivery.state 须为 no-net-change');
  assert.match(environmentChangesV2Problem(edited(shared.invalid.find(({ name }) => name === '本地项目写法'))), /不接受 local-project:/);
  assert.match(environmentChangesV2Problem(edited(shared.invalid.find(({ name }) => name === 'absent 当作没有改动'))), /不能当作没有改动/);
  assert.equal(environmentChangesV2Problem(null, '清单'), '清单：环境改动清单须为对象，有 version、workspaceId、environmentId 与 members');
});
