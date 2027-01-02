// Types of `@coda-console/protocol/capabilities`: what a protocol definition opens, by which carriers and whether it may be granted,
// in one shape whichever way it is written.
/** 载体：哪类程序发起。由宿主按入口判定，调用方不能自报。client 与 session 是同一个面：写了 client 就要写 session，只写 session 可以。 */
export type CapabilityCarrier = 'client' | 'session' | 'plugin' | 'host';
export const CAPABILITY_CARRIERS: readonly ['client', 'session', 'plugin', 'host'];
/** 两种较早写法里的受众。 */
export type CapabilityAudience = 'plugin' | 'owner' | 'friend';
export const CAPABILITY_AUDIENCES: readonly ['plugin', 'owner', 'friend'];

export interface CapabilityGive {
  readonly agents: boolean;
  readonly open?: { readonly view: string; readonly label: string };
  readonly install?: { readonly label: string };
  readonly note?: string;
}
/** 一项能力。字段固定，没写的给空数组、false 或 null。由旧键或 audiences 来的，一个受众一行：同名的行内容各自独立，不合并。 */
export interface CapabilityRow {
  /** 在一份定义里唯一。由受众来的是「能力名#受众」，用 carriers 写的就是能力名。 */
  readonly id: string;
  /** 由哪个受众归一而来；用 carriers 写的是 null。 */
  readonly audience: CapabilityAudience | null;
  readonly name: string;
  readonly title: string;
  readonly operations: readonly string[];
  readonly streams: readonly string[];
  readonly events: readonly string[];
  readonly read: boolean;
  /** 允许哪些载体发起，至少一种。会话不能订事件：audience 为 plugin 的行里有 session，它的 events 也不向会话放行；按动作查用 capabilitiesOpening。 */
  readonly carriers: readonly CapabilityCarrier[];
  /** null 是不能授给别人。conditions 为 null 是没声明；为 false 是合法的 JSON Schema，任何取值都不合。 */
  readonly grantable: { readonly conditions: object | boolean | null; readonly give: CapabilityGive | null } | null;
  readonly trial: boolean;
  /** 给 plugin 受众的行是否写了 sessions: true，只表示做不做成会话的 MCP 工具；其余是 false。会话能不能发起看 carriers。 */
  readonly sessions: boolean;
  /** 与 grantable.conditions 相同，不可授出的是 null。 */
  readonly conditions: object | boolean | null;
  /** 与 grantable.give 相同，不可授出的是 null。 */
  readonly give: CapabilityGive | null;
}
/** 装载后的定义：没有四个能力键，只有 capabilityRows。 */
export type LoadedDefinition<T extends object = object> =
  Readonly<Omit<T, 'capabilities' | 'permissions' | 'resourceCapabilities' | 'friendCapabilities' | 'capabilityRows'>> & { readonly capabilityRows: readonly CapabilityRow[] };

/** 要查的各项，同时满足；至少写一项，不能写 undefined 或空文本。 */
export interface CapabilityQuery {
  readonly carrier?: CapabilityCarrier;
  readonly name?: string;
  readonly operation?: string;
  readonly stream?: string;
  readonly event?: string;
  readonly read?: true;
}

/** capabilities 与旧键混写、audiences 与 carriers 或 grantable 混写、carriers 写了 client 没写 session、有 events 却写了 client 或 session，或自己写了 capabilityRows 时，是给人看的一句中文；否则 null。 */
export function capabilityFormProblem(definition: unknown, where?: string): string | null;
/** 按旧键里的写法造一行。 */
export function capabilityRow(audience: CapabilityAudience, name: string, entry: object): CapabilityRow;
/** 由受众来的，先按 plugin、owner、friend，再按声明顺序；用 carriers 写的按声明顺序。收已过 definitionProblem 的定义或装载后的定义；capabilityFormProblem 说有错的抛 TypeError。 */
export function normalizeCapabilities(definition: object): readonly CapabilityRow[];
/** 按受众查。用 carriers 写的行没有受众，查不到。 */
export function capabilitiesFor(rows: readonly CapabilityRow[], audience: CapabilityAudience): CapabilityRow[];
export function capabilityFor(rows: readonly CapabilityRow[], audience: CapabilityAudience, name: string): CapabilityRow | null;
/** 三种写法的行都能查，给出放行所问各项的行。没写、写了不认识的键或空值都抛 TypeError，不会当成没有限制。 */
export function capabilitiesOpening(rows: readonly CapabilityRow[], asked: CapabilityQuery): CapabilityRow[];
/**
 * 授权账里只存了能力名的那一项：先找 friend 行，或用 carriers 写且可授出的行，没有再找 owner 行，从不给 plugin 行。
 * 给出 owner 行只说明旧授权指的是它；能不能新授出看 grantable。
 */
export function grantedCapability(rows: readonly CapabilityRow[], name: string): CapabilityRow | null;
/** 装载入口。已装载的原样返回；capabilityFormProblem 说有错的抛 TypeError。 */
export function loadDefinition<T extends object>(definition: T): LoadedDefinition<T>;
/**
 * 改写成三个旧键，只用于发给还不认识 capabilities 的机器；认识 carriers 的机器会把 permissions 也向会话开放，不要发给它。
 * 旧键会多开放的能力与只有 give.install 的能力整项省略；用 carriers 写的从不带 sessions: true。只会少开放，不会多开放。
 */
export function olderDefinition(definition: object): object;
