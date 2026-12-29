// 等待包发布：git、gh、npm 全用替身，时钟也是假的。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MANIFESTS, npmIntegrity, waitRelease } from '../scripts/wait-release.mjs';

const sha = digit => digit.repeat(40);
const PARENT = sha('1'), COMMIT = sha('2'), LATER = sha('3'), SIDE = sha('4');
const NAME = '@coda-console/protocol';
const INTEGRITY = 'sha512-abc==';
const ok = stdout => ({ status: 0, stdout, stderr: '' });
const fail = (stdout = '', stderr = '') => ({ status: 1, stdout, stderr });
const absent = () => fail(JSON.stringify({ error: { code: 'E404' } }));
const present = () => ok(JSON.stringify(INTEGRITY));
const release = (databaseId, headSha, over = {}) =>
  ({ databaseId, headSha, headBranch: 'main', status: 'completed', conclusion: 'success', event: 'push', ...over });

// versions：每个提交上各清单的版本；line：主线顺序（靠后的是靠前的后代）。runs、npm 每一轮可以不同。
// older：排在最近 100 次之外、只有按提交精确查才看得到的运行。
function world({ versions = { [PARENT]: '6.0.0', [COMMIT]: '6.1.0', [LATER]: '6.1.0' }, line = [PARENT, COMMIT, LATER], runs = () => [], older = [], exact = null, npm = () => present(), local = null, refs = ['origin/main', 'main'], name = NAME } = {}) {
  let time = 0, round = 0;
  const calls = [], known = new Set(local ?? [...line, SIDE]);
  const run = (cmd, args) => {
    calls.push([cmd, ...args]);
    if (cmd === 'gh') {
      const listed = runs(round), at = args.indexOf('--commit');
      if (at >= 0 && exact) return exact(args[at + 1]);
      if (!Array.isArray(listed)) return listed;
      return ok(JSON.stringify(at < 0 ? listed : [...listed, ...older].filter(item => item.headSha === args[at + 1])));
    }
    if (cmd === 'npm') return npm(round, args);
    const [verb] = args;
    if (verb === 'cat-file' && args[1] === '-e') return known.has(args[2].slice(0, 40)) ? ok('') : fail();
    if (verb === 'fetch') { line.forEach(item => known.add(item)); return ok(''); }
    if (verb === 'ls-tree') return ok(versions[args[2]] && MANIFESTS.includes(args.at(-1)) ? `${args.at(-1)}\n` : '');
    if (verb === 'cat-file') return ok(JSON.stringify({ name, version: versions[args[2].slice(0, 40)] }));
    if (verb === 'rev-list') return ok(line.slice(line.indexOf(args.at(-1).slice(0, 40)) + 1).reverse().map(item => `${item}\n`).join(''));
    if (verb === 'rev-parse') return refs.includes(args.at(-1).replace('^{commit}', '')) ? ok('') : fail();
    if (verb === 'merge-base') {
      // 主分支引用指着主线末端。
      const [a, b] = [line.indexOf(args[2]), refs.includes(args[3]) ? line.length - 1 : line.indexOf(args[3])];
      return a >= 0 && b >= 0 && a <= b ? ok('') : fail();
    }
    throw new Error(`没有替身：${cmd} ${args.join(' ')}`);
  };
  const options = { run, now: () => time, sleep: async ms => { time += ms; round++; }, intervalMs: 10, timeoutMs: 50, log: () => {} };
  return { options, calls, wait: (input = {}) => waitRelease({ commit: COMMIT, ...input }, options) };
}

test('自己的运行成功且 npm 有版本：交出回执', async () => {
  const { wait, calls } = world({ runs: () => [release(100, COMMIT)] });
  assert.deepEqual(await wait(), { outcome: 'published', receipts: [{ package: NAME, version: '6.1.0', integrity: INTEGRITY, commit: COMMIT, sourceRun: '100' }] });
  assert.deepEqual(calls.find(([cmd]) => cmd === 'gh'), ['gh', 'run', 'list', '-R', 'coda-console/coda-protocol', '--workflow', 'publish.yml',
    '--branch', 'main', '--limit', '100', '--json', 'databaseId,headSha,headBranch,status,conclusion,event']);
  // 列表里已有同版本的覆盖运行：不补查。
  assert.equal(calls.filter(([cmd]) => cmd === 'gh').length, 1);
});

test('排队被顶掉：由更晚提交的运行发布也算', async () => {
  const { wait } = world({ runs: () => [release(101, LATER), release(100, COMMIT, { conclusion: 'cancelled' })] });
  assert.equal((await wait()).receipts[0].sourceRun, '101');
});

test('等运行结束、等 npm 同步', async () => {
  const { wait } = world({
    runs: round => round < 2 ? [release(100, COMMIT, { status: 'in_progress', conclusion: '' })] : [release(100, COMMIT)],
    npm: round => round < 3 ? absent() : present(),
  });
  assert.equal((await wait()).receipts[0].sourceRun, '100');
});

test('PR 与别的分支上的成功运行、不覆盖本提交的运行不算', async () => {
  const { wait } = world({ runs: () => [
    release(1, LATER, { event: 'pull_request' }), release(2, LATER, { headBranch: 'feature', event: 'workflow_dispatch' }),
    release(3, PARENT), release(4, SIDE),
  ] });
  await assert.rejects(wait(), /npm 上已有 @coda-console\/protocol@6\.1\.0，但还没有覆盖/);
});

test('运行失败后等重跑或补触发，到超时为止', async () => {
  const { wait, calls } = world({ runs: () => [release(100, COMMIT, { conclusion: 'failure' })], npm: () => absent() });
  await assert.rejects(wait(), /等了 0 秒还没等到发布：npm 上还没有 .*发布运行 100（2222222）失败/);
  assert.ok(calls.filter(([cmd]) => cmd === 'gh').length > 1);
});

test('失败一段空档后才补触发：认新的运行', async () => {
  const { wait } = world({
    runs: round => [...(round < 3 ? [] : [release(102, LATER, { event: 'workflow_dispatch' })]), release(100, COMMIT, { conclusion: 'failure' })],
    npm: round => round < 3 ? absent() : present(),
  });
  assert.equal((await wait()).receipts[0].sourceRun, '102');
});

test('失败后有更晚的运行在跑或已成功：继续等或认它', async () => {
  const { wait } = world({
    runs: round => [release(101, LATER, round ? { event: 'workflow_dispatch' } : { event: 'workflow_dispatch', status: 'queued', conclusion: '' }),
      release(100, COMMIT, { conclusion: 'failure' })],
    npm: round => round ? present() : absent(),
  });
  assert.equal((await wait()).receipts[0].sourceRun, '101');
});

test('版本没发出来就被更高的版本顶掉：不等超时，失败过也一样', async () => {
  const versions = { [PARENT]: '6.0.0', [COMMIT]: '6.9.0', [LATER]: '6.10.0' };
  for (const conclusion of ['cancelled', 'failure']) {
    const { wait, calls } = world({ versions, runs: () => [release(101, LATER), release(100, COMMIT, { conclusion })], npm: () => absent() });
    await assert.rejects(wait(), /顶掉了：运行 101（3333333）发的是 6\.10\.0/);
    assert.equal(calls.filter(([cmd]) => cmd === 'npm').length, 2);
  }
  // 版本回退（更低）不算顶掉。
  await assert.rejects(world({ versions: { ...versions, [LATER]: '6.8.0' }, runs: () => [release(101, LATER)], npm: () => absent() }).wait(), /等了 0 秒/);
});

test('版本已经变了的后续运行不能充当回执', async () => {
  const moved = { versions: { [PARENT]: '6.0.0', [COMMIT]: '6.1.0', [LATER]: '6.2.0' }, runs: () => [release(101, LATER)] };
  await assert.rejects(world(moved).wait(), /npm 上已有 .*@6\.1\.0，但还没有覆盖 2222222 且仍是这个版本/);
});

test('历史提交的发布运行排在列表之外：按提交精确补查', async () => {
  const { wait, calls } = world({
    versions: { [PARENT]: '6.0.0', [COMMIT]: '6.1.0', [LATER]: '6.2.0' },
    runs: () => [release(101, LATER)], older: [release(100, COMMIT)],
  });
  assert.equal((await wait()).receipts[0].sourceRun, '100');
  // 只查同版本的提交：版本已变的 LATER 不查。
  assert.deepEqual(calls.filter(([cmd, , , , , , , flag]) => cmd === 'gh' && flag === '--commit').map(call => call[8]), [COMMIT]);
});

test('列表之外时按同版本的提交逐个补查：自己的被顶掉，后续提交的那次发成', async () => {
  const { wait, calls } = world({ runs: () => [release(99, PARENT)], older: [release(100, COMMIT, { conclusion: 'cancelled' }), release(101, LATER)] });
  assert.equal((await wait()).receipts[0].sourceRun, '101');
  assert.deepEqual(calls.filter(call => call.includes('--commit')).map(call => call[call.indexOf('--commit') + 1]), [COMMIT, LATER]);
});

test('补查没查成：不下「发不出来」的结论', async () => {
  const options = { versions: { [PARENT]: '6.0.0', [COMMIT]: '6.1.0', [LATER]: '6.2.0' }, runs: () => [release(101, LATER)],
    exact: () => fail('', 'HTTP 502') };
  await assert.rejects(world({ ...options, npm: () => absent() }).wait(), /等了 0 秒/);
  await assert.rejects(world(options).wait(), /gh run list 失败：HTTP 502/);
});

test('超时、查询出错不当作「没有」', async () => {
  await assert.rejects(world({ npm: () => absent() }).wait(), /等了 0 秒还没等到发布：npm 上还没有/);
  await assert.rejects(world({ runs: () => fail('', 'HTTP 502') }).wait(), /gh run list 失败：HTTP 502/);
  await assert.rejects(world({ runs: () => [release(100, COMMIT, { conclusion: 'failure' })], npm: () => fail('', 'ETIMEDOUT') }).wait(),
    /查不到 npm 上的 .*ETIMEDOUT/);
});

test('没改版本号、没点名：照样核验该版本的发布运行与 integrity', async () => {
  const same = { versions: { [PARENT]: '6.1.0', [COMMIT]: '6.1.0' }, line: [PARENT, COMMIT], runs: () => [release(100, COMMIT)] };
  const { wait, calls } = world(same);
  assert.deepEqual(await wait(), { outcome: 'published', receipts: [{ package: NAME, version: '6.1.0', integrity: INTEGRITY, commit: COMMIT, sourceRun: '100' }] });
  assert.ok(calls.some(([cmd]) => cmd === 'gh') && calls.some(([cmd]) => cmd === 'npm'));
  await assert.rejects(world({ ...same, npm: () => absent() }).wait(), /npm 上还没有/);
});

test('点名的包照样核验；未知包名报错', async () => {
  const same = { versions: { [PARENT]: '6.1.0', [COMMIT]: '6.1.0' }, line: [PARENT, COMMIT], runs: () => [release(100, COMMIT)] };
  assert.equal((await world(same).wait({ packages: ` ${NAME}, ` })).receipts.length, 1);
  await assert.rejects(world(same).wait({ packages: 'other' }), /没有可发布的包 other/);
});

test('提交号须是 40 位小写；本地没有先取 main', async () => {
  for (const bad of ['main', COMMIT.slice(0, 7), '', undefined]) await assert.rejects(world().wait({ commit: bad }), /40 位小写/);
  const { wait, calls } = world({ local: [], runs: () => [release(100, COMMIT)] });
  await wait();
  assert.ok(calls.some(call => call.join(' ') === 'git fetch --quiet origin main'));
  await assert.rejects(world({ local: [] }).wait({ commit: sha('9') }), /取不到提交/);
});

test('没合入主分支的提交立即报错，不查 gh 与 npm', async () => {
  const { wait, calls } = world({ versions: { [SIDE]: '6.1.0' }, runs: () => [release(100, SIDE)] });
  await assert.rejects(wait({ commit: SIDE }), /还没有合入 origin\/main/);
  assert.ok(calls.every(([cmd]) => cmd === 'git'));
});

test('没有 origin 引用时看本地 main；两个都没有就报错', async () => {
  const runs = () => [release(100, COMMIT)];
  assert.equal((await world({ refs: ['main'], runs }).wait()).receipts.length, 1);
  await assert.rejects(world({ refs: [], runs }).wait(), /读不到主分支/);
});

test('npm 查询先按环境配置，查不到再直接问公网源', () => {
  const seen = [];
  const run = (cmd, args) => { seen.push(args); return seen.length === 1 ? absent() : present(); };
  assert.deepEqual(npmIntegrity('a@1.0.0', run), { integrity: INTEGRITY });
  assert.deepEqual(seen[0], ['view', 'a@1.0.0', 'dist.integrity', '--json', '--prefer-online']);
  assert.equal(seen[1].at(-1), '--@coda-console:registry=https://registry.npmjs.org');
  assert.deepEqual(npmIntegrity('a@1.0.0', () => ok('')), { absent: true });
  assert.deepEqual(npmIntegrity('a@1.0.0', () => fail('', 'boom')), { error: 'boom' });
});

test('核验的清单就是发布脚本发的那一个', () => {
  assert.deepEqual(MANIFESTS, ['package.json']);
  const script = readFileSync(new URL('../scripts/publish-npm.mjs', import.meta.url), 'utf8');
  assert.match(script, /readFileSync\(join\(ROOT, 'package\.json'\)/);
});
