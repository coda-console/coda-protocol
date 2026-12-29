#!/usr/bin/env node
// 等一个已合入提交的包发到 npm（流程 .coda/workflows/wait-release.bpmn）：发布运行成功，且 registry 上有对应版本的 integrity。
// 发布运行不一定在这个提交上：publish.yml 排队，后来的推送会顶掉还在排队的那次，所以由它的后代提交发布也算。
// 环境变量：COMMIT（40 位小写提交号）、PACKAGES（可选，逗号或空格分隔的包名；留空取版本号相对上一个提交变了的包）、
// WAIT_RELEASE_INTERVAL_MS（默认 10000）、WAIT_RELEASE_TIMEOUT_MS（默认 600000）。
// 在 $GITHUB_OUTPUT（没有时标准输出）写 outcome=published 与 receipts=<JSON 数组>。
import { spawnSync } from 'node:child_process';
import { appendFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const REGISTRY = 'https://registry.npmjs.org';
const REPO = 'coda-console/coda-protocol';
const WORKFLOW = 'publish.yml';
const BRANCH = 'main';
// scripts/publish-npm.mjs 发布的清单。
export const MANIFESTS = ['package.json'];

const SHA = /^[0-9a-f]{40}$/;
// 别的事件（如 pull_request）与别的分支上的运行就算成功，也没有执行发布任务。
const RELEASE_EVENTS = ['push', 'workflow_dispatch'];
const FAILED = ['failure', 'timed_out', 'startup_failure'];

const shell = (cmd, args) => spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 16 << 20 });
const why = result => result.error?.message ?? (result.stderr?.trim() || result.stdout?.trim() || `退出码 ${result.status}`);

// { integrity } | { absent: true }（registry 上没有这个版本）| { error }（查不到，不能当作没有）。
export function npmIntegrity(spec, run = shell) {
  let last;
  // 环境里的 .npmrc 可能把这个作用域指向私有源，查不到时再直接问公网源。
  for (const extra of [[], [`--@coda-console:registry=${REGISTRY}`]]) {
    const result = run('npm', ['view', spec, 'dist.integrity', '--json', '--prefer-online', ...extra]);
    let value;
    try { value = result.stdout?.trim() ? JSON.parse(result.stdout) : null; } catch {}
    if (result.status === 0 && typeof value === 'string' && value.startsWith('sha512-')) return { integrity: value };
    last = (result.status === 0 && value === null) || value?.error?.code === 'E404' ? { absent: true } : { error: why(result) };
  }
  return last;
}

export async function waitRelease({ commit, packages = '' }, {
  run = shell, sleep = ms => new Promise(done => setTimeout(done, ms)), now = Date.now,
  intervalMs = 10_000, timeoutMs = 600_000, log = console.log,
} = {}) {
  if (!SHA.test(commit ?? '')) throw new Error(`commit 须是 40 位小写提交号：${JSON.stringify(commit ?? '')}`);
  const git = args => run('git', args);
  const must = args => {
    const result = git(args);
    if (result.status !== 0) throw new Error(`git ${args.join(' ')} 失败：${why(result)}`);
    return result.stdout;
  };
  const has = sha => git(['cat-file', '-e', `${sha}^{commit}`]).status === 0;
  if (!has(commit)) {
    git(['fetch', '--quiet', 'origin', BRANCH]);
    if (!has(commit)) git(['fetch', '--quiet', 'origin', commit]);
    if (!has(commit)) throw new Error(`取不到提交 ${commit}`);
  }
  const manifestAt = (sha, path) => must(['ls-tree', '--name-only', sha, '--', path]).trim()
    ? JSON.parse(must(['cat-file', 'blob', `${sha}:${path}`])) : null;

  const available = MANIFESTS.map(path => ({ path, manifest: manifestAt(commit, path) }))
    .filter(({ manifest }) => manifest && !manifest.private)
    .map(({ path, manifest }) => ({ path, name: manifest.name, version: manifest.version }));
  const wanted = (packages ?? '').split(/[\s,]+/).filter(Boolean);
  let targets;
  if (wanted.length) {
    const unknown = wanted.filter(name => !available.some(item => item.name === name));
    if (unknown.length) throw new Error(`${commit.slice(0, 7)} 上没有可发布的包 ${unknown.join('、')}；有 ${available.map(item => item.name).join('、') || '（无）'}`);
    targets = available.filter(item => wanted.includes(item.name));
  } else {
    const parent = git(['rev-parse', '--verify', '--quiet', `${commit}^`]);
    targets = parent.status === 0
      ? available.filter(item => manifestAt(parent.stdout.trim(), item.path)?.version !== item.version) : available;
  }
  if (!targets.length) {
    log(`${commit.slice(0, 7)} 没有改可发布包的版本号，不用等`);
    return { outcome: 'published', receipts: [] };
  }
  log(`等待发布：${targets.map(item => `${item.name}@${item.version}`).join('、')}`);

  const versionAt = (sha, path) => { try { return manifestAt(sha, path)?.version ?? null; } catch { return null; } };
  const receipts = new Map(), deadline = now() + timeoutMs;
  let note = '还没有查到发布运行', said = '';
  for (;;) {
    const listed = run('gh', ['run', 'list', '-R', REPO, '--workflow', WORKFLOW, '--limit', '30',
      '--json', 'databaseId,headSha,headBranch,status,conclusion,event']);
    let runs = null;
    if (listed.status === 0) try { runs = JSON.parse(listed.stdout); } catch {}
    if (!Array.isArray(runs)) note = `gh run list 失败：${why(listed)}`;
    else {
      runs = runs.filter(item => RELEASE_EVENTS.includes(item.event) && item.headBranch === BRANCH && SHA.test(item.headSha));
      if (runs.some(item => !has(item.headSha))) git(['fetch', '--quiet', 'origin', BRANCH]);
      // 还说不清覆不覆盖本提交、又可能发得出来的运行：有它就先不下「发不出来」的结论。
      const unresolved = runs.some(item => !has(item.headSha) && !(item.status === 'completed' && item.conclusion !== 'success'));
      const covering = runs.filter(item => has(item.headSha)
        && (item.headSha === commit || git(['merge-base', '--is-ancestor', commit, item.headSha]).status === 0))
        .sort((a, b) => (b.headSha === commit) - (a.headSha === commit) || a.databaseId - b.databaseId);
      const succeeded = covering.filter(item => item.status === 'completed' && item.conclusion === 'success');

      for (const { path, name, version } of targets) {
        if (receipts.has(name)) continue;
        const spec = `${name}@${version}`, found = npmIntegrity(spec, run);
        // 会发布这个版本的运行：覆盖本提交，且它那一版清单还是这个版本号。
        const candidates = covering.filter(item => versionAt(item.headSha, path) === version);
        if (found.integrity) {
          const source = candidates.find(item => succeeded.includes(item)) ?? succeeded[0];
          if (source) receipts.set(name, { package: name, version, integrity: found.integrity, commit, sourceRun: String(source.databaseId) });
          else note = `npm 上已有 ${spec}，但还没有覆盖 ${commit.slice(0, 7)} 的成功发布运行`;
          continue;
        }
        if (found.error) { note = `查不到 npm 上的 ${spec}：${found.error}`; continue; }
        note = `npm 上还没有 ${spec}`;
        if (unresolved || candidates.some(item => item.status !== 'completed' || item.conclusion === 'success')) continue;
        const failed = candidates.filter(item => FAILED.includes(item.conclusion)).at(-1);
        if (failed) throw new Error(`发布运行 ${failed.databaseId}（${failed.headSha.slice(0, 7)}）失败，没有别的运行能发出 ${spec}，npm 上也没有它`);
        const newer = succeeded.find(item => { const other = versionAt(item.headSha, path); return other && other !== version; });
        if (newer) throw new Error(`${spec} 没发出来就被更晚的版本顶掉了：运行 ${newer.databaseId}（${newer.headSha.slice(0, 7)}）发的是 ${versionAt(newer.headSha, path)}`);
      }
    }
    if (receipts.size === targets.length) return { outcome: 'published', receipts: targets.map(item => receipts.get(item.name)) };
    if (now() >= deadline) throw new Error(`等了 ${Math.round(timeoutMs / 1000)} 秒还没等到发布：${note}`);
    if (note !== said) log(said = note);
    await sleep(Math.min(intervalMs, Math.max(0, deadline - now())));
  }
}

async function main() {
  const { outcome, receipts } = await waitRelease({ commit: process.env.COMMIT, packages: process.env.PACKAGES }, {
    intervalMs: Number(process.env.WAIT_RELEASE_INTERVAL_MS) || undefined,
    timeoutMs: Number(process.env.WAIT_RELEASE_TIMEOUT_MS) || undefined,
  });
  const output = `outcome=${outcome}\nreceipts=${JSON.stringify(receipts)}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
  process.stdout.write(output);
}

// 按真实路径比：检出目录经过软链接时字面路径对不上，main 不跑就什么结论都没写出来。
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
