// Wire checks only. Trusted identities, current grants, channel state and atomic consumption belong to the host.
import { createHash, verify } from 'node:crypto';
import Ajv from 'ajv/dist/2020.js';
import graph from './schemas/accord/friend-graph-v1.json' with { type: 'json' };
import wire from './schemas/friend-packaged-access/wire-v1.json' with { type: 'json' };
import records from './schemas/friend-packaged-access/records-v1.json' with { type: 'json' };

const ajv = new Ajv({ strict: true, ownProperties: true }).addSchema(graph).addSchema(wire);
const requireThat = (ok, code = 'invalid') => { if (!ok) throw new TypeError(code); };
const full = wire.$defs.Full.const;
const discovery = 'discovery/2';
const checkProfile = (value, { profile }) => requireThat(profile !== undefined && value.profile === profile, 'unsupported');

const limit = type => type === 'Reply' ? 524288 : 65536;

export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object')
    return '{' + Object.keys(value).sort().map(key => canonical(key) + ':' + canonical(value[key])).join(',') + '}';
  requireThat(value === null || typeof value === 'boolean' || (typeof value === 'string' && value.isWellFormed())
    || (Number.isSafeInteger(value) && value >= 0));
  return JSON.stringify(value);
}
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const digest = value => hash(canonical(value));

export function checkShape(type, value) {
  const validate = ajv.getSchema(wire.$id + '#/$defs/' + type);
  requireThat(validate?.(value));
  requireThat(Buffer.byteLength(canonical(value)) <= limit(type), 'limit');
}

// Exact wire bytes also reject duplicate keys, BOM, invalid UTF-8 and rounded numbers.
export function decode(type, bytes) {
  return decodeBytes(type, bytes, false);
}

function decodeBytes(type, bytes, relay) {
  requireThat(bytes.byteLength <= limit(type), 'limit');
  const raw = Buffer.from(bytes);
  const value = JSON.parse(raw.toString('utf8'));
  if (relay && Object.hasOwn(value, 'owner')) type = 'Forward';
  checkShape(type, value);
  requireThat(raw.equals(Buffer.from(canonical(value))));
  return value;
}

// Call after matching the held record. HTTP-shaped streams leave the raw suffix and search to the receiver.
export function decodeStream({ kind, name, method, suffix, search, profile }, bytes) {
  const record = [records.host, records.gateway].find(r => r.name === kind);
  requireThat(record && Object.hasOwn(record.streams, name) && method === 'POST' && suffix === '');
  const [hop, scope] = name.split('-');
  const useEnvelope = name === 'incoming-use' || name === 'accept-use';
  const type = useEnvelope ? 'Forward' : { manage: 'Manage', route: 'Route', select: 'Select', forward: 'Forward' }[hop] ?? 'Request';
  const relay = name === 'incoming-discovery' || name === 'accept-discovery';
  const value = decodeBytes(type, bytes, relay);
  const request = value.owner ? value.request : value;
  if (relay && value.owner) requireThat(value.owner.profile === discovery, 'unsupported');
  checkProfile(request, { profile });
  if (value.owner) checkProfile(value.owner, request);
  if (scope) requireThat(scopeOf(request) === scope, 'binding');
  requireThat(search === (hop === 'accept' ? '?requestHash=' + digest(request) : ''), 'binding');
  return value;
}

const domains = {
  Cert: 'accord:cert:1', Claim: 'accord:record:1',
  GatewayAddress: 'accord:record:1', Owner: 'coda:packaged-owner:1',
  GatewayQuery: 'coda:packaged-gateway-query:1', GatewayProof: 'coda:packaged-gateway-proof:1',
  Selected: 'coda:packaged-selected:1', Located: 'coda:packaged-located:1',
  Request: 'coda:packaged-request:1', Reply: 'coda:packaged-reply:1',
};
export function signingBytes(type, { sig, ...unsigned }) {
  requireThat(Object.hasOwn(domains, type));
  if (type === 'Request') {
    const { body, ...target } = unsigned.command;
    unsigned.command = { ...target, bodyHash: digest(body) };
  }
  if (type === 'Reply') {
    unsigned.resultHash = digest(unsigned.result);
    delete unsigned.result;
  }
  return Buffer.from(domains[type] + '\n' + canonical(unsigned));
}

function signed(type, value, key) {
  checkShape('Key', key);
  checkShape('Sig', value.sig);
  const x = Buffer.from(key.slice(8), 'hex').toString('base64url');
  requireThat(verify(null, signingBytes(type, value), { format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x } },
    Buffer.from(value.sig, 'hex')), 'signature');
}
// The optional host is the verifier's trusted local machine key. A client's Request
// can originate on a separate clock even when its connection is loopback.
export const PACKAGED_CLOCK_SKEW_MS = 5_000;
export function issuedInTime(iat, time, remote) {
  return iat <= time || (remote === true && iat - time <= PACKAGED_CLOCK_SKEW_MS);
}
export function validPeriod({ iat, exp }, now, remote) {
  return Number.isSafeInteger(now) && now >= 0 && Number.isSafeInteger(iat) && iat >= 0
    && Number.isSafeInteger(exp) && iat < exp && exp - iat <= 30_000
    && now < exp && issuedInTime(iat, now, remote);
}
function live(type, value, now, key, remote) {
  requireThat(validPeriod(value, now, remote), 'expired');
  signed(type, value, key);
}
export function checkCert(cert, root, machine, now) {
  checkShape('Cert', cert);
  requireThat(cert.key === machine && machine !== root && Number.isSafeInteger(now) && cert.from <= now && now < cert.until, 'certificate');
  signed('Cert', cert, root);
}

// Keep reads out of the toggle decoder, including on an older host.
export function decodeManageRead({ kind, name, method, suffix, search }, bytes) {
  requireThat(kind === records.host.name && name === 'manage' && method === 'POST' && suffix === '' && search === '');
  return decode('ManageRead', bytes);
}

export function checkManageStatus(status, read, expected) {
  checkShape('ManageRead', read);
  checkShape('ManageStatus', status);
  checkProfile(read, expected);
  checkProfile(status, read);
  const { current, holder, grant, revision } = expected;
  requireThat(current === true && grant.id === read.grantId && grant.packaged && status.grantHash === digest({ holder, grant })
    && status.revision === revision && status.requestHash === digest(read), 'binding');
}

export function checkManage(value, expected) {
  const { r, p, grantId, revision } = expected;
  checkShape('Manage', value);
  checkProfile(value, expected);
  requireThat(value.grantId === grantId && value.expectedRevision === revision, 'conflict');
  if (!value.enabled) return;
  const { receiver, provider } = value;
  requireThat(r !== p && receiver.author === r && receiver.id === p && provider.author === p && provider.id === r
    && receiver.body.role !== provider.body.role && receiver.body.roundId === provider.body.roundId);
  for (const claim of [receiver, provider]) {
    requireThat(Buffer.byteLength(canonical(claim)) <= 4096
      && (claim.body.endpoints ?? []).every(({ root, machine }, i, all) => root === claim.author && (!i || all[i - 1].machine < machine)));
    signed('Claim', claim, claim.author);
  }
}

const same = (value, expected, fields) => requireThat(fields.every(field => value[field] === expected[field]), 'binding');

// Host-only preflight. Keep decodeStream('select') restricted to the original Owner packet.
export function decodeGatewayQuery({ kind, id, name, method, suffix, search }, bytes) {
  requireThat(kind === records.gateway.name && name === 'select' && method === 'POST' && suffix === '' && search === '');
  const query = decode('GatewayQuery', bytes);
  requireThat(id === query.recordId, 'binding');
  return query;
}

// Only after admission on the actual friend connection. Never used by the Request handler.
export function decodeMutualQuery({ kind, id, name, method, suffix, search }, bytes) {
  requireThat(kind === records.gateway.name && name === 'incoming-discovery' && method === 'POST' && suffix === '' && search === '');
  const query = decode('MutualQuery', bytes);
  requireThat(id === query.recordId, 'binding');
  return query;
}

// The host supplies a unique, live local record (localGateway), never a directory projection.
function checkService(record, owner, machine, id) {
  checkShape('UUID', owner);
  checkShape('UUID', id);
  checkShape('Profile', record.profile);
  requireThat(record.enabled === true && record.owner === owner && record.machine === machine
    && record.kind === records.gateway.name && record.id === id
    && Object.keys(record.streams).length === Object.keys(records.gateway.streams).length
    && Object.entries(records.gateway.streams).every(([name, stream]) =>
      record.streams[name]?.shape === stream.shape && record.streams[name].subprotocol === stream.subprotocol), 'unsupported');
}

function checkChallenge(query, machine, now, remote) {
  const { senderCert, root, iat, exp } = query;
  checkCert(senderCert, root, machine, now);
  requireThat(senderCert.from <= iat && exp <= senderCert.until, 'binding');
  live('GatewayQuery', query, now, machine, remote);
}

function checkQuery(query, expected, now, incoming) {
  checkShape('GatewayQuery', query);
  same(query, expected, ['role', 'space', 'root', 'sender', 'receiver', 'audience', 'recordId']);
  checkProfile(query, expected);
  requireThat(expected.current === true && query.audience !== query.root
    && (query.sender === query.receiver) === (expected.machine === query.audience), 'binding');
  checkChallenge(query, expected.machine, now, incoming && expected.machine !== expected.audience);
}

export function checkGatewayQuery(query, expected, now) {
  checkQuery(query, expected, now, true);
  if (Object.hasOwn(expected, 'senderCert'))
    requireThat(canonical(query.senderCert) === canonical(expected.senderCert), 'binding');
  checkCert(expected.cert, query.root, query.audience, now);
  checkProfile(expected.record, query);
  checkService(expected.record, query.receiver, query.audience, query.recordId);
}

export function checkGatewayProof(proof, query, expected, now) {
  checkQuery(query, expected, now, false);
  requireThat(proof.serviceID === query.receiver, 'binding');
  const firstContact = query.profile === discovery && query.sender !== query.receiver;
  if (firstContact) requireThat(canonical(query.senderCert) === canonical(expected.senderCert), 'binding');
  checkProof(proof, query, expected, query.root, now, firstContact && !Object.hasOwn(expected, 'cert'));
}

function checkProof(proof, query, expected, root, now, firstContact = false) {
  checkShape('GatewayProof', proof);
  const remote = expected.machine !== query.audience;
  checkProfile(proof, query);
  same(proof, query, ['role', 'recordId']);
  requireThat(proof.requestHash === digest(query) && proof.audience === expected.machine
    && issuedInTime(query.iat, proof.iat, remote) && proof.exp <= query.exp && proof.cert.from <= proof.iat && proof.exp <= proof.cert.until, 'binding');
  checkCert(proof.cert, root, query.audience, now);
  requireThat(firstContact || canonical(proof.cert) === canonical(expected.cert), 'binding');
  live('GatewayProof', proof, now, query.audience, remote);
  requireThat(expected.pending === proof.requestHash, 'replay');
}

// Original Accord record only. A withdrawal has no candidate. Neither result establishes mutual admission.
export function checkGatewayAddress(value, { author, audience, version, current }) {
  checkShape('GatewayAddress', value);
  requireThat(current === true && value.version === version && value.author === author && author !== audience
    && value.id === audience && (!value.audience.length || value.audience[0] === audience), 'binding');
  signed('GatewayAddress', value, author);
  return value.body.id ?? null;
}

// One host's withPackagedBinding snapshot only. This cannot establish reciprocal admission.
export function checkLocalBinding({ local, peer, endpoint, direction, record }, expected, now) {
  requireThat(direction === expected.direction && ['incoming', 'outgoing'].includes(direction)
    && expected.current === true && endpoint && endpoint === expected.endpoint && peer.endpoint && endpoint !== peer.endpoint
    && local.root === expected.root && local.key === expected.key && local.id === expected.serviceID, 'binding');
  same(peer, expected.peer, ['machine', 'rootAuthor', 'endpoint', 'channel', 'scope']);
  checkChannel({ c: peer.machine, r: peer.rootAuthor }, peer);
  requireThat(new Set([local.root, local.key, peer.rootAuthor, peer.machine]).size === 4
    && !['.', '..'].includes(peer.scope) && (peer.channel.startsWith('link:') || peer.channel === 'node:' + peer.endpoint), 'binding');
  checkCert(local.cert, local.root, local.key, now);
  checkCert(peer.cert, peer.rootAuthor, peer.machine, now);
  checkProfile(record, expected);
  checkService(record, local.id, local.key, expected.recordId);
}

// Each host has only its own guarded snapshot and the peer's verified directory candidate.
function checkMutual(query, snapshot, expected, direction, now) {
  checkShape('MutualQuery', query);
  checkLocalBinding(snapshot, expected, now);
  checkProfile(query, expected);
  const { local, peer, endpoint, record } = snapshot;
  const here = { root: local.root, cert: local.cert, endpoint, id: record.id };
  const there = { root: peer.rootAuthor, cert: peer.cert, endpoint: peer.endpoint, id: expected.peerRecordId };
  const [c, b] = direction === 'incoming' ? [there, here] : [here, there];
  requireThat(snapshot.direction === direction && expected.round?.state === 'active'
    && expected.round.roundId === query.roundId && query.scope === peer.scope
    && query.root === c.root && query.provider === b.root
    && query.senderEndpoint === c.endpoint && query.receiverEndpoint === b.endpoint
    && query.senderRecordId === c.id && query.recordId === b.id
    && query.audience === b.cert.key && query.exp <= b.cert.until
    && canonical(query.senderCert) === canonical(c.cert), 'binding');
  checkChallenge(query, c.cert.key, now, direction === 'incoming');
}

export function checkMutualQuery(query, snapshot, expected, now) {
  checkMutual(query, snapshot, expected, 'incoming', now);
}

export function checkMutualProof(proof, query, snapshot, expected, now) {
  checkMutual(query, snapshot, expected, 'outgoing', now);
  requireThat(query.sender === snapshot.local.id && query.requestHash === expected.requestHash, 'binding');
  checkProof(proof, query, { machine: snapshot.local.key, cert: snapshot.peer.cert, pending: expected.pending }, query.provider, now);
}

const routeFields = ['r', 'p', 'roundId', 'd', 'c'];
export function checkSelected(value, route, now, host) {
  checkShape('Selected', value);
  checkShape('Route', route);
  same(value, route, [...routeFields, 'nonce', 'profile']);
  requireThat(value.r !== value.p && value.exp <= Math.min(value.cCert.until, value.bCert.until));
  checkCert(value.cCert, route.r, route.c, now);
  checkCert(value.bCert, route.p, value.b, now);
  live('Selected', value, now, route.c, !!host && host !== route.c);
}

export function scopeOf({ command: { action } }) {
  return action === 'locate' || action === 'discover' ? 'discovery' : 'use';
}
export function checkRequest(request, now, host) {
  checkShape('Request', request);
  const { r, p, d, c, b, audience, command } = request;
  requireThat(r !== p && ![r, p, b, audience].includes(d) && ![r, p, b, audience].includes(c)
    && ![r, p].includes(b) && audience !== r);
  // Only locate is addressed to the provider root; every other action names one holder machine.
  requireThat((audience === p) === (command.action === 'locate'), 'binding');
  if (command.body.text !== undefined) requireThat(command.body.text.trim().length > 0);
  live('Request', request, now, r, !!host);
}

export function checkForward(packet, stream, expected, now, host) {
  const select = stream === 'select';
  checkShape(select ? 'Select' : 'Forward', packet);
  const { owner, request } = packet;
  if (!select) {
    checkRequest(request, now, host);
    requireThat(stream === 'forward-' + scopeOf(request) && request.b === expected.b, 'binding');
  }
  checkProfile(request, expected);
  same(request, expected, routeFields);
  requireThat(owner.space === expected.space, 'binding');
  checkOwner(packet, now, host);
}

// Only C can compare the signed space to D's authenticated membership.
export function checkOwner({ owner, request }, now, host) {
  checkShape('Owner', owner);
  checkProfile(owner, request);
  same(owner, request, routeFields);
  requireThat(owner.requestHash === digest(request), 'binding');
  requireThat(owner.exp <= owner.dCert.until && (!Object.hasOwn(request, 'command') || owner.exp <= request.exp));
  checkCert(owner.dCert, owner.r, owner.d, now);
  live('Owner', owner, now, owner.d, !!host && host !== owner.d);
}

// Holder side. Only the old discovery path can omit stream and profile.
// sender is B's authenticated same-space key (this machine's key for B=A).
export function checkRelay(forward, context) {
  const { stream = 'accept-discovery', audience, p, roundId, sender, now } = context;
  checkShape('Forward', forward);
  const { request } = forward;
  checkRequest(request, now, audience);
  requireThat(stream === 'accept-' + scopeOf(request), 'binding');
  const profile = stream === 'accept-use' ? context.profile : discovery;
  checkProfile(request, { profile });
  requireThat(request.audience === (request.command.action === 'locate' ? p : audience)
    && request.p === p && request.roundId === roundId && request.b === sender, 'binding');
  checkOwner(forward, now, audience);
}

// Gateway side. Only B has the authenticated C connection.
export function checkArrival(forward, context) {
  const { stream, friend, p, roundId, b, now } = context;
  checkShape('Forward', forward);
  const { request } = forward;
  const profile = stream === 'incoming-use' ? context.profile : discovery;
  checkIncoming(request, stream, { profile, r: friend.rootAuthor, p, roundId, c: friend.machine, b, friend }, now, b);
  checkOwner(forward, now, b);
}

// The locate an answer is for: R's live signature, the locate action, discovery/2 only. Checked even with no answers.
function checkLocate(request, now, host) {
  checkRequest(request, now, host);
  requireThat(request.command.action === 'locate', 'binding');
  checkProfile(request, { profile: discovery });
}

function checkAnswer(located, request, now, host) {
  checkShape('Located', located);
  checkProfile(located, request);
  const { a, aCert } = located;
  requireThat(located.requestHash === digest(request)
    && issuedInTime(request.iat, located.iat, !!host) && located.exp <= request.exp
    && located.iat >= aCert.from && located.exp <= aCert.until, 'binding');
  checkCert(aCert, request.p, a, now);
  live('Located', located, now, a, !!host && host !== a);
}

// One holder's signed answer to one locate. Only a holder that has something open for r signs one.
export function checkLocated(located, request, now, host) {
  checkLocate(request, now, host);
  checkAnswer(located, request, now, host);
}

// The gateway's unsigned collection: each answer stands on its own signature, one per holder.
// An empty collection is valid only for a valid locate.
export function checkGathered(gathered, request, now, host) {
  checkShape('Gathered', gathered);
  checkLocate(request, now, host);
  checkProfile(gathered, request);
  const holders = new Set();
  for (const located of gathered.located) {
    checkAnswer(located, request, now, host);
    requireThat(!holders.has(located.a), 'binding');
    holders.add(located.a);
  }
}

// Use the authenticated peer, never a principal decoded from the application body.
function checkChannel(request, friend) {
  requireThat(friend.machine === request.c && friend.author === request.r && friend.bindingAuthor === request.r
    && friend.rootAuthor === request.r && typeof friend.channel === 'string' && /^(node|link):.+$/.test(friend.channel)
    && typeof friend.scope === 'string' && friend.scope.length > 0, 'binding');
}

export function checkIncoming(request, stream, expected, now, host) {
  checkRequest(request, now, host);
  requireThat(stream === 'incoming-' + scopeOf(request), 'binding');
  checkProfile(request, expected);
  same(request, expected, ['r', 'p', 'roundId', 'c', 'b']);
  checkChannel(request, expected.friend);
}

// After checkRelay, compare only the holder's own grant row. A cannot observe C's connection to B.
export function checkUseTarget(request, expected) {
  requireThat(request.profile === full && scopeOf(request) === 'use' && expected.subject === request.r, 'binding');
  same(request, expected, ['p', 'roundId', 'audience']);
  same(request.command, expected, ['grantId', 'generation']);
}

// A's accept stream for a request B hands on: the same locate to each candidate holder, discover and use to the one they name.
export function acceptAddress(request, holderId) {
  checkShape('UUID', holderId);
  const name = 'accept-' + scopeOf(request);
  return { record: { kind: records.host.name, id: holderId }, name, method: 'POST', suffix: '', search: '?requestHash=' + digest(request) };
}

export function fingerprint({ r, p, audience, command }) {
  const { instanceId, ...target } = command;
  requireThat(['create', 'send', 'apply'].includes(target.action));
  return digest({ r, p, audience, command: target });
}

export function checkReply(reply, request, now, host) {
  checkRequest(request, now, host);
  checkShape('Reply', reply);
  same(reply, request, ['r', 'audience', 'profile']);
  const { command } = request, { result } = reply;
  requireThat(reply.requestHash === digest(request) && reply.generation === (command.generation ?? null)
    && issuedInTime(request.iat, reply.iat, !!host) && reply.exp <= request.exp, 'binding');
  live('Reply', reply, now, request.audience, !!host && host !== request.audience);
  if (result.error) return;
  const { action, data } = result;
  requireThat(action === command.action, 'binding');
  if (data.threadId && command.threadId) requireThat(data.threadId === command.threadId, 'binding');
  if (action === 'apply') requireThat(data.state !== 'accepted' && (data.state !== 'committed' || data.version > command.version));
  if (action === 'send' || action === 'create') requireThat(data.state !== 'committed');
  if (action === 'asset') {
    const bytes = Buffer.from(data.bytes, 'base64url');
    requireThat(bytes.toString('base64url') === data.bytes && hash(bytes) === command.assetId, 'binding');
  }
}
