// The wire schemas stay portable. Resolve them lazily so importing /validate for
// plugin manifests doesn't load the HTTP examples or compile client validators.
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual as equal } from 'node:util';
import Ajv from 'ajv/dist/2020.js';
import { environmentOpenProblem, environmentOpenRecordProblem } from './work-environment-v4.mjs';

const read = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
let validators;
function compile() {
  const common = read('common.schema.json');
  const ajv = new Ajv({ strict: true, allowUnionTypes: true, ownProperties: true }).addSchema(common);
  const def = name => ajv.getSchema(common.$id + '#/$defs/' + name);
  const { operations } = read('http.json');
  const operation = id => operations.find(op => op.id === id);
  const calls = operation('work-environments');
  // Compiled as the host compiles a protocol's schemas.
  const host = new Ajv({ allErrors: true, addUsedSchema: false, strict: true, strictTypes: false, strictRequired: false, allowUnionTypes: true });
  const { spec, status } = read('../schemas/protocol/v1/work-environment.json'), { $defs } = spec, execution = $defs.execution.properties;
  return {
    submissionRecord: def('submissionRecord'), message: def('environmentMessageTarget'), agentRef: def('agentRef'),
    workEnvironmentRef: def('workEnvironmentRef'),
    threadRow: def('threadRow'), threadDetail: ajv.compile(operation('thread-detail').response.schema),
    changes: ajv.compile(operation('changes').response.schema),
    ...Object.fromEntries(['thread-children', 'thread-archives', 'thread-history', 'thread-history-process', 'thread-item', 'thread-draft-save']
      .map(id => [id, ajv.compile(operation(id).response.schema)])),
    // The session writes and what a preset session answers on each (http.json operation.preset).
    writes: Object.fromEntries(operations.filter(op => op.preset).map(({ id, response, preset }) => [id, {
      route: ajv.compile(response.schema), response: preset.response && ajv.compile(preset.response),
      refusal: preset.refusal && ajv.compile(preset.refusal),
    }])),
    errorBody: def('errorBody'),
    request: ajv.compile(operation('submissions').request.schema), presetRequest: def('presetSubmissionRequest'),
    sealedKeys: new Set(common.$defs.presetSealedKeys.enum),
    call: ajv.compile(calls.request.schema), response: ajv.compile(calls.response.schema),
    push: ajv.compile(read('push-payload.schema.json')),
    listing: def('composerListing'),
    binding: ajv.compile(read('../schemas/protocol/v1/local-sealed-binding.json')),
    runtime: ajv.compile(read('../schemas/protocol/v1/agent-runtime.json').spec),
    blueprint: ajv.compile(read('../schemas/protocol/v1/work-environment-blueprint.json')),
    spec: host.compile(spec), status: host.compile(status),
    // What local execution reads of an environment, in the record's own forms.
    environment: host.compile({
      $defs, type: 'object', additionalProperties: false, required: ['state', 'minimumIsolation'],
      properties: { state: status.properties.state, minimumIsolation: { $ref: '#/$defs/isolation' }, requires: { $ref: '#/$defs/requires' } },
    }),
    // What one record can hold once every slot of a blueprint is bound.
    capacity: {
      operations: execution.capabilities.properties.allowedOperations.maxItems,
      settings: execution.settings.additionalProperties.maxProperties,
    },
  };
}
function shape(name, value, check = (validators ??= compile())[name]) {
  if (check(value)) return null;
  const [{ instancePath, message }] = check.errors;
  return name + instancePath + ' ' + message;
}

// A session opened in a coda/work-environment@4 environment (./work-environment-v4.mjs), which is asked nothing of @3's.
const opening = target => target !== null && typeof target === 'object' && Object.hasOwn(target, 'environmentId');
const draft = ref => 'new-work:' + ref.holder + ':' + ref.id;
// Whether two references name one environment. One of coda/work-environment@2 is the @3 one of its ID. One of @1 has an old ID of its
// own: `legacy` maps those to the environments' IDs now ({ [legacy.environmentId]: id }, of the environments as listed); not in it, an
// @1 reference names only itself. Nothing rewrites a reference as it was sent or kept: they are only compared by this.
export function sameWorkEnvironment(a, b, legacy = {}) {
  const now = ref => ref.kind !== 'coda/work-environment@1' ? ref.id : Object.hasOwn(legacy, ref.id) ? legacy[ref.id] : ref.kind + ':' + ref.id;
  return a.holder === b.holder && now(a) === now(b);
}
// Absence of a trusted reference permits only a structural check. An expected
// environment applies even when the wire value looks like a directory record.
function ownerProblem(ref, context) {
  const { holder, workEnvironment } = context;
  if (Object.hasOwn(context, 'workEnvironment')) {
    if (shape('workEnvironmentRef', workEnvironment)) return '可信上下文缺少有效的 workEnvironment';
    if (!ref || shape('workEnvironmentRef', ref) || !sameWorkEnvironment(ref, workEnvironment, context.legacy)) return 'workEnvironment 与已知归属不符';
  }
  if (ref && holder !== undefined && ref.holder !== holder) return 'workEnvironment.holder 与持有机不符';
  return null;
}

// The one text a preset environment or session answers a request carrying
// execution fields with, whatever they hold: it echoes no value.
const PRESET_REFUSAL = '该助手不接受运行配置参数';
// Execution fields a preset projection never shows and a preset request never
// carries, at any depth: the keys of presetSealedKeys and runtime references.
// Subtrees at the JSON Pointers in `skipped` are not looked into; `/*` skips
// every top-level member, so only the top-level keys are looked at.
function exposed(value, skipped = [], pointer = '') {
  if (value === null || typeof value !== 'object' || skipped.includes(pointer) ||
      (skipped.includes('/*') && pointer.lastIndexOf('/') === 0)) return false;
  const { sealedKeys } = validators ??= compile();
  return (!Array.isArray(value) && (value.kind === 'coda/agent-runtime@1' || Object.keys(value).some(key => sealedKeys.has(key)))) ||
    Object.entries(value).some(([key, item]) => exposed(item, skipped, pointer + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1')));
}

export function presetProjectionProblem(value) {
  return exposed(value) ? '成品席位投影含执行字段' : null;
}

// What a write to a preset environment or session carries of the user's own
// (client/README.md「执行字段的扫描范围」): JSON Pointers into its body, by
// http.json operation id or, for a write not there yet, the route after
// /v1/threads/<id>/ without the item IDs. Execution fields are looked for
// everywhere else, top-level keys included; a write not listed has none.
// A card's answer is the user's whole body: only its top-level keys (`/*`).
export const presetUserPayload = Object.freeze(Object.fromEntries(Object.entries({
  submissions: ['/text', '/attachments', '/quotes'],
  'thread-draft-save': ['/text', '/attachments'],
  requests: ['/*'],
  'requests/dismiss': ['/*'],
  'push-reply': ['/*'],
  'messages/edit': ['/text'],
  'messages/visualization/state': ['/state'],
}).map(([route, pointers]) => [route, Object.freeze(pointers)])));

// The hard refusal of a write to a preset environment or session, before its
// shape or identity is looked at: execution fields outside the user's payload.
export function presetExecutionFieldsProblem(route, body) {
  return exposed(body, presetUserPayload[route]) ? PRESET_REFUSAL : null;
}

// context.presets: the seat IDs of the environment's use row. A receipt read
// without it checks no seat. The execution fields are refused before anything.
function presetRequestProblem(request, context) {
  const refused = presetExecutionFieldsProblem('submissions', request);
  if (refused) return refused;
  const problem = shape('presetRequest', request);
  if (problem) return problem;
  const target = request.defaultTarget, ref = target.workEnvironment ?? context.workEnvironment, { presets } = context;
  const mismatch = ownerProblem(ref, context);
  if (mismatch) return mismatch;
  if (target.workEnvironment) {
    if (context.threadId != null || request.composer !== draft(ref)) return '环境草稿键、目标或归属不符';
    if (presets && (target.presetId === undefined ? presets.length !== 1 : !presets.includes(target.presetId)))
      return '多席位环境须选择已有席位';
  } else {
    if (/^new(-work)?:/.test(request.composer) || target.thread !== request.composer ||
        (context.threadId !== undefined && context.threadId !== request.composer)) return '净室续投只能发给原会话';
    if (presets && target.presetId !== undefined && !presets.includes(target.presetId)) return '切换的席位不存在';
  }
  return null;
}

// The frozen seat is the one the target names or, for a first submission and
// a continuation that does not switch, the seat chosen then (context.presetId).
function presetRecordProblem({ spec }, ref, context) {
  const target = spec.defaultTarget, { presetId } = spec.preset;
  if (context.presets && !context.presets.includes(presetId)) return '冻结的席位不在环境席位中';
  if (target.workEnvironment) {
    if (context.threadId != null || spec.composer !== draft(ref) || !equal(target.workEnvironment, ref)) return '环境草稿键、目标或归属不符';
  } else if (target.thread !== spec.composer || (context.threadId !== undefined && context.threadId !== spec.composer))
    return '净室续投只能发给原会话';
  if ((target.presetId !== undefined && target.presetId !== presetId) ||
      (context.presetId !== undefined && (target.kind === 'thread' || target.presetId === undefined) && context.presetId !== presetId))
    return '冻结的席位与目标或选定席位不符';
  return null;
}

// context.presets marks a known preset session, agentRef a known free one.
function presetSessionProblem(preset, context) {
  if (context.presets) return !preset ? '成品席位会话缺少席位投影' : context.presets.includes(preset.presetId) ? null : '会话席位不在环境席位中';
  return preset && context.agentRef !== undefined ? '已知的自由选型会话不能是成品席位投影' : null;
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
  if (context.presets) return presetRequestProblem(request, context);
  if (opening(request?.defaultTarget)) return context.workEnvironment ? '目标与已知的工作环境不符'
    : environmentOpenProblem(request) || (context.threadId != null ? '环境草稿键、目标或归属不符' : null);
  const problem = shape('request', request);
  if (problem) return problem;
  // Without agent, only a preset environment or session takes it.
  if (!Object.hasOwn(request, 'agent'))
    return context.agentRef !== undefined || context.runtime !== undefined || context.nextAgentRef !== undefined
      ? '只有成品席位环境收不带执行对象的提交' : presetRequestProblem(request, context);
  const ref = request.defaultTarget.workEnvironment ?? context.workEnvironment;
  const mismatch = ownerProblem(ref, context);
  if (mismatch) return mismatch;
  if (!ref) return request.defaultTarget.nextRuntime ? '切换运行时需要已知的工作环境' : null;
  if (Object.hasOwn(request, 'trigger')) return '净室提交不能触发模式';
  return targetProblem(request, ref, context);
}

// A first submission has no thread at acceptance. On a thread-scoped
// history read, only its successful result can prove which thread it opened.
const openedElsewhere = ({ spec, status }, { threadId }) =>
  spec.thread === null && threadId != null && status.results[0]?.thread !== threadId ? '首投结果与已知会话不符' : null;

// POST, GET and composer listings all pass through here, including pending
// records that have no result to compare yet. Context comes from the caller.
export function submissionRecordProblem(record, context = {}) {
  const problem = shape('submissionRecord', record);
  if (problem) return problem;
  const { id, spec, status } = record, { request, requestId } = context;
  if ((requestId !== undefined && id !== requestId) || (request && id !== request.requestId))
    return '提交 ID 与 requestId 不符';
  if (opening(spec.defaultTarget)) return context.workEnvironment ? '目标与已知的工作环境不符'
    : openedElsewhere(record, context) || environmentOpenRecordProblem(record, request);
  const ref = spec.workEnvironment;
  const ownership = ownerProblem(ref, context);
  if (ownership) return ownership;
  if (!ref) return request?.defaultTarget?.workEnvironment || request?.defaultTarget?.nextRuntime || opening(request?.defaultTarget) ? '缺少工作环境归属' : null;
  const target = spec.defaultTarget, sealed = Object.hasOwn(spec, 'preset');
  if (sealed ? context.agentRef !== undefined || context.runtime !== undefined : context.presets) return '提交的选型方式与已知环境不符';
  const elsewhere = openedElsewhere(record, context);
  if (elsewhere) return elsewhere;
  const accepted = spec.thread === null ? { ...context, threadId: null } : context;
  const mismatch = sealed ? presetRecordProblem(record, ref, accepted) : targetProblem(spec, ref, accepted);
  if (mismatch) return mismatch;
  if (spec.thread !== null && spec.thread !== spec.composer) return 'spec.thread 与输入框不符';
  if (request) {
    const invalid = submissionRequestProblem(request, { ...accepted, workEnvironment: ref });
    if (invalid) return invalid;
    // A preset first submission may leave its only seat to the holder.
    const expected = spec.thread === null ? { open: true, ...(sealed && { presetId: target.presetId }), ...request.defaultTarget } : request.defaultTarget;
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
  const problem = shape('listing', listing) || (context.presets ? presetProjectionProblem(listing) : null);
  if (problem) return problem;
  // A session's composer belongs to its thread, a first-submission draft to its environment.
  for (const { id, spec: { thread, workEnvironment: ref } } of listing['coda/composer@1']) {
    if (thread !== undefined && context.threadId !== undefined ? thread !== context.threadId || id !== thread
      : ownerProblem(ref, context) || (ref && id !== draft(ref))) return '环境输入框 ID 与归属不符';
  }
  for (const record of listing['coda/submission@1']) {
    const invalid = submissionRecordProblem(record, context);
    if (invalid) return invalid;
  }
  return null;
}

function pluginsProblem(plugins) {
  if (new Set(plugins.map(item => item.plugin)).size !== plugins.length) return '重复的环境插件 ID';
  return plugins.some(({ source }) => source?.kind === 'git' && !URL.canParse(source.repo)) ? 'Git 仓库地址无效' : null;
}

const key = (...parts) => JSON.stringify(parts);
const pluginOf = (spec, id) => spec.plugins?.find(item => item.plugin === id);

// Rules a blueprint and a record share.
function declarationProblem({ selectionMode = 'free', plugins = [], slots = [], presets, defaultPresetId }) {
  const ids = new Set(slots.map(slot => slot.id)), fields = new Set();
  if (ids.size !== slots.length) return '重复的槽位 ID';
  for (const slot of slots) {
    if (slot.kind) continue;
    const plugin = plugins.find(item => item.plugin === slot.plugin);
    if (!plugin) return '槽位引用了未绑定的插件';
    const field = key(slot.plugin, slot.setting ?? slot.field);
    if (fields.has(field)) return '同一插件设置被多个槽位引用';
    fields.add(field);
    if (slot.field && Object.hasOwn(plugin.settings ?? {}, slot.field)) return '密文槽位不能写进普通设置';
  }
  if (selectionMode === 'free') return presets || defaultPresetId !== undefined ? 'free 环境不能带成品席位' : null;
  if (!presets) return 'preset 环境至少要有一个席位';
  const presetIds = new Set(presets.map(preset => preset.presetId));
  if (presetIds.size !== presets.length) return '重复的席位 ID';
  if (!presetIds.has(defaultPresetId)) return '默认席位不存在';
  for (const { tools = {} } of presets) {
    if (tools.plugins?.some(id => !plugins.some(item => item.plugin === id)) ||
        tools.slots?.some(id => !slots.some(slot => slot.id === id && slot.kind))) return '席位工具子集超出环境范围';
  }
  return null;
}

// Strings that only make sense on one machine: record or machine UUIDs, Coda
// addresses (records, agents, model routes), absolute paths and loopback URLs.
const LOCAL = [/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i, /^coda(?:[+-][a-z]+)?:\/\//i,
  /^(?:\/|~|[a-z]:[\\/]|\\\\|file:)/i, /^[a-z][a-z0-9+.-]*:\/\/(?:[^/?#@]*@)?(?:localhost|127\.|0\.0\.0\.0|\[::1?\])/i];
const local = value => typeof value === 'string' ? LOCAL.some(pattern => pattern.test(value))
  : value !== null && typeof value === 'object' && Object.values(value).some(local);

export function workEnvironmentBlueprintProblem(blueprint) {
  const problem = shape('blueprint', blueprint) || pluginsProblem(blueprint.plugins ?? []) || declarationProblem(blueprint);
  if (problem) return problem;
  const { plugins = [], slots = [] } = blueprint, { capacity } = validators;
  for (const { plugin, setting } of slots) {
    if (setting && Object.hasOwn(pluginOf(blueprint, plugin).settings ?? {}, setting)) return '设置槽位不能在配方里写死取值';
  }
  if (plugins.some(({ settings }) => local(settings))) return '配方设置不能含本机记录、路径或地址';
  // Each record slot may be bound to a different record, each setting slot adds a key.
  if (slots.reduce((sum, slot) => sum + (slot.operations?.length ?? 0), 0) > capacity.operations)
    return '记录槽位全部绑定后超出 allowedOperations 上限';
  for (const { plugin, settings = {} } of plugins) {
    const keys = Object.keys(settings).length + slots.filter(slot => slot.setting && slot.plugin === plugin).length;
    if (keys > capacity.settings) return '设置槽位全部绑定后超出插件设置上限';
  }
  return null;
}

// Formats whose values name something on one machine: a record, a model
// service or address, a directory, an agent instance.
const LOCAL_FORMATS = new Set(['coda-record', 'coda-model-provider', 'coda-model-url', 'coda-directory', 'coda-agent']);
// Every value schema a setting declares: itself, list items, table entries and their columns.
const declared = setting => [setting, ...[setting.items, setting.additionalProperties, ...Object.values(setting.properties ?? {})]
  .filter(item => item && typeof item === 'object').flatMap(declared)];
const secretField = setting => declared(setting).some(item => item.writeOnly === true);
const localField = setting => declared(setting).some(item => LOCAL_FORMATS.has(item.format));
// A setting slot is bound with one string, so for now it may only point at a
// text setting naming a record, model service, model address or local path.
const SLOT_FORMATS = new Set(['coda-record', 'coda-model-provider', 'coda-model-url', 'coda-directory']);
const slotField = setting => setting?.type === 'string' && SLOT_FORMATS.has(setting.format);

// After resolving plugin locks: definitions maps each plugin ID to its setting
// declarations (contributes.configuration.properties).
// A fixed value may not fill a secret or a local reference, whatever it looks
// like; slots must point at fields of their kind.
export function workEnvironmentBlueprintSettingsProblem(blueprint, definitions) {
  const problem = workEnvironmentBlueprintProblem(blueprint);
  if (problem) return problem;
  for (const { plugin, settings = {} } of blueprint.plugins ?? []) {
    const properties = definitions[plugin];
    if (!properties) return '缺少插件设置定义';
    for (const name of Object.keys(settings)) {
      const setting = properties[name];
      if (!setting) return '配方设置不在插件设置定义中';
      if (secretField(setting)) return '密文字段只能声明为密文槽位';
      if (localField(setting)) return '本机引用字段只能声明为设置槽位';
    }
  }
  for (const { plugin, setting, field } of blueprint.slots ?? []) {
    if (setting && !slotField(definitions[plugin][setting])) return '设置槽位须指向本机引用的文本设置';
    if (field && !(definitions[plugin][field] && secretField(definitions[plugin][field]))) return '密文槽位须指向密文字段';
  }
  return null;
}

const scope = ({ grants, slots }) => new Set([...grants.map(g => key('grant', g.plugin, g.protocol, g.operation)),
  ...slots.map(s => key('slot', s.slot, s.protocol, s.operation))]);
const within = (inner, outer) => [...scope(inner)].every(item => scope(outer).has(item));

// The semantics of a record: its execution definition's settings sit apart from its plugins, bindings in local, the approval ceiling in local.approved.
// A secret slot is never bound in the record. A record slot bound to another machine's record is refused for now.
function recordProblem({ config = {}, origin, local = {} }, holder) {
  const { execution = {} } = config, { plugins = [], slots = [], settings = {}, capabilities = {}, presets } = execution;
  const invalid = pluginsProblem(plugins) || (origin?.kind === 'git' && !URL.canParse(origin.repo) ? 'Git 仓库地址无效' : null);
  if (invalid) return invalid;
  if (Object.keys(settings).some(id => !pluginOf(execution, id))) return '设置引用了未声明的插件';
  const problem = declarationProblem({ ...execution, plugins: plugins.map(({ plugin }) => ({ plugin, settings: settings[plugin] })) });
  if (problem) return problem;
  if (slots.some(slot => slot.setting && Object.hasOwn(settings[slot.plugin] ?? {}, slot.setting))) return '设置槽位的取值只在 local.slots';
  const bindings = local.slots ?? [], seats = local.presets ?? [];
  if (new Set(bindings.map(item => item.slot)).size !== bindings.length || new Set(seats.map(item => item.presetId)).size !== seats.length)
    return '重复的绑定目标';
  for (const item of bindings) {
    const slot = slots.find(candidate => candidate.id === item.slot);
    if (!slot) return '绑定的槽位不存在';
    if (slot.field) return '密文槽位不能绑定，值只经只写通道';
    if (Object.hasOwn(item, 'record') !== Boolean(slot.kind)) return '槽位绑定与槽位类型不符';
    if (item.record && holder !== undefined && (item.record.holder ?? holder) !== holder) return '记录槽位只能绑定本机持有的记录';
  }
  if (!seats.every(item => presets?.some(preset => preset.presetId === item.presetId))) return '绑定的席位不存在';
  const granted = new Set((capabilities.allowedOperations ?? []).map(item => key(item.protocol, item.operation, item.recordId)));
  const bound = new Set(slots.flatMap(({ id, kind, operations }) => {
    const record = bindings.find(item => item.slot === id)?.record;
    return record ? operations.map(operation => key(kind, operation, record.recordId)) : [];
  }));
  if ([...bound].some(item => !granted.has(item))) return '已绑定的记录槽位未物化进 allowedOperations';
  if (origin?.kind !== 'git') return null;
  if (granted.size !== bound.size) return 'Git 来源环境的 allowedOperations 只能来自记录槽位绑定';
  const grants = capabilities.grants ?? [];
  if (grants.some(grant => grant.recordId)) return 'Git 来源环境的插件授权不能指定 recordId';
  const { approved } = local;
  if (!approved) return 'Git 来源环境缺少批准上限';
  const needed = { grants, slots: slots.filter(slot => slot.kind).flatMap(({ id, kind, operations }) => operations.map(operation => ({ slot: id, protocol: kind, operation }))) };
  if (!within(needed, approved) || plugins.some(({ plugin, scope, source }) => scope === 'private' &&
      !approved.plugins.some(item => item.plugin === plugin && equal(item.source, source)))) return '采用的配方超出机主批准上限';
  return null;
}

// A stored or returned coda/work-environment@3 record: shape against the definition, then recordProblem. The holder comes from
// context; without it, a bound record's holder is not checked. What only the whole tree tells (a cycle, a directory mounted twice) is the holder's.
export function workEnvironmentRecordProblem({ spec, status }, context = {}) {
  return shape('spec', spec) || (status !== undefined && shape('status', status)) || recordProblem(spec, context.holder);
}

// What a blueprint has no say in: what is mounted, what is inherited, and the old ID.
const kept = ({ mounts, legacy, config } = {}) => ({ mounts, legacy, plugins: config?.plugins });
// Owner calls on coda/machine@1 about environments: read a blueprint, write a private plugin's secrets.
// current: the stored row the call names, whose origin a pull reads again.
export function workEnvironmentCallProblem(request, response, context = {}) {
  const problem = shape('call', request);
  if (problem) return problem;
  const { operation, record, input } = request, { holder, current } = context;
  if ((holder !== undefined && holder !== record.id) || ownerProblem(input.workEnvironment, { ...context, holder: record.id }) ||
      (current && !equal(input.workEnvironment, current.workEnvironment))) return '调用目标与持有机不符';
  const secrets = operation === 'set-environment-secrets';
  if (secrets && Object.values(input.patch).some(patch => patch && typeof patch === 'object' &&
      Object.entries(patch).some(([row, values]) => values['.row'] !== row))) return '密文的行名与写入目标不符';
  if (response === undefined) return null;
  const invalid = shape('response', response);
  if (invalid) return invalid;
  const { result } = response;
  if (secrets) return Object.keys(result).length ? '只写密文不得返回数据' : null;
  if (!result.origin || !result.spec || !Array.isArray(result.changes) || !equal(result.origin, result.spec.origin)) return '配方来源或定义不符';
  const tracked = ({ adoptedCommit, adoptedDigest, ...source }) => source, expected = input.source ?? current?.spec.origin;
  if (expected && !equal(tracked(expected), tracked(result.origin))) return '配方来源与请求不符';
  if ((input.source || current) && !equal(kept(result.spec), kept(input.source ? undefined : current.spec))) return '配方不能改挂载、继承的插件配置与旧编号';
  return workEnvironmentRecordProblem({ spec: result.spec }, { holder: record.id });
}

// What a row and a detail's thread are both held to, past their shapes.
function threadProblem(row, context) {
  return ownerProblem(row.workEnvironment, context) ||
    (row.runtime && row.runtime.holder !== row.workEnvironment.holder ? '会话运行时与环境持有机不符' : null) ||
    (context.threadId !== undefined && row.id !== context.threadId ? '会话 ID 不符' : null) ||
    presetSessionProblem(row.preset, context);
}

export function threadRowProblem(row, context = {}) {
  return shape('threadRow', row) || threadProblem(row, context);
}

export function threadDetailProblem(detail, context = {}) {
  return shape('threadDetail', detail) || threadProblem(detail.thread, context);
}

// The entries of a change are sealed by the session they belong to: a preset
// one known before (context.presetThreads) or shown with its seat here.
export function threadChangesProblem(changes, context = {}) {
  const problem = shape('changes', changes);
  if (problem) return problem;
  const sealed = new Set(context.presetThreads);
  for (const row of changes.threads ?? []) {
    if (row.preset) sealed.add(row.id);
    else if (sealed.has(row.id)) return '成品席位会话缺少席位投影';
  }
  // Section entries belong to the session in spec.thread. A session composer is
  // merged by its id, so the id must name that session too.
  const sections = changes.sectionEntries ?? {}, composers = sections['coda/composer@1']?.entries ?? [];
  if (composers.some(({ id, spec }) => spec.thread !== undefined && id !== spec.thread)) return '会话输入框的记录键与会话不符';
  const entries = Object.values(sections).flatMap(section => section.entries);
  return [...(changes.items ?? []).map(item => [item.threadId, item]), ...entries.map(entry => [entry.spec?.thread, entry])]
    .some(([thread, value]) => sealed.has(thread) && exposed(value)) ? '成品席位会话的条目含执行字段' : null;
}

// Children and archive pages answer the listing version they were asked for.
export function threadPageProblem(id, page, query = {}) {
  return shape(id, page) || (page.listing !== (query.listing === '3' ? 3 : undefined) ? '分页的列表版本与请求不符' : null);
}

// A history page, an expanded process and a single item of a known preset
// session carry its seat, and with it nothing that runs it.
export function threadHistoryProblem(id, response, context = {}) {
  return shape(id, response) || presetSessionProblem(response.preset, context);
}

// Writes to a session (request: {query, body} as sent). For a preset one
// (context.presets) a request without listing=3 is answered 404 before anything;
// with it, http.json's operation.preset picks the answer: a refused write or
// execution fields in the body get its refusal, any other answer carries no
// execution field and a success meets its preset response too. Which answer is
// due follows the resolved session and the request, never the answer itself.
export function threadWriteProblem(id, { query, body: sent }, { status, body }, context = {}) {
  const write = (validators ??= compile()).writes[id];
  if (!context.presets) return status === 200 ? shape(id, body, write.route) : null;
  if (query?.listing !== '3')
    return status === 404 && !shape('errorBody', body) && body.error.code === 'not_found' ? null : '未声明 listing=3 的成品席位会话写入只能回 404';
  if (!write.response || presetExecutionFieldsProblem(id, sent)) return status === 400 ? shape(id + ' refusal', body, write.refusal) : '成品席位会话的这次写入须拒绝';
  if (status !== 200) return presetProjectionProblem(body);
  const problem = shape(id, body, write.route) || shape(id + ' preset', body, write.response);
  if (problem) return problem;
  const seat = body.preset ?? body.thread?.preset, owner = body.draft?.threadId ?? body.thread?.id;
  return (seat ? presetSessionProblem(seat, context) : null) ||
    (context.threadId !== undefined && owner !== undefined && owner !== context.threadId ? '会话不符' : null);
}

// The 6.60 form: a draft save of a session already asked with listing=3.
export function threadDraftSaveProblem(request, answer, context = {}) {
  return threadWriteProblem('thread-draft-save', { query: { listing: '3' }, body: request }, answer, context);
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
  return presetSessionProblem(reply.preset, context);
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
// environment: { state, minimumIsolation, requires? }, as the holder admits it.
export function localSealedExecutionProblem(binding, context = {}) {
  const { holder, environment, runtime, agent } = context;
  const problem = shape('binding', binding) || shape('runtime', runtime?.spec) || shape('environment', environment);
  if (problem) return problem;
  const { spec, provider } = runtime;
  if (binding.provider.machine !== holder || binding.target !== runtime.id || binding.provider.plugin !== provider ||
      !spec.nativeAgent || binding.agentRef !== 'coda://agents/' + spec.nativeAgent || binding.agent !== spec.agent ||
      agent?.id !== spec.nativeAgent || agent.provider !== 'coda' || agent.spec?.plugin !== provider || agent.spec?.agent !== spec.agent)
    return '绑定与本机运行时、提供方或 Agent 实例不符';
  if (environment.state !== 'active' || !spec.capabilities || !spec.readiness)
    return '工作环境未启用或运行时缺少能力或就绪状态';
  const invalid = workEnvironmentRequirementsProblem(environment, spec.capabilities);
  if (invalid) return invalid;
  const { installed, published, credentials, catalog } = spec.readiness;
  return installed && published && credentials.state === 'ready' && catalog.state === 'ready' ? null : '运行时尚未就绪';
}
