// The plugin types (plugin.d.mts, `@coda-console/protocol/types`): which are there, that they are shipped and exported, and that
// nothing of a test host is in them.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { contributionProblem, manifestProblem, SCHEMAS } from '../validate.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const source = read('../plugin.d.mts'), manifest = JSON.parse(read('../package.json'));
const declared = [...source.matchAll(/^export (?:type|interface|declare \w+|const|function|class) (\w+)/gm)].map(([, name]) => name);

test('the public types of a plugin are all declared', () => {
  for (const name of ['Json', 'Ref', 'KeyRef', 'HandledRef', 'Effects', 'BlobPointer', 'CallError', 'QueryOptions', 'CallOptions', 'Caller', 'CallerOrigin', 'CallerPrincipal', 'DelegatedFriend', 'Context',
    'Handler', 'StreamCaller', 'ServeContext', 'StreamContext', 'ServeHandler', 'StreamHandler', 'Interrupted', 'Resume', 'Disposable',
    'SpawnOptions', 'Process', 'NamedProcess', 'NamedProcesses', 'Settings', 'SettingsGetOptions', 'Entry', 'RecordValue', 'RecordFilter', 'RecordChange', 'Event', 'EventScope', 'EventOrigin', 'MachineEvent', 'ProtocolEvent', 'EmitEventOptions', 'EmitEventResult', 'Coda', 'ProtocolObject',
    'Contribution', 'ViewInstance', 'TransactInput', 'TransactScope', 'TransactResult', 'OpenStreamOptions', 'ServiceCaller', 'FriendCaller', 'ModelServiceApi', 'PhysicalModelService', 'LocalModelServiceHandle',
    'TunnelNode', 'TunnelEndpoint', 'TunnelError', 'OpenTunnelOptions', 'TunnelRelayOpening', 'TunnelRelayDecision', 'TunnelPeer', 'TunnelEndpointHandler', 'ServeTunnelHandlers',
    'ManifestContributions', 'PluginFileAction', 'AgentDeclaration', 'PackagedAgentDeclaration']) assert.ok(declared.includes(name), `${name} 没有导出`);
});

test('views.register requires open, synchronous transact or both', () => {
  execFileSync(process.execPath, [
    fileURLToPath(import.meta.resolve('typescript/bin/tsc')),
    '--strict', '--noEmit', '--skipLibCheck', '--module', 'nodenext',
    fileURLToPath(new URL('./views-register.mts', import.meta.url)),
  ], { stdio: 'inherit' });
  const views = /views: Readonly<\{([\s\S]*?)\n  \}>;/.exec(source)[1];
  assert.match(source, /Provide at least one of `open` and `transact`/);
  assert.match(views, /unrecognized action\s+\* return `\{ error: 'unsupported' \}` and never write/);
});

test('packaged transactions distinguish submission, lookup and read-only messages', () => {
  const input = /export type TransactInput = ([\s\S]*?)\n\);/.exec(source)[1];
  const scope = /export type TransactScope = ([\s\S]*?)\n\);/.exec(source)[1];
  const result = /export type TransactResult =([\s\S]*?)\n\n/.exec(source)[1];
  const page = /type TransactPage = \{([\s\S]*?)\n\};/.exec(source)[1];
  for (const key of ['threadId', 'viewId', 'instanceId']) assert.ok(page.includes(`readonly ${key}: string;`), key);
  for (const key of ['grantId', 'generation']) assert.ok(input.includes(`readonly ${key}: string;`), key);
  for (const key of ['subject', 'grant', 'projectId', 'agentRef', 'packaged', 'device', 'generation', 'requestId'])
    assert.ok(scope.includes(`readonly ${key}: string;`), key);
  assert.match(scope, /readonly owner: false;/);
  assert.match(source, /type TransactOperation = 'draft' \| 'submit';/);
  assert.match(input, /API Level 91\.[^\n]*\n  \| \(TransactPage & \{\s+readonly action: 'apply';/);
  assert.match(input, /operation: TransactOperation;\s+readonly objectId: string;\s+readonly version: number;\s+readonly body: \{ readonly text: string \}/);
  assert.match(input, /API Level 91\.[^\n]*\n  \| \{ readonly action: 'receipt'; readonly originalId: string; readonly fingerprint: string; readonly body: Record<string, never> \}/);
  assert.match(input, /API Level 92\.[^\n]*\n  \| \(TransactPage & \{ readonly action: 'messages'; readonly cursor: string \| null; readonly body: Record<string, never> \}/);
  assert.match(scope, /TransactPage & \{\s+readonly action: 'apply';\s+readonly active: true;\s+readonly operations: readonly \[TransactOperation\];\s+readonly fingerprint: string;/);
  assert.doesNotMatch(scope, /readonly userSubmission: true;/);
  assert.ok(scope.includes("{ readonly action: 'receipt' }"));
  assert.ok(scope.includes("TransactPage & { readonly action: 'messages'; readonly active: true; readonly operations: readonly TransactOperation[] }"));
  assert.ok(result.includes("{ action: 'apply' | 'receipt'; data: { state: 'committed'; version: number } }"));
  assert.ok(result.includes("{ action: 'messages'; data: { cursor: string; items: { objectId: string; version: number; text: string; allowed: readonly TransactOperation[] }[] } }"));
  assert.match(result, /allowed: readonly TransactOperation\[\]/);
  const contract = /\/\*\*((?:(?!\*\/)[^])*)\*\/\s*export type TransactResult/.exec(source)[1].replace(/\s*\n\s*\*\s*/g, ' ');
  assert.match(contract, /Return `\{ error \}` only before any write/);
  assert.match(contract, /host maps callback codes to wire errors/);
  assert.match(contract, /API Level 91 only a valid `committed` result is definitive\. The host reports `\{ error \}` as `interrupted` with `effects: 'unknown'`/);
  assert.match(contract, /API Level 92 and later the host treats a valid `\{ error \}` as a definitive rejection with no writes/);
});

test('ManifestContributions types the optional manifest keys, all optional', () => {
  assert.ok(declared.includes('ManifestContributions'));
  const body = /export interface ManifestContributions \{([\s\S]*?)\n\}/.exec(source)?.[1];
  assert.match(body, /\boptionalProtocolImplementations\?: string\[\];/);
  assert.match(body, /\breservedAccordKinds\?: string\[\];/);
  assert.match(body, /\bfriendStreams\?: \{ kind: string; streams: string\[\] \}\[\];/);
  assert.match(body, /\bfriendTunnels\?: \{ relay\?: boolean; endpoints\?: string\[\] \};/);
});

test('ManifestContributions types fileActions, shaped as the schema has them', () => {
  const body = /export interface ManifestContributions \{([\s\S]*?)\n\}/.exec(source)?.[1];
  assert.match(body, /\bfileActions\?: readonly PluginFileAction\[\];/);
  const action = /export interface PluginFileAction \{([\s\S]*?)\n\}/.exec(source)?.[1];
  const { properties, required } = SCHEMAS['file-actions.json'].items;
  const members = [...action.matchAll(/^  (\w+)(\??):/gm)];
  assert.deepEqual(members.map(([, name]) => name), Object.keys(properties));
  assert.deepEqual(members.filter(([, , optional]) => !optional).map(([, name]) => name), required);
});

test('ManifestContributions types agents and packagedAgents, shaped as the schemas have them', () => {
  const body = /export interface ManifestContributions \{([\s\S]*?)\n\}/.exec(source)?.[1];
  assert.match(body, /\bagents\?: AgentDeclaration\[\];/);
  assert.match(body, /\bpackagedAgents\?: PackagedAgentDeclaration\[\];/);
  const agent = /export interface AgentDeclaration \{([\s\S]*?)\n\}/.exec(source)?.[1];
  for (const member of ['id: string;', 'displayName: string;', 'icon: \\{ light: string; dark\\?: string; template\\?: boolean \\};', 'command: string;'])
    assert.match(agent, new RegExp(`^  ${member}$`, 'm'), `必填 ${member}`);
  for (const member of ['modes\\?:', 'skillsDir\\?: string;', 'configFiles\\?: string\\[\\];', 'setupHint\\?: string;', 'packaged\\?: true;'])
    assert.match(agent, new RegExp(`^  ${member}`, 'm'), `可选 ${member}`);
  assert.doesNotMatch(agent, /^  (?:id|displayName|icon|command)\?:/m);
  const declaration = /export interface PackagedAgentDeclaration \{([\s\S]*?)\n\}/.exec(source)?.[1];
  for (const member of ['id: string;', 'displayName: string;', 'description: string;', 'agents: string[];', 'grants: string[];'])
    assert.ok(declaration.includes(`  ${member}`), `必填 ${member}`);
  assert.match(declaration, /^  instructions\?: string \| \{ command: string \};$/m);
  assert.match(declaration, /^  skills\?: string\[\];$/m);
  assert.doesNotMatch(declaration, /^  (?:id|displayName|description|agents|grants)\?:/m);
});

test('isolated adapter declarations match the Core command constraints', () => {
  const declaration = /export interface AgentDeclaration \{([\s\S]*?)\n\}/.exec(source)?.[1];
  assert.match(declaration, /^  isolated\?: \{ command: string \};$/m);
  const agent = { id: 'fixture', displayName: 'Fixture', icon: { light: 'icon.pdf' }, command: 'run' };
  const problem = fields => contributionProblem(SCHEMAS['agents.json'], { contributes: { agents: [{ ...agent, ...fields }] } }, 'agents');
  assert.equal(problem({}), null);
  for (const command of ['x', 'x'.repeat(4096)]) assert.equal(problem({ isolated: { command } }), null);
  for (const isolated of [null, true, {}, { command: 1 }, { command: '' }, { command: 'x'.repeat(4097) }, { command: 'run', extra: true }])
    assert.ok(problem({ isolated }), JSON.stringify(isolated));
});

test('a manifest that uses neither packagedAgents nor packaged still passes, and a packaged one passes too', () => {
  const agent = { id: 'claude', displayName: 'Claude', icon: { light: 'icon.pdf' }, command: 'run' };
  assert.equal(manifestProblem({ name: 'kit', engines: { coda: 12 }, contributes: { agents: [agent] } }), null);
  assert.equal(contributionProblem(SCHEMAS['agents.json'], { contributes: { agents: [agent] } }, 'agents'), null);
  const packaged = { name: 'space-butler', contributes: { agents: [{ ...agent, packaged: true }], packagedAgents: [{ id: 'butler', displayName: 'B', description: 'd', agents: ['claude'], grants: [] }] } };
  assert.equal(contributionProblem(SCHEMAS['packaged-agents.json'], packaged, 'packagedAgents'), null);
  assert.equal(contributionProblem(SCHEMAS['agents.json'], packaged, 'agents'), null);
});

test('Coda types stopping an owned isolated runtime by runtime, scope and participant', () => {
  const coda = /export interface Coda \{([\s\S]*?)\n\}\n/.exec(source)?.[1];
  assert.match(coda, /Core API Level 61\. Stops the Core-hosted isolated session owned by this plugin/);
  assert.match(coda, /^  isolated: Readonly<\{ stop\(input: \{ runtime: string; scope: string; participant: string \}\): Promise<void> \}>;$/m);
});

test('settings.get and spawn take an optional project, the old forms staying valid', () => {
  const options = /export interface SettingsGetOptions \{([\s\S]*?)\n\}/.exec(source)?.[1];
  assert.match(options, /^  project\?: string;$/m);
  assert.doesNotMatch(options, /^  (?!project)\w+\??:/m);
  const settings = /export interface Settings \{([\s\S]*?)\n\}/.exec(source)?.[1];
  assert.match(settings, /^  get\(options\?: SettingsGetOptions\): Promise<Json>;$/m);
  assert.doesNotMatch(settings, /^  get\(\): Promise<Json>;$/m);
  const spawn = /export interface SpawnOptions \{([\s\S]*?)\n\}/.exec(source)?.[1];
  assert.match(spawn, /^  project\?: string;$/m);
  for (const old of ['cwd?: string;', 'env?: Record<string, string>;', 'name?: string;']) assert.ok(spawn.includes(`  ${old}`), `SpawnOptions 原有的 ${old}`);
  const comment = /\/\*(?:(?!\*\/)[^])*\*\/\s*\n  project\?: string;/.exec(spawn)?.[0] ?? '';
  for (const word of [/CODA_PLUGIN_SETTINGS/, /CODA_PLUGIN_SECRETS/, /machine level, then tag, then directory/, /stay the machine-level ones/, /live one that exists on this machine/, /in effect/, /cannot be used together with `name`/, /restricted\s+\*\s+guest's call/])
    assert.match(comment, word, `SpawnOptions.project: ${word}`);
  const get = /\/\*(?:(?!\*\/)[^])*\*\/\s*\n  project\?: string;/.exec(options)?.[0] ?? '';
  for (const word of [/live one that exists on this machine/, /in effect/, /refused/, /machine-level settings/]) assert.match(get, word, `SettingsGetOptions.project: ${word}`);
  assert.match(/\/\*(?:(?!\*\/)[^])*\*\/\s*\n  get\(options\?/.exec(settings)?.[0] ?? '', /Secrets are never among them/);
  // Context['spawn'] is Coda['spawn'], so it has `project` of SpawnOptions; neither Coda nor Context has a new top-level member of it.
  assert.match(source, /^  spawn: Coda\['spawn'\];$/m);
  assert.match(source, /^  spawn\(command: string, args\?: string\[\], options\?: SpawnOptions\): Promise<Process>;$/m);
  assert.doesNotMatch(/export interface Coda \{([\s\S]*?)\n\}\n/.exec(source)?.[1], /^  (?:project|getSettings|settingsFor)\b/m);
  assert.doesNotMatch(/export interface Context \{([\s\S]*?)\n\}\n/.exec(source)?.[1], /^  (?:project|settings)\b/m);
  // The negative cases of the type: a `project` that is no string is not accepted by either form.
  assert.doesNotMatch(source, /project\?: (?!string;)(?!string \| null;)/);
  assert.doesNotMatch(source, /\bproject\?: (?:string \| undefined|number|boolean|Json|unknown|any)\b/);
});

test('Coda declares openStream, a friend is a caller of a stream only', () => {
  const coda = /export interface Coda \{([\s\S]*?)\n\}\n/.exec(source)?.[1];
  assert.match(coda, /^  openStream\(record: Ref, name: string, options\?: OpenStreamOptions\): Promise<Response>;$/m);
  // the comment says how the host judges it: `coda/plugin@1` and `coda/accord@1` are Coda's own that only this machine keeps,
  // so for them no defining or implementing opens anything, only a group in `uses` or `optionalUses`
  const comment = member => new RegExp(`/\\*(?:(?!\\*/)[^])*\\*/\\s*\n\\s*${member}\\(`).exec(coda)?.[0] ?? '';
  const open = comment('openStream');
  for (const word of [/`contributes\.protocols`/, /implements in force/, /only this machine\s+\* keeps/, /implementing does not make/, /`uses` or `optionalUses`/, /no group is open\s+\* to no plugin/, /`friend-streams`/])
    assert.match(open, word, `openStream: ${word}`);
  const options = /export interface OpenStreamOptions \{([^}]*)\}/.exec(source)?.[1];
  for (const member of ['method?: \'GET\' | \'POST\'', 'suffix?: string', 'search?: string', 'headers?: Record<string, string>', 'body?: BodyInit | null', 'signal?: AbortSignal'])
    assert.ok(options.includes(member), member);
  assert.match(source, /export type StreamCaller = \(ServiceCaller & \{ readonly delegatedFriend\?: DelegatedFriend \}\) \| FriendCaller;/);
  assert.match(source, /export interface ServeContext \{\s+caller: ServiceCaller;/);
  assert.match(source, /export interface StreamContext extends Omit<ServeContext, 'caller'> \{\s+caller: StreamCaller;/);
  const friend = /export interface FriendCaller \{([\s\S]*?)\n\}/.exec(source)?.[1];
  for (const member of ['author', 'channel', 'scope']) assert.match(friend, new RegExp(`^    ${member}: string;$`, 'm'));
  for (const origin of ['machine', 'plugin', 'parent', 'principal']) assert.match(friend, new RegExp(`\\b${origin}\\?: never;`));
});

test('CallerPrincipal is a read-only verified identity, hung on CallerOrigin and the view instance, with its safety boundary written', () => {
  const principal = /export interface CallerPrincipal \{([\s\S]*?)\n\}/.exec(source)?.[1];
  assert.match(principal, /^  readonly subject: string;$/m);
  assert.doesNotMatch(principal, /\bowner\b/);
  execFileSync(process.execPath, [fileURLToPath(import.meta.resolve('typescript/bin/tsc')), '--strict', '--noEmit', '--skipLibCheck',
    '--module', 'nodenext', fileURLToPath(new URL('./caller-principal.mts', import.meta.url))], { stdio: 'inherit' });
  assert.match(principal, /^  readonly grant\?: string;$/m);
  assert.match(principal, /^  readonly project\?: string;$/m);
  assert.match(principal, /^  readonly scopes\?: readonly string\[\];$/m);
  assert.match(principal, /ed25519:/);
  assert.doesNotMatch(principal, /^  (?!readonly)\w+\??:/m);
  assert.doesNotMatch(source.slice(source.indexOf('export interface CallerOrigin'), source.indexOf('export type Caller =')), /feishu|space-butler|testbed|remote-desktop|host-slots/i);
  const comment = /\/\*(?:(?!\*\/)[^])*\*\/\s*\nexport interface CallerPrincipal/.exec(source)?.[0] ?? '';
  for (const word of [/set by the host alone/, /never taken from what a page, a request body or its parameters/, /cannot verify/, /must never be read as a guest holding write permission/])
    assert.match(comment, word, `CallerPrincipal: ${word}`);
  assert.match(/export interface CallerOrigin \{([\s\S]*?)\n\}/.exec(source)?.[1], /^  principal\?: CallerPrincipal;$/m);
  assert.match(/export interface CallerOrigin \{([\s\S]*?)\n\}/.exec(source)?.[1], /^  readonly source\?: 'native' \| 'page';$/m);
  assert.match(source, /export type ServiceCaller = .*& CallerOrigin;/);
  assert.match(source, /export type Caller = .*& CallerOrigin;/);
  const view = /export interface ViewInstance \{([\s\S]*?)\n\}/.exec(source)?.[1];
  assert.match(view, /^  caller: \{ local\?: boolean; device\?: string; name\?: string; principal\?: CallerPrincipal \};$/m);
  assert.match(view, /^  context: \{ session: string \| null; project\?: string \| null; args: Json \| null \};$/m);
  assert.match(view, /never from what the page says of itself/);
  assert.doesNotMatch(read('../stable/view.json'), /window\.coda\.project/);
});

test('DelegatedFriend is a read-only friend the host verified, on Caller and StreamCaller but a friend\'s, apart from CallerPrincipal', () => {
  const delegated = /export interface DelegatedFriend \{([\s\S]*?)\n\}/.exec(source)?.[1];
  assert.deepEqual([...delegated.matchAll(/^  (readonly )?(\w+)(\??): (.+);$/gm)].map(([, readonly, name, optional, type]) => `${readonly}${name}${optional}: ${type}`),
    ['readonly machine: string', 'readonly bindingAuthor: string', 'readonly author: string', 'readonly rootAuthor?: string', 'readonly channel: string',
      'readonly scope: string', 'readonly viaMachine: string']);
  assert.doesNotMatch(delegated, /^  (?!readonly)\w+\??:/m);
  assert.match(delegated, /`link:<link ID>` or `node:<node ID>`/);
  const comment = /\/\*(?:(?!\*\/)[^])*\*\/\s*\nexport interface DelegatedFriend/.exec(source)?.[0] ?? '';
  for (const word of [/injected by the host alone/, /single-hop delegation/, /checking the binding again here/, /a caller writes of itself is of no effect/,
    /not relayed on ordinary cross-machine calls/, /cannot be delegated again/, /kept apart from `CallerPrincipal`/, /grants no access to any resource by itself/,
    /checks `rootAuthor` against the grant/, /verifies on its original,\s+live/])
    assert.match(comment, word, `DelegatedFriend: ${word}`);

  // Every branch of Caller may carry it; of StreamCaller, every branch but a friend's, which may never.
  assert.match(source, /^export type Caller = \(\{ local: true \} \| \{ device: string; name\?: string \} \| \{ machine: string; device\?: string; name\?: string \}\) & \{ readonly delegatedFriend\?: DelegatedFriend \} & CallerOrigin;$/m);
  assert.match(source, /^export type StreamCaller = \(ServiceCaller & \{ readonly delegatedFriend\?: DelegatedFriend \}\) \| FriendCaller;$/m);
  const friend = /export interface FriendCaller \{([\s\S]*?)\n\}/.exec(source)?.[1];
  assert.match(friend, /^  readonly delegatedFriend\?: never;$/m);
  // `friend` only gains optional read-only fields; `author` stays a plain string.
  const binding = /^  friend: \{([\s\S]*?)\n  \};$/m.exec(friend)?.[1];
  for (const member of ['author', 'channel', 'scope']) assert.match(binding, new RegExp(`^    ${member}: string;$`, 'm'));
  for (const member of ['machine', 'bindingAuthor', 'rootAuthor']) assert.match(binding, new RegExp(`^    readonly ${member}\\?: string;$`, 'm'));
  assert.doesNotMatch(binding, /^    (?:readonly )?author\?/m);

  // CallerPrincipal, CallerOrigin, ServiceCaller and the contexts never name DelegatedFriend.
  const principal = /export interface CallerPrincipal \{([\s\S]*?)\n\}/.exec(source)?.[1];
  assert.deepEqual([...principal.matchAll(/^  readonly (\w+\??):/gm)].map(([, name]) => name), ['subject', 'grant?', 'project?', 'scopes?']);
  assert.match(source, /^export type ServiceCaller = \(\{ local: true \} \| \{ device: string; role: 'client' \| 'backend'; name\?: string \} \| \{ plugin: string \}\) & CallerOrigin;$/m);
  const bodyOf = head => {
    const at = source.indexOf(`export interface ${head} {`);
    assert.ok(at >= 0, head);
    return /\{([\s\S]*?)\n\}/.exec(source.slice(at))[1];
  };
  for (const head of ['CallerPrincipal', 'CallerOrigin', 'Context', 'ServeContext', "StreamContext extends Omit<ServeContext, 'caller'>"])
    assert.doesNotMatch(bodyOf(head), /delegatedFriend|DelegatedFriend/, head);
  assert.match(/export interface Context \{([\s\S]*?)\n\}/.exec(source)?.[1], /^  caller\?: Caller;$/m);
  assert.match(source, /export interface ServeContext \{\s+caller: ServiceCaller;/);
  assert.match(source, /export interface StreamContext extends Omit<ServeContext, 'caller'> \{\s+caller: StreamCaller;/);
});

test('Coda declares openTunnel and serveTunnel, with the permission and manifest rules in their comments, and no business word', () => {
  assert.match(source, /^import type \{ Duplex, Readable, Writable \} from 'node:stream';$/m);
  const coda = /export interface Coda \{([\s\S]*?)\n\}\n/.exec(source)?.[1];
  assert.match(coda, /^  openTunnel\(options: OpenTunnelOptions\): Promise<Duplex>;$/m);
  assert.match(coda, /^  serveTunnel\(handlers: ServeTunnelHandlers\): Promise<\{ dispose\(\): Promise<void> \}>;$/m);
  const comment = member => new RegExp(`/\\*(?:(?!\\*/)[^])*\\*/\\s*\n\\s*${member}\\(`).exec(coda)?.[0] ?? '';
  for (const word of [/`uses` or `optionalUses`/, /`friend-tunnels`/, /end-to-end authenticated/, /`authorize`/, /`READY`/, /allowHalfOpen/, /`TunnelError`/])
    assert.match(comment('openTunnel'), word, `openTunnel: ${word}`);
  for (const word of [/`contributes\.friendTunnels\.relay`/, /`contributes\.friendTunnels\.endpoints`/, /`dispose\(\)`/])
    assert.match(comment('serveTunnel'), word, `serveTunnel: ${word}`);
  assert.match(source, /export interface TunnelError extends CallError \{\s+[^}]*edge\?: number;/);
  assert.match(source, /export type TunnelRelayDecision = boolean \| \{ allow: boolean; signal\?: AbortSignal \};/);
  assert.match(source, /authenticated end to end/);
  assert.match(source, /neither the relays' identities nor any permission a relay has/);
  assert.match(source, /1 <= hopIndex <= route\.length - 2/);
  const tunnel = source.slice(source.indexOf('export interface TunnelNode'), source.indexOf('export interface Settings'));
  assert.doesNotMatch(tunnel, /group/i);
  assert.doesNotMatch(coda.slice(coda.indexOf('openTunnel'), coda.indexOf('serveTunnel')), /group/i);
});

test('Coda declares modelServices (Trial), with the types it speaks in', () => {
  assert.match(source, /export type ModelServiceApi = 'openai-completions' \| 'openai-responses' \| 'anthropic-messages' \| 'openai-speech' \\| 'gemini-generate';/);
  const physical = /export interface PhysicalModelService \{([\s\S]*?)\n\}/.exec(source)?.[1];
  for (const member of ['kind: ModelServiceApi', 'id: string', 'name: string', 'owner: string', 'location: string', 'ref: string', 'title: string', 'url: string',
    'path: string', 'stamp: string', 'local: boolean', 'offline: boolean', 'heardAt: number | null'])
    assert.ok(physical.includes(`  ${member};`), member);
  const handle = /export interface LocalModelServiceHandle extends Disposable \{([\s\S]*?)\n\}/.exec(source)?.[1];
  for (const member of ['readonly id: string', 'readonly api: ModelServiceApi', 'readonly name: string', 'readonly service: string'])
    assert.ok(handle.includes(`  ${member};`), member);
  assert.match(handle, /^  update\(entry: \{ url\?: string; revision\?: string \}\): void;$/m);
  const coda = /export interface Coda \{([\s\S]*?)\n\}\n/.exec(source)?.[1];
  const services = /modelServices: Readonly<\{([\s\S]*?)\n  \}>;/.exec(coda)?.[1];
  assert.match(services, /^    listPhysical\(options\?: \{ api\?: ModelServiceApi \}\): Promise<PhysicalModelService\[\]>;$/m);
  assert.match(services, /^    registerLocal\(id: string, entry: \{ url: string; revision\?: string \}\): LocalModelServiceHandle;$/m);
  assert.match(services, /^    onPhysicalChanged\(fn: \(\) => void\): Disposable;$/m);
  assert.match(services, /^    provide\(id: string, entry: ProvidedModelServiceEntry\): ProvidedModelServiceHandle;$/m);
  assert.match(source, /export type ProvidedModelServiceApi = 'openai-completions' \| 'openai-responses' \| 'anthropic-messages';/);
  const entry = /export interface ProvidedModelServiceEntry \{([\s\S]*?)\n\}/.exec(source)?.[1];
  for (const member of ['api: ProvidedModelServiceApi', 'title: string', 'url: string', 'incarnation: string', 'revision?: string', 'keySet?: boolean'])
    assert.ok(entry.includes(`  ${member};`), member);
  const provided = /export interface ProvidedModelServiceHandle \{([\s\S]*?)\n\}/.exec(source)?.[1];
  for (const member of ['readonly id: string', 'readonly api: ProvidedModelServiceApi', 'readonly name: string', 'readonly service: string',
    'readonly ready: Promise<void>', 'update(entry: { url?: string; revision?: string; keySet?: boolean }): void', 'dispose(): Promise<void>'])
    assert.ok(provided.includes(`  ${member};`), member);
  assert.match(coda, /\* Trial\. Model services of the space/);
});

test('nothing of a test host is declared or named', () => {
  for (const name of ['TestHost', 'TestPlugin', 'TestCallOptions', 'ProtocolImplementation', 'createTestHost', 'TEST_OWNER'])
    assert.ok(!declared.includes(name) && !new RegExp(`\\b${name}\\b`).test(source), `${name} 不属于协议包`);
  assert.doesNotMatch(source, /test host|plugin-test-host/i);
});

test('the types are exported as ./types and shipped in the package', () => {
  assert.equal(manifest.exports['./types'], './plugin.d.mts');
  assert.ok(manifest.files.includes('plugin.d.mts'));
  assert.equal(fileURLToPath(import.meta.resolve('@coda-console/protocol/types')), fileURLToPath(new URL('../plugin.d.mts', import.meta.url)));
});

test('events: the envelope, machine events, coda.emit and a compatible coda.on', () => {
  assert.match(source, /export type EventScope = 'project' \| 'machine';/);
  const origin = /export interface EventOrigin \{([\s\S]*?)\n\}/.exec(source)?.[1];
  assert.match(origin, /readonly kind: string;/);
  assert.match(origin, /readonly id\?: string;/);
  assert.match(origin, /readonly plugin\?: string \| null;/);
  const event = /export interface Event<[^>]*(?:>[^>]*)?> \{([\s\S]*?)\n\}/.exec(source)?.[1];
  for (const field of ['name: string;', 'kind: string;', 'subject: string;', 'project: string;', 'publisher: string;', 'data: T;',
    'readonly id?: string;', 'readonly owner?: string;', "readonly scope?: 'project';", 'readonly origin?: EventOrigin | null;']) assert.ok(event.includes(field), field);
  assert.ok(!event.includes('readonly project: string;'));
  for (const field of ['name', 'kind', 'subject', 'data', 'publisher']) assert.ok(!event.includes(`readonly ${field}`), field);
  const machine = /export interface MachineEvent<[^>]*(?:>[^>]*)?> \{([\s\S]*?)\n\}/.exec(source)?.[1];
  for (const field of ['readonly project: null;', "readonly scope: 'machine';", 'readonly name: string;', 'readonly kind: string;', 'readonly subject: string;',
    'readonly data: T;', 'readonly publisher: string;', 'readonly id?: string;', 'readonly owner?: string;', 'readonly origin?: EventOrigin | null;']) assert.ok(machine.includes(field), field);
  assert.match(source, /export type ProtocolEvent<T = .*?> = Event<T> \| MachineEvent<T>;/);
  assert.match(/export interface EmitEventOptions \{([\s\S]*?)\n\}/.exec(source)?.[1], /readonly subject: string;\s*readonly data\?: Json;\s*readonly project\?: string;/);
  assert.match(/export interface EmitEventResult \{([\s\S]*?)\n\}/.exec(source)?.[1], /readonly id: string;/);
  const coda = /export interface Coda \{([\s\S]*?)\n\}/.exec(source)?.[1];
  assert.match(coda, /^  emit\(name: string, options: EmitEventOptions\): Promise<EmitEventResult>;$/m);
  const ons = coda.split('\n').filter(line => /^  on[<(]/.test(line));
  assert.deepEqual(ons, [
    "  on<T = Json>(name: string, fn: (event: MachineEvent<T>) => void, options: { readonly scope: 'machine' }): Disposable;",
    "  on<T = { [key: string]: Json }>(name: string, fn: (event: Event<T>) => void, options?: { readonly scope?: 'project' }): Disposable;",
    '  on(name: string, fn: (event: Event) => void): Disposable;',
  ]);
  assert.match(source, /^export interface Event<T = \{ \[key: string\]: Json \}> \{$/m);
  assert.match(source, /^export interface MachineEvent<T = Json> \{$/m);
  assert.match(source, /^export type ProtocolEvent<T = Json> = Event<T> \| MachineEvent<T>;$/m);
});
