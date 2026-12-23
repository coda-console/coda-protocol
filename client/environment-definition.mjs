// Pure transforms of an environment's execution definition (coda/work-environment@3 spec.config.execution with spec.local).
import { isDeepStrictEqual as equal } from 'node:util';
import { WORK_ENVIRONMENT_PROTOCOL } from '../protocol.mjs';

const optional = (name, value) => value === undefined ? {} : { [name]: value };
const listed = (name, items) => items.length ? { [name]: items } : {};

// 批准上限：save 与 create 即本人确认，整份替换为这份定义所需的私有插件锁、插件授权与记录槽位操作。
export function environmentApproval({ config: { execution: { plugins = [], capabilities = {}, slots = [] } = {} } = {} }) {
  const grants = (capabilities.grants ?? []).map(({ plugin, protocol, operation }) => ({ plugin, protocol, operation }));
  return {
    plugins: plugins.filter(item => item.scope === 'private').map(({ plugin, source }) => ({ plugin, source })),
    grants: [...new Map(grants.map(grant => [JSON.stringify(grant), grant])).values()],
    slots: slots.filter(slot => slot.kind).flatMap(({ id, kind, operations }) => operations.map(operation => ({ slot: id, protocol: kind, operation }))),
  };
}

export const operationKey = ({ protocol, operation, recordId }) => JSON.stringify({ protocol, operation, recordId });

// 记录槽位按本机绑定派生的 allowedOperations，键是授权的规范串，值是派生它的全部槽位（几个槽位可绑同一条记录）。
export function slotOperations(slots = [], bindings = []) {
  const from = new Map();
  for (const slot of slots.filter(item => item.kind)) {
    const record = bindings.find(item => item.slot === slot.id)?.record;
    for (const operation of record ? slot.operations : []) {
      const key = operationKey({ protocol: slot.kind, operation, recordId: record.recordId });
      from.set(key, [...from.get(key) ?? [], slot.id]);
    }
  }
  return from;
}

// 有效定义里合成出来的两段：席位角色接在环境角色之后，设置槽位的本机取值并进各插件设置。
const executionOf = spec => spec.config?.execution ?? {};
const roleOf = (execution, seat) => [execution.role, seat?.role].filter(Boolean).join('\n\n') || undefined;
function settingsOf(spec) {
  const { settings = {}, slots } = executionOf(spec), values = structuredClone(settings);
  for (const { slot: id, value } of spec.local?.slots ?? []) {
    const slot = slots.find(candidate => candidate.id === id);
    if (value !== undefined) (values[slot.plugin] ??= {})[slot.setting] = value;
  }
  return values;
}
// 合成后仍须合协议的上限（角色正文的长度、每个插件的设置键数），否则准入给不出合协议的有效定义。长度按码位数，同 schema。
const { text, execution: definition } = WORK_ENVIRONMENT_PROTOCOL.spec.$defs;
const ROLE = text.maxLength, KEYS = definition.properties.settings.additionalProperties.maxProperties;
export function environmentSizeProblem(spec) {
  const execution = executionOf(spec);
  if ((execution.presets ?? []).some(seat => [...roleOf(execution, seat) ?? ''].length > ROLE)) return `席位角色接上环境角色后超过 ${ROLE} 字`;
  const plugin = Object.entries(settingsOf(spec)).find(([, values]) => Object.keys(values).length > KEYS)?.[0];
  return plugin ? `插件 ${plugin} 的设置并入槽位取值后超过 ${KEYS} 项` : null;
}

// 对 Agent 的下限：环境与席位的 requires 取高，隔离再与 harness.minimumIsolation 取高（协议 spec.requires 的合并规则）。
export const ISOLATION = ['app-sealed', 'os-sandbox'], RELOAD = ['session-locked', 'cold-reload', 'dynamic'];
const higher = (order, ...values) => values.filter(Boolean).sort((a, b) => order.indexOf(b) - order.indexOf(a))[0];
export function mergedRequirements(...all) {
  const flag = pick => all.some(item => pick(item ?? {}) === true) || undefined;
  const imageInput = flag(item => item.modalities?.imageInput), imageToolResult = flag(item => item.modalities?.imageToolResult);
  const value = { ...optional('isolation', higher(ISOLATION, ...all.map(item => item?.isolation))), ...optional('mcpReload', higher(RELOAD, ...all.map(item => item?.mcpReload))),
    ...optional('systemPrompt', flag(item => item.systemPrompt)),
    ...(imageInput || imageToolResult ? { modalities: { ...optional('imageInput', imageInput), ...optional('imageToolResult', imageToolResult) } } : {}) };
  return Object.keys(value).length ? value : undefined;
}
// 有效定义快照：从已校验的记录派生，只取批准上限内的私有插件锁与插件授权，预设会话再按席位的工具子集收紧。
// 设置槽位的本机取值并进设置；槽位声明与 local 不进快照，密文值本来就不在记录里。
export function effectiveEnvironment(spec, presetId = executionOf(spec).defaultPresetId) {
  const execution = executionOf(spec), seat = execution.presets?.find(item => item.presetId === presetId);
  if (!seat && (presetId !== undefined || execution.selectionMode === 'preset')) throw new TypeError('席位不存在');
  const binding = seat && spec.local?.presets?.find(item => item.presetId === presetId)?.binding;
  const { plugins = [], capabilities, slots } = execution, { local = {} } = spec;
  const approved = local.approved ?? { plugins: [], grants: [], slots: [] }, tools = seat?.tools;
  const usable = plugin => !tools || tools.plugins?.includes(plugin);
  const kept = plugins.filter(item => usable(item.plugin) && (item.scope !== 'private'
    || approved.plugins.some(lock => lock.plugin === item.plugin && equal(lock.source, item.source))));
  const ids = new Set(kept.map(item => item.plugin)), values = settingsOf(spec);
  // 槽位派生的授权：任一来源槽位既在席位的工具子集里、又在批准上限内就留下；手写的只在席位没限定工具时留下。
  const from = slotOperations(slots, local.slots);
  const operation = item => from.get(operationKey(item))?.some(slot => (!tools || tools.slots?.includes(slot))
    && approved.slots.some(grant => grant.slot === slot && grant.protocol === item.protocol && grant.operation === item.operation)) ?? !tools;
  const granted = item => ids.has(item.plugin) && approved.grants.some(grant => grant.plugin === item.plugin && grant.protocol === item.protocol && grant.operation === item.operation);
  return {
    ...listed('plugins', kept),
    ...(capabilities ? { capabilities: { ...capabilities,
      ...(capabilities.allowedOperations ? { allowedOperations: capabilities.allowedOperations.filter(operation) } : {}),
      ...(capabilities.grants ? { grants: capabilities.grants.filter(granted) } : {}) } } : {}),
    ...optional('harness', execution.harness), ...optional('requires', mergedRequirements(execution.requires, seat?.requires)),
    ...optional('preferredAgents', execution.preferredAgents),
    ...(Object.keys(values).some(id => ids.has(id)) ? { settings: Object.fromEntries(Object.entries(values).filter(([id]) => ids.has(id))) } : {}),
    ...optional('role', roleOf(execution, seat)),
    ...optional('instructions', execution.instructions), ...optional('binding', binding),
  };
}
