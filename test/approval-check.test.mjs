// 本人批准检查：在临时仓库里造目标分支与待验提交，对真实的 git 跑规则。
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { approvalReasons, gitIn, reasonLine } from '../scripts/approval-check.mjs';

const temporary = [];
after(() => temporary.forEach(path => rmSync(path, { recursive: true, force: true })));

const manifest = over => `${JSON.stringify({ name: '@coda-console/protocol', version: '6.1.0', publishConfig: { access: 'public' }, ...over })}\n`;
const definition = (name, extra = {}) => `${JSON.stringify({ name, title: '标题', spec: { type: 'object', properties: {} }, ...extra })}\n`;
const BASE = {
  'package.json': manifest(),
  'README.md': 'readme\n',
  'AGENTS.md': '约定\n',
  '.coda/workflows/protocol-check.bpmn': '<a/>\n',
  'scripts/publish-npm.mjs': '// publish\n',
  'schemas/protocol/v1/card.json': definition('coda/card@1'),
  'schemas/protocol/v1/resource-grant.json': definition('coda/resource-grant@1'),
  'schemas/plugin/views.json': '{"type":"object"}\n',
  'accord.mjs': '// accord\n',
};

function repository() {
  const dir = mkdtempSync(join(tmpdir(), 'approval-check-'));
  temporary.push(dir);
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args],
    { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  // 值为 null 的删掉。
  const commit = changes => {
    for (const [path, content] of Object.entries(changes)) {
      if (content === null) rmSync(join(dir, path));
      else { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), content); }
    }
    git('add', '-A');
    git('commit', '--quiet', '--allow-empty', '-m', 'change');
    return git('rev-parse', 'HEAD');
  };
  git('init', '--quiet', '--initial-branch=main');
  const base = commit(BASE);
  // 一个从目标分支分出去的待验提交；目标分支的检出停在 base 上。
  const candidate = changes => {
    git('checkout', '--quiet', '--detach', base);
    const head = commit(changes);
    git('checkout', '--quiet', 'main');
    return head;
  };
  const reasons = (changes, ref = base) => approvalReasons({ base: ref, head: candidate(changes) }, gitIn(dir));
  return { dir, git, base, commit, candidate, reasons };
}

test('普通改动与只改小版本不拦', () => {
  const { reasons } = repository();
  assert.deepEqual(reasons({ 'README.md': 'new\n', 'package.json': manifest({ version: '6.2.0' }) }), []);
  assert.deepEqual(reasons({ 'schemas/plugin/views.json': '{"type":"object","properties":{"a":{"type":"string"}}}\n' }), []);
  assert.deepEqual(reasons({ 'schemas/protocol/v1/card.json': definition('coda/card@1', { spec: { type: 'object', properties: { extra: { type: 'string' } } } }) }), []);
  assert.deepEqual(reasons({ 'schemas/protocol/v1/thing.json': definition('coda/thing@1') }), []);
});

test('门禁、发布通道与约定文档按路径报出', () => {
  const { reasons } = repository();
  for (const path of ['.coda/workflows/approval-check.bpmn', '.coda/workflows/nested/x.bpmn', '.Coda/Workflows/x.bpmn', '.coda/review.md',
    '.github/workflows/publish.yml', 'scripts/approval-check.mjs', 'scripts/wait-release.mjs', 'scripts/stable-grows.mjs', 'scripts/publish-npm.mjs',
    'scripts/check-workflows.mjs', 'test/approval-check.test.mjs', 'test/wait-release.test.mjs', 'test/stable.test.mjs', 'test/validate.test.mjs',
    'test/vectors.test.mjs', 'test/types.test.mjs']) {
    const [reason, ...rest] = reasons({ [path]: 'changed\n' });
    assert.equal(rest.length, 0, path);
    assert.match(reason, /^门禁、稳定面或发布通道改动：/, path);
    // 不分大小写的文件系统上，git 按已有目录的写法记路径。
    assert.ok(reason.toLowerCase().includes(path.toLowerCase()), path);
  }
  for (const path of ['AGENTS.md', 'CLAUDE.md', 'docs/AGENTS.md', '.coda/construction-rules.md'])
    assert.deepEqual(reasons({ [path]: '新约定\n' }), [`项目约定文档改动：${path}`]);
});

test('工作流里点名的脚本与单测都在门禁清单里', () => {
  const root = new URL('../', import.meta.url);
  const workflows = ['.coda/workflows', '.github/workflows'].flatMap(directory =>
    readdirSync(new URL(`${directory}/`, root)).map(file => readFileSync(new URL(`${directory}/${file}`, root), 'utf8')));
  const called = new Set(workflows.flatMap(text => text.match(/\b(?:scripts|test)\/[a-z0-9-]+(?:\.test)?\.mjs\b/g) ?? []));
  assert.ok(called.has('scripts/check-workflows.mjs'));
  const { reasons } = repository();
  const [reason, ...rest] = reasons(Object.fromEntries([...called].map(path => [path, 'changed\n'])));
  assert.equal(rest.length, 0);
  // 原因单行有长度上限，逐个单独核对。
  assert.match(reason, /^门禁、稳定面或发布通道改动：/);
  for (const path of called) assert.equal(reasons({ [path]: 'changed\n' }).length, 1, path);
  // 门禁不点名的单测与生成脚本是日常改动。
  assert.deepEqual(reasons({ 'test/address.test.mjs': 'changed\n', 'scripts/sync-work-environment.mjs': 'changed\n' }), []);
});

test('删掉或改名挪走受保护文件，按原路径报出', () => {
  const { reasons } = repository();
  assert.deepEqual(reasons({ '.coda/workflows/protocol-check.bpmn': null, 'elsewhere.bpmn': '<a/>\n' }),
    ['门禁、稳定面或发布通道改动：.coda/workflows/protocol-check.bpmn']);
});

test('大版本、包名与 publishConfig', () => {
  const { reasons } = repository();
  assert.deepEqual(reasons({ 'package.json': manifest({ version: '7.0.0' }) }),
    ['涉及协议包大版本或发布标识变更（需本人确认）：version 6.1.0 → 7.0.0']);
  assert.match(reasons({ 'package.json': manifest({ name: '@other/protocol' }) })[0], /name @coda-console\/protocol → @other\/protocol/);
  assert.match(reasons({ 'package.json': manifest({ publishConfig: { access: 'public', registry: 'https://example.com' } }) })[0], /publishConfig 改了/);
  assert.match(reasons({ 'package.json': '{' })[0], /package\.json 读不出/);
  assert.match(reasons({ 'package.json': null })[0], /package\.json 被删掉/);
});

test('授权契约的结构变化要批准，只改说明不要', () => {
  const { reasons } = repository();
  const grant = 'schemas/protocol/v1/resource-grant.json';
  assert.deepEqual(reasons({ [grant]: definition('coda/resource-grant@1', { title: '换个说明', description: '补充' }) }), []);
  assert.deepEqual(reasons({ [grant]: definition('coda/resource-grant@1', { spec: { type: 'object', properties: { scope: { type: 'string' } } } }) }),
    [`对外授权契约或其校验代码改动：${grant}`]);
  // 名叫 title 的字段是结构，不是说明。
  assert.equal(reasons({ [grant]: definition('coda/resource-grant@1', { spec: { type: 'object', properties: { title: { type: 'string' } } } }) }).length, 1);
  assert.deepEqual(reasons({ 'accord.mjs': '// changed\n' }), ['对外授权契约或其校验代码改动：accord.mjs']);
  assert.deepEqual(reasons({ 'schemas/accord/friend-graph-v2.json': '{}\n' }), ['对外授权契约或其校验代码改动：schemas/accord/friend-graph-v2.json']);
});

test('协议版本演进与删除', () => {
  const { reasons } = repository();
  assert.deepEqual(reasons({ 'schemas/protocol/v1/card-v2.json': definition('coda/card@2') }), ['协议版本演进需要说明，新增：coda/card@2']);
  assert.deepEqual(reasons({ 'schemas/protocol/v1/card.json': definition('coda/card@2') }),
    ['删除或改名协议定义（破坏性变更）：coda/card@1', '协议版本演进需要说明，新增：coda/card@2']);
  assert.deepEqual(reasons({ 'schemas/plugin/views.json': null }), ['删除协议 schema 文件（破坏性变更）：schemas/plugin/views.json']);
  assert.deepEqual(reasons({ 'schemas/protocol/v1/card.json': '{' }),
    ['删除或改名协议定义（破坏性变更）：coda/card@1', '协议定义读不出：schemas/protocol/v1/card.json']);
  // 定义换个文件、协议名不变：只是删了文件。
  assert.deepEqual(reasons({ 'schemas/protocol/v1/card.json': null, 'schemas/protocol/v1/cards.json': definition('coda/card@1') }),
    ['删除协议 schema 文件（破坏性变更）：schemas/protocol/v1/card.json']);
});

test('只看分叉点到待验提交的改动，base 可给引用或留空', () => {
  const { base, commit, candidate, dir } = repository();
  const head = candidate({ 'README.md': 'new\n' });
  commit({ 'AGENTS.md': '目标分支后来改的\n' });
  for (const ref of ['', undefined, 'main', base]) assert.deepEqual(approvalReasons({ base: ref, head }, gitIn(dir)), []);
});

test('head 本地没有时从 origin 取；取不到、base 解析不了、没有共同历史都失败', () => {
  const origin = repository();
  const clone = mkdtempSync(join(tmpdir(), 'approval-check-clone-'));
  temporary.push(clone);
  execFileSync('git', ['clone', '--quiet', origin.dir, clone]);
  origin.git('config', 'uploadpack.allowAnySHA1InWant', 'true');
  const head = origin.candidate({ 'AGENTS.md': 'x\n' });
  assert.deepEqual(approvalReasons({ head }, gitIn(clone)), ['项目约定文档改动：AGENTS.md']);
  assert.throws(() => approvalReasons({ head: '0'.repeat(40) }, gitIn(clone)), /fetch/);
  for (const bad of ['main', head.slice(0, 7), head.toUpperCase(), '', undefined])
    assert.throws(() => approvalReasons({ head: bad }, gitIn(clone)), /40 位小写/);
  assert.throws(() => approvalReasons({ base: 'no-such-branch', head }, gitIn(clone)), /rev-parse/);
  assert.throws(() => approvalReasons({ base: '--all', head }, gitIn(clone)), /rev-parse/);
  origin.git('checkout', '--quiet', '--orphan', 'lonely');
  const orphan = origin.commit({ 'README.md': 'orphan\n' });
  assert.throws(() => approvalReasons({ base: origin.base, head: orphan }, gitIn(origin.dir)), /merge-base/);
});

test('原因单行且不超过 200 字', () => {
  const long = reasonLine('标题', Array.from({ length: 40 }, (_, i) => `.coda/workflows/very-long-name-${i}.bpmn`));
  assert.ok(long.length <= 200);
  assert.match(long, / 等 40 项$/);
  assert.ok(reasonLine('标题', ['x'.repeat(500)]).length <= 200);
  assert.equal(reasonLine('标题', ['a\nb\u2028c']), '标题：a?b?c');
});

test('脚本把结果写成一行步骤输出', () => {
  const { dir, base, candidate } = repository();
  const script = fileURLToPath(new URL('../scripts/approval-check.mjs', import.meta.url));
  const plain = candidate({ 'README.md': 'n\n' }), guarded = candidate({ 'AGENTS.md': 'n\n' });
  // 脚本对自己所在的仓库跑：复制进临时仓库（不提交）再执行。临时目录在 macOS 上经过软链接，另显式经一层软链接调用。
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  writeFileSync(join(dir, 'scripts/run.mjs'), readFileSync(script));
  symlinkSync(join(dir, 'scripts'), join(dir, '.git/linked'));
  const linked = join(dir, '.git/linked/run.mjs');
  const run = (head, entry = join(dir, 'scripts/run.mjs')) => {
    const output = join(dir, '.git', `output-${head}-${entry === linked}`);
    const result = spawnSync(process.execPath, [entry],
      { env: { ...process.env, BASE: base, HEAD_SHA: head, GITHUB_OUTPUT: output }, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(output, 'utf8');
  };
  assert.equal(run(plain), 'approvalReason=\n');
  assert.equal(run(guarded), 'approvalReason=["项目约定文档改动：AGENTS.md"]\n');
  assert.equal(run(guarded, linked), 'approvalReason=["项目约定文档改动：AGENTS.md"]\n');
});
