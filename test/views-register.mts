import type { Coda, TransactResult, TransactScope } from '@coda-console/protocol/types';

declare const coda: Coda;

coda.views.register('open', { async open(view) { view.postMessage(null); } }).dispose();
coda.views.register('transact', {
  transact(input, scope) {
    if (input.action !== 'messages' || scope.action !== 'messages') return { error: 'unsupported' };
    return { action: 'messages', data: { cursor: input.cursor ?? 'start', items: [] } };
  },
});
coda.views.register('both', {
  open(view) { view.postMessage(null); },
  transact(): TransactResult { return { error: 'unsupported' }; },
});

// @ts-expect-error The host rejects a provider with neither callback.
coda.views.register('panel', {});
// @ts-expect-error A transaction must return synchronously.
coda.views.register('async', { async transact() { return { error: 'unsupported' }; } });

coda.onDispose(() => {});
coda.onDispose(async () => {});
// @ts-expect-error A cleanup is a function.
coda.onDispose({ dispose() {} });

// The host maps callback codes to wire errors.
declare const callbackCode: string;
const rejection: TransactResult = { error: callbackCode };
// @ts-expect-error A callback error code must be a string.
const invalidRejection: TransactResult = { error: 42 };

type MessagesResult = Extract<TransactResult, { action: 'messages' }>;
const nonEmptyAllowed: MessagesResult = {
  action: 'messages',
  data: { cursor: 'next', items: [{ objectId: 'object', version: 1, text: 'draft', allowed: ['draft'] }] },
};

// The two operation arrays are intentionally independent structural types. A subset relation is a runtime invariant.
type ApplyScope = Extract<TransactScope, { action: 'apply' }>;
const oldApplyScope: ApplyScope = {
  owner: false,
  subject: 'subject',
  grant: 'grant',
  projectId: 'project',
  agentRef: 'agent',
  packaged: 'packaged',
  device: 'device',
  generation: 'generation',
  requestId: 'request',
  threadId: 'thread',
  viewId: 'view',
  instanceId: 'instance',
  action: 'apply',
  active: true,
  operations: ['draft'],
  // @ts-expect-error `userSubmission` has no source after the native confirmation was removed.
  userSubmission: true,
  fingerprint: 'fingerprint',
};
