// The types of coda/work-environment@4 and of what the HTTP says of its environments (client/common.schema.json: env4*, session*,
// environmentOpen*, accessEnvironment*). What they mean is said there and in docs/protocol.md; the schemas judge, these help to write.

export type Icon = { symbol: string; color: 'red' | 'orange' | 'yellow' | 'green' | 'mint' | 'teal' | 'cyan' | 'blue' | 'indigo' | 'purple' | 'pink' | 'brown' | 'gray' };
export type Value = string | number | boolean;
export type Option = { id: string; name: string };
/** By parameter name, then field ID. */
export type Answers = Record<string, Record<string, Value>>;
export type FieldKind = 'choice' | 'levels' | 'switch' | 'text' | 'number';
export type FieldMode = 'ask' | 'default' | 'fixed';

export type ConfigEntry = { value: unknown } | { parameter: string; type: string } | { secret: true };
/** Keys not known here are kept as they are, by the client and the holder alike. */
export type Spec<Instance = SpecInstance> = {
  parentId?: string; name: string; icon?: Icon; summary?: string; instructions?: string;
  instances: Instance[]; requires?: string[]; switches?: object;
  parameters?: { name: string; type: string; options?: Option[]; defaults?: Record<string, { value: Value; with?: Value }>; [unknown: string]: unknown }[];
  fills?: Record<string, Record<string, { value: Value; fixed?: boolean; with?: Value }>>;
  [unknown: string]: unknown;
};
/** One that is new has no `id`: the holder gives it. A `source` that is no object is an older draft's own key, kept as it is and no `InstanceSource`. */
export type SpecInstance = { id?: string; plugin: string; name?: string; config?: Record<string, ConfigEntry>; source?: InstanceSource | string | number | boolean | null | readonly unknown[]; [unknown: string]: unknown };
type VersionOrRef = { packageVersion: string; sourceRef?: string } | { packageVersion?: string; sourceRef: string };
/** Which candidate an instance came from: what the holder judges again at `write`, and no permission. One stored before has none. */
export type InstanceSource =
  | { kind: 'directory' | 'repository'; path: string; projectId?: string | null }
  | { kind: 'installed-plugin' } & VersionOrRef
  | { kind: 'shared-plugin'; providerMachineId: string; grantRef: string }
  | { kind: 'builtin'; type: string };
export type StoredSpec = Spec<SpecInstance & { id: string }>;

type Filled = { id: string; title: string; kind: FieldKind; value: Value | null; options: Option[]; waitsFor: string | null; after?: string };
export type VisitorField = Filled & { state: 'choose' | 'default' | 'none' | 'fixed' };
export type Field = VisitorField & { mode: FieldMode; modes: FieldMode[]; written: { layer: string; fixed: boolean; value: Value } | null; changeable: boolean };
export type VisitorBlocker = { code: 'no_candidate' | 'invalid_state' | 'missing_configuration'; message: string; parameter?: string; field?: string };
export type Blocker = VisitorBlocker & { instanceId?: string };
export type ParameterType = { id: string; name: string; fields: { id: string; title: string; kind: FieldKind; after?: string }[] };
export type ConfigurationColumn = { key: string; title: string; kind: 'text' | 'number' | 'choice' | 'switch' | 'secret'; required?: boolean; options?: Option[] };
export type Configuration = {
  key: string; title: string; kind: ConfigurationColumn['kind'] | 'table'; required?: boolean; readOnly?: boolean;
  options?: Option[]; default?: Value; parameterType?: string; columns?: ConfigurationColumn[]; presentSecrets?: Record<string, string[]>;
};
export type Switch = { state: 'on' | 'partial' | 'off'; later: boolean };
export type ShownInstance = {
  id: string; name: string; layer: string; icon: Icon | null; summary: string | null; switch: Switch;
  items: { id: string; category: string; name: string; icon: Icon | null; summary: string | null; on: boolean; shadedBy: { instance: string; item: string }[]; ambiguous: boolean }[];
  configuration?: Configuration[];
  /** With `path`, and only of what is mounted. */
  placement?: 'workspace'; path?: string;
};
export type Removal = { blockers: { kind: 'child' | 'grant' | 'schedule'; id: string; name: string; summary?: string }[]; workspaceCount: number };
/** Why an instance of the layer cannot be taken out of it (`instance_in_use`, of `write` and `reset` alone). */
export type InstanceUse = { instanceId: string; blockers: { kind: 'required' | 'in_use'; id: string; name: string; summary?: string }[] };
export type Contents = {
  layer: string; revision: string; spec: StoredSpec; path: { id: string; name: string }[]; switch: Switch;
  categories: Record<string, { title: string; icon: Icon | null }>; instances: ShownInstance[];
  parameters: { name: string; type: string; layer: string; fields: Field[] }[]; parameterTypes: ParameterType[]; removal: Removal;
  open: { parameters: { name: string; fields: Field[] }[]; blockers: Blocker[] };
};
export type VisitorEnvironment = { id: string; name: string; icon: Icon | null; summary: string | null };
/** All a visiting person is answered: anything more in it is a leak. */
export type VisitorContents = { environment: VisitorEnvironment; open: { parameters: { name: string; fields: VisitorField[] }[]; blockers: VisitorBlocker[] } };

export type Action = { layer: string } & (
  | { do: 'switch-layer'; on: boolean }
  | { do: 'switch-instance'; instance: string; on: boolean }
  | { do: 'switch-item'; instance: string; item: string; on: boolean }
  | { do: 'write-field'; parameter: string; field: string; mode: 'ask' }
  | { do: 'write-field'; parameter: string; field: string; mode: 'default' | 'fixed'; value: Value }
);
export type SecretChange = { key: string; value: string | null } | { key: string; row: string; column: string; value: string | null };
export type SourceKind = InstanceSource['kind'];
/** What `{}` and `{ path }` give to go into `spec.instances`; the holder gives its `id`. Open: its `source`, if any, is not told of here. */
export type SourceDraft = { id?: never; plugin: string; name?: string; config: Record<string, ConfigEntry>; [unknown: string]: unknown };
/** What a row with a `kind` gives: `source` is always there, and says what the row does. `config` has the defaults alone: a setting `required`
 * with no value yet (as `flow` of a timer) is filled in before `write`. */
export type CandidateDraft<Kind extends SourceKind = SourceKind> = SourceDraft & { source: Extract<InstanceSource, { kind: Kind }> };
/** A directory or repository, as `{}` and `{ path }` are answered. */
export type Source = { id: string; name: string; path: string; projectId: string | null; instance: SourceDraft; configuration: Configuration[] };
/** What can be mounted in a layer, as `{ environmentId, kinds }` is answered. `repeatable`: whether a layer can hold more than one; of one that
 * is not, two are the same by `instance.plugin`, or by `providerMachineId` with `grantRef` where shared. */
export type SourceRow = { id: string; name: string; configuration: Configuration[] } & (
  | { kind: 'directory' | 'repository'; repeatable: true; path: string; projectId: string | null; instance: CandidateDraft<'directory' | 'repository'> }
  | { kind: 'installed-plugin'; repeatable: false; instance: CandidateDraft<'installed-plugin'> } & VersionOrRef
  | { kind: 'shared-plugin'; repeatable: false; providerMachineId: string; providerMachineName?: string; grantRef: string; instance: CandidateDraft<'shared-plugin'> }
  | { kind: 'builtin'; repeatable: true; type: string; instance: CandidateDraft<'builtin'> }
);
/** Each way of asking `sources`, with its own answer. */
export type SourcesExchange =
  | { input: { path?: string; id?: never; environmentId?: never; kinds?: never }; result: { sources: Source[]; branches?: never } }
  | { input: { id: string; path?: never; environmentId?: never; kinds?: never }; result: { branches: string[]; default: string | null; sources?: never } }
  | { input: { environmentId: string; kinds: SourceKind[]; path?: never; id?: never }; result: { sources: SourceRow[]; branches?: never } };
/** What one way of asking is answered: `SourcesResult<{ id: string }>` is the branches. */
export type SourcesResult<Input extends SourcesExchange['input']> = SourcesExchange extends infer Each ? Each extends { input: infer Asked; result: infer Result } ? Input extends Asked ? Result : never : never : never;

/** What each operation of coda/work-environment@4 takes and answers. */
export interface Operations {
  list: { input: Record<string, never>; result: { environments: (VisitorEnvironment & { parentId: string | null; revision: string })[] } };
  contents: { input: { id: string; answers?: Answers }; result: Contents | VisitorContents };
  act: { input: { revision: string; action: Action }; result: { id: string; revision: string } };
  /** `revision` null makes the environment. */
  write: { input: { id: string; revision: string | null; spec: Spec }; result: { id: string; revision: string; spec: StoredSpec } };
  remove: { input: { id: string; revision: string }; result: { id: string } };
  /** Puts a layer that is not the root back to a bare one; `spec` is the layer as it is left. */
  reset: { input: { id: string; revision: string }; result: { id: string; revision: string; spec: StoredSpec } };
  'write-secrets': { input: { id: string; revision: string; instanceId: string; changes: SecretChange[] }; result: { id: string; revision: string } };
  /** Which answer goes with which way of asking: `SourcesExchange`. */
  sources: { input: SourcesExchange['input']; result: SourcesExchange['result'] };
}
type Refused = { message: string; effects?: 'none' | 'some' | 'unknown' };
/** An instance of the layer that cannot be taken out of it: always said whole, and nothing was done. */
export type InstanceInUse = { code: 'instance_in_use'; message: string; effects: 'none'; details: InstanceUse };
export type EnvironmentInUse = { code: 'environment_in_use'; message: string; effects: 'none'; details: Removal };
/** The codes said in docs/protocol.md, and of access; one not known here is `UnknownRefusal`. */
export type RefusalCode = 'forbidden' | 'invalid_input' | 'not_found' | 'revision_conflict' | 'invalid_state' | 'idempotency_conflict' | 'unsupported' | 'invalid_invite';
export type Refusal = InstanceInUse | EnvironmentInUse | Refused & { code: RefusalCode; details?: { parameter: string; field: string } };
/** As it comes over the wire, before its code is looked at. */
export type UnknownRefusal = Refused & { code: string; details?: object };

export type OpenTarget = { kind: 'thread'; open: true; environmentId: string; answers: Answers };
export type OpenRequest = { requestId: string; composer: `new-environment:${string}`; text: string; attachments?: string[]; quotes?: string[]; defaultTarget: OpenTarget };
/** What can be changed as a session goes on, by POST /v1/threads/<id>/settings. */
export type SessionField = Filled & { parameter: string; id: 'model' | 'effort' | 'mode' | `option.${string}` };
/** What a session's row has of each; its detail, more. */
export type SessionEnvironment = { id: string; name: string };
export type SessionWorkspace = { id: string; state: 'preparing' | 'ready' | 'reclaimed' | 'failed' };
export type SessionEnvironmentDetail = SessionEnvironment & { values: { title: string; text: string }[]; fields?: SessionField[] };
export type SessionWorkspaceDetail = SessionWorkspace & {
  mounts: { name: string; icon: Icon | null; summary: string | null; state: 'pending' | 'done' | 'failed' }[]; error?: string; retryCommandId?: string;
};
export type AccessEnvironmentGrant = { id: string; subject: string; environmentId: string; label: string; createdAt: number };
export type AccessEnvironmentInvite = { id: string; environmentId: string; label: string; createdAt: number; expiresAt: number };
