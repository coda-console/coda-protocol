// The HTTP contract between the clients and the backend in client/: every file is exported by the package, every schema is a
// valid draft 2020-12 schema, the operation list and the push samples conform to their own schemas, and every sample request
// and response conforms to the schemas of its operation (a failure to the common error body and one of the errors listed).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import pkg from '../package.json' with { type: 'json' };

const FILES = ['common.schema.json', 'http.json', 'http.schema.json', 'push-payload.schema.json', 'push.json', 'push.schema.json'];
const SCHEMAS = FILES.filter(file => file.endsWith('.schema.json'));
const read = file => JSON.parse(readFileSync(new URL(`../client/${file}`, import.meta.url), 'utf8'));
const file = Object.fromEntries(FILES.map(name => [name, read(name)]));
const http = file['http.json'], push = file['push.json'];
const fail = message => { throw new Error(message); };
const ajv = () => {
  const checker = new Ajv({ allErrors: true, strict: true, allowUnionTypes: true, logger: { log() {}, warn: fail, error: fail } });
  for (const name of SCHEMAS) checker.addSchema(file[name]);
  return checker;
};
const checker = ajv();
const validator = schema => checker.compile(schema);
const errors = validate => checker.errorsText(validate.errors);

test('every file is exported, is a file of the package, and every schema is valid with its own $id', async () => {
  assert.equal(pkg.exports['./client/*'], './client/*');
  assert.ok(pkg.files.includes('client'));
  for (const name of FILES) {
    const exported = await import(`@coda-console/protocol/client/${name}`, { with: { type: 'json' } });
    assert.deepEqual(exported.default, file[name], name);
  }
  for (const name of SCHEMAS) {
    assert.equal(checker.validateSchema(file[name]), true, `${name}: ${checker.errorsText()}`);
    assert.equal(file[name].$id, `https://coda.pub/client/${name}`);
  }
  for (const [data, schema] of [['http.json', 'http.schema.json'], ['push.json', 'push.schema.json']]) {
    const validate = checker.getSchema(`https://coda.pub/client/${schema}`);
    assert.equal(validate(file[data]), true, `${data}: ${errors(validate)}`);
  }
});

test('the text names the same commit of the main repository and every operation', () => {
  const readme = readFileSync(new URL('../client/README.md', import.meta.url), 'utf8');
  assert.equal(push.source.commit, http.source.commit);
  assert.ok(readme.includes(http.source.commit), 'README names the commit');
  const ids = http.operations.map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length, 'operation IDs are unique');
  for (const id of ids) assert.ok(readme.includes(`\`${id}\``), `README names ${id}`);
});

// A path template's regular expression: {name} is one segment, {name*} one or more.
const pattern = template => new RegExp(`^${template.replace(/[.?+^$()|[\]\\]/g, '\\$&')
  .replace(/\{[A-Za-z]+\*\}/g, '.+').replace(/\{[A-Za-z]+\}/g, '[^/]+')}$`);

test('every operation: its schemas compile, and each sample conforms to them', () => {
  const errorBody = checker.getSchema('https://coda.pub/client/common.schema.json#/$defs/errorBody');
  for (const op of http.operations) {
    const query = op.query && validator(op.query), body = op.request?.schema && validator(op.request.schema);
    const answer = op.response.schema && validator(op.response.schema), path = pattern(op.path);
    const names = op.path.match(/\{[A-Za-z]+\*?\}/g) ?? [];
    assert.equal(new Set(names.map(name => name.replace('*', ''))).size, names.length, `${op.id}: path parameters are unique`);
    let succeeded = false;
    for (const { name, request, response } of op.examples) {
      const where = `${op.id} / ${name}`;
      assert.ok(op.method === 'ANY' || request.method === op.method, `${where}: method`);
      assert.match(request.path, path, `${where}: path`);
      const success = op.response.status.includes(response.status);
      if (success) {
        succeeded = true;
        if (query) assert.equal(query(request.query ?? {}), true, `${where}: query: ${errors(query)}`);
        else assert.equal(request.query, undefined, `${where}: the operation takes no query`);
        if (body) assert.equal(body(request.body), true, `${where}: request: ${errors(body)}`);
        if (answer) assert.equal(answer(response.body), true, `${where}: response: ${errors(answer)}`);
        else assert.equal(response.body, undefined, `${where}: a byte answer has no JSON body`);
      } else {
        assert.ok(response.status >= 400, `${where}: ${response.status} is neither a success nor an error`);
        assert.equal(errorBody(response.body), true, `${where}: error body: ${errors(errorBody)}`);
        const { code } = response.body.error;
        assert.ok(op.errors.some(each => each.status === response.status && (each.code === code || each.code === '*')), `${where}: ${response.status} ${code} is listed`);
      }
    }
    assert.ok(succeeded, `${op.id}: at least one sample succeeds`);
  }
});

// What a client takes a notification to be (Sources/CodaCore/MobilePushReply.swift): its target, and whether the notification
// extension keeps it as a reply preview.
const nonEmpty = value => typeof value === 'string' && value.length > 0;
const target = payload => nonEmpty(payload.machineID) && nonEmpty(payload.threadID);
function preview(payload) {
  const { reply, aps } = payload, body = aps?.alert?.body;
  if (!target(payload) || !nonEmpty(payload.serviceID) || !(Number.isFinite(payload.settledAt) && payload.settledAt > 0)) return false;
  if (!reply || typeof reply !== 'object' || !nonEmpty(reply.id) || !(reply.historyVersion >= 0)) return false;
  for (const key of ['seq', 'historyVersion', 'createdAt']) if (typeof reply[key] !== 'number') return false;
  for (const key of ['turnId', 'projectId', 'agent']) if (typeof reply[key] !== 'string') return false;
  if (typeof reply.truncated !== 'boolean') return false;
  const message = reply.kind === undefined && nonEmpty(reply.turnId) && reply.seq > 0;
  const card = reply.kind === 'request' && reply.request?.id === reply.id;
  return (message || card) && nonEmpty(body) && Buffer.byteLength(body) <= 4096;
}

test('push payloads: each valid one conforms and fits, is taken as it says, and no invalid one conforms', () => {
  const validate = checker.getSchema('https://coda.pub/client/push-payload.schema.json');
  for (const { name, target: targeted, preview: previewed, payload } of push.valid) {
    assert.equal(validate(payload), true, `${name}: ${errors(validate)}`);
    assert.ok(Buffer.byteLength(JSON.stringify(payload)) <= 4096, `${name}: at most 4096 bytes`);
    assert.equal(target(payload), targeted, `${name}: target`);
    assert.equal(preview(payload), previewed, `${name}: preview`);
  }
  for (const { name, payload } of push.invalid) assert.equal(validate(payload), false, name);
  for (const kind of ['request', 'run', 'session', 'machine', undefined])
    assert.ok(push.valid.some(({ payload }) => payload.reply !== null && payload.reply?.kind === kind), `a sample of reply kind ${kind ?? 'message'}`);
});
