#!/usr/bin/env node
// 这次改动要不要本人批准（流程 .coda/workflows/approval-check.bpmn，挂点 approval）。
// 流程定义和本脚本取自目标分支（调用方在目标分支提交上发起），待验提交只当数据读：这里不执行它里面的任何东西。
// 环境变量：BASE（目标分支提交或引用，留空取 HEAD）、HEAD_SHA（待验提交，40 位小写）。
// 在 $GITHUB_OUTPUT（没有时标准输出）写一行 approvalReason=：没有命中为空，命中是中文原因的 JSON 数组。
import { spawnSync } from 'node:child_process';
import { appendFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SHA = /^[0-9a-f]{40}$/;
// 读原因的一方要求每条单行、不超过 200 字。
const MAX_REASON = 200;

// 路径一律不分大小写：默认的 macOS 文件系统上，换个大小写的同名路径检出后就是同一个文件。
// 工作流直接调用的脚本，和门禁步骤逐个点名运行的单测，都算门禁。
const GATE = /^(?:\.coda\/workflows\/|\.coda\/review\.md$|\.github\/workflows\/|scripts\/(?:approval-check|wait-release|stable-grows|publish-npm|check-workflows)|test\/(?:approval-check|wait-release|stable|validate|vectors|types)\.test\.mjs$)/i;
const CONVENTION = /(?:^|\/)(?:AGENTS|CLAUDE)\.md$|^\.coda\/construction-rules\.md$/i;
// 对外授权：授权、分享接收、好友关系与好友封装访问的契约（只改说明文字不算），以及校验它们的代码（改了就算）。
const AUTH_SCHEMA = /^(?:schemas\/protocol\/v1\/(?:resource-grant|share-receiver)\.json$|schemas\/(?:accord|friend-packaged-access)\/|schemas\/plugin\/friend-[a-z-]+\.json$)/i;
const AUTH_CODE = /^(?:accord|capabilities|friend-packaged-access-v1)\.mjs$/i;
const PROTOCOL_NAME = /^([a-z0-9-]+\/[a-z0-9-]+)@([1-9][0-9]*)$/;

export const gitIn = root => args => spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });

function must(git, args) {
  const result = git(args);
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} 失败：${result.error?.message ?? (result.stderr?.trim() || `退出码 ${result.status}`)}`);
  return result.stdout;
}
const files = (git, args) => must(git, args).split('\0').filter(Boolean);
// 某个提交上一个文件的内容；没有这个文件是 null。
function readAt(git, commit, path) {
  if (!must(git, ['ls-tree', '-z', '--name-only', commit, '--', path])) return null;
  return must(git, ['cat-file', 'blob', `${commit}:${path}`]);
}
const json = text => { try { return JSON.parse(text); } catch { return undefined; } };

// 只比结构：键的顺序、说明文字（title、description、$comment 的字符串值）不算。
const shape = value => Array.isArray(value) ? value.map(shape)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort()
    .filter(key => !(['title', 'description', '$comment'].includes(key) && typeof value[key] === 'string'))
    .map(key => [key, shape(value[key])]))
    : value;
function sameShape(before, after) {
  if (before === null || after === null) return before === after;
  const [a, b] = [json(before), json(after)];
  return a === undefined || b === undefined ? before === after : JSON.stringify(shape(a)) === JSON.stringify(shape(b));
}

export function reasonLine(label, items) {
  const names = items.map(item => item.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, '?'));
  let shown = names.length;
  const text = () => `${label}：${names.slice(0, shown).join('、')}${shown < names.length ? ` 等 ${names.length} 项` : ''}`;
  while (shown > 1 && text().length > MAX_REASON) shown--;
  const out = text();
  return out.length <= MAX_REASON ? out : `${out.slice(0, MAX_REASON - 1)}…`;
}

// 包的大版本与发布标识（名字、publishConfig）的变化。
function releaseChanges(before, after) {
  if (before === after) return [];
  if (before === null) return ['新增 package.json'];
  if (after === null) return ['package.json 被删掉'];
  const [a, b] = [json(before), json(after)];
  if (!a || !b) return ['package.json 读不出'];
  const major = version => /^(\d+)\.\d+\.\d+/.exec(version)?.[1];
  const changes = [];
  if (a.version !== b.version && (major(a.version) === undefined || major(a.version) !== major(b.version)))
    changes.push(`version ${a.version} → ${b.version}`);
  if (a.name !== b.name) changes.push(`name ${a.name} → ${b.name}`);
  if (JSON.stringify(shape(a.publishConfig ?? null)) !== JSON.stringify(shape(b.publishConfig ?? null))) changes.push('publishConfig 改了');
  return changes;
}

// 一个提交上 schemas/protocol 里声明的协议名。
function protocolNames(git, commit) {
  const names = new Set(), unreadable = [];
  for (const file of files(git, ['ls-tree', '-r', '-z', '--name-only', commit, '--', 'schemas/protocol'])) {
    if (!file.endsWith('.json')) continue;
    const data = json(readAt(git, commit, file));
    if (data === undefined) unreadable.push(file);
    else if (typeof data?.name === 'string' && PROTOCOL_NAME.test(data.name)) names.add(data.name);
  }
  return { names, unreadable };
}

export function commits({ base, head }, git) {
  if (!SHA.test(head ?? '')) throw new Error(`head 须是 40 位小写提交号：${JSON.stringify(head ?? '')}`);
  const present = () => git(['cat-file', '-e', `${head}^{commit}`]).status === 0;
  if (!present()) {
    must(git, ['fetch', '--quiet', 'origin', head]);
    if (!present()) throw new Error(`取不到提交 ${head}`);
  }
  const baseCommit = must(git, ['rev-parse', '--verify', '--end-of-options', `${base?.trim() || 'HEAD'}^{commit}`]).trim();
  return { baseCommit, fork: must(git, ['merge-base', baseCommit, head]).trim() };
}

export function approvalReasons({ base, head }, git = gitIn(ROOT)) {
  const { fork } = commits({ base, head }, git);
  // --no-renames：把受保护的文件改名挪走，也要按原路径报出来。
  const paths = files(git, ['diff-tree', '-r', '-z', '--name-only', '--no-renames', fork, head]);
  const reasons = [];
  const report = (label, items) => { if (items.length) reasons.push(reasonLine(label, items)); };

  report('门禁、稳定面或发布通道改动', paths.filter(path => GATE.test(path)));
  report('项目约定文档改动', paths.filter(path => CONVENTION.test(path)));
  report('对外授权契约或其校验代码改动', paths.filter(path => AUTH_CODE.test(path)
    || (AUTH_SCHEMA.test(path) && !sameShape(readAt(git, fork, path), readAt(git, head, path)))));

  if (paths.includes('package.json')) {
    const changes = releaseChanges(readAt(git, fork, 'package.json'), readAt(git, head, 'package.json'));
    if (changes.length) reasons.push(reasonLine('涉及协议包大版本或发布标识变更（需本人确认）', changes));
  }

  const schemas = paths.filter(path => path.startsWith('schemas/'));
  report('删除协议 schema 文件（破坏性变更）', schemas.filter(path => readAt(git, head, path) === null));
  if (schemas.some(path => path.startsWith('schemas/protocol/'))) {
    const before = protocolNames(git, fork), after = protocolNames(git, head);
    const families = new Set([...before.names].map(name => PROTOCOL_NAME.exec(name)[1]));
    report('删除或改名协议定义（破坏性变更）', [...before.names].filter(name => !after.names.has(name)).sort());
    // 全新协议的 @1 是普通新增；同一协议的另一个版本，或一上来就是 @2 以上的，要说明。
    report('协议版本演进需要说明，新增', [...after.names].filter(name => {
      const [, family, major] = PROTOCOL_NAME.exec(name);
      return !before.names.has(name) && (Number(major) > 1 || families.has(family));
    }).sort());
    report('协议定义读不出', after.unreadable.filter(path => schemas.includes(path)));
  }
  return reasons;
}

function main() {
  const reasons = approvalReasons({ base: process.env.BASE, head: process.env.HEAD_SHA });
  const output = `approvalReason=${reasons.length ? JSON.stringify(reasons) : ''}\n`;
  console.log(reasons.length ? `要本人批准：\n${reasons.join('\n')}` : '没有命中本仓的保护规则');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
  else process.stdout.write(output);
}

// 按真实路径比：检出目录经过软链接时字面路径对不上，main 不跑就什么结论都没写出来。
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
