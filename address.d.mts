// Types of `@coda-console/protocol/address`: object addresses, the older references they take the place of, and Coda's own types.
export type AddressParameter = readonly [key: string, value: string];
export interface ObjectAddress {
  readonly publisher: string;
  readonly module: string;
  readonly type: string;
  readonly id: string;
  readonly parameters: readonly AddressParameter[];
}
export type AddressCode =
  | 'not_text' | 'too_long' | 'bad_character' | 'bad_scheme' | 'has_fragment' | 'bad_authority' | 'bad_path' | 'bad_type' | 'bad_id'
  | 'bad_query' | 'too_many_parameters' | 'bad_key' | 'bad_encoding' | 'bad_value' | 'bad_anchor' | 'bad_kind' | 'unknown_holder'
  | 'bad_registration' | 'reserved_publisher' | 'duplicate_address' | 'duplicate_record';
export type Decoded<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly code: AddressCode };

/** 规范地址：严格，不去空白，不改写。 */
export function decodeAddress(text: unknown): Decoded<ObjectAddress>;
export function parseAddress(text: unknown): ObjectAddress | null;
/** null 表示合法；否则是给人看的一句中文。 */
export function addressProblem(text: unknown): string | null;
export function formatAddress(address: unknown): string | null;

/** 在末尾追加限制，返回新的冻结对象；任何一项不合法或超限返回 null。 */
export function appendParameters(address: ObjectAddress, parameters: readonly AddressParameter[]): ObjectAddress | null;
export function parameterValues(address: ObjectAddress, key: string): readonly string[];
/** 不看参数。 */
export function sameObject(a: ObjectAddress, b: ObjectAddress): boolean;
/** 同一对象，且 parent 的参数是 child 的前缀。不代表权限已核。 */
export function extendsAddress(child: ObjectAddress, parent: ObjectAddress): boolean;

export type Unresolved = 'interface' | 'registration' | 'unaddressable' | 'locator' | 'unknown-kind';
export interface LegacyReference {
  readonly form: 'legacy';
  readonly original: string;
  readonly kind: string;
  readonly id: string;
  readonly protocol: string | null;
  readonly interface: string | null;
  readonly holder: string | null;
  readonly anchor: string | null;
  /** 原样、按序、含重复与空值。 */
  readonly parameters: readonly AddressParameter[];
  /**
   * 旧读法：每个键取最后一个非空值，`+` 读成空格。可能含 C1 与双向控制符：用之前拒收，或转义后再显示。
   * 机器文件 `coda://machines/<机器>?path=…` 的路径不从这里取，继续走既有入口：取首个合法绝对路径，保留字面 `+`。
   */
  readonly values: readonly AddressParameter[];
  /** 只有对象身份，永远不带参数。 */
  readonly address: ObjectAddress | null;
  readonly unresolved: Unresolved | null;
}
export interface AddressReference { readonly form: 'address'; readonly address: ObjectAddress; readonly anchor: string | null }
export type Reference = AddressReference | LegacyReference;
export interface ReferenceOptions {
  /**
   * 持有机登记并下发的 (持有机, 旧协议, 记录 ID) → 地址；没有就返回 null。`holder` 是引用里写明、已过 `knownHolder` 的机器，
   * 只能查那一台的登记；引用没写机器（`coda://…`）时是 null。
   */
  registered?: (holder: string | null, protocol: string, id: string) => string | null | undefined;
  /**
   * 持有机按插件协议定义里声明的 `plural` 给出协议名；不认得或不能唯一确定就返回 null。`holder` 同 `registered`。
   * 内置别名、定位器、模型接口名与合法转义短名是保留种类名，优先于复数名，从不问这个回调；插件的 `plural` 不得与它们相同，
   * 持有机登记时应拒收。
   */
  protocolForPlural?: (holder: string | null, plural: string) => string | null | undefined;
  /** 这台机器是不是本空间已知的持有机。不给就拒绝一切 coda+space 地址。 */
  knownHolder?: (machine: string) => boolean;
}
/** 链接与输入框用：先去首尾 ASCII 空白，新旧都收。 */
export function decodeReference(text: unknown, options?: ReferenceOptions): Decoded<Reference>;
export function parseReference(text: unknown, options?: ReferenceOptions): Reference | null;
export function formatReference(address: ObjectAddress, anchor?: string | null): string | null;

/** 一个对象的全部旧记录写在同一项里；谁和谁是同一对象，只能这样明写。 */
export interface Registration { readonly address: string; readonly records: readonly { readonly protocol: string; readonly id: string }[] }
/** 核对 `holder` 这台机器（小写 UUID）的整份登记，返回查表函数，可直接作 ReferenceOptions.registered；问别的机器一律给 null。 */
export function createRegistrations(holder: string, entries: unknown): Decoded<(holder: string | null, protocol: string, id: string) => string | null>;

export interface TicketScope {
  readonly original: string;
  readonly kernel: string | null;
  readonly protocol: string | null;
  readonly id: string | null;
  readonly address: ObjectAddress | null;
}
/** 部分审计解析器：只认得一部分旧范围串，null 不代表票无效。不得用于放行。 */
export function decodeScope(text: unknown): TicketScope | null;

export interface BuiltinType {
  readonly module: string;
  readonly type: string;
  /** 现役 Trait；platform 非空表示只在该平台有。 */
  readonly traits: readonly { readonly protocol: string; readonly platform: 'darwin' | null }[];
  /** 旧模型接口名，不是协议名。 */
  readonly interfaces: readonly string[];
  /** 历史只读别名：旧引用里的种类 → 当时的协议。 */
  readonly aliases: readonly { readonly kind: string; readonly protocol: string }[];
}
export const BUILTIN_TYPES: readonly BuiltinType[];
/** 没有稳定全局身份的宿主协议，不给地址。 */
export const UNADDRESSABLE: readonly string[];
/** 内置类型的地址在某协议下的旧记录 (kind, id)；类型不实现该协议、或 ID 不是小写 UUID，返回 null。参数由调用方处理。 */
export function recordOf(address: ObjectAddress, protocol: string): { readonly kind: string; readonly id: string } | null;
