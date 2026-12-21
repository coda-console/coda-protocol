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
    workEnvironmentRef: def('workEnvironmentRef'), workEnvironmentV1Ref: def('workEnvironmentV1Ref'),
    environmentSpec: def('environmentSpec'), environmentStatus: def('environmentStatus'),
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
    // Compiled as the host compiles a protocol's schemas.
    ...(({ spec, status }, host) => ({ v2Spec: host.compile(spec), v2Status: host.compile(status) }))(
      read('../schemas/protocol/v1/work-environment-v2.json'),
      new Ajv({ allErrors: true, addUsedSchema: false, strict: true, strictTypes: false, strictRequired: false, allowUnionTypes: true })),
    // What one record can hold once every slot of a blueprint is bound.
    capacity: {
      operations: common.$defs.environmentSpec.properties.allowedOperations.maxItems,
      settings: common.$defs.environmentSpec.properties.plugins.items.properties.settings.maxProperties,
    },
  };
}
function shape(name, value, check = (validators ??= compile())[name]) {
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
  const target = spec.defaultTarget, sealed = Object.hasOwn(spec, 'preset');
  if (sealed ? context.agentRef !== undefined || context.runtime !== undefined : context.presets) return '提交的选型方式与已知环境不符';
  // A first submission has no thread at acceptance. On a thread-scoped
  // history read, only its successful result can prove which thread it opened.
  if (spec.thread === null && context.threadId != null && status.results[0]?.thread !== context.threadId)
    return '首投结果与已知会话不符';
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

function pluginsProblem({ plugins = [] }, configurations) {
  if (new Set(plugins.map(item => item.plugin)).size !== plugins.length) return '重复的环境插件 ID';
  if (plugins.some(({ source }) => source.kind === 'git' && !URL.canParse(source.repo))) return 'Git 仓库地址无效';
  if (configurations && (configurations.length !== plugins.length ||
      configurations.some(({ plugin, source }, i) => plugin !== plugins[i].plugin || !equal(source, plugins[i].source))))
    return '插件配置与环境绑定的顺序或来源不符';
  return null;
}

// Without plugins (a bind checked without the stored record), only duplicates are checked.
function secretsProblem(plugins, { secrets = [], clearSecrets = [] }) {
  const addresses = new Set();
  for (const { plugin, key, row = '', column = '' } of [...secrets, ...clearSecrets]) {
    if (plugins && !plugins.some(item => item.plugin === plugin)) return '密文引用了未绑定的插件';
    const address = JSON.stringify([plugin, key, row, column]);
    if (addresses.has(address)) return '密文地址重复或写入与清除冲突';
    addresses.add(address);
  }
  return null;
}

const key = (...parts) => JSON.stringify(parts);
const pluginOf = (spec, id) => spec.plugins?.find(item => item.plugin === id);

// Rules a blueprint and a materialized record share. Setting slots differ: a
// blueprint must leave them unset, a record stores their bound value there.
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
  const problem = shape('blueprint', blueprint) || pluginsProblem(blueprint) || declarationProblem(blueprint);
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
// declarations (contributes.configuration.properties, as in pluginConfigurations).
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

const requested = ({ plugins = [], slots = [] }) => ({
  grants: plugins.flatMap(({ plugin, grants = [] }) => grants.map(({ protocol, operation }) => ({ plugin, protocol, operation }))),
  slots: slots.filter(slot => slot.kind).flatMap(({ id, kind, operations }) => operations.map(operation => ({ slot: id, protocol: kind, operation }))),
});
const scope = ({ grants, slots }) => new Set([...grants.map(g => key('grant', g.plugin, g.protocol, g.operation)),
  ...slots.map(s => key('slot', s.slot, s.protocol, s.operation))]);
const within = (inner, outer) => [...scope(inner)].every(item => scope(outer).has(item));
const sameScope = (a, b) => within(a, b) && within(b, a);

// holder: the environment's holder when known. Record slots bound elsewhere
// wait for P2b, so a bound holder other than this one is refused.
function recordProblem(spec, status, holder) {
  const { origin, allowedOperations = [], plugins = [], slots = [] } = spec;
  const problem = pluginsProblem(spec) || declarationProblem(spec);
  if (problem) return problem;
  if (origin?.kind === 'git' && !URL.canParse(origin.repo)) return 'Git 仓库地址无效';
  const records = slots.filter(slot => slot.record);
  if (holder !== undefined && records.some(({ record }) => (record.holder ?? holder) !== holder)) return '记录槽位只能绑定本机持有的记录';
  const granted = new Set(allowedOperations.map(item => key(item.protocol, item.operation, item.recordId)));
  const bound = derived(slots);
  if ([...bound].some(item => !granted.has(item))) return '已绑定的记录槽位未物化进 allowedOperations';
  const sync = status?.sync;
  if (origin?.kind !== 'git') return sync ? '只有 Git 来源环境有同步状态' : null;
  if (granted.size !== bound.size) return 'Git 来源环境的 allowedOperations 只能来自记录槽位绑定';
  if (plugins.some(({ grants = [] }) => grants.some(grant => grant.recordId))) return 'Git 来源环境的插件授权不能指定 recordId';
  if (!status) return null;
  if (!sync) return 'Git 来源环境缺少同步状态';
  if (!within(requested(spec), sync.approved)) return '采用的配方超出机主批准上限';
  const { candidate } = sync;
  if (candidate?.commit === sync.commit) return '候选与已采用的配方提交相同';
  if (candidate?.reason === 'needs-approval' && within(candidate.requested, sync.approved)) return '待批准候选没有超出批准上限';
  return null;
}

// A stored or returned record: shape, then the declarations, the slot mapping
// and, for a Git origin, the sync state against the approval ceiling.
// The holder comes from context or the row's workEnvironment; without either,
// a bound record's holder is not checked.
export function workEnvironmentRecordProblem({ spec, status, workEnvironment }, context = {}) {
  return shape('environmentSpec', spec) || (status !== undefined && shape('environmentStatus', status)) ||
    recordProblem(spec, status, context.holder ?? workEnvironment?.holder);
}

// What workEnvironmentRecordProblem checks of @1, on the layout of coda/work-environment@2: settings sit apart from
// plugins, bindings in local, the approval ceiling in local.approved. A secret slot is never bound in the record.
function v2RecordProblem(spec, holder) {
  const { plugins = [], slots = [], settings = {}, capabilities = {}, origin, local = {} } = spec;
  if (new Set(plugins.map(item => item.plugin)).size !== plugins.length) return '重复的环境插件 ID';
  if ([...plugins.map(item => item.source), origin].some(source => source?.kind === 'git' && !URL.canParse(source.repo))) return 'Git 仓库地址无效';
  if (Object.keys(settings).some(id => !pluginOf(spec, id))) return '设置引用了未声明的插件';
  const problem = declarationProblem({ ...spec, plugins: plugins.map(({ plugin }) => ({ plugin, settings: settings[plugin] })) });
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
  if (!seats.every(item => spec.presets?.some(preset => preset.presetId === item.presetId))) return '绑定的席位不存在';
  const granted = new Set((capabilities.allowedOperations ?? []).map(item => key(item.protocol, item.operation, item.recordId)));
  const bound = derived(slots.map(slot => ({ ...slot, record: bindings.find(item => item.slot === slot.id)?.record })));
  if ([...bound].some(item => !granted.has(item))) return '已绑定的记录槽位未物化进 allowedOperations';
  if (origin?.kind !== 'git') return null;
  if (granted.size !== bound.size) return 'Git 来源环境的 allowedOperations 只能来自记录槽位绑定';
  const grants = capabilities.grants ?? [];
  if (grants.some(grant => grant.recordId)) return 'Git 来源环境的插件授权不能指定 recordId';
  const { approved } = local;
  if (!approved) return 'Git 来源环境缺少批准上限';
  const needed = { grants: grants.map(({ plugin, protocol, operation }) => ({ plugin, protocol, operation })), slots: requested({ slots }).slots };
  if (!within(needed, approved) || plugins.some(({ plugin, scope, source }) => scope === 'private' &&
      !approved.plugins.some(item => item.plugin === plugin && equal(item.source, source)))) return '采用的配方超出机主批准上限';
  return null;
}

// A stored or returned coda/work-environment@2 record: shape against the definition, then v2RecordProblem. The holder
// comes from context; without it, a bound record's holder is not checked.
export function workEnvironmentV2RecordProblem({ spec, status }, context = {}) {
  return shape('v2Spec', spec) || (status !== undefined && shape('v2Status', status)) || v2RecordProblem(spec, context.holder);
}

const derived = slots => new Set((slots ?? []).filter(slot => slot.record)
  .flatMap(({ kind, operations, record }) => operations.map(operation => key(kind, operation, record.recordId))));
const operations = spec => new Set((spec.allowedOperations ?? []).map(item => key(item.protocol, item.operation, item.recordId)));
// The spec a bind may produce from the current one: only the named bindings
// change, and only slot-derived grants are recomputed; hand-written ones stay.
function rebound(spec, { slots = [], presets = [] }) {
  const value = structuredClone(spec), before = derived(value.slots);
  for (const item of slots) {
    const slot = value.slots.find(candidate => candidate.id === item.slot);
    if (slot.kind) {
      if (item.record) slot.record = item.record;
      else delete slot.record;
      continue;
    }
    const plugin = pluginOf(value, slot.plugin);
    if (item.value !== null) (plugin.settings ??= {})[slot.setting] = item.value;
    else if (plugin.settings) delete plugin.settings[slot.setting];
  }
  for (const item of presets) {
    const preset = value.presets.find(candidate => candidate.presetId === item.presetId);
    if (item.binding) preset.binding = item.binding;
    else delete preset.binding;
  }
  const kept = [...operations(value)].filter(item => !before.has(item));
  return { spec: value, operations: new Set([...kept, ...derived(value.slots)]) };
}
// Compared apart from the grant order, an empty settings object counting as absent.
function unordered(spec) {
  const value = structuredClone(spec);
  delete value.allowedOperations;
  for (const plugin of value.plugins ?? []) if (plugin.settings && !Object.keys(plugin.settings).length) delete plugin.settings;
  return value;
}

// A grant derived from a record slot in next must not equal a hand-written
// grant of current, or unbinding could not tell them apart. bind and configure
// share this rule.
function overlapProblem(current, next) {
  const before = derived(current.slots), added = derived(next.slots);
  return operations(current).values().some(item => !before.has(item) && added.has(item)) ? '记录槽位派生的授权与手写授权重合' : null;
}

function bindProblem({ slots = [], presets = [], ...input }, spec, holder) {
  if (new Set(slots.map(item => item.slot)).size !== slots.length ||
      new Set(presets.map(item => item.presetId)).size !== presets.length) return '重复的绑定目标';
  if (slots.some(item => (item.record?.holder ?? holder) !== holder)) return '记录槽位只能绑定本机持有的记录';
  const problem = secretsProblem(spec && (spec.plugins ?? []), input);
  if (problem || !spec) return problem;
  for (const item of slots) {
    const slot = spec.slots?.find(candidate => candidate.id === item.slot);
    if (!slot || slot.field || Object.hasOwn(item, 'record') !== Boolean(slot.kind)) return '绑定的槽位不存在或类型不符';
  }
  if (!presets.every(item => spec.presets?.some(preset => preset.presetId === item.presetId))) return '绑定的席位不存在';
  return overlapProblem(spec, rebound(spec, { slots }).spec);
}

function boundProblem({ slots = [], presets = [] }, spec) {
  for (const item of slots) {
    const slot = spec.slots?.find(candidate => candidate.id === item.slot);
    const actual = slot?.kind ? slot.record : slot && pluginOf(spec, slot.plugin)?.settings?.[slot.setting];
    if (!slot || !equal(actual ?? null, Object.hasOwn(item, 'record') ? item.record : item.value)) return '槽位绑定结果不符';
  }
  for (const item of presets) {
    if (!equal(spec.presets?.find(preset => preset.presetId === item.presetId)?.binding ?? null, item.binding)) return '席位绑定结果不符';
  }
  return null;
}

const SOURCE = ['refresh-work-environment', 'approve-work-environment'];

function presetRowProblem({ presets, defaultPresetId }) {
  const ids = new Set(presets.map(preset => preset.presetId));
  return ids.size !== presets.length ? '重复的席位 ID' : ids.has(defaultPresetId) ? null : '默认席位不存在';
}

export function workEnvironmentCallProblem(request, response, context = {}) {
  const problem = shape('call', request);
  if (problem) return problem;
  const { operation, record, input } = request;
  // current: the stored row this write applies to, read by the holder or, on
  // the client, the row the user edited. It decides what a Git origin allows.
  const { holder, fresh = false, current } = context;
  if ((holder !== undefined && holder !== record.id) || ownerProblem(input.workEnvironment, { ...context, holder: record.id }) ||
      (current && !equal(input.workEnvironment, current.workEnvironment)))
    return '调用目标与持有机不符';
  if (operation === 'set-environment-secrets') {
    for (const patch of Object.values(input.patch)) {
      if (patch && typeof patch === 'object' && Object.entries(patch).some(([row, values]) => values['.row'] !== row))
        return '密文的行名与写入目标不符';
    }
  }
  const git = current?.spec.origin?.kind === 'git';
  if (operation === 'configure-work-environment') {
    const invalid = pluginsProblem(input.spec) || secretsProblem(input.spec.plugins ?? [], input) || recordProblem(input.spec, undefined, record.id);
    if (invalid) return invalid;
    if (input.spec.origin?.kind === 'git' && (!input.workEnvironment || (current && !git))) return '只能经导入建立 Git 来源环境';
    if (git && !equal(input.spec, current.spec)) return 'Git 来源环境的配方字段只读';
    // A replay may be checked against a later row; only the revision it was made against decides.
    const overlap = current && current.revision === input.expectedRevision && overlapProblem(current.spec, input.spec);
    if (overlap) return overlap;
  }
  if (operation === 'bind-work-environment') {
    const invalid = bindProblem(input, current?.spec, record.id);
    if (invalid) return invalid;
  }
  if (current && SOURCE.includes(operation) && !git) return '只有 Git 来源环境能刷新或批准';
  if (operation === 'approve-work-environment' && current) {
    const { candidate } = current.status.sync;
    if (candidate?.reason !== 'needs-approval' || candidate.commit !== input.commit) return '没有可批准的该候选';
  }
  if (response === undefined) return null;
  const invalid = shape('response', response);
  if (invalid) return invalid;
  const { result } = response;
  if (operation === 'set-environment-secrets') return Object.keys(result).length ? '只写密文不得返回数据' : null;
  if (operation === 'read-blueprint') {
    if (!result.origin || !result.spec || !Array.isArray(result.changes) || result.spec.legacy || !equal(result.origin, result.spec.origin)) return '配方来源或草稿不符';
    const { adoptedCommit, adoptedDigest, ...source } = result.origin;
    const expected = input.source ?? current?.spec.origin;
    if (expected) {
      const { adoptedCommit, adoptedDigest, ...original } = expected;
      if (!equal(original, source)) return '配方来源与请求不符';
    }
    return workEnvironmentV2RecordProblem({ spec: result.spec }, { holder: record.id });
  }
  if (!result.environments && !result.workEnvironment) return '环境操作与回包类型不符';
  if ((operation === 'list-work-environments') !== Array.isArray(result.environments)) return '环境操作与回包类型不符';
  // Replaying a write may read back a later revision of the same record.
  if (fresh && operation === 'configure-work-environment' &&
      (!equal(result.spec, input.spec) || result.status.state !== (input.status?.state ?? 'active')))
    return '首次保存的环境配置或状态不符';
  if (fresh && operation === 'import-work-environment' &&
      (!equal(result.spec.origin, input.source.kind === 'git' ? input.source : { kind: 'local' }) || result.status.state !== 'disabled'))
    return '导入结果的来源或初始状态不符';
  // A list result has no status of its own.
  const sync = result.status?.sync, before = current?.status.sync;
  if (fresh && operation === 'approve-work-environment' && (sync?.commit !== input.commit || sync.candidate)) return '批准后未采用该候选';
  // The approval ceiling: the first snapshot's needs on import, replaced by the
  // approved candidate's needs, kept by every other write. Both come from one
  // blueprint, so the ceiling never outgrows what a record can hold.
  if (fresh && operation === 'import-work-environment' && sync && !sameScope(sync.approved, requested(result.spec)))
    return '导入的批准上限须等于首份配方的需求';
  if (fresh && before) {
    const approve = operation === 'approve-work-environment';
    const ceiling = approve ? before.candidate.requested : before.approved;
    if (!sync || !sameScope(sync.approved, ceiling)) return '批准上限的变化与操作不符';
    if (operation === 'refresh-work-environment' && sync.candidate && (sync.commit !== before.commit || !equal(result.spec, current.spec)))
      return '未采用的刷新须保留已采用的快照';
  }
  if (fresh && operation === 'bind-work-environment') {
    const invalid = boundProblem(input, result.spec);
    if (invalid) return invalid;
    if (current) {
      const expected = rebound(current.spec, input), actual = operations(result.spec);
      if (!equal(unordered(result.spec), unordered(expected.spec)) || actual.size !== expected.operations.size ||
          [...actual].some(item => !expected.operations.has(item))) return '绑定只能改被点名的绑定与槽位派生的授权';
      if (!equal(result.status, current.status)) return '绑定不能改状态';
    }
  }
  // list and get project a preset environment by input.projection: a use row
  // for use, the record for manage, nothing for a client that declared neither.
  const reads = operation === 'list-work-environments' || operation === 'get-work-environment';
  const ids = new Set();
  for (const row of result.environments ?? [result]) {
    const use = row.selectionMode === 'preset';
    if (use ? !reads || input.projection !== 'use' : reads && input.projection !== 'manage' && row.spec.selectionMode === 'preset')
      return '成品席位环境的投影与请求不符';
    const mismatch = ownerProblem(row.workEnvironment, { holder: record.id }) || (use ? presetRowProblem(row)
      : pluginsProblem(row.spec, row.pluginConfigurations) || recordProblem(row.spec, row.status, row.workEnvironment.holder));
    if (mismatch) return mismatch;
    if (input.workEnvironment && !equal(row.workEnvironment, input.workEnvironment)) return '返回的环境与调用目标不符';
    if (ids.has(row.workEnvironment.id)) return '重复的环境 ID';
    ids.add(row.workEnvironment.id);
    if (use) continue;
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
    (context.threadId !== undefined && row.id !== context.threadId ? '会话 ID 不符' : null) ||
    presetSessionProblem(row.preset, context);
}

export function threadDetailProblem(detail, context = {}) {
  return shape('threadDetail', detail) || threadRowProblem(detail.thread, context);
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
export function localSealedExecutionProblem(binding, context = {}) {
  const { holder, environment, runtime, agent } = context;
  const problem = shape('binding', binding) || shape('runtime', runtime?.spec) ||
    shape('environmentSpec', environment?.spec) || shape('environmentStatus', environment?.status);
  if (problem) return problem;
  const { spec, provider } = runtime;
  const ref = environment.workEnvironment ?? { kind: environment.kind, id: environment.id, holder };
  if (shape('workEnvironmentV1Ref', ref) || ownerProblem(ref, context) ||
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
