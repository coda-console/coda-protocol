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
    workEnvironmentRef: def('workEnvironmentRef'),
    environmentSpec: def('environmentSpec'), environmentStatus: def('environmentStatus'),
    threadRow: def('threadRow'), threadDetail: ajv.compile(operation('thread-detail').response.schema),
    request: ajv.compile(operation('submissions').request.schema),
    call: ajv.compile(calls.request.schema), response: ajv.compile(calls.response.schema),
    push: ajv.compile(read('push-payload.schema.json')),
    listing: def('composerListing'),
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
// Absence of a trusted reference permits only a structural check. An expected
// environment applies even when the wire value looks like a directory record.
function ownerProblem(ref, context) {
  const { holder, workEnvironment } = context;
  if (Object.hasOwn(context, 'workEnvironment')) {
    if (shape('workEnvironmentRef', workEnvironment)) return '可信上下文缺少有效的 workEnvironment';
    if (!equal(ref, workEnvironment)) return 'workEnvironment 与已知归属不符';
  }
  if (ref && holder !== undefined && ref.holder !== holder) return 'workEnvironment.holder 与持有机不符';
  return null;
}

// A message alone cannot identify a sealed thread. Supply the resolved
// workEnvironment and threadId after deduplication. For receipts, selection
// fields describe the original submission, never the latest thread binding.
function targetProblem({ composer, defaultTarget: target, agent }, ref, context) {
  const problem = shape('agentRef', agent.agent);
  if (problem) return problem;
  const expectedAgent = target.nextRuntime ? context.nextAgentRef : context.agentRef;
  if (expectedAgent !== undefined && agent.agent !== expectedAgent) return 'agent.agent 与选定实例不符';
  if (target.workEnvironment) {
    if (context.threadId != null || composer !== draft(ref) || !equal(target.workEnvironment, ref))
      return '环境草稿键、目标或归属不符';
    if (target.runtime.holder !== ref.holder || (context.runtime && !equal(target.runtime, context.runtime)))
      return 'defaultTarget.runtime 与持有机或选定运行时不符';
  } else {
    if (target.nextRuntime && target.nextRuntime.holder !== ref.holder) return 'nextRuntime 与环境持有机不符';
    if (context.nextRuntime !== undefined && !equal(target.nextRuntime, context.nextRuntime))
      return 'nextRuntime 与选定运行时不符';
    if (shape('message', target) || /^new(-work)?:/.test(composer) || target.thread !== composer ||
        (context.threadId !== undefined && context.threadId !== composer)) return '净室续投只能发给原会话';
  }
  return null;
}

export function submissionRequestProblem(request, context = {}) {
  const problem = shape('request', request);
  if (problem) return problem;
  const ref = request.defaultTarget.workEnvironment ?? context.workEnvironment;
  const mismatch = ownerProblem(ref, context);
  if (mismatch) return mismatch;
  if (!ref) return request.defaultTarget.nextRuntime ? '切换运行时需要已知的工作环境' : null;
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
  const ownership = ownerProblem(ref, context);
  if (ownership) return ownership;
  if (!ref) return request?.defaultTarget?.workEnvironment || request?.defaultTarget?.nextRuntime ? '缺少工作环境归属' : null;
  const target = spec.defaultTarget;
  // A first submission has no thread at acceptance. On a thread-scoped
  // history read, only its successful result can prove which thread it opened.
  if (spec.thread === null && context.threadId != null && status.results[0]?.thread !== context.threadId)
    return '首投结果与已知会话不符';
  const accepted = spec.thread === null ? { ...context, threadId: null } : context;
  const mismatch = targetProblem(spec, ref, accepted);
  if (mismatch) return mismatch;
  if (spec.thread !== null && spec.thread !== spec.composer) return 'spec.thread 与输入框不符';
  if (request) {
    const invalid = submissionRequestProblem(request, { ...accepted, workEnvironment: ref });
    if (invalid) return invalid;
    const expected = spec.thread === null ? { open: true, ...request.defaultTarget } : request.defaultTarget;
    if (spec.composer !== request.composer || !equal(target, expected) || !equal(spec.agent, request.agent))
      return '冻结的输入框、目标或实例与原请求不符';
    if (spec.text !== request.text || !equal(spec.attachments, request.attachments ?? []) || !equal(spec.quotes, request.quotes ?? []))
      return '冻结的正文、附件或引用与原请求不符';
    if (status.clearedDraftRevision !== null &&
        (request.draftRevision === undefined || status.clearedDraftRevision !== request.draftRevision + 1))
      return '清除后的草稿版本与原请求不符';
  }
  for (const result of status.results) {
    if (result.requestId !== id) return '结果 requestId 与提交 ID 不符';
    if (!equal(result.workEnvironment, ref)) return '结果 workEnvironment 与冻结归属不符';
    if (!equal(result.target, target)) return '结果 target 与冻结目标不符';
    if (result.state === 'done' && spec.thread !== null && result.thread !== spec.thread) return '续投结果指向其他会话';
  }
  return null;
}

export function composerListingProblem(listing, context = {}) {
  const problem = shape('listing', listing);
  if (problem) return problem;
  for (const { id, spec: { workEnvironment: ref } } of listing['coda/composer@1']) {
    if (ownerProblem(ref, context) || (ref && id !== draft(ref))) return '环境输入框 ID 与归属不符';
  }
  for (const record of listing['coda/submission@1']) {
    const invalid = submissionRecordProblem(record, context);
    if (invalid) return invalid;
  }
  return null;
}

function pluginsProblem({ plugins = [] }, configurations) {
  if (new Set(plugins.map(item => item.plugin)).size !== plugins.length) return '重复的环境插件 ID';
  if (plugins.some(({ source }) => source.kind === 'git' && !URL.canParse(source.repo))) return 'Git 仓库地址无效';
  if (configurations && (configurations.length !== plugins.length ||
      configurations.some(({ plugin, source }, i) => plugin !== plugins[i].plugin || !equal(source, plugins[i].source))))
    return '插件配置与环境绑定的顺序或来源不符';
  return null;
}

function secretsProblem({ spec, secrets = [], clearSecrets = [] }) {
  const addresses = new Set();
  for (const { plugin, key, row = '', column = '' } of [...secrets, ...clearSecrets]) {
    if (!spec.plugins?.some(item => item.plugin === plugin)) return '密文引用了未绑定的插件';
    const address = JSON.stringify([plugin, key, row, column]);
    if (addresses.has(address)) return '密文地址重复或写入与清除冲突';
    addresses.add(address);
  }
  return null;
}

export function workEnvironmentCallProblem(request, response, context = {}) {
  const problem = shape('call', request);
  if (problem) return problem;
  const { operation, record, input } = request;
  const { holder, fresh = false } = context;
  if ((holder !== undefined && holder !== record.id) || ownerProblem(input.workEnvironment, { ...context, holder: record.id }))
    return '调用目标与持有机不符';
  if (operation === 'configure-work-environment') {
    const invalid = pluginsProblem(input.spec) || secretsProblem(input);
    if (invalid) return invalid;
  }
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
    const mismatch = ownerProblem(row.workEnvironment, { holder: record.id }) ||
      pluginsProblem(row.spec, row.pluginConfigurations);
    if (mismatch) return mismatch;
    if (input.workEnvironment && !equal(row.workEnvironment, input.workEnvironment)) return '返回的环境与调用目标不符';
    if (ids.has(row.workEnvironment.id)) return '重复的环境 ID';
    ids.add(row.workEnvironment.id);
    const runtimes = new Set();
    for (const { runtime, available, models, defaultModel } of row.runtimes) {
      if (runtime.holder !== record.id || runtimes.has(runtime.id)) return '候选运行时跨机或重复';
      if (available && models?.length && defaultModel && !models.some(model => model.id === defaultModel))
        return '候选默认模型不在模型目录中';
      runtimes.add(runtime.id);
    }
  }
  return null;
}

export function threadRowProblem(row, context = {}) {
  return shape('threadRow', row) || ownerProblem(row.workEnvironment, context) ||
    (row.runtime && row.runtime.holder !== row.workEnvironment.holder ? '会话运行时与环境持有机不符' : null) ||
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
  const targetThreadId = reply.targetThreadID || payload.threadID;
  if (context.threadId !== undefined && targetThreadId !== context.threadId) return '推送目标会话不符';
  if (reply.kind === 'request') {
    const { id, threadId, turnId } = reply.request;
    if (id !== reply.id || (threadId !== undefined && threadId !== targetThreadId) ||
        (turnId !== undefined && (turnId ?? '') !== reply.turnId)) return '推送卡片 ID、会话或轮次不符';
  }
  return null;
}

export function workEnvironmentRequirementsProblem(spec, capabilities) {
  const { minimumIsolation, requires = {} } = spec;
  const isolation = ['app-sealed', 'os-sandbox'];
  const reload = ['session-locked', 'cold-reload', 'dynamic'];
  const floor = Math.max(isolation.indexOf(minimumIsolation), isolation.indexOf(requires.isolation));
  if (isolation.indexOf(capabilities?.isolation) < floor) return '运行时隔离级别不足';
  if (reload.indexOf(capabilities?.mcpReload) < reload.indexOf(requires.mcpReload)) return '运行时 MCP 重载能力不足';
  if (requires.systemPrompt && capabilities.systemPrompt !== true) return '运行时不支持系统提示词';
  for (const key of ['imageInput', 'imageToolResult']) {
    if (requires.modalities?.[key] && capabilities.modalities?.[key] !== true) return '运行时不支持 ' + key;
  }
  return null;
}

// Check a proposed execution against holder-local records. Historical
// bindings and catalog reports are independently readable while offline.
export function localSealedExecutionProblem(binding, context = {}) {
  const { holder, environment, runtime, agent } = context;
  const problem = shape('binding', binding) || shape('runtime', runtime?.spec) ||
    shape('environmentSpec', environment?.spec) || shape('environmentStatus', environment?.status);
  if (problem) return problem;
  const { spec, provider } = runtime;
  const ref = environment.workEnvironment ?? { kind: environment.kind, id: environment.id, holder };
  if (shape('workEnvironmentRef', ref) || ownerProblem(ref, context) ||
      (environment.id !== undefined && environment.id !== ref.id) ||
      (environment.kind !== undefined && environment.kind !== ref.kind) || binding.provider.machine !== holder ||
      binding.target !== runtime.id || binding.provider.plugin !== provider ||
      !spec.nativeAgent || binding.agentRef !== 'coda://agents/' + spec.nativeAgent || binding.agent !== spec.agent ||
      agent?.id !== spec.nativeAgent || agent.provider !== 'coda' || agent.spec?.plugin !== provider || agent.spec?.agent !== spec.agent)
    return '绑定与本机运行时、提供方或 Agent 实例不符';
  if (environment.status.state !== 'active' || !spec.capabilities || !spec.readiness)
    return '工作环境未启用或运行时缺少能力或就绪状态';
  const invalid = pluginsProblem(environment.spec) || workEnvironmentRequirementsProblem(environment.spec, spec.capabilities);
  if (invalid) return invalid;
  const { installed, published, credentials, catalog } = spec.readiness;
  return installed && published && credentials.state === 'ready' && catalog.state === 'ready' ? null : '运行时尚未就绪';
}
