// The wire schemas stay portable. Resolve them lazily so importing /validate for
// plugin manifests doesn't load the HTTP examples or compile client validators.
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual as equal } from 'node:util';
import Ajv from 'ajv/dist/2020.js';

const read = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
let validators;
function compile() {
  const common = read('common.schema.json');
  const ajv = new Ajv({ strict: true, allowUnionTypes: true, ownProperties: true }).addSchema(common);
  const def = name => ajv.getSchema(common.$id + '#/$defs/' + name);
  const { operations } = read('http.json');
  const operation = id => operations.find(op => op.id === id);
  const calls = operation('work-environments');
  return {
    submissionRecord: def('submissionRecord'), message: def('environmentMessageTarget'), agentRef: def('agentRef'),
    environmentSpec: def('environmentSpec'), environmentStatus: def('environmentStatus'),
    threadRow: def('threadRow'), threadDetail: ajv.compile(operation('thread-detail').response.schema),
    request: ajv.compile(operation('submissions').request.schema),
    call: ajv.compile(calls.request.schema), response: ajv.compile(calls.response.schema),
    push: ajv.compile(read('push-payload.schema.json')),
    listing: ajv.compile(read('../vectors/composer-protocol.schema.json')),
    binding: ajv.compile(read('../schemas/protocol/v1/local-sealed-binding.json')),
    runtime: ajv.compile(read('../schemas/protocol/v1/agent-runtime.json').spec),
  };
}
function shape(name, value) {
  const check = (validators ??= compile())[name];
  if (check(value)) return null;
  const [{ instancePath, message }] = check.errors;
  return name + instancePath + ' ' + message;
}

const draft = ref => 'new-work:' + ref.holder + ':' + ref.id;
const withDefaults = target => target.kind === 'thread' ? { open: true, ...target } : target;
function ownerProblem(ref, { holder, workEnvironment }) {
  if (workEnvironment !== undefined && !equal(ref, workEnvironment)) return 'workEnvironment 与已知归属不符';
  if (ref && holder !== undefined && ref.holder !== holder) return 'workEnvironment.holder 与持有机不符';
  return null;
}

// A message alone cannot identify a sealed thread. Supply the resolved
// workEnvironment, threadId and agentRef on continuation, after deduplication.
function targetProblem({ composer, defaultTarget: target, agent }, ref, context) {
  const problem = ownerProblem(ref, context) || shape('agentRef', agent.agent);
  if (problem) return problem;
  if (context.agentRef !== undefined && agent.agent !== context.agentRef) return 'agent.agent 与选定实例不符';
  if (target.workEnvironment) {
    if (context.threadId != null || composer !== draft(ref) || !equal(target.workEnvironment, ref))
      return '环境草稿键、目标或归属不符';
    if (target.runtime.holder !== ref.holder || (context.runtime && !equal(target.runtime, context.runtime)))
      return 'defaultTarget.runtime 与持有机或选定运行时不符';
  } else {
    if (shape('message', target) || /^new(-work)?:/.test(composer) || target.thread !== composer ||
        (context.threadId !== undefined && context.threadId !== composer)) return '净室续投只能发给原会话';
  }
  return null;
}

export function submissionRequestProblem(request, context = {}) {
  const problem = shape('request', request);
  if (problem) return problem;
  const ref = request.defaultTarget.workEnvironment ?? context.workEnvironment;
  if (!ref) return null;
  if (Object.hasOwn(request, 'trigger')) return '净室提交不能触发模式';
  return targetProblem(request, ref, context);
}

// POST, GET and composer listings all pass through here, including pending
// records that have no result to compare yet. Context comes from the caller.
export function submissionRecordProblem(record, context = {}) {
  const problem = shape('submissionRecord', record);
  if (problem) return problem;
  const { id, spec, status } = record, { request, requestId } = context;
  if ((requestId !== undefined && id !== requestId) || (request && id !== request.requestId))
    return '提交 ID 与 requestId 不符';
  const ref = spec.workEnvironment;
  if (!ref) return request?.defaultTarget?.workEnvironment ? '缺少工作环境归属' : ownerProblem(ref, context);
  const target = spec.defaultTarget;
  const mismatch = targetProblem(spec, ref, context);
  if (mismatch) return mismatch;
  if (spec.thread !== null && spec.thread !== spec.composer) return 'spec.thread 与输入框不符';
  if (request) {
    const invalid = submissionRequestProblem(request, { ...context, workEnvironment: ref });
    if (invalid) return invalid;
    if (spec.composer !== request.composer || !equal(withDefaults(target), withDefaults(request.defaultTarget)) || !equal(spec.agent, request.agent))
      return '冻结的输入框、目标或实例与原请求不符';
  }
  for (const result of status.results) {
    if (result.requestId !== id) return '结果 requestId 与提交 ID 不符';
    if (!equal(result.workEnvironment, ref)) return '结果 workEnvironment 与冻结归属不符';
    if (!equal(result.target, target)) return '结果 target 与冻结目标不符';
    if (result.state === 'done' && spec.thread !== null && result.thread !== spec.thread) return '续投结果指向其他会话';
  }
  return null;
}

export function composerListingProblem(listing, { holder } = {}) {
  const problem = shape('listing', listing);
  if (problem) return problem;
  for (const { id, spec: { workEnvironment: ref } } of listing['coda/composer@1']) {
    if (ref && (id !== draft(ref) || ownerProblem(ref, { holder }))) return '环境输入框 ID 与归属不符';
  }
  for (const record of listing['coda/submission@1']) {
    const invalid = submissionRecordProblem(record, { holder });
    if (invalid) return invalid;
  }
  return null;
}

export function workEnvironmentCallProblem(request, response, { holder, fresh = false } = {}) {
  const problem = shape('call', request);
  if (problem) return problem;
  const { operation, record, input } = request;
  if ((holder !== undefined && holder !== record.id) || ownerProblem(input.workEnvironment, { holder: record.id }))
    return '调用目标与持有机不符';
  if (response === undefined) return null;
  const invalid = shape('response', response);
  if (invalid) return invalid;
  const { result } = response;
  if ((operation === 'list-work-environments') !== Array.isArray(result.environments)) return '环境操作与回包类型不符';
  // Replaying configure may read back a later revision of the same record.
  if (fresh && operation === 'configure-work-environment' &&
      (!equal(result.spec, input.spec) || !equal(result.status, input.status ?? { state: 'active' })))
    return '首次保存的环境配置或状态不符';
  const ids = new Set();
  for (const row of result.environments ?? [result]) {
    const mismatch = ownerProblem(row.workEnvironment, { holder: record.id, workEnvironment: input.workEnvironment });
    if (mismatch) return mismatch;
    if (ids.has(row.workEnvironment.id)) return '重复的环境 ID';
    ids.add(row.workEnvironment.id);
    const runtimes = new Set();
    for (const { runtime } of row.runtimes) {
      if (runtime.holder !== record.id || runtimes.has(runtime.id)) return '候选运行时跨机或重复';
      runtimes.add(runtime.id);
    }
  }
  return null;
}

export function threadRowProblem(row, context = {}) {
  return shape('threadRow', row) || ownerProblem(row.workEnvironment, context) ||
    (context.threadId !== undefined && row.id !== context.threadId ? '会话 ID 不符' : null);
}

export function threadDetailProblem(detail, context = {}) {
  return shape('threadDetail', detail) || threadRowProblem(detail.thread, context);
}

export function pushPayloadProblem(payload, context = {}) {
  const problem = shape('push', payload);
  if (problem) return problem;
  const { reply, machineID } = payload;
  const mismatch = ownerProblem(reply?.workEnvironment, context);
  if (mismatch || !reply?.workEnvironment) return mismatch;
  if (machineID !== reply.workEnvironment.holder) return '推送 machineID 与环境持有机不符';
  if (reply.kind === 'request') {
    const { id, threadId, turnId } = reply.request;
    if (id !== reply.id || (threadId !== undefined && threadId !== (reply.targetThreadID || payload.threadID)) ||
        (turnId !== undefined && (turnId ?? '') !== reply.turnId)) return '推送卡片 ID、会话或轮次不符';
  }
  return null;
}

// Check a proposed execution against holder-local records. Historical
// bindings and catalog reports are independently readable while offline.
export function localSealedExecutionProblem(binding, { holder, environment, runtime, agent } = {}) {
  const problem = shape('binding', binding) || shape('runtime', runtime?.spec) ||
    shape('environmentSpec', environment?.spec) || shape('environmentStatus', environment?.status);
  if (problem) return problem;
  const { spec, provider } = runtime;
  if (ownerProblem(environment.workEnvironment, { holder }) || binding.provider.machine !== holder ||
      binding.target !== runtime.id || binding.provider.plugin !== provider ||
      !spec.nativeAgent || binding.agentRef !== 'coda://agents/' + spec.nativeAgent || binding.agent !== spec.agent ||
      agent?.id !== spec.nativeAgent || agent.provider !== 'coda' || agent.spec?.plugin !== provider || agent.spec?.agent !== spec.agent)
    return '绑定与本机运行时、提供方或 Agent 实例不符';
  if (environment?.status?.state !== 'active' || !spec.capabilities || !spec.readiness ||
      (environment.spec.minimumIsolation === 'os-sandbox' && spec.capabilities.isolation !== 'os-sandbox'))
    return '工作环境或运行时隔离条件不满足';
  const { installed, published, credentials, catalog } = spec.readiness;
  return installed && published && credentials.state === 'ready' && catalog.state === 'ready' ? null : '运行时尚未就绪';
}
