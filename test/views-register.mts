import type { Coda, TransactResult } from '@coda-console/protocol/types';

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

// The host maps callback codes to wire errors.
declare const callbackCode: string;
const rejection: TransactResult = { error: callbackCode };
// @ts-expect-error A callback error code must be a string.
const invalidRejection: TransactResult = { error: 42 };
