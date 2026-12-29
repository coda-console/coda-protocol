// coda/workflow@2 and coda/workflow-run@2: definitions a host can take as they are, said of an environment and not of a project; and
// every shared sample (vectors/workflow-v2.json) taken where it is used, every changed one refused there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import { CORE_PROTOCOLS, WORKFLOW_RUN_V2_PROTOCOL as run, WORKFLOW_V2_PROTOCOL as workflow, definitionProblem, normalizeCapabilities } from '@coda-console/protocol/protocol';
import { INPUT_SOURCES, INPUT_TYPES } from '@coda-console/protocol/workflow';
import vector from '@coda-console/protocol/vectors/workflow-v2.json' with { type: 'json' };

const ajv = new Ajv({ strict: true, strictRequired: false, strictTypes: false, allowUnionTypes: true });
const compiled = new Map(), valid = (schema, value) => (compiled.get(schema) ?? compiled.set(schema, ajv.compile(schema)).get(schema))(value) ? null : ajv.errorsText(compiled.get(schema).errors);
const protocols = { [workflow.name]: workflow, [run.name]: run };
const { invalid, ...sections } = vector;
// Why a sample is not valid where it is used.
function problem(section, sample) {
  if (section !== 'calls') { const { spec, status } = section === 'runs' ? run : workflow; return valid(spec, sample.spec) ?? valid(status, sample.status); }
  const { input, result } = protocols[sample.protocol].operations[sample.operation];
  return valid(input, sample.input) ?? valid(result, sample.result);
}

test('both are definitions a host takes, and neither is a core protocol', () => {
  assert.equal(workflow.name, 'coda/workflow@2');
  assert.equal(run.name, 'coda/workflow-run@2');
  for (const protocol of [workflow, run]) {
    assert.equal(definitionProblem(protocol), null, protocol.name);
    assert.equal(CORE_PROTOCOLS[protocol.name], undefined);
  }
  assert.deepEqual(Object.keys(workflow.operations), ['run', 'settings', 'save-settings']);
  assert.deepEqual(Object.keys(run.operations), ['cancel', 'renew', 'resume', 'task', 'message', 'history', 'graph', 'requirement', 'recent', 'status', 'private']);
  assert.deepEqual(Object.keys(run.streams), ['log']);
  const groups = protocol => normalizeCapabilities(protocol).map(({ name, operations, streams, read }) => [name, operations, streams, read]);
  assert.deepEqual(groups(workflow), [['read', ['settings'], [], true], ['run', ['run'], [], false], ['configure', ['save-settings'], [], false]]);
  assert.deepEqual(groups(run), [['read', ['history', 'graph', 'requirement', 'recent', 'private'], ['log'], true], ['control', ['cancel', 'renew', 'resume', 'message'], [], false], ['task', ['task'], [], false]]);
});

test('what they are of is an environment; a project only where there is a repository', () => {
  assert.deepEqual(workflow.spec.required, ['environment', 'workflow']);
  assert.deepEqual(run.spec.required, ['workflow', 'name', 'commit', 'ref', 'inputs', 'origin']);
  for (const key of ['environment', 'instance', 'project']) for (const { spec } of [workflow, run]) assert.equal(spec.properties[key].minLength, 1, key);
  assert.equal(run.spec.properties.workspace.minLength, 1);
  // Nothing schedules a workflow but a timer of an environment, and nothing is set by directory.
  assert.deepEqual(Object.keys(workflow.spec.properties.schedule.properties), ['cycle']);
  assert.ok(!Object.hasOwn(workflow.status.properties, 'schedule'));
  assert.deepEqual(workflow.operations['save-settings'].input.properties.scope.enum, ['session']);
});

test('the types and sources of an input are the dialect\'s own', () => {
  assert.deepEqual(workflow.spec.$defs.input.properties.type.enum, INPUT_TYPES);
  assert.deepEqual(workflow.spec.$defs.input.properties.defaultFrom.enum, Object.keys(INPUT_SOURCES));
  assert.deepEqual(Object.keys(workflow.operations.settings.result.$defs.sources.properties), Object.keys(INPUT_SOURCES));
});

// One definition is not read with another: what both say is written in both, and stays the same.
test('what the two definitions both name is one shape', () => {
  const named = protocol => { const all = []; (function walk(value) { if (value === null || typeof value !== 'object') return; if (value.$defs) all.push(...Object.entries(value.$defs)); Object.values(value).forEach(walk); })(protocol); return all; };
  const first = new Map(), shared = new Set();
  for (const protocol of [workflow, run]) for (const [name, shape] of named(protocol)) {
    if (!first.has(name)) first.set(name, { protocol, shape });
    else { assert.deepEqual(shape, first.get(name).shape, `${protocol.name} $defs/${name}`); if (first.get(name).protocol !== protocol) shared.add(name); }
  }
  assert.ok(shared.size > 0);
});

test('a setting says where it is from: what was just saved for a session, the session', () => {
  const { settingsOfSession, saveForSession } = vector.calls, { settings, 'save-settings': save } = workflow.operations;
  for (const { result } of [settings, save]) {
    assert.deepEqual(result.properties.enabled.properties.source.enum, ['session', 'environment', 'plugin', 'template']);
    assert.deepEqual(result.properties.inputs.items.properties.source.enum, ['session', 'environment', 'template']);
  }
  const { input, result } = saveForSession;
  assert.equal(input.scope, 'session');
  assert.deepEqual(result.enabled, { value: input.enabled, source: 'session' });
  for (const [name, rule] of Object.entries(input.inputs)) {
    const saved = result.inputs.find(each => each.name === name);
    assert.deepEqual([saved.source, saved.value, saved.rule], ['session', rule.value, rule], name);
  }
  // What the session did not set is from elsewhere.
  assert.equal(settingsOfSession.result.inputs[0].source, 'environment');
});

test('every shared sample is valid where it is used', () => {
  for (const [section, samples] of Object.entries(sections)) for (const [name, sample] of Object.entries(samples)) assert.equal(problem(section, sample), null, `${section}/${name}`);
  // One name from two instances, and one repository in two environments, are workflows of their own.
  const { repository, sameNameElsewhere, sameRepositoryOtherEnvironment } = vector.workflows;
  assert.equal(new Set([repository, sameNameElsewhere, sameRepositoryOtherEnvironment].map(({ spec: { environment, instance, workflow } }) => JSON.stringify([environment, instance, workflow]))).size, 3);
  assert.ok(!Object.hasOwn(vector.runs.scheduledOnMachine.spec, 'project') && !Object.hasOwn(vector.runs.history.spec, 'environment'));
});

test('every changed sample is refused', () => {
  for (const { at, name, path, value } of invalid) {
    const [section, scenario] = at.slice(1).split('/'), base = sections[section][scenario], changed = structuredClone(base);
    const keys = path.slice(1).split('/'), last = keys.pop(), parent = keys.reduce((object, key) => object[key], changed);
    if (value === undefined) { assert.ok(Object.hasOwn(parent, last), name); delete parent[last]; } else parent[last] = value;
    assert.notDeepEqual(changed, base, name);
    assert.equal(typeof problem(section, changed), 'string', `${at} ${name}`);
  }
});
