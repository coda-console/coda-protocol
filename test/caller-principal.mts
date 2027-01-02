import type { Caller, CallerPrincipal, TransactScope, ViewInstance } from '@coda-console/protocol/types';

const person: CallerPrincipal = { subject: `ed25519:${'0a'.repeat(32)}`, grant: 'grant', project: 'project', scopes: ['read'] };
declare const caller: Caller, view: ViewInstance, scope: TransactScope;
const subjects: (string | undefined)[] = [person.subject, caller.principal?.subject, view.caller.principal?.subject];

type Same<A, B> = [A] extends [B] ? [B] extends [A] ? true : false : false;
const keys: Same<keyof CallerPrincipal, 'subject' | 'grant' | 'project' | 'scopes'> = true;

// @ts-expect-error Who a person is to this machine is not told.
person.owner;
// @ts-expect-error Nor to the handler of a call.
caller.principal?.owner;
// @ts-expect-error Nor to a page's.
view.caller.principal?.owner;
// @ts-expect-error Nor may it be written.
const written: CallerPrincipal = { subject: person.subject, owner: true };
// @ts-expect-error A person is always named.
const unnamed: CallerPrincipal = {};

// A packaged transaction's scope is a contract of its own and keeps its literal.
const guest: false = scope.owner;
