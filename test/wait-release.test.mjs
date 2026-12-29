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
function world({ versions = { [PARENT]: '6.0.0', [COMMIT]: '6.1.0', [LATER]: '6.1.0' }, line = [PARENT, COMMIT, LATER], runs = () => [], npm = () => present(), local = null, name = NAME } = {}) {
  let time = 0, round = 0;
  const calls = [], known = new Set(local ?? [...line, SIDE]);
  const run = (cmd, args) => {
    calls.push([cmd, ...args]);
    if (cmd === 'gh') { const listed = runs(round); return Array.isArray(listed) ? ok(JSON.stringify(listed)) : listed; }
    if (cmd === 'npm') return npm(round, args);
    const [verb] = args;
    if (verb === 'cat-file' && args[1] === '-e') return known.has(args[2].slice(0, 40)) ? ok('') : fail();
    if (verb === 'fetch') { line.forEach(item => known.add(item)); return ok(''); }
    if (verb === 'ls-tree') return ok(versions[args[2]] && MANIFESTS.includes(args.at(-1)) ? `${args.at(-1)}\n` : '');
    if (verb === 'cat-file') return ok(JSON.stringify({ name, version: versions[args[2].slice(0, 40)] }));
    if (verb === 'rev-parse') { const at = line.indexOf(args.at(-1).slice(0, 40)); return at > 0 ? ok(`${line[at - 1]}\n`) : fail(); }
    if (verb === 'merge-base') {
      const [a, b] = [line.indexOf(args[2]), line.indexOf(args[3])];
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
    '--limit', '30', '--json', 'databaseId,headSha,headBranch,status,conclusion,event']);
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

test('自己的运行失败、没有别的运行能发出来：不等超时', async () => {
  const { wait, calls } = world({ runs: () => [release(100, COMMIT, { conclusion: 'failure' })], npm: () => absent() });
  await assert.rejects(wait(), /发布运行 100（2222222）失败/);
  assert.equal(calls.filter(([cmd]) => cmd === 'gh').length, 1);
});

test('失败后有更晚的运行在跑或已成功：继续等或认它', async () => {
  const { wait } = world({
    runs: round => [release(101, LATER, round ? { event: 'workflow_dispatch' } : { event: 'workflow_dispatch', status: 'queued', conclusion: '' }),
      release(100, COMMIT, { conclusion: 'failure' })],
    npm: round => round ? present() : absent(),
  });
  assert.equal((await wait()).receipts[0].sourceRun, '101');
});

test('版本没发出来就被更晚的版本顶掉：不等超时', async () => {
  const { wait } = world({
    versions: { [PARENT]: '6.0.0', [COMMIT]: '6.1.0', [LATER]: '6.2.0' },
    runs: () => [release(101, LATER), release(100, COMMIT, { conclusion: 'cancelled' })], npm: () => absent(),
  });
  await assert.rejects(wait(), /顶掉了：运行 101（3333333）发的是 6\.2\.0/);
});

test('版本后来又升了，但本版本已在 npm：认覆盖本提交的成功运行', async () => {
  const { wait } = world({ versions: { [PARENT]: '6.0.0', [COMMIT]: '6.1.0', [LATER]: '6.2.0' }, runs: () => [release(101, LATER)] });
  assert.equal((await wait()).receipts[0].sourceRun, '101');
});

test('超时、查询出错不当作「没有」', async () => {
  await assert.rejects(world({ npm: () => absent() }).wait(), /等了 0 秒还没等到发布：npm 上还没有/);
  await assert.rejects(world({ runs: () => fail('', 'HTTP 502') }).wait(), /gh run list 失败：HTTP 502/);
  await assert.rejects(world({ runs: () => [release(100, COMMIT, { conclusion: 'failure' })], npm: () => fail('', 'ETIMEDOUT') }).wait(),
    /查不到 npm 上的 .*ETIMEDOUT/);
});

test('没改版本号又没点名：直接给空回执，不查 gh 与 npm', async () => {
  const { wait, calls } = world({ versions: { [PARENT]: '6.1.0', [COMMIT]: '6.1.0' }, line: [PARENT, COMMIT] });
  assert.deepEqual(await wait(), { outcome: 'published', receipts: [] });
  assert.ok(calls.every(([cmd]) => cmd === 'git'));
});

test('点名的包没改版本也要核验；未知包名报错', async () => {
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
