// Types of what a plugin's module queries and answers by (docs/plugins.md「调用」, coda#2749 3.1 and 第 7 节), and of the
// records (coda#2749 3.7), as `@coda-console/protocol/types`. All on the trial surface: they may change from one version of
// Coda to the next. Only these members of `coda` are typed here; the others are not yet.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Duplex, Readable, Writable } from 'node:stream';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
/** A record: its protocol and its ID, the space's one. */
export type Ref = { kind: string; id: string };
/**
 * A record this plugin writes, as it names it: its protocol and the plugin's own key (1–256 characters: a device's udid,
 * `account:group`, a source's name). Its ID is derived by the host from this backend, the plugin, the kind and the key,
 * the same every time; the plugin makes no ID, nor keeps a table from its keys to IDs.
 */
export type KeyRef = { kind: string; key: string };
/** A record a call is of, as its handler is given it: with its `key` when it is this plugin's own on this machine. */
export type HandledRef = Ref & { key?: string };
/** How much a call that failed did: nothing, some of it, or none can say. */
export type Effects = 'none' | 'some' | 'unknown';

/**
 * A blob pointer, as `coda.pointer` makes it: which machine has the content (`owner`, its ID) and where there (`path`), with
 * what its writer says of it. A reader takes it to Coda as it is; a pointer is not the content.
 */
export interface BlobPointer {
  owner: string;
  path: string;
  name?: string;
  size?: number;
  mime?: string;
  /** Of the whole content, lowercase hex. */
  sha256?: string;
}

/** A failed call, as its caller sees it and as `coda.error` makes it. */
export interface CallError extends Error {
  code: string;
  effects?: Effects;
  retryAfterMs?: number;
}

export interface QueryOptions {
  /** Going off, the call is given up: it fails as an `AbortError`. */
  signal?: AbortSignal;
  /** Milliseconds; at most the operation's own `timeout`, or 30 seconds. */
  timeout?: number;
}

export interface CallOptions {
  /**
   * The call's idempotency key, by default a new one: made again with the same key and the same content, it is the same call,
   * not done again, its outcome the first one's; with other content it is refused (`idempotency_conflict`, `none`).
   */
  id?: string;
  /** Going off, the call is cancelled and not waited on: it fails as an `AbortError`. */
  signal?: AbortSignal;
  /** Milliseconds it is waited on; past them it is given up (its callee asked to cancel) and fails as a `TimeoutError`. */
  timeout?: number;
  /** How the call goes, as its handler says it (`ctx.progress`): a hint; only the latest is kept, and it may be lost. */
  onProgress?(value: Json): void;
}

/**
 * What a call says of where it came from, beside who is before it. All optional, filled by Coda when it can; only the direct
 * caller is given, never the whole chain of parents.
 * - `machine`: the ID of the backend the call was made from. The receiver checks it itself against where the envelope came from.
 * - `plugin`: the plugin the call is made as. Relayed by the originating backend: the receiver cannot check it on its own.
 * - `parent`: whoever made the call directly, e.g. the session that did, an opaque reference. Relayed too, not checkable.
 * The page's opener (`device`, `name`, `local`) is relayed by the originating backend as well.
 * - `source`: the direct entry verified by the holder for a protocol call. Only the host sets it. A page keeps its
 *   plugin and instance whoever opened it. An absent source never proves native origin.
 * - `principal`: whom the call is for (`CallerPrincipal`), filled only by this machine's host: from a checked human proof, or, for
 *   a session of this machine calling a plugin's tool or publishing an event, from whom the host finds that session belongs to.
 *   Never from anything a page, a request body or its parameters, or another caller says of itself, and never relayed on trust: a
 *   call forwarded from another backend, which this machine cannot verify, carries none. Absent also on an older channel or host.
 *   Its absence never grants a guest any write permission.
 *
 * Read where a call came from by value, not by whether a property exists. Since 6.25.0 `machine` and `plugin` may be on any
 * branch of `Caller` and `StreamCaller` but a friend's (`FriendCaller`, which has neither), so `'machine' in caller` and `'plugin' in caller` no longer tell the branches apart,
 * and TypeScript types the field as `string | undefined` after such a check. Tell this machine's own client (`local`), a
 * device (`device`, and `role` of a `StreamCaller`) and a plugin by those fields and the values of `machine` and `plugin`.
 * The two mean the same on every branch: `machine` is always the ID of the backend the call was made from, which the
 * receiver checks against the envelope; a `StreamCaller`'s `plugin` is the plugin the call is made as, checked by this machine
 * (by its token, or by Coda's own entry) when the last hop is this machine, relayed and not checkable by this machine when
 * the last hop is another backend (`role: 'backend'`). So `s.plugin !== undefined` and `caller.machine !== undefined` say only
 * that there is a value; the old branch of a plugin checked by this machine is `s.plugin !== undefined && !('device' in s) && !('local' in s)`,
 * and a call relayed from another backend is `caller.machine !== undefined && caller.machine !== selfId`.
 */
export interface CallerOrigin {
  readonly source?: 'native' | 'page';
  machine?: string;
  plugin?: string;
  parent?: { kind: string; id: string };
  principal?: CallerPrincipal;
}

/**
 * Whom a call or a page is for, as this machine's host judges it. Read-only, and set by the host alone: it is
 * never taken from what a page, a request body or its parameters, or any other caller says of itself. It has two sources:
 * - A native client's or a page's entrance: the human proof the host verified on that request.
 * - A session of this machine calling a plugin's tool or publishing an event (from API Level 117): whom the session belongs to,
 *   worked out by the host at each use, whatever began the turn. It says only that: not that the person sent this turn, nor that
 *   they have just consented. What needs their consent is asked with a card only they can answer.
 *
 * It is absent when the host has nobody to name (an older channel or host; a call forwarded across machines that this machine
 * cannot verify; for a session, no administrator anchored on this machine, or a parent session on another machine), and a
 * missing `principal` must never be read as a guest holding write permission.
 *
 * It says who, never what kind of person: the host has judged at its entrance whether the call may be made, so a handler
 * keeps apart what is different people's by `subject` and does not ask whether the person is this machine's own. Which programs
 * may start a thing, and whether it may be granted, is declared by the protocol (`capabilities`: `carriers`, `grantable`). Nothing
 * is declared for people alone: with `client` goes `session`, and what is to be held back asks for approval.
 * A native resource operation requires a verified native source as well. To check a lost write reply the same subject
 * re-signs the request to the original holder with the same record, operation and requestId, `lookupOnly: true` and
 * `input: {}`. The host reads the retained outcome without invoking the handler, even when no outcome is found.
 */
export interface CallerPrincipal {
  /** The person's public key, `ed25519:` and 64 lowercase hexadecimal digits. */
  readonly subject: string;
  /** The ID of the access grant the person matched, when they are let in by one. */
  readonly grant?: string;
  /** The ID of the project the matched grant is for. */
  readonly project?: string;
  /** The scopes the matched grant allows. */
  readonly scopes?: readonly string[];
}

/**
 * A friend (outside the space) on whose behalf a call or a stream reaches this machine, as its host verified it. Read-only, and
 * injected by the host alone: after verifying a single-hop delegation signed by the backend it names (`viaMachine`), or, for a
 * friend bound to this machine itself, after checking the binding again here; one a caller writes of itself is of no effect.
 * It is not relayed on ordinary cross-machine calls and cannot be delegated again: a call its handler makes onward carries
 * none. It is kept apart from `CallerPrincipal`, whom the call is for as this machine's host judges it: neither stands for the
 * other, nor is one turned into the other. It grants no access to any resource by itself: admitting a friend by a Resource Grant
 * (`coda/resource-grant@1`) checks `rootAuthor` against the grant, which the holder verifies on its original, live, then.
 *
 * Its keys are bound as the host checked them, and one not so bound is never injected: `author` is always `bindingAuthor`.
 * A personal binding (a personal certificate in force) has `rootAuthor`, and `rootAuthor`, `author` and `bindingAuthor` are
 * one key, `machine` the device the friend asks from, which may be another; a bare machine binding has no `rootAuthor`, and
 * `author`, `bindingAuthor` and `machine` are one key.
 */
export interface DelegatedFriend {
  /** The machine public key of the device the friend asks from (`ed25519:…`); in a bare machine binding, also `author` and `bindingAuthor`. */
  readonly machine: string;
  /** The author public key of the binding (`ed25519:…`); always `author`. */
  readonly bindingAuthor: string;
  /** The author verified now (`ed25519:…`); always `bindingAuthor`. */
  readonly author: string;
  /** The personal root identity a personal certificate in force proves (`ed25519:…`), also `author` and `bindingAuthor`; absent for a bare machine binding. */
  readonly rootAuthor?: string;
  /** The channel the binding came in by: `link:<link ID>` or `node:<node ID>`. */
  readonly channel: string;
  /** The scope the binding was admitted in. */
  readonly scope: string;
  /** The ID of the backend that signed the single-hop delegation; this machine's own ID for a delegation of its own. */
  readonly viaMachine: string;
}

/**
 * Who made a doing call or a query. When a page's opener is before it, `local: true` (Coda's own client on this machine) or
 * `device` (with its `name` if known). A call forwarded from another backend has no `local` but the `machine` it was made from
 * (that one's ID), a device kept as it is: so `{ machine }` or `{ machine, device, name? }`. A bare `{ machine }` may be a page
 * opened by that machine's own client or any other call from that machine, so these fields alone do not tell whether a page
 * made the call. Each form may also carry a `CallerOrigin`, and `delegatedFriend` when the host verified the friend it is made
 * on behalf of (`DelegatedFriend`).
 */
export type Caller = ({ local: true } | { device: string; name?: string } | { machine: string; device?: string; name?: string }) & { readonly delegatedFriend?: DelegatedFriend } & CallerOrigin;

/** What a handler of a call is given beside its input. A handler of a query, and `resume`, have no `progress` nor `ask`. */
export interface Context {
  /** This call's ID, the host's, unique: the same for the same caller's same request. */
  id: string;
  /** The record the call is of; with its `key` when it is this plugin's own. */
  record: HandledRef;
  /**
   * Goes off when the caller gives up or cancels (`AbortError`) or the deadline passes (a query's `timeout`, a doing
   * call's `TimeoutError`). A doing call's handler still ends it: thrown its reason, it is cancelled or timed out.
   */
  signal: AbortSignal;
  /** When the call's time is up, in milliseconds since the epoch; a doing call may have none. */
  deadline: number | null;
  /** `coda.query` under this call: given up on with it, and given at most the time it has left. Only queries. */
  query: Coda['query'];
  /**
   * `coda.spawn` under this call: ended as `signal` goes off, and, still running, once the call has ended (its handler
   * returned or threw, or the host ended it). One `name`d outlives it.
   */
  spawn: Coda['spawn'];
  /** A doing call's: how it goes, a hint; only the latest is kept, and it may be lost. */
  progress?(value: Json): void;
  /** A doing call's: a question to whoever answers it, its answer once given; one at a time. */
  ask?(question: Json): Promise<Json>;
  /**
   * A doing call's handler's, and its `resume`'s: `coda.call` made by this call, so that it is cancelled as this call is;
   * given up on with it, and given at most the time it has left. Made again by the same `id` in `resume`, it is the call
   * made before the process ended, its outcome waited on again.
   */
  call?: Coda['call'];
  /**
   * Who made the call, as Coda knows it when it fills this in, never as the page says: who is before the page that made
   * it, and for a query or a call a plugin or a session makes, where it came from (see `CallerOrigin`). `machine` is
   * checked by the receiver against the envelope; `plugin`, `parent` and the page's opener are relayed by the originating
   * backend and cannot be checked by the receiver. Only the direct caller, not the chain of parents.
   */
  caller?: Caller;
}

/** Its return value is the result; what it throws, the failure (`coda.error`, or anything else as `handler_error`). */
export type Handler = (input: Json, ctx: Context) => Json | Promise<Json>;
/**
 * Who asks a service: this machine's own client or tools, a device, another backend of the space (the last hop, of one sent
 * on), or a plugin (by its token, or from its page).
 */
export type ServiceCaller = ({ local: true } | { device: string; role: 'client' | 'backend'; name?: string } | { plugin: string }) & CallerOrigin;
/**
 * A friend (outside the space, bound to this machine now) who asks a stream the plugin has opened to friends
 * (`contributes.friendStreams`). All of `friend` is of the binding the host matched the request to, never what the request says
 * of itself.
 */
export interface FriendCaller {
  friend: {
    /** The author's public key the friend is bound as now (`ed25519:…`). */
    author: string;
    /** The channel's identity: `link:<link ID>` or `node:<node ID>`. */
    channel: string;
    /** The scope the binding was admitted in (`coda-space/…`, `coda-tailnet/…`, or the one given when the link was registered). */
    scope: string;
    /** The machine public key of the binding (`ed25519:…`); absent from an older host. */
    readonly machine?: string;
    /** The author public key of the binding (`ed25519:…`); absent from an older host. */
    readonly bindingAuthor?: string;
    /** The personal root identity a personal certificate in force proves (`ed25519:…`); absent for a bare machine binding or from an older host. */
    readonly rootAuthor?: string;
  };
  /** A friend's call carries no `CallerOrigin`. */
  machine?: never;
  plugin?: never;
  parent?: never;
  principal?: never;
  readonly source?: never;
  /** A friend bound to this machine is `friend` itself, never a delegated one. */
  readonly delegatedFriend?: never;
}
/**
 * Who asks a stream: any of those who ask a service, or a friend (`friend`), which only a stream the plugin has opened to
 * friends is asked by. A friend is none of the others: there is no `local`, `device` or `plugin` on it, nor `machine` or
 * `parent`. The host does not ask whether the friend may use the stream; the handler does, by `friend.author` as a rule.
 * One who asks a service may also carry `delegatedFriend`, the friend the host verified it is on behalf of (`DelegatedFriend`).
 */
export type StreamCaller = (ServiceCaller & { readonly delegatedFriend?: DelegatedFriend }) | FriendCaller;
/** What a handler of a service (`coda.serve`) is given beside its request. */
export interface ServeContext {
  caller: ServiceCaller;
  /** Goes off when the caller leaves before the answer is done; `request.signal` goes off with it. */
  signal: AbortSignal;
}
/** What a handler of a record's stream (`coda.stream`) is given beside its request. */
export interface StreamContext extends Omit<ServeContext, 'caller'> {
  caller: StreamCaller;
  /** The record the stream is of; with its `key` when it is this plugin's own. */
  record: HandledRef;
  /** Its parameters, from the query string, as the definition's `input` has them; none (`{}`) of an `http` stream. */
  input: Record<string, string>;
}
/**
 * Web standard, both ways: `request.url` has the path below the service or the stream and the query string as asked,
 * `request.headers` those of content and negotiation, `request.body` (of any method but `GET` and `HEAD`) the bytes as they
 * come, read no further ahead than the handler reads them. The `Response`'s status, headers of content and body are what the
 * caller is answered, the body as it comes, its head with its first byte. Thrown before that, by the handler or the body it
 * gave, a failure is the answer (`{ error: { code, message, effects } }`, as `coda.error` says it, or `handler_error`); after
 * it, the connection is broken off.
 */
export type ServeHandler = (request: Request, ctx: ServeContext) => Response | Promise<Response>;
export type StreamHandler = (request: Request, ctx: StreamContext) => Response | Promise<Response>;

/** A doing call handed to a process of the plugin's that ended before its handler did. */
export interface Interrupted {
  /** The call's ID, as its handler was given it (`ctx.id`). */
  id: string;
  record: HandledRef;
  op: string;
  input: Json;
  /** The last progress its handler gave, only a hint: no evidence of what was done. */
  progress: Json | null;
  /** Whether it was asked to be cancelled. */
  canceled: boolean;
}
/**
 * Says how such a call ended, as a handler does, once a later process of the plugin's has the module activated: its
 * return value the result, what it throws the failure. Given 30 seconds; its `ctx` is a query's handler's (no `progress`
 * nor `ask`). Asked to be cancelled, or past its deadline, before it is called, its `ctx.signal` has gone off already
 * (`AbortError`, `TimeoutError`). It may be called more than once, its process ending meanwhile: it only says, and does
 * nothing.
 */
export type Resume = (call: Interrupted, ctx: Context) => Json | Promise<Json>;

export interface Disposable { dispose(): void }

export interface SpawnOptions {
  /** Its working directory; by default the plugin's directory. */
  cwd?: string;
  /** Added over the environment of the plugin's processes. */
  env?: Record<string, string>;
  /**
   * One of the names the manifest's `contributes.processes` declares: the process outlives the call or the module that
   * started it, until it exits or the plugin is uninstalled. One at a time: while one of the name runs, another fails
   * (`conflict`). It has no input, and its output goes to `<plugin's state directory>/processes/<name>.log`, written anew
   * each time it starts and never rotated: its handle's streams are `null`.
   */
  name?: string;
  /**
   * Only with `name`: not empty, at most 256 UTF-8 bytes, no control characters, else `invalid_input` of `none` effect. The
   * host keeps it as it is with the process's registration, and `coda.processes.get` hands it back (API Level 105).
   */
  tag?: string;
  /**
   * An ID of a live project on this machine: the process's `CODA_PLUGIN_SETTINGS` and `CODA_PLUGIN_SECRETS` are then
   * resolved for that project (machine level, then tag, then directory). Left out, they stay the machine-level ones. The
   * project must be a live one that exists on this machine and in which this plugin is in effect, else the call is refused.
   * It cannot be used together with `name`: a `name`d process is one for the machine. Through `ctx.spawn` under a restricted
   * guest's call it must also be the project the guest is granted.
   */
  project?: string;
}

/** A process the host started for the module, as Node's ChildProcess has the most of it. */
export interface Process {
  pid: number;
  /** `null` for a named one, as for a ChildProcess whose stdio is not piped. */
  stdin: Writable | null;
  /**
   * Read it, or `resume()` it to drop it: what is not read holds the process once a window of it waits. `null` for a
   * named one: its output is in its log.
   */
  stdout: Readable | null;
  stderr: Readable | null;
  /**
   * Once the process has exited and all of `stdout` and `stderr` is in them, ended. Fails (`interrupted`) if the
   * plugin's host stops first: the host ends the process.
   */
  exited: Promise<{ code: number | null; signal: string | null }>;
  /** Sends it `signal` (SIGTERM by default), the process alone, as `ChildProcess.kill` does. */
  kill(signal?: string): void;
}

/** A running named process as `coda.processes.get` found it: a handle of that one instance, never of a later one of its name. */
export interface NamedProcess {
  readonly name: string;
  /** The `tag` it was spawned with; `null` for none, an entry registered before there were tags among them. */
  readonly tag: string | null;
  /**
   * Settles once the root process has exited: with its real `code` and `signal` while this backend still holds it as its child,
   * else `{ code: null, signal: null }`. Fails (`interrupted`) if the module loses touch with the host.
   */
  readonly exited: Promise<{ code: number | null; signal: string | null }>;
  /**
   * Stops this instance, its whole process group; its registration, token and name are released only once that is done.
   * Idempotent: of an instance already gone it succeeds, one being cleaned up after its exit is waited for and then succeeds,
   * and a later process of the name is never touched; concurrent stops of one instance are merged. Authorized anew by where
   * the call it is made under comes from, not the `get`'s. Fails with a `CallError`:
   * - `service_unavailable`, `none`: the OS could not be asked, the registration is damaged, the process cannot be told apart
   *   for sure, or the token does not match: no signal is sent, the registration and token kept;
   * - `service_unavailable`, `unknown`: signalled, but it timed out, could not be checked again or its registration could not
   *   be removed: the name stays taken;
   * - `forbidden`, `none`: as of `get`; `call_ended`: a request of an outdated module while it is being replaced;
   * - `interrupted`, `unknown`: the request was sent and the connection to the host broke before its answer.
   */
  stop(): Promise<void>;
}

/** The named processes of this plugin that are running, those an earlier module or plugin host started among them. */
export interface NamedProcesses {
  /**
   * The running process of `name`, one of this plugin's `contributes.processes`, no other plugin's; `null` when it is confirmed
   * that none runs (one that exited while the backend was down, or whose PID now belongs to a later process, included). Reads
   * only: the registry is not changed. Fails with a `CallError`, its `effects` `none`:
   * - `invalid_input`: `name` is not written as a name is;
   * - `not_found`: a well-formed name the manifest does not declare;
   * - `conflict`: it is starting, being cleaned up after its exit, or being stopped; try again;
   * - `service_unavailable`: the OS could not be asked, the registration is damaged, the process cannot be told apart for
   *   sure, or the token does not match;
   * - `forbidden`: under a restricted guest's call, from a preview worker, with a token beyond its rights, or with an origin
   *   no longer valid;
   * - `call_ended`: a request of an outdated module while it is being replaced.
   */
  get(name: string): Promise<NamedProcess | null>;
}

/** How `openStream` asks a record's stream. */
export interface OpenStreamOptions {
  /** `GET` or `POST`; by default `POST` with a `body`, else `GET`. */
  method?: 'GET' | 'POST';
  /** What is below the stream's path: none, or from its `/` on (an `http` stream's only); any other is refused, nothing sent. */
  suffix?: string;
  /** The query string: none, or from its `?` on: a `read` or `write` stream's parameters, an `http` stream's subprotocol's; any other is refused, nothing sent. */
  search?: string;
  /** Of these only those of content and negotiation are sent; with no `Content-Type`, the one the body's encoding gives (a form's boundary in it). */
  headers?: Record<string, string>;
  /** The request's body, as a `Response` takes one; sent as it is read. */
  body?: BodyInit | null;
  /** Gone off, whether waiting to be answered or reading the body, the stream ends with its reason. */
  signal?: AbortSignal;
}

/** A node of a friend tunnel's route: a friend's root author and the machine key pinned for it. */
export interface TunnelNode {
  /** The root author's public key, `ed25519:<64 hex>`. */
  author: string;
  /** The pinned machine's public key, `ed25519:<64 hex>`. */
  machine: string;
}

/** The endpoint a tunnel ends at: the plugin that owns it and its name. */
export interface TunnelEndpoint {
  /** The ID of the plugin that owns the endpoint. */
  plugin: string;
  /** The endpoint's name, as that plugin declares it in `contributes.friendTunnels.endpoints`. */
  name: string;
}

/** A failed tunnel call: a `CallError`, with the edge that broke when one did. */
export interface TunnelError extends CallError {
  /** The index of the failed edge of the route, from 0, so a caller can tell which one broke and route around it. */
  edge?: number;
}

/** How `openTunnel` dials a tunnel. */
export interface OpenTunnelOptions {
  /** The nodes to pass, this machine not among them: 1 to 6, `[hop1, ..., target]`. */
  route: TunnelNode[];
  /** The endpoint at the target. */
  endpoint: TunnelEndpoint;
  /** The ID of the plugin whose relay policy lets the tunnel through. Required for a route of two nodes or more; optional for a direct one. */
  policy?: string;
  /** An opaque short label, at most 128 bytes of UTF-8, seen by every hop: never a key, a token or the business content. */
  context?: string;
  /** Going off while dialing gives the dial up; once the tunnel is up, it destroys the whole tunnel. */
  signal?: AbortSignal;
}

/** What a relay's policy is asked about a tunnel it is to carry. */
export interface TunnelRelayOpening {
  tunnelId: string;
  /** The node the tunnel starts at. */
  source: TunnelNode;
  /** The node the tunnel ends at. */
  target: TunnelNode;
  /** The node before this machine on the route. */
  prevHop: TunnelNode;
  /** The node after this machine on the route. */
  nextHop: TunnelNode;
  /** The whole route, the source and the target in it: 2 to 7 nodes. */
  route: TunnelNode[];
  /** This machine's index in `route`: `1 <= hopIndex <= route.length - 2`. */
  hopIndex: number;
  endpoint: TunnelEndpoint;
  /** The ID of this plugin, as the ticket names it. */
  policy: string;
  context?: string;
}

/**
 * What a relay's policy answers: a boolean, or `{ allow: true, signal }` so that it can cut a tunnel it has let through,
 * the moment its local qualification is withdrawn, by going off.
 */
export type TunnelRelayDecision = boolean | { allow: boolean; signal?: AbortSignal };

/**
 * The peer at the other end of a tunnel as an endpoint sees it. `author` and `machine` are authenticated end to end
 * (X25519 key agreement, Ed25519 signatures and a certificate in force, valid 24 hours) on their own: they carry
 * neither the relays' identities nor any permission a relay has.
 */
export interface TunnelPeer {
  author: string;
  machine: string;
  /** The name of the endpoint dialed. */
  endpoint: string;
  policy?: string;
  context?: string;
  tunnelId: string;
}

/** An endpoint of this plugin, named in `contributes.friendTunnels.endpoints`. */
export interface TunnelEndpointHandler {
  /**
   * Asked once the host has authenticated the peer end to end, before it answers `READY`; only `true`, and this machine's
   * bridge being set up, lets `handle` run.
   */
  authorize(peer: TunnelPeer, options: { signal: AbortSignal }): boolean | Promise<boolean>;
  /** Serves the tunnel; `stream` can be half-closed. */
  handle(peer: TunnelPeer, stream: Duplex, options: { signal: AbortSignal }): void | Promise<void>;
}

/** What `serveTunnel` registers: a relay policy, endpoints, or both. */
export interface ServeTunnelHandlers {
  /** Decides whether to carry a tunnel through this machine. */
  relay?: (opening: TunnelRelayOpening, options: { signal: AbortSignal }) => TunnelRelayDecision | Promise<TunnelRelayDecision>;
  /** The endpoints by name. */
  endpoints?: Record<string, TunnelEndpointHandler>;
}

/** How `Settings.get` asks for the settings. */
export interface SettingsGetOptions {
  /**
   * An ID of a live project on this machine: the plugin's plain settings are then resolved for that project. The project
   * must be a live one that exists on this machine and in which this plugin is in effect, else the call is refused. Left
   * out, the machine-level settings.
   */
  project?: string;
}

export interface Settings {
  /**
   * This plugin's own settings as they are now (secrets are not among them); asked each time. With no `options`, or no
   * `project` in them, the machine-level plain settings; with `project`, those resolved for that project, which must be a live
   * one on this machine in which this plugin is in effect, else the call is refused. Secrets are never among them.
   */
  get(options?: SettingsGetOptions): Promise<Json>;
  /** Told the new settings after they are written; `dispose()` stops it, as does the module stopping. */
  onChange(fn: (settings: Json) => void): Disposable;
}

/**
 * A record as it is read (`get`, `list`, `watch`): its holder's backend (`owner`) and the machine it is on (`location`),
 * its own ID, the plugin that holds it (`plugin`; `coda` for Coda's own), the key this plugin named it by (only of its own
 * on this machine; no other plugin, nor any other machine, is told it), whether it is this machine's (`local`: the holder's original; another's is a copy, which only its holder
 * writes), its spec and status as written, the records they refer to by their IDs (`get` reads them wherever they are
 * held), its labels, and a version that changes as it does. In a space every machine's records are read on every other but
 * Coda's composers and submissions, only on the machine that wrote them, and its runs and cards, which the catalog does not take.
 */
export interface Entry {
  owner: string;
  location: string;
  id: string;
  plugin: string;
  key?: string;
  local: boolean;
  spec: { [key: string]: Json };
  status: { [key: string]: Json };
  labels?: Record<string, string>;
  version: string;
}
/**
 * A record as `put` writes it, and `replace` each: its spec and its labels (none: none) whole; its status as given, or, not
 * given, as the record has it (a new one's empty), as a status is the one's that keeps it so.
 */
export interface RecordValue {
  spec: { [key: string]: Json };
  status?: { [key: string]: Json };
  labels?: Record<string, string>;
}
/** `local`: this machine's records only; `available` (by default): every machine's in the space. `id`: of that ID only. */
export interface RecordFilter { scope?: 'local' | 'available'; id?: string }
/** A record read anew, made or gone: by its ID, as it is now, or as it was last. */
export interface RecordChange { type: 'ADDED' | 'MODIFIED' | 'DELETED'; id: string; entry: Entry }

/** The scope of an event: a project's (the default), or this machine's (bound to no project). */
export type EventScope = 'project' | 'machine';

/** Where an event came from, for display only. */
export interface EventOrigin {
  readonly kind: string;
  readonly id?: string;
  readonly plugin?: string | null;
}

/** An event, as a module's handler of it is given it (`coda.on`). */
export interface Event<T = { [key: string]: Json }> {
  /** Its name, the full dotted one (`pull_request.closed`), one on this machine. */
  name: string;
  /** The protocol it is of, with its major version (`github/pull-request@1`): the event's version. */
  kind: string;
  /** What it is about, `<kind>:<id>`. */
  subject: string;
  /** The ID of the project of this machine it was published in. */
  project: string;
  /** What it says, as its protocol's payload schema has it. */
  data: T;
  /** The ID of the plugin that published it; `coda` for Coda's own. */
  publisher: string;
  readonly id?: string;
  readonly owner?: string;
  readonly scope?: 'project';
  readonly origin?: EventOrigin | null;
}

/** An event of this machine, bound to no project (its protocol's event declares `scope: 'machine'`). */
export interface MachineEvent<T = Json> {
  readonly project: null;
  readonly scope: 'machine';
  readonly name: string;
  readonly kind: string;
  readonly subject: string;
  readonly data: T;
  readonly publisher: string;
  readonly id?: string;
  readonly owner?: string;
  readonly origin?: EventOrigin | null;
}

export type ProtocolEvent<T = Json> = Event<T> | MachineEvent<T>;

export interface EmitEventOptions {
  readonly subject: string;
  readonly data?: Json;
  readonly project?: string;
}

export interface EmitEventResult {
  readonly id: string;
}

export interface Coda {
  /** Handles an operation of a protocol the plugin implements: a query (`safe`) or a doing call (any other, `idempotent` among them). */
  handle(kind: string, operation: string, handler: Handler | { run: Handler; resume?: Resume }): Disposable;
  /** `self` is no protocol: `handle('self', …)` throws `invalid_input`. */
  self: {
    /**
     * Handles a query only the plugin's own processes make (`coda self <name> [input]`), listed in no manifest: its
     * `ctx.record` is `{ kind: 'self', id: <plugin's ID> }`; given 30 seconds; one not registered fails as `not_found`.
     */
    handle(name: string, handler: Handler): Disposable;
  };
  /** Queries a record: only a `safe` operation. Fails with a `CallError`, its `effects` always `none`. */
  query(record: Ref, operation: string, input?: Json, options?: QueryOptions): Promise<Json>;
  /**
   * Does an operation of a record that is not `safe` (an `idempotent` one too), as this plugin, through Coda's call kernel: its
   * result. Fails with a `CallError`, its `code` and `effects` as the callee said them; cancelled, as an `AbortError`; past
   * `timeout`, as a `TimeoutError`.
   */
  call(record: Ref, operation: string, input?: Json, options?: CallOptions): Promise<Json>;
  error(code: string, message: string, more?: { effects?: Effects; retryAfterMs?: number }): CallError;
  /**
   * Starts a process for the module: until it stops (the plugin host's process ends, the plugin is uninstalled), or, with
   * `name`, beyond it. What it leaves in its group as it exits is ended with it. Fails as `spawn_failed`: of `none`
   * effect if it never started, of `unknown` if it started and could not be registered (killed with its group at once).
   */
  spawn(command: string, args?: string[], options?: SpawnOptions): Promise<Process>;
  /**
   * Takes back or stops a named process already running, one an earlier module started too. From API Level 105; an older
   * host has none, so a plugin asks `typeof coda.processes?.get === 'function'`.
   */
  readonly processes?: NamedProcesses;
  /**
   * Serves the plugin's own bytes at `/v1/plugins/<plugin>/services/<id>/…`, any method a standard
   * `Request` takes: all but `CONNECT`, `TRACE` and `TRACK`. Done once Coda has it; the handle's
   * `dispose()` withdraws it and breaks off its exchanges. Throws for an ID a service of the plugin has already
   * (`services.register`'s among them).
   */
  serve(id: string, handler: ServeHandler): Promise<{ dispose(): Promise<void> }>;
  /**
   * Implements a stream of the records this plugin holds of a protocol it implements, the stream one the protocol's definition
   * has; otherwise it throws at once. Done once Coda has it; `dispose()` as `serve`'s.
   */
  stream(kind: string, name: string, handler: StreamHandler): Promise<{ dispose(): Promise<void> }>;
  /**
   * Opens a record's stream as this plugin, wherever the record is held (here, on another backend of the space, or, through
   * `coda/accord@1`'s stream `friend`, on a friend's): the stream's own `Response`, its body as it comes. Allowed when the
   * protocol is one the plugin defines (`contributes.protocols`) or implements in force here, but for those only this machine
   * keeps (Coda's `coda/accord@1`, `coda/plugin@1`, …), which implementing does not make the plugin's; else only when a
   * group of the protocol that has the stream is in the manifest's `uses` or `optionalUses` (a stream in no group is open
   * to no plugin; a friend's, `coda/accord@1`'s `friend-streams`). A refusal before the first byte fails with a `CallError`, its `effects` as the one refusing said them; a body
   * broken off midway errors as `interrupted`; `options.signal` gone off, with its reason.
   */
  openStream(record: Ref, name: string, options?: OpenStreamOptions): Promise<Response>;
  /**
   * Opens an end-to-end authenticated tunnel to an endpoint of a friend's plugin, directly or through relays. The manifest's
   * `uses` or `optionalUses` must have `coda/accord@1`'s `friend-tunnels` permission. Resolves only once the whole route is up,
   * both ends have authenticated each other end to end, the target endpoint's `authorize` has let it in and the authenticated
   * `READY` has come: a `Duplex` that can be half-closed (`allowHalfOpen`). Fails with a `TunnelError`, with `edge` when an edge broke.
   */
  openTunnel(options: OpenTunnelOptions): Promise<Duplex>;
  /**
   * Serves friend tunnels as this plugin. `relay` needs `contributes.friendTunnels.relay` to be `true` in the manifest, and
   * every key of `endpoints` to be named in `contributes.friendTunnels.endpoints`. Done once they are registered; the handle's
   * `dispose()` withdraws them and breaks off the exchanges that are going on, as `serve`'s and `stream`'s do.
   */
  serveTunnel(handlers: ServeTunnelHandlers): Promise<{ dispose(): Promise<void> }>;
  /** Frame streams: ndjson, one JSON object a line, a blank line a heartbeat. As `@coda-console/protocol/frames` has them. */
  frames: Readonly<{
    /** The frames of a body, heartbeats skipped; fails with `code` `truncated`, `too_large` (a line over `maxBytes`, by default 1 MiB) or `invalid`. */
    read(stream: ReadableStream<Uint8Array>, options?: { maxBytes?: number }): AsyncIterableIterator<{ [key: string]: Json }>;
    /** A body of the iterable's objects; with `heartbeatMs`, a blank line whenever nothing has been written for that long. */
    write(iterable: Iterable<{ [key: string]: Json }> | AsyncIterable<{ [key: string]: Json }>, options?: { heartbeatMs?: number }): ReadableStream<Uint8Array>;
  }>;
  /**
   * A pointer to content of one of the plugin's own services, on this machine: `path`, what is below the service, as it is
   * (not encoded, segments between `/`); `extra`, what it says of the content. Throws a `TypeError` for no pointer: a service
   * ID that is none, a path with an empty, `.` or `..` segment or a `\`, too long, an `extra` with anything else. Whether the
   * service is registered is not asked.
   */
  pointer(service: string, path: string, extra?: { name?: string; size?: number; mime?: string; sha256?: string }): BlobPointer;
  /** This plugin's own settings. */
  settings: Settings;
  /**
   * Trial. Registers a cleanup of what the module made itself (timers, file watchers, database handles), run once: when
   * this activation fails (`activate` throws or rejects), or when the module is stopped normally. The last registered runs
   * first, each done before the next; one that throws or rejects is logged, the rest still run. One registered after
   * cleanup has begun runs at once. Stopping normally, they run after the module's `deactivate`, if it has one, within the
   * plugin host's 2 seconds to stop, past which the process is ended. After a failed activation (which calls no
   * `deactivate`), the module is not activated again before they are done, or the wait, which is bounded, runs out. What
   * is registered through `coda` (`handle`, `watch`, `on`, `settings.onChange`, `serve`, …) the host withdraws itself and
   * needs no cleanup here; the manifest's named processes (`contributes.processes`) are not stopped as the module is
   * cleaned up: the host stops them only when the plugin is uninstalled, and a later module takes one back with
   * `processes.get`.
   * Throws a `TypeError` for an `fn` that is no function.
   */
  onDispose(fn: () => void | Promise<void>): void;
  /**
   * One record of a kind, of its ID (a record's ID is the space's one): this machine's, else the one another machine
   * holds; `null` for none. Read after what the module wrote before.
   */
  get(record: Ref): Promise<Entry | null>;
  /** The records of a kind, this machine's first; read after what the module wrote before. */
  list(kind: string, filter?: RecordFilter): Promise<Entry[]>;
  /**
   * Watches a kind's records: each there is given as `ADDED` first, then each change. Gone over again whole if the host
   * restarts (the module is activated anew). Done once the first are given.
   */
  watch(kind: string, fn: (change: RecordChange) => void, filter?: RecordFilter): Promise<Disposable>;
  /**
   * Makes or replaces a record this plugin holds (`RecordValue`), or makes one of a kind it implements, by its key; another's
   * it may not write (`forbidden`). What people read of it is in its spec. Done once it is read so, with its entry (its
   * `id`, the host's, and its `key`); refused (`invalid_input` for a key not 1–256 characters, an `id` given, or a value
   * its kind's schemas, or the space's 64 KiB a record, refuse; `conflict` for a group named as another here), nothing was
   * written. The module's writes are done one after another, as it made them.
   */
  put(record: KeyRef, value: RecordValue): Promise<Entry>;
  /** Deletes a record this plugin holds, by its key; one not there is no failure. */
  delete(record: KeyRef): Promise<void>;
  /**
   * Every record this plugin holds of a kind, given whole by their keys: each written as `put` writes it, and those it
   * holds and no longer gives deleted; another plugin's of the kind are left. All of it is done, or nothing; done, with
   * the entries given, in their order.
   */
  replace(kind: string, entries: (RecordValue & { key: string })[]): Promise<Entry[]>;
  /**
   * Handles an event the plugin subscribes to: one of an event group in its `uses`, any other throwing at once (`forbidden`).
   * By default (or `{ scope: 'project' }`) subscribes to a project event (`Event`), given each one published in a project the
   * plugin applies in; with `{ scope: 'machine' }` subscribes to a machine event (`MachineEvent`, `project: null`), given each
   * one published on this machine — throwing at once (`invalid_input`) when `scope` does not match the event's declared scope,
   * and never delivering across scopes. At most once while the module is activated; not sorted by subject. What it throws is
   * logged; the event is not given again.
   */
  on<T = Json>(name: string, fn: (event: MachineEvent<T>) => void, options: { readonly scope: 'machine' }): Disposable;
  on<T = { [key: string]: Json }>(name: string, fn: (event: Event<T>) => void, options?: { readonly scope?: 'project' }): Disposable;
  on(name: string, fn: (event: Event) => void): Disposable;
  /** Publishes an event of a protocol this plugin owns; its `name` is the event's full dotted name. */
  emit(name: string, options: EmitEventOptions): Promise<EmitEventResult>;
  /** Trial. The plugin itself: its ID, its directory, and its state directory on this backend (`null` when the backend has no state root). */
  plugin: Readonly<{ id: string; path: string; state: string | null }>;
  /**
   * Trial. To be withdrawn: use `serve`. Local streaming services: `register` serves `id` on this machine (an HTTP handler, given the caller as Coda
   * names it), done once Coda has it; the handle's `dispose()` withdraws it and closes its connections.
   */
  services: Readonly<{
    register(id: string, handler: (request: IncomingMessage, response: ServerResponse, caller: Readonly<{ [key: string]: Json }>) => void | Promise<void>): Promise<{ dispose(): Promise<void> }>;
  }>;
  /** Trial. Register a declared view (`contributes.views`). Provide at least one of `open` and `transact`. */
  views: Readonly<{
    /**
     * `transact` is synchronous. Match the action before doing any work. For an unrecognized action
     * return `{ error: 'unsupported' }` and never write. API Level 92 and later treat this as a definitive
     * rejection. See `TransactResult` for Level 91. The host freezes both arguments.
     */
    register(id: string, provider:
      | { open: ViewOpen; transact?: ViewTransact }
      | { open?: ViewOpen; transact: ViewTransact }
    ): { dispose(): void };
  }>;
  /** Trial. Protocol contributions: a contributor to another protocol's records, and an upload of this machine's. */
  protocols: Readonly<{
    register(kind: string, key: string, handler: (object: ProtocolObject, key: string) => Contribution | null | Promise<Contribution | null>): Disposable;
    upload(id: string): Promise<{ id: string; name: string; size: number; path: string; mime?: string; duration?: number; [key: string]: Json | undefined }>;
  }>;
  /**
   * Trial, Core API Level 61. Stops the Core-hosted isolated session owned by this plugin for the
   * given local runtime record ID, authorization scope and participant UUID. The plugin checks
   * its cleanup authorization and resolves the same scope used to open the session before calling.
   * Resolves after the process has stopped, or if there is no matching process. The plugin then
   * cleans the session directory.
   */
  isolated: Readonly<{ stop(input: { runtime: string; scope: string; participant: string }): Promise<void> }>;
  /** Trial. Tells a session's agent something, told with its next turn and waking nothing; `told` is `false` for a session archived. */
  tell(session: string, text: string): Promise<{ told: boolean }>;
  /** Trial. Runs an installed plugin's environment setup again, asked as this plugin. */
  pluginSetup: Readonly<{ retry(plugin: string): Promise<Json> }>;
  /**
   * Trial. Model services of the space. `listPhysical` lists the physical ones (`scope: "space"` in a plugin's
   * `contributes.modelProviders`, or omitted), of every machine of the space, as this machine reaches them; never a `scope: "local"` one.
   * `registerLocal` gives the address a `scope: "local"` provider the plugin declares runs at on this machine (a loopback one, which stands for the
   * manifest's `url` if it has none) and the revision of its model catalog. `onPhysicalChanged` calls back when the list changes.
   * `provide` (Core API Level 81) publishes, at run time, a physical model service of the space on this machine that the manifest does not declare.
   */
  modelServices: Readonly<{
    listPhysical(options?: { api?: ModelServiceApi }): Promise<PhysicalModelService[]>;
    registerLocal(id: string, entry: { url: string; revision?: string }): LocalModelServiceHandle;
    onPhysicalChanged(fn: () => void): Disposable;
    /**
     * Core API Level 81. Publishes a physical model service of the space (`scope: "space"` only; there is no local one) on this machine, its
     * ref `<plugin>/<id>`. `id`: lowercase letters, digits and `-`, starting with a letter, at most 40 characters; not one of the plugin's
     * `contributes.modelProviders`. `api` is one of `openai-completions`, `openai-responses`, `anthropic-messages`; `url` is an `http`
     * address on this machine's loopback (below). `incarnation` (1–64 characters) is the plugin's, kept by it: the service's ID is derived from the machine,
     * `api`, the ref and `incarnation`, so the same `api` and `incarnation` give the same ID again (grants on it still hold), and a service deleted and
     * made again under the same `id` must take a new one, giving a new ID that no earlier grant reaches. `keySet` (by default `false`) only
     * says whether a Key is filled, for display: no Key is given to Coda, the plugin puts it on itself at the last hop, on this machine.
     * Thrown at once (`invalid_input`), nothing registered and nothing sent to the host: a bad `id` (also one the plugin's own
     * `contributes.modelProviders` declares), `api` or `incarnation`; a `title` that is not a string or is empty once trimmed; a `url` the
     * host does not take; a `revision`, if given, that is not a string; a `keySet`, if given, that is not a boolean. Also thrown
     * (`invalid_state`): the module is already ending, or this machine has no ID yet.
     * A `url` the host takes is a string that parses as a complete URL whose protocol, as parsed, is `http:` and whose host, as parsed, is
     * `127.0.0.1`, `localhost` or `[::1]`, with no user name or password and no `?` or `#` in the text given; its port is not otherwise
     * restricted. Its path, once the URL is parsed and normalized (a trailing `/` dropped), is at most 200 characters (the most the space's directory
     * lists), counted as URL-encoded. `provide` and `update` share this one check.
     * `update` checks what it is given the same way, `url`, `revision` and `keySet` alone (any other field is ignored, one left out or
     * `undefined` is not given): one not valid is thrown at once as `invalid_input`, and nothing of it is changed; after `dispose` it
     * throws `invalid_state`.
     * Not thrown: what only the host knows. The module runs in a process of its own and cannot tell it in the call, so `ready` rejects with
     * the code, nothing handed to the node and its table unchanged: its name, normalized first, the same as any existing service's, one this
     * module provided and has not disposed included (`conflict`); the machine's node table, at most 500 entries, already full
     * (`invalid_state`); a module generation not the current one of a regular host (`invalid_state`) — a preview never provides, so it
     * is refused the same way.
     * A registration of the same plugin and `id` that is being withdrawn (`dispose` called, or its module generation ended, the node not
     * yet having let go of it) is taken the place of by a `provide` of that `id`: not a `conflict`. Most often it is the next module generation
     * providing it again; a `dispose()` followed by a `provide` of the same `id` in one generation does the same. Neither `api` nor
     * `incarnation` matters to whether it does, only to the service ID, which stays the same when both are the same. It is bound by
     * the 500 of the node's table like any `provide`: with the table already holding 500, `ready` rejects (`invalid_state`). As a module
     * generation ends, the host withdraws all it provided.
     * `ready` settles once the node has taken it in, and on nothing else; after it settles, Coda puts the service in the space's
     * directory, `listPhysical` and what can be granted. It rejects if the node refuses it, if it is withdrawn (`dispose`, or its module
     * generation ending) before the node took it in (`invalid_state`), or for any of the reasons above.
     * A rejected `ready` says only that this registration did not become ready, not that the node is clean of it. The node takes its table
     * one handing at a time: if `dispose` is called while the table that first holds the service is still being handed, `ready` rejects
     * at once, yet the node may still take that table in and let the service go only with the next, and may forward requests meanwhile.
     * To withdraw one, call `dispose()` (also after a rejected `ready`) and keep the local service answering: a request it no longer
     * serves is to be refused plainly (a 404, say), for neither a rejected `ready` nor a settled `dispose()` says the node has stopped
     * forwarding (see `ProvidedModelServiceHandle.dispose`).
     */
    provide(id: string, entry: ProvidedModelServiceEntry): ProvidedModelServiceHandle;
  }>;
}

/** The interfaces `modelServices.provide` publishes. */
export type ProvidedModelServiceApi = 'openai-completions' | 'openai-responses' | 'anthropic-messages';

/** What `modelServices.provide` is given. */
export interface ProvidedModelServiceEntry {
  api: ProvidedModelServiceApi;
  /** Its display title. */
  title: string;
  /** The `http` address on this machine's loopback it runs at (`127.0.0.1`, `localhost` or `[::1]`; no credentials, query or fragment). */
  url: string;
  /** Kept by the plugin; a new one for each service made anew under the same `id`. */
  incarnation: string;
  /** Its model catalog's revision. */
  revision?: string;
  /** Whether a Key is filled (display only); by default `false`. */
  keySet?: boolean;
}

/** What `modelServices.provide` gives back: the handle of one physical model service the plugin publishes. */
export interface ProvidedModelServiceHandle {
  /** The `id` given. */
  readonly id: string;
  readonly api: ProvidedModelServiceApi;
  /** The full setting name, `models/s-…`. */
  readonly name: string;
  /** Its reference, `coda://<api>/<uuid>`: what a grant names. */
  readonly service: string;
  /**
   * Settles once the node has taken it in (then Coda publishes it). Rejects when the host refuses it, nothing handed to the node (a name
   * taken, `conflict`; the node's table full, or a module generation that is not the current one of a regular host, a preview's included,
   * `invalid_state`), when the node refuses it, or when it is withdrawn before the node took it in (`invalid_state`). Bad arguments are
   * not among them: `provide` throws those at once. A rejection does not say the node is clean of it: `dispose` called while the table that
   * first holds it is still being handed rejects `ready` at once, and the node may still take that table in and let the service go only
   * with the next, and requests may be forwarded meanwhile. So a rejection says nothing of the node having stopped forwarding: withdraw with `dispose()`
   * and keep the local service refusing plainly (a 404, say) what it no longer serves.
   */
  readonly ready: Promise<void>;
  /**
   * Changes its address, its model catalog's `revision` or `keySet`; a refresh follows only when one differs from what it was. What is given
   * is checked as `provide` checks it, and one not valid is thrown at once (`invalid_input`); after `dispose` it throws `invalid_state`.
   */
  update(entry: { url?: string; revision?: string; keySet?: boolean }): void;
  /**
   * Withdraws it. Where the node accepts the table without the service, it stops taking new requests first and then the service leaves the
   * directory; requests under way are the plugin's to finish. It does not reject. It can settle before the node has stopped forwarding,
   * for example when a `provide` of the same `id` takes its place (the host lets go of it before the new table is handed), when the node
   * refuses the table without it (the node keeps the one before, yet the host lets go of it and the directory drops it), when the node is
   * not running, or when it is called by a module whose generation has ended (answered at once). These are examples, not all of them. So
   * the local service may still get the odd request after it settles, and is to refuse it plainly (a 404, say), not to take it as a sign
   * that its port may be closed.
   */
  dispose(): Promise<void>;
}

/** The interfaces a model service speaks, as `contributes.modelProviders[].api` has them. */
export type ModelServiceApi = 'openai-completions' | 'openai-responses' | 'anthropic-messages' | 'openai-speech' | 'gemini-generate';

/** A physical model service of the space (`scope: "space"`): one a machine of the space publishes, as this machine reaches it. */
export interface PhysicalModelService {
  kind: ModelServiceApi;
  /** The physical resource's UUID. */
  id: string;
  /** The full setting name, `models/s-…`. */
  name: string;
  /** The ID of the backend that holds it. */
  owner: string;
  /** The display name of the machine it is on. */
  location: string;
  /** `<plugin>/<id>`: the plugin that provides it and its ID in that plugin's `contributes.modelProviders`. */
  ref: string;
  /** Its display title. */
  title: string;
  /** The base URL of this machine's own proxy to it; callable at once with a placeholder credential. */
  url: string;
  /** The prefix of the paths a client asks, such as `/v1`, or `""`. */
  path: string;
  /** The model catalog's cache stamp. */
  stamp: string;
  /** Whether it is on this machine. */
  local: boolean;
  /** Whether its holder is offline now (a hint). */
  offline: boolean;
  /** When its holder was last heard from (ms since the epoch); `null` when it is on this machine or not known. */
  heardAt: number | null;
}

/** What `modelServices.registerLocal` gives back: the handle of one local model service; `dispose()` withdraws it. */
export interface LocalModelServiceHandle extends Disposable {
  /** The provider's ID in the manifest. */
  readonly id: string;
  readonly api: ModelServiceApi;
  /** The same on every machine: the stable setting name, `models/l-…`. */
  readonly name: string;
  /** This machine's usage identity of it, `coda://<api>/<uuid>`, for what folds usage by service (a token ranking, say). */
  readonly service: string;
  /** Changes the address it runs at, or its model catalog's `revision`; a refresh follows only when one of the two differs from what it was. */
  update(entry: { url?: string; revision?: string }): void;
}

/** The record or draft a protocol hands a contributor, without who created it: its `spec` and `status` are objects the protocol's schemas describe. */
export interface ProtocolObject {
  kind: string;
  id: string;
  spec: { [key: string]: Json };
  status: { [key: string]: Json };
}

/** What a contributor adds: only the fields the protocol declares as contributions, each of the value the protocol says (an object, not a list or a scalar); `null` adds nothing. */
export type Contribution = { [field: string]: Json };

type ViewOpen = (view: ViewInstance) => void | Promise<void>;
type ViewTransact = (input: TransactInput, scope: TransactScope) => TransactResult;

type TransactPage = {
  readonly threadId: string;
  readonly viewId: string;
  readonly instanceId: string;
};

type TransactOperation = 'draft' | 'submit';

/** The holder's checked input for a packaged view. */
export type TransactInput = {
  readonly grantId: string;
  readonly generation: string;
} & (
  /** API Level 91. Apply one user submission. */
  | (TransactPage & {
      readonly action: 'apply';
      readonly operation: TransactOperation;
      readonly objectId: string;
      readonly version: number;
      readonly body: { readonly text: string };
    })
  /** API Level 91. Look up a previous write without repeating it. */
  | { readonly action: 'receipt'; readonly originalId: string; readonly fingerprint: string; readonly body: Record<string, never> }
  /** API Level 92. Read only, starting with a null cursor. */
  | (TransactPage & { readonly action: 'messages'; readonly cursor: string | null; readonly body: Record<string, never> })
);

/** The holder derives this scope from the person's grant. Its action matches the input. */
export type TransactScope = {
  readonly owner: false;
  readonly subject: string;
  readonly grant: string;
  readonly projectId: string;
  readonly agentRef: string;
  readonly packaged: string;
  readonly device: string;
  readonly generation: string;
  readonly requestId: string;
} & (
  | (TransactPage & {
      readonly action: 'apply';
      readonly active: true;
      readonly operations: readonly [TransactOperation];
      readonly fingerprint: string;
    })
  | { readonly action: 'receipt' }
  | (TransactPage & { readonly action: 'messages'; readonly active: true; readonly operations: readonly TransactOperation[] })
);

/**
 * Echo the requested action on success. `messages` itself never submits anything. Its `operations`
 * scope is the host's upper bound for this call and may be empty. Each returned `allowed` list is a
 * subset of that upper bound. A messages page returns at most 32 items.
 * Return `{ error }` only before any write. Use a code the host accepts, such as `unsupported`,
 * `forbidden`, `conflict` or `unavailable`. The host maps callback codes to wire errors.
 *
 * - At API Level 91 only a valid `committed` result is definitive. The host reports `{ error }`
 *   as `interrupted` with `effects: 'unknown'`.
 * - At API Level 92 and later the host treats a valid `{ error }` as a definitive rejection with no writes.
 */
export type TransactResult =
  | { action: 'apply' | 'receipt'; data: { state: 'committed'; version: number } }
  | { action: 'messages'; data: { cursor: string; items: { objectId: string; version: number; text: string; allowed: readonly TransactOperation[] }[] } }
  | { error: string };

/** A page of the plugin's, opened, as its view provider's `open` is given it. */
export interface ViewInstance {
  /** This opening's ID. */
  id: string;
  /** The view's ID. */
  view: string;
  /**
   * What the page was opened beside: the session's ID, the project's ID (`project`, optional, `null` or absent for none), and the
   * `args` of the button or card that opened it; `null` for none.
   */
  context: { session: string | null; project?: string | null; args: Json | null };
  /**
   * Who opened it: this machine's client (`{ local: true }`) or a device. `principal` is the verified identity (`CallerPrincipal`),
   * filled by the host from a checked human proof, never from what the page says of itself; absent when nothing was verified.
   */
  caller: { local?: boolean; device?: string; name?: string; principal?: CallerPrincipal };
  /** Sends the page a message; `false` once the page is gone. */
  postMessage(message: Json): boolean;
  /** A collection handed to the page: `set` and `delete` give whether the page was told anything. */
  collection(name: string): {
    set(id: string, object: { [key: string]: Json }): boolean;
    delete(id: string): boolean;
    get(id: string): { [key: string]: Json } | undefined;
    keys(): string[];
  };
  /** Each returns a handle that stops it. */
  onMessage(fn: (message: Json) => void): Disposable;
  onContext(fn: (context: ViewInstance['context']) => void): Disposable;
  onClose(fn: () => void): Disposable;
}

/**
 * The keys of the manifest's `contributes` that are typed here; the rest of the manifest has no type
 * here yet. Their shape is checked by `schemas/plugin/`; whether a protocol is on this machine and who is refused is the host's.
 */
export interface ManifestContributions {
  /** Actions on files, up to 10, each handled by one of this plugin's views (`schemas/plugin/file-actions.json`). */
  fileActions?: readonly PluginFileAction[];
  /** Protocols the plugin implements if they are on this machine (`namespace/name@major`); with one absent the plugin still runs, only that implementation does not take effect. */
  optionalProtocolImplementations?: string[];
  /** Accord signature record kinds (`namespace/name`, the namespace the plugin's own ID) that only this plugin may publish, revoke or read. */
  reservedAccordKinds?: string[];
  /** Which streams of the records this plugin holds are open to friends as well, a kind (`namespace/name@major`) once, up to 100; the handler decides which friend may use one (`ctx.caller.friend`). */
  friendStreams?: { kind: string; streams: string[] }[];
  /** What this plugin does in friend tunnels: whether it owns a relay policy (`relay`), and the endpoints it opens (`endpoints`, up to 64, once each); at least one must be declared. */
  friendTunnels?: { relay?: boolean; endpoints?: string[] };
  /** The agents this plugin brings (`schemas/plugin/agents.json`); `packaged: true` says its agent may run a packaged agent (API Level 48), keeping `CODA_AGENT_POLICY=packaged`. */
  agents?: AgentDeclaration[];
  /** Packaged agents this plugin declares (API Level 48): an agent wrapped to do one thing, which may call only what `grants` names. `grants: []` means it can only chat. */
  packagedAgents?: PackagedAgentDeclaration[];
}

/**
 * One `contributes.fileActions` entry (`schemas/plugin/file-actions.json`): a one-off action in a file's context, long-press
 * and preview menus. It neither changes what a single click previews nor becomes the file's default way to open.
 */
export interface PluginFileAction {
  /** The ID, unique in the plugin's `fileActions`. */
  id: string;
  /** The ID of the view that handles it, one of this plugin's `contributes.views`. */
  view: string;
  /** One line, up to 40 characters; without it the client words the menu item from the view's `title`. */
  title?: string;
  /** An SF Symbol; without it the view's `icon` is used. */
  icon?: string;
  /** The file name suffixes it matches, 1–20, once each: lowercase, no leading dot, one or two segments (`md`, `board.json`). */
  suffixes: string[];
  /** What the platform must provide or the action declares: `path` (the file's absolute path on its machine), `write` (it changes the file). */
  needs?: ('path' | 'write')[];
}

/** One `contributes.agents` entry (`schemas/plugin/agents.json`): a program that speaks ACP, how clients draw it and how Coda starts it. */
export interface AgentDeclaration {
  /** The ID, unique in the plugin. */
  id: string;
  /** One line, up to 40 characters. */
  displayName: string;
  /** The icon: `light` is a PDF in the plugin's directory (required), `dark` and `template` optional. */
  icon: { light: string; dark?: string; template?: boolean };
  /** One line, run by `sh`, up to 4000 characters. */
  command: string;
  /** The approval tiers' wording and ACP mode IDs; `manual`, `auto` and `full` are written all three from API Level 21, `null` for a tier the agent does not have. */
  modes?: {
    title?: string;
    unset?: string;
    note?: string;
    manual?: string | null;
    auto?: string | null;
    full?: string | null;
    safe?: string[];
    default?: 'safe' | 'manual' | 'auto' | 'full' | null;
  };
  /** The directory the agent reads Skills from, a relative path inside the workspace of at most 3 segments. */
  skillsDir?: string;
  /** The model configuration files the agent reads, up to 16. */
  configFiles?: string[];
  /** One line, up to 200 characters. */
  setupHint?: string;
  /** Core API Level 60. Core hosts this command as the ACP adapter for an isolated borrowed session. */
  isolated?: { command: string };
  /** Supports a packaged agent (API Level 48): only `true`, a promise its process keeps to `CODA_AGENT_POLICY=packaged`. */
  packaged?: true;
}

/** One `contributes.packagedAgents` entry (`schemas/plugin/packaged-agents.json`); `<plugin ID>/<id>` names it. */
export interface PackagedAgentDeclaration {
  /** The ID, unique in the plugin; a reference is `<plugin ID>/<id>`. */
  id: string;
  /** One line, up to 40 characters. */
  displayName: string;
  /** One line, up to 200 characters. */
  description: string;
  /** The underlying agents' IDs, in order of preference; at least one. Each must support packaging (`packaged: true`). */
  agents: string[];
  /** Text (up to 200 characters), or `{ command }` whose output is added to the session's instructions. */
  instructions?: string | { command: string };
  /** Skills of this plugin, by their `SKILL.md` name. */
  skills?: string[];
  /** Each `tool:<name>`, `group:<protocol>:<group>`, `operation:<protocol>:<operation or stream>`, `capability:<plugin>/<capability>` or `control:<protocol>:<operation>`; a fixed refusal is not accepted. Empty: only chat. */
  grants: string[];
}
