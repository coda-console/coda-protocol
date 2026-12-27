// Types of `@coda-console/protocol/capabilities`: what a protocol definition opens and to whom, in one shape whichever way it is written.
export type CapabilityAudience = 'plugin' | 'owner' | 'friend';
export const CAPABILITY_AUDIENCES: readonly ['plugin', 'owner', 'friend'];

/** 一个受众的一项能力。字段固定，没写的给空数组、false 或 null。同名的行可以属于不同受众，内容各自独立。 */
export interface CapabilityRow {
  readonly audience: CapabilityAudience;
  readonly name: string;
  readonly title: string;
  readonly operations: readonly string[];
  readonly streams: readonly string[];
  readonly events: readonly string[];
  readonly read: boolean;
  readonly trial: boolean;
  readonly sessions: boolean;
  /** null 是没声明；false 是合法的 JSON Schema，任何取值都不合。 */
  readonly conditions: object | boolean | null;
  readonly give: { readonly agents: boolean; readonly open?: { readonly view: string; readonly label: string }; readonly note?: string } | null;
}
/** 装载后的定义：没有四个能力键，只有 capabilityRows。 */
export type LoadedDefinition<T extends object = object> =
  Readonly<Omit<T, 'capabilities' | 'permissions' | 'resourceCapabilities' | 'friendCapabilities' | 'capabilityRows'>> & { readonly capabilityRows: readonly CapabilityRow[] };

/** capabilities 与旧键混写，或自己写了 capabilityRows 时，是给人看的一句中文；否则 null。 */
export function capabilityFormProblem(definition: unknown, where?: string): string | null;
/** 按旧键里的写法造一行。 */
export function capabilityRow(audience: CapabilityAudience, name: string, entry: object): CapabilityRow;
/** 先按 plugin、owner、friend，再按声明顺序。收已过 definitionProblem 的定义或装载后的定义；混写抛 TypeError。 */
export function normalizeCapabilities(definition: object): readonly CapabilityRow[];
export function capabilitiesFor(rows: readonly CapabilityRow[], audience: CapabilityAudience): CapabilityRow[];
export function capabilityFor(rows: readonly CapabilityRow[], audience: CapabilityAudience, name: string): CapabilityRow | null;
/** 装载入口。已装载的原样返回；混写或自己写了 capabilityRows 抛 TypeError。 */
export function loadDefinition<T extends object>(definition: T): LoadedDefinition<T>;
/** 改写成三个旧键，只用于发给还不认识 capabilities 的机器。 */
export function olderDefinition(definition: object): object;
