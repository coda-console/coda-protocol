#!/usr/bin/env node
// 等一个已合入提交的包发到 npm（流程 .coda/workflows/wait-release.bpmn）：发布运行成功，且 registry 上有对应版本的 integrity。
// 发布运行不一定在这个提交上：publish.yml 排队，后来的推送会顶掉还在排队的那次，所以由它的后代提交发布也算。
// 环境变量：COMMIT（40 位小写提交号）、PACKAGES（可选，逗号或空格分隔的包名；留空核验可发布清单在该提交上声明的版本，版本号没变也核验）、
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
const FIELDS = 'databaseId,headSha,headBranch,status,conclusion,event';

const shell = (cmd, args) => spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 16 << 20 });
// 只比主、次、修订号。
const higher = (a, b) => {
  const [x, y] = [a, b].map(version => String(version).split(/[-+]/)[0].split('.').map(Number));
  const at = [0, 1, 2].find(i => x[i] !== y[i]);
  return at !== undefined && x[at] > y[at];
};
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
  // 本地有没有、覆不覆盖本提交：查到过就不会再变，记住它，免得每一轮对上百次运行各起一遍 git。
  const present = new Set(), coverage = new Map();
  const has = sha => present.has(sha) || (git(['cat-file', '-e', `${sha}^{commit}`]).status === 0 && Boolean(present.add(sha)));
  // 只等已合入主分支的提交：没合入的（如开放 PR 的 head）不会触发发布，不能拿别处发出的同版本当回执。
  const fetched = git(['fetch', '--quiet', 'origin', BRANCH]);
  const mainRef = [`origin/${BRANCH}`, BRANCH].find(ref => git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).status === 0);
  if (!mainRef) throw new Error(`读不到主分支 ${BRANCH}`);
  if (!has(commit)) git(['fetch', '--quiet', 'origin', commit]);
  if (!has(commit)) throw new Error(`取不到提交 ${commit}`);
  if (git(['merge-base', '--is-ancestor', commit, mainRef]).status !== 0)
    throw new Error(`提交 ${commit} 还没有合入 ${mainRef}${fetched.status === 0 ? '' : `（git fetch 失败，本地引用可能过时：${why(fetched)}）`}`);
  const manifestAt = (sha, path) => must(['ls-tree', '--name-only', sha, '--', path]).trim()
    ? JSON.parse(must(['cat-file', 'blob', `${sha}:${path}`])) : null;

  const available = MANIFESTS.map(path => ({ path, manifest: manifestAt(commit, path) }))
    .filter(({ manifest }) => manifest && !manifest.private)
    .map(({ path, manifest }) => ({ path, name: manifest.name, version: manifest.version }));
  const wanted = (packages ?? '').split(/[\s,]+/).filter(Boolean);
  const unknown = wanted.filter(name => !available.some(item => item.name === name));
  if (unknown.length) throw new Error(`${commit.slice(0, 7)} 上没有可发布的包 ${unknown.join('、')}；有 ${available.map(item => item.name).join('、') || '（无）'}`);
  // 没点名就核验全部可发布清单在本提交上声明的版本：版本号没变，也要有发布运行与 integrity 为证。
  const targets = wanted.length ? available.filter(item => wanted.includes(item.name)) : available;
  if (!targets.length) {
    log(`${commit.slice(0, 7)} 上没有可发布的包，不用等`);
    return { outcome: 'published', receipts: [] };
  }
  log(`等待发布：${targets.map(item => `${item.name}@${item.version}`).join('、')}`);

  const versions = new Map();
  const versionAt = (sha, path) => {
    const key = `${sha}:${path}`;
    if (!versions.has(key)) {
      let version = null;
      try { version = manifestAt(sha, path)?.version ?? null; } catch {}
      versions.set(key, version);
    }
    return versions.get(key);
  };
  // 一次 gh run list，只留会执行发布任务的运行。
  const listRuns = filter => {
    const listed = run('gh', ['run', 'list', '-R', REPO, '--workflow', WORKFLOW, ...filter, '--json', FIELDS]);
    let runs = null;
    if (listed.status === 0) try { runs = JSON.parse(listed.stdout); } catch {}
    if (!Array.isArray(runs)) return { error: `gh run list 失败：${why(listed)}` };
    return { runs: runs.filter(item => RELEASE_EVENTS.includes(item.event) && item.headBranch === BRANCH && SHA.test(item.headSha)) };
  };
  const covers = item => {
    if (!has(item.headSha)) return false;
    if (!coverage.has(item.headSha))
      coverage.set(item.headSha, item.headSha === commit || git(['merge-base', '--is-ancestor', commit, item.headSha]).status === 0);
    return coverage.get(item.headSha);
  };
  const receipts = new Map(), deadline = now() + timeoutMs;
  let note = '还没有查到发布运行', said = '';
  for (;;) {
    const listed = listRuns(['--branch', BRANCH, '--limit', '100']);
    if (listed.error) note = listed.error;
    else {
      const found = new Map(listed.runs.map(item => [item.databaseId, item]));
      if (listed.runs.some(item => !has(item.headSha))) git(['fetch', '--quiet', 'origin', BRANCH]);
      // 列表只有最近 100 次：某个版本还没有覆盖本提交的同版本运行时，按同版本的提交逐个精确补查。
      const listedCovering = listed.runs.filter(covers);
      const missing = targets.filter(({ path, name, version }) => !receipts.has(name)
        && !listedCovering.some(item => versionAt(item.headSha, path) === version));
      let queryError = null;
      if (missing.length) {
        git(['fetch', '--quiet', 'origin', BRANCH]);
        const later = git(['rev-list', '--ancestry-path', `${commit}..${mainRef}`]);
        const commits = [commit, ...(later.status === 0 ? later.stdout.split('\n').filter(Boolean) : [])];
        for (const sha of commits.filter(sha => missing.some(({ path, version }) => versionAt(sha, path) === version))) {
          const exact = listRuns(['--commit', sha]);
          if (exact.error) queryError = exact.error;
          else for (const item of exact.runs) found.set(item.databaseId, item);
        }
      }
      const runs = [...found.values()];
      // 还说不清覆不覆盖本提交、又可能发得出来的运行，或补查没查成：都先不下「发不出来」的结论。
      const unresolved = queryError !== null
        || runs.some(item => !has(item.headSha) && !(item.status === 'completed' && item.conclusion !== 'success'));
      const covering = runs.filter(covers)
        .sort((a, b) => (b.headSha === commit) - (a.headSha === commit) || a.databaseId - b.databaseId);
      const succeeded = covering.filter(item => item.status === 'completed' && item.conclusion === 'success');

      for (const { path, name, version } of targets) {
        if (receipts.has(name)) continue;
        const spec = `${name}@${version}`, registry = npmIntegrity(spec, run);
        // 会发布这个版本的运行：覆盖本提交，且它那一版清单还是这个版本号。版本已经变了的运行不能充当回执。
        const candidates = covering.filter(item => versionAt(item.headSha, path) === version);
        if (registry.integrity) {
          const source = candidates.find(item => succeeded.includes(item));
          if (source) receipts.set(name, { package: name, version, integrity: registry.integrity, commit, sourceRun: String(source.databaseId) });
          else note = queryError ?? `npm 上已有 ${spec}，但还没有覆盖 ${commit.slice(0, 7)} 且仍是这个版本的成功发布运行`;
          continue;
        }
        if (registry.error) { note = `查不到 npm 上的 ${spec}：${registry.error}`; continue; }
        note = `npm 上还没有 ${spec}`;
        if (unresolved || candidates.some(item => item.status !== 'completed' || item.conclusion === 'success')) continue;
        // 更高的版本已经成功发布过，这个版本才算发不出来了；运行失败还能重跑或补触发（workflow_dispatch），等到超时为止。
        const newer = succeeded.find(item => higher(versionAt(item.headSha, path), version));
        if (newer) throw new Error(`${spec} 没发出来就被更晚的版本顶掉了：运行 ${newer.databaseId}（${newer.headSha.slice(0, 7)}）发的是 ${versionAt(newer.headSha, path)}`);
        const failed = candidates.filter(item => FAILED.includes(item.conclusion)).at(-1);
        if (failed) note = `npm 上还没有 ${spec}，发布运行 ${failed.databaseId}（${failed.headSha.slice(0, 7)}）失败，等重跑或补触发`;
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
