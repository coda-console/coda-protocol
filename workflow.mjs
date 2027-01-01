// Coda's dialect of BPMN 2.0 (workflow/): what a workflow of a project or a plugin may write in Coda's namespace, as a
// bpmn-moddle descriptor (moddle.json); what each of those values may be, as JSON Schemas (values.json); the steps it may
// ask of Coda itself, each with the parameters it takes (actions.json); and the names workflows share (dialect.json):
// the events Coda sends, the error code of a failed step, the run's variables an expression reads by name,
// the types a run's inputs take. Coda reads a workflow with them, and coda-plugins' contract check does where a plugin is
// written. readWorkflow checks values and structure: structure.json describes local constraints and structure.mjs
// checks BPMN topology, leaving only compilation to Coda.
// What JSON Schema cannot say of a value it says with these keywords, besides the manifests' (validate.mjs):
// - `x-feel`: true, or { names } — the value is FEEL: an expression when it starts with `=`, else text whose every
//   `{{ … }}` holds one, each reading by name what the workflow has (its nodes and messages, the run's variables, a loop's
//   element), or only `names`;
// - `x-duration`: true — the value is an ISO 8601 duration, not negative;
// - `x-number`: true — the text, read as a number, is a finite one (`1e999` reads as none).
// workflow/keywords.mjs adds x-deferred (check FEEL now, the result later), x-length (UTF-16 text length, optionally
// limited by a sibling), x-json (a JSON value or its text, with a byte budget), x-among (each item names an item of a
// sibling array), and absolute-path / https-url formats.
import { parseDuration } from '@0dep/piso';
import { BpmnModdle } from 'bpmn-moddle';
import { parseExpression } from 'feelin';
import { described, newAjv } from './validate.mjs';
import moddle from './workflow/moddle.json' with { type: 'json' };
import values from './workflow/values.json' with { type: 'json' };
import actions from './workflow/actions.json' with { type: 'json' };
import dialect from './workflow/dialect.json' with { type: 'json' };
import fields from './workflow/fields.json' with { type: 'json' };
import options from './workflow/options.json' with { type: 'json' };
import questions from './workflow/questions.json' with { type: 'json' };
import environmentChanges from './workflow/environment-changes.json' with { type: 'json' };
import environmentChangesV2 from './workflow/environment-changes-v2.json' with { type: 'json' };
import { valueKeywords } from './workflow/keywords.mjs';
import { structureChecker } from './workflow/structure.mjs';
import { conditionChecker, isTriggerWarning, joinCondition, triggerAttributes, TRIGGER_DESCRIPTOR } from './workflow/trigger.mjs';
import triggerFacts from './workflow/trigger.json' with { type: 'json' };
export { CODA_STRUCTURE } from './workflow/structure.mjs';
export { joinCondition, TRIGGER_NAMESPACE } from './workflow/trigger.mjs';

export const CODA_MODDLE = moddle;
export const CODA_NAMESPACE = moddle.uri;
export const CODA_VALUES = values;
export const CODA_FIELDS = fields;
export const CODA_OPTIONS = options;
export const CODA_QUESTIONS = questions;
export const CODA_ENVIRONMENT_CHANGES = environmentChanges;
export const CODA_ENVIRONMENT_CHANGES_V2 = environmentChangesV2;
export const CODA_TRIGGER_FACTS = triggerFacts;
// Each action by name, with the parameters it takes (`coda:param`).
export const CODA_ACTIONS = Object.fromEntries(Object.entries(actions.actions).map(([name, action]) => [name, action.params]));
// The parameters an action must be given, by its name; an action with none is not listed.
const REQUIRED_PARAMS = Object.fromEntries(Object.entries(actions.actions).filter(([, action]) => action.required).map(([name, action]) => [name, action.required]));
// What an action's parameters must keep to besides being named: the others one needs (`requires`, by parameter; a list among
// them is met by any one of it), at most (`exclusive`) and exactly (`oneOf`) one of which to write, and the values (`enum`) or the form (`pattern`) a parameter written as plain text may
// take; an action with none of them is not listed.
const PARAM_RULES = Object.fromEntries(Object.entries(actions.actions).filter(([, action]) => action.requires || action.exclusive || action.oneOf || action.enum || action.pattern).map(([name, action]) => [name, action]));
// The events Coda sends (dialect.json says what each is).
export const CODA_EVENTS = Object.keys(dialect.events);
export const { lifecycleStart: SESSION_OPENED, lifecycleFacts: SESSION_FACTS, dispatch: DISPATCH_EVENT, cancel: CANCEL_EVENT } = dialect.eventRoles;
// A message the user sends from a run's page (`user.<what>`), while the run waits on it.
export const USER_MESSAGE = new RegExp(dialect.userMessage);
export const STEP_FAILED = dialect.stepFailed;
export const RUN_VARIABLES = dialect.variables;
// The types a run's inputs take (`coda:input type`), and where one started from a session takes its value from when given
// none (`defaultFrom`), with the types each gives.
export const INPUT_TYPES = dialect.inputs.types;
export const INPUT_SOURCES = Object.freeze(Object.fromEntries(Object.entries(dialect.inputs.sources).map(([name, types]) => [name, { types }])));

// A value that starts with `=` is a FEEL expression; anything else is text, where each `{{ … }}` holds one.
export const isExpression = value => typeof value === 'string' && value.trimStart().startsWith('=');
const TEMPLATE = /\{\{([\s\S]*?)\}\}/g;
// What the expressions of the engine before FEEL looked like: refused with the way to write it now.
const OLD = /\$\{\s*environment\./;
// FEEL reads every name it is given at each parse, and a workflow has a name for each of its nodes: an expression is given
// only those it mentions.
const mentioned = (expression, names) => Object.fromEntries(Object.entries(names).filter(([name]) => expression.includes(name)));
// Why a value does not read as FEEL, or null: `names`, what it may read by name (an object with them as keys), so that a
// task id like `in-queue` reads as one name.
export function feelProblem(value, names = {}) {
  if (typeof value !== 'string') return null;
  if (OLD.test(value)) return '表达式改用 FEEL，以「=」开头，如 =review.verdict；文字里用 {{ … }}，如 还在验证：{{verifying.what}}（docs/workflows.md「表达式」）';
  const expressions = isExpression(value) ? [value.trimStart().slice(1)] : [...value.matchAll(TEMPLATE)].map(m => m[1]);
  for (const expression of expressions) {
    if (!expression.trim()) return '表达式是空的';
    // A property's name says nothing of the grammar, and what a value holds is known only once read (`vars.probe.every`
    // names a setting, not FEEL's `every`): each is read as a plain one.
    const plain = expression.replace(/\.(?=[A-Za-z_])[\w-]+/g, '.p');
    let error = null;
    parseExpression(plain, mentioned(plain, names)).iterate({ enter(node) { if (node.type.isError && error === null) error = node.from; } });
    if (error !== null) return `「${expression.trim()}」不是有效的 FEEL 表达式（第 ${error + 1} 个字符附近）`;
  }
  return null;
}
// An ISO 8601 duration (`P30D`, `PT6H`), not negative, as bpmn-engine reads its timers.
export function isDuration(text) {
  if (typeof text !== 'string' || !text || text.length > 200) return false;
  try { return parseDuration(text).result.sign !== -1; } catch { return false; }
}

const ajv = newAjv();
valueKeywords(ajv, { feelProblem, isExpression });
ajv.addKeyword({
  keyword: 'x-feel', type: 'string', schemaType: ['boolean', 'object'], errors: true,
  metaSchema: { anyOf: [{ type: 'boolean' }, { type: 'object', properties: { names: { type: 'array', items: { type: 'string' } } }, required: ['names'], additionalProperties: false }] },
  compile(spec, parentSchema) {
    const own = typeof spec === 'object' ? Object.fromEntries(spec.names.map(name => [name, null])) : null;
    return function feel(value) {
      const problem = spec ? feelProblem(value, own ?? this?.names ?? {}) : null;
      if (problem) feel.errors = [{ keyword: 'x-feel', message: problem, params: {}, parentSchema }];
      return !problem;
    };
  },
});
ajv.addKeyword({ keyword: 'x-duration', type: 'string', schemaType: 'boolean', compile: spec => value => !spec || isDuration(value) });
ajv.addKeyword({ keyword: 'x-number', type: 'string', schemaType: 'boolean', compile: spec => value => !spec || Number.isFinite(Number(value)) });
ajv.addSchema(fields);
ajv.addSchema(options);
ajv.addSchema(questions);
ajv.addSchema(environmentChanges);
ajv.addSchema(environmentChangesV2);
ajv.addSchema(values);
const structureProblem = structureChecker(ajv, { feelProblem, isExpression });
const { conditionProblem, triggerOutcome } = conditionChecker(ajv, { feelProblem, isExpression });
export { triggerOutcome };
const checks = new Map();
// The validator of a definition of values.json, by its name; none for a type it says nothing of.
const check = name => {
  if (!checks.has(name)) checks.set(name, Object.hasOwn(values.$defs, name) ? ajv.getSchema(`${values.$id}#/$defs/${name}`) : null);
  return checks.get(name);
};

const SIZE_LIMIT = 1_000_000;
// bpmn-moddle rewrites a descriptor as it takes it in (its names get their prefix), and whoever imports CODA_MODDLE may hand
// it to one: what is read here is a copy taken as this loads, and each parse is given a copy of its own.
const DESCRIPTOR = structuredClone(moddle);
// moddle's Boolean/Integer coercion accepts `no` as false and `1.5` as 1. Keep these attributes as text until their
// complete spelling is known; valid ones are restored to the descriptor's types before returning the parsed workflow,
// and the schemas say no to the rest. A field's, and coda:mergedOnly: a misspelling there would quietly run unmerged
// commits.
const SCALARS = [['Field', 'coda:Field'], ['ProcessProperties', 'bpmn:Process', ['mergedOnly']]].map(([name, on, only]) => ({ name, on,
  properties: DESCRIPTOR.types.find(type => type.name === name).properties.filter(p => ['Boolean', 'Integer'].includes(p.type) && (!only || only.includes(p.name))) }));
const PARSER_DESCRIPTOR = structuredClone(DESCRIPTOR);
for (const { name, properties } of SCALARS) for (const property of PARSER_DESCRIPTOR.types.find(type => type.name === name).properties)
  if (properties.some(p => p.name === property.name)) property.type = 'String';
const children = element => Object.values(element).flatMap(v => (Array.isArray(v) ? v : [v])).filter(v => v?.$type && v.$parent === element);
// Everything in the definition under `element`, depth first, by a stack of its own, pushed one at a time: a definition may
// nest deeper than the call stack goes, and hold more in one place than a call takes arguments.
const all = element => {
  const found = [], stack = [], push = kids => { for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]); };
  push(children(element));
  while (stack.length) { const next = stack.pop(); found.push(next); push(children(next)); }
  return found;
};
const TYPES = new Map(DESCRIPTOR.types.map(type => [type.name, type]));
const codaType = element => element.$type.startsWith('coda:') ? TYPES.get(element.$type.slice(5)) : undefined;
const lower = name => `${name[0].toLowerCase()}${name.slice(1)}`;
// The attributes `type` declares that `element` has, as moddle read them.
const attributes = (element, type) => Object.fromEntries(type.properties.filter(p => p.isAttr && element[p.name] !== undefined).map(p => [p.name, element[p.name]]));
// A coda: element as one object: its attributes, and the coda: elements it holds (`isMany`), each as its attributes.
function codaObject(element) {
  const type = codaType(element), object = attributes(element, type);
  for (const p of type.properties.filter(p => p.isMany && element[p.name]?.length)) object[p.name] = element[p.name].map(child => attributes(child, codaType(child)));
  return object;
}
// The element of the process a coda: element is written in: the nearest around it of BPMN's with an id.
const owner = element => { let at = element.$parent; while (at && (codaType(at) || !at.id)) at = at.$parent; return at; };
// What is wrong, said once, as Coda says it: where (`at`), then what the schema says of the value there. `attribute`: the
// object is a BPMN element's coda: attributes, whose names are said with their prefix.
function said(error, at, attribute) {
  const key = error.instancePath.split('/')[1], name = key === undefined ? '' : `${attribute ? 'coda:' : ''}${key}`;
  if (error.keyword === 'x-feel') return `${at}${key && key !== 'value' ? ` 的 ${name}` : ''}：${error.message}`;
  if (error.keyword === 'required') {
    const own = error.parentSchema?.description;
    return `${at} 需要 ${attribute ? 'coda:' : ''}${error.params.missingProperty}${own ? `：${own}` : ''}`;
  }
  if (error.keyword === 'x-unique-by') return `${at}：${error.message}`;
  return `${at}：${description(error)}`;
}
const description = (error, object = {}) => (described(error, { schemas: [values, fields, options, questions, environmentChanges, environmentChangesV2] }) ?? error.message)
  .replace(/\{(\w+)\}/g, (whole, key) => Object.hasOwn(error.params, key) ? String(error.params[key])
    : object && Object.hasOwn(object, key) ? String(object[key]) : whole);
// Required values and allowed attributes come from the same schema as validation; none of the field types is named here.
function fieldSaid(error, at, field) {
  // A key a field's type does not have; one inside a value (a choices field's option) is said by that value's schema.
  if (error.keyword === 'additionalProperties' && error.parentSchema.properties?.type?.const) {
    const allowed = Object.keys(error.parentSchema.properties), type = error.parentSchema.properties.type.const;
    const extra = Object.keys(error.data).filter(key => !Object.hasOwn(error.parentSchema.properties, key));
    return `${at}：${type} 字段没有 ${extra.join('、')}，可写 ${allowed.join('、')}`;
  }
  // Items repeated in a value of the field (its options' ids): which value, then what is repeated.
  if (error.keyword === 'x-unique-by') return `${at}：${error.instancePath.split('/')[1]} 里的 ${error.message}`;
  return `${at}：${error.keyword === 'x-feel' ? error.message : description(error, field)}`;
}
// A resolved field, at task opening or when accepting an answer. No expression is evaluated and no default is inserted.
// Only the id declared with capture in a static coda:field may carry it through runtime validation.
export function fieldProblem(field, where = '字段', { captureId } = {}) {
  const validate = ajv.getSchema(fields.$id);
  if (!validate(field)) return fieldSaid(validate.errors[0], where, field);
  return field.capture !== undefined && field.id !== captureId ? `${where}：动态字段不能声明 capture` : null;
}
// The expanded fields of one task (after reading coda:fields JSON and applying host/dir), checked together as in a
// definition. Choice references still need the task's choices; Coda checks those after expansion.
let fieldsBound;
export function fieldsProblem(list, where = '任务', context) {
  const schema = values.$defs['UserTask.children'].properties.field;
  // Check the bound before visiting items, and individual values before uniqueness can inspect their ids.
  const { 'x-unique-by': unique, ...shape } = schema;
  const bound = fieldsBound ??= ajv.compile(shape);
  if (!bound(list)) return `${where}：${description(bound.errors[0])}`;
  for (const [index, field] of list.entries()) {
    const problem = fieldProblem(field, `${where} 的字段 ${typeof field?.id === 'string' ? field.id : index + 1}`, context);
    if (problem) return problem;
  }
  const validate = ajv.getSchema(`${values.$id}#/$defs/UserTask.children`);
  if (validate({ field: list })) return null;
  const error = validate.errors[0];
  if (error.keyword === 'x-ref') {
    const index = Number(error.instancePath.split('/')[2]), id = list[index].id;
    return `${where} 的字段 ${typeof id === 'string' ? id : index + 1}：${description(error)}`;
  }
  return `${where}：字段 id 重复：${error.message.slice('id 不能重复：'.length)}`;
}
// Pair validated fields with top-level choices. Only a definition may defer the link until task opening.
export function captureProblem(fields, choices, { definition = false } = {}) {
  const captures = fields.filter(field => field.capture !== undefined);
  if (!captures.length) return null;
  if (captures.length !== 1) return '只能有一个字段声明 capture';
  const links = fields.filter(field => field.type === 'link');
  if (links.length !== 1) return '声明 capture 的任务须恰有一个 link 字段';
  const { href } = links[0];
  const deferred = definition && (isExpression(href) || href?.includes('{{'));
  if (!deferred && URL.parse(href)?.protocol !== 'https:')
    return '声明 capture 的任务中 link 的 href 须为 https 网址';
  const primary = choices.filter(choice => choice.primary === true);
  if (primary.length !== 1) return '声明 capture 的任务须恰有一个顶层主按钮（primary="true"）';
  const { id, fields: selected } = primary[0];
  const ids = typeof selected === 'string' ? selected.split(/[\s,]+/).filter(Boolean) : selected;
  if (ids?.length !== 1 || ids[0] !== captures[0].id)
    return `主按钮 ${id} 的 fields 须显式且只列出声明 capture 的字段 ${captures[0].id}`;
  return null;
}
// One answer's options as the task opens: the static ones resolved and each coda:optionList read and put where it is
// written, in order. Each is an object of id, name and optionally detail and a boolean default; at most 12, ids unique.
let optionsBound;
export function optionsProblem(list, where = '答复') {
  const { $id, $schema, $defs, items, 'x-unique-by': unique, ...shape } = options;
  // The bound first, then each option, then uniqueness, so that what is said is about the first thing wrong.
  const bound = optionsBound ??= ajv.compile(shape);
  if (!bound(list)) return `${where}：${description(bound.errors[0])}`;
  const validate = ajv.getSchema(`${options.$id}#/$defs/option`);
  for (const [index, option] of list.entries()) {
    const at = `${where} 的勾选项 ${typeof option?.id === 'string' && option.id ? option.id : index + 1}`;
    if (!validate(option)) {
      const error = validate.errors[0];
      return `${at}：${error.keyword === 'x-unique-by' ? `输入的 ${error.message}` : description(error, option)}`;
    }
  }
  const all = ajv.getSchema(options.$id);
  return all(list) ? null : `${where}：勾选项的 ${all.errors[0].message}`;
}
// The questions of one task as it opens (coda:questions), as whoever asks writes them: at most 12, each of its words, its
// choices (none: it is answered in words) and whether several may be taken. An only question may leave its words to the
// task's name. A choice is told back by its words, so that no two of a question are the same.
let questionsBound;
export function questionsProblem(list, where = '任务') {
  const { $id, $schema, $defs, items, ...shape } = questions;
  const bound = questionsBound ??= ajv.compile(shape);
  if (!bound(list)) return `${where}：${description(bound.errors[0])}`;
  const validate = ajv.getSchema(`${questions.$id}#/$defs/question`);
  for (const [index, question] of list.entries()) {
    const at = `${where} 的第 ${index + 1} 题`;
    if (!validate(question)) return `${at}：${description(validate.errors[0], question)}`;
    if (question.question === undefined && list.length > 1) return `${at}：多道题时每题都要写 question`;
    const words = (question.options ?? []).map(option => (option.label ?? option).trim());
    const again = words.find((word, i) => words.indexOf(word) !== i);
    if (again !== undefined) return `${at}：选项不能重复：${again}`;
  }
  return null;
}
// The snapshot session-environment-changes gives (workflow/environment-changes.json), as the schema takes it and then as
// the schema cannot say it: who the entry is, what each mapping, tree state and Git fact implies of the reasons, and what
// each disposition means. A tree that cannot be read, is absent or is another's is blocked, never "no change".
const MAPPING_REASONS = ['NO_PROJECT', 'AMBIGUOUS_PROJECT'];
const TREE_REASONS = { absent: 'TREE_ABSENT', foreign: 'FOREIGN_TREE', unreadable: 'READ_FAILED' };
const GIT_REASONS = ['DIRTY', 'WRONG_BRANCH', 'DETACHED', 'DIVERGED'];
function environmentSaid(error, where, snapshot) {
  const [, section, index] = error.instancePath.split('/');
  const member = section === 'members' && index !== undefined ? snapshot.members?.[index] : undefined;
  const at = member === undefined ? where : `${where} 的成员 ${typeof member?.mount === 'string' && member.mount ? member.mount : Number(index) + 1}`;
  if (error.keyword === 'x-unique-by') return `${at}：${error.message}`;
  if (error.keyword === 'required') return `${at} 需要 ${error.params.missingProperty}`;
  if (error.keyword === 'additionalProperties') return `${at}：没有 ${error.params.additionalProperty}`;
  return `${at}：${description(error, member)}`;
}
function memberProblem(member, at) {
  const { mapping, worktree, reasons, disposition } = member, has = reason => reasons.includes(reason);
  const expect = (ok, said) => ok ? null : `${at}：${said}`;
  const unique = mapping === 'entry' || mapping === 'unique';
  const present = worktree === 'present';
  const mappingProblem = unique ? expect(member.candidates.length === 1 && member.candidates[0].id === member.projectId, 'candidates 须恰为 projectId 那一个项目')
      ?? expect(!MAPPING_REASONS.some(has), 'mapping 为 entry 或 unique 时 reasons 不含 NO_PROJECT、AMBIGUOUS_PROJECT')
    : mapping === 'missing' ? expect(has('NO_PROJECT') && !has('AMBIGUOUS_PROJECT'), 'mapping 为 missing 时 reasons 须含 NO_PROJECT 且不含 AMBIGUOUS_PROJECT')
    : expect(has('AMBIGUOUS_PROJECT') && !has('NO_PROJECT'), 'mapping 为 ambiguous 时 reasons 须含 AMBIGUOUS_PROJECT 且不含 NO_PROJECT');
  if (mappingProblem) return mappingProblem;
  let treeProblem;
  if (!present) {
    treeProblem = expect(has(TREE_REASONS[worktree]) && !GIT_REASONS.some(has) && Object.values(TREE_REASONS).filter(reason => reason !== TREE_REASONS[worktree]).every(reason => !has(reason)),
      `worktree 为 ${worktree} 时 reasons 须含 ${TREE_REASONS[worktree]}，不含其他树状态与 ${GIT_REASONS.join('、')}`);
  } else {
    const wrong = member.branch !== null && member.branch !== member.expectedBranch;
    treeProblem = expect(!Object.values(TREE_REASONS).some(has), 'worktree 为 present 时 reasons 不含 TREE_ABSENT、FOREIGN_TREE、READ_FAILED')
      ?? expect(has('DETACHED') === (member.branch === null) && !(member.branch === null && has('WRONG_BRANCH')), 'branch 为 null 当且仅当 reasons 含 DETACHED（且不含 WRONG_BRANCH）')
      ?? expect(has('WRONG_BRANCH') === wrong, 'branch 不是 expectedBranch 当且仅当 reasons 含 WRONG_BRANCH')
      ?? expect(has('DIRTY') === member.dirty, 'dirty 为 true 当且仅当 reasons 含 DIRTY')
      ?? expect(has('DIVERGED') === (member.descendsFromFrozen === false), 'descendsFromFrozen 为 false 当且仅当 reasons 含 DIVERGED')
      ?? expect(member.head !== member.frozenCommit || member.treeChanged === false, 'head 等于 frozenCommit 时 treeChanged 须为 false');
  }
  if (treeProblem) return treeProblem;
  const same = present && member.branch === member.expectedBranch && member.dirty === false && member.descendsFromFrozen === true && member.treeChanged === false;
  if (disposition === 'unchanged') return expect(same && member.head === member.frozenCommit, 'unchanged 须是工作树在 expectedBranch 上、head 等于 frozenCommit、dirty 为 false、treeChanged 为 false');
  if (disposition === 'no-net-change') return expect(same && member.head !== member.frozenCommit, 'no-net-change 须是工作树在 expectedBranch 上、head 不等于 frozenCommit、dirty 为 false、descendsFromFrozen 为 true、treeChanged 为 false');
  if (disposition === 'ready') {
    return expect(unique && present && member.branch === member.expectedBranch && member.head !== member.frozenCommit && member.dirty === false && member.descendsFromFrozen === true
      && member.treeChanged === true && reasons.length === 0, 'ready 须是 mapping 为 entry 或 unique、工作树在 expectedBranch 上、head 不等于 frozenCommit、dirty 为 false、descendsFromFrozen 与 treeChanged 为 true、reasons 为空');
  }
  const blocking = reasons.some(reason => !MAPPING_REASONS.includes(reason)) || (member.treeChanged === true && !unique);
  return expect(reasons.length >= 1 && blocking, 'blocked 须有阻断的原因：DIRTY、WRONG_BRANCH、DETACHED、DIVERGED、TREE_ABSENT、FOREIGN_TREE、READ_FAILED，或是有改动而项目没有对上（missing、ambiguous）；没改动的成员只有映射诊断时不阻断');
}
export function environmentChangesProblem(snapshot, where = '环境改动清单') {
  const validate = ajv.getSchema(environmentChanges.$id);
  if (!validate(snapshot)) return environmentSaid(validate.errors[0], where, snapshot);
  const entries = snapshot.members.filter(member => member.mapping === 'entry');
  if (entries.length !== 1 || snapshot.members[0].mapping !== 'entry') return `${where}：members 须恰有一个 mapping 为 entry 的成员，且在最前`;
  if (snapshot.members[0].projectId !== snapshot.entryProjectId) return `${where}：入口成员的 projectId 须等于 entryProjectId`;
  for (const member of snapshot.members) {
    const problem = localRepoProblem(member, snapshot.entryProjectId, `${where} 的成员 ${member.mount}`) ?? memberProblem(member, `${where} 的成员 ${member.mount}`);
    if (problem) return problem;
  }
  return null;
}
// The managed anonymous local entry has no remote `origin`: its `repo` is `local-project:<projectId>` (a lowercase UUID), and only the
// entry `self` may be it, and only of the entry project itself; a member's `repo` is always a canonical remote identity.
const LOCAL_PROJECT = /^local-project:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function localRepoProblem(member, entryProjectId, at) {
  if (!member.repo.startsWith('local-project:')) return null;
  if (member.mount !== 'self' || member.mapping !== 'entry') return `${at}：repo 以 local-project: 开头只能是入口 self（mapping 为 entry）；成员须用规范的远端仓库身份`;
  if (member.repo !== `local-project:${entryProjectId}`) return `${at}：repo 须为 local-project: 加 entryProjectId`;
  return LOCAL_PROJECT.test(member.repo) ? null : `${at}：repo 的 local-project: 后须是小写 UUID`;
}
// The same snapshot of an environment's workspace (workflow/environment-changes-v2.json): its repositories are the environment's own
// instances, and none is the entry. What Git says of each settles its delivery whole, both the reasons and the state, so
// each is said to be what it must be. A changed repository with no project, or with no remote (`repo` null), has nowhere
// to land, and is blocked; unchanged, it is not. Mounts are told apart as a volume that does not mind case would: the holder judges
// them again by the volume they are on.
function deliveryOf({ worktree, branch, expectedBranch, head, frozenCommit, dirty, descendsFromFrozen, treeChanged, projectId, repo }) {
  const reasons = worktree !== 'present' ? [TREE_REASONS[worktree]] : [
    dirty && 'DIRTY', branch === null ? 'DETACHED' : branch !== expectedBranch && 'WRONG_BRANCH', !descendsFromFrozen && 'DIVERGED', treeChanged && projectId === null && 'NO_PROJECT', treeChanged && repo === null && 'NO_REMOTE',
  ].filter(Boolean);
  return { reasons, state: reasons.length ? 'blocked' : treeChanged ? 'ready' : head === frozenCommit ? 'unchanged' : 'no-net-change' };
}
// Equal where Unicode's canonical caseless match (D145, full folding: CaseFolding.txt C and F) is. Of one character at a time, lower,
// upper and lower again is that folding but for the dotless i, which is no other letter; of a whole string it is not: a Σ that ends
// a word is lowered to another letter than one inside it.
const folded = mount => Array.from(mount.normalize('NFD'), each => each === 'ı' ? each : each.toLowerCase().toUpperCase().toLowerCase()).join('').normalize('NFC');
export function environmentChangesV2Problem(snapshot, where = '环境改动清单') {
  const validate = ajv.getSchema(environmentChangesV2.$id);
  if (!validate(snapshot)) return environmentSaid(validate.errors[0], where, snapshot);
  const seen = new Map();
  for (const { mount } of snapshot.members) {
    if (seen.has(folded(mount))) return `${where}：mount 不能只差大小写：${seen.get(folded(mount))}、${mount}`;
    seen.set(folded(mount), mount);
  }
  for (const member of snapshot.members) {
    const at = `${where} 的成员 ${member.mount}`, { delivery } = member, expected = deliveryOf(member);
    const outer = snapshot.members.find(({ mount }) => folded(member.mount).startsWith(`${folded(mount)}/`));
    if (outer) return `${at}：mount 不能在另一个成员 ${outer.mount} 里面`;
    if (member.head === member.frozenCommit && !(member.treeChanged === false && member.descendsFromFrozen === true)) return `${at}：head 等于 frozenCommit 时 treeChanged 须为 false，descendsFromFrozen 须为 true`;
    if (delivery.reasons.length !== expected.reasons.length || expected.reasons.some(reason => !delivery.reasons.includes(reason)))
      return `${at}：delivery.reasons 须${expected.reasons.length ? `恰为 ${expected.reasons.join('、')}` : '为空'}`;
    if (delivery.state !== expected.state) return `${at}：delivery.state 须为 ${expected.state}`;
  }
  return null;
}
// What of the coda: values in the definition its schemas do not take, or null: each element in order, its coda:
// attributes by each type of Coda's extending what it is, the coda: elements it holds by kind, and each coda: element.
function valuesProblem(root) {
  const elements = all(root);
  let pairing = null;
  // What an expression may read by name: the run's own variables, each node's result and each message's latest, and in a
  // loop its element and `loopCounter`.
  const loops = elements.filter(e => e.$type === 'bpmn:MultiInstanceLoopCharacteristics');
  const names = Object.fromEntries([...RUN_VARIABLES, ...elements.filter(e => e.$type === 'bpmn:Message' || e.$instanceOf?.('bpmn:FlowElement')).map(e => e.id),
    ...loops.map(loop => loop.inputElement).filter(Boolean), ...(loops.length ? ['loopCounter'] : [])].filter(Boolean).map(name => [name, null]));
  const failed = (validate, object, at, attribute, field = false) => validate && !validate.call({ names, definition: true }, object)
    ? field ? fieldSaid(validate.errors[0], at, object) : said(validate.errors[0], at, attribute) : null;
  for (const element of elements) {
    const type = codaType(element);
    if (type) {
      // What names the element where it is said: its id, a join's hook, or its own name.
      const name = element.id ?? element.hook ?? element.name, kind = type.name === 'Choice' && element.$parent?.$type === 'coda:Choice' ? 'NestedChoice' : type.name;
      const problem = failed(check(kind), codaObject(element), `${owner(element)?.id} 的 coda:${lower(type.name)}${name ? ` ${name}` : ''}`, false, ['Field', 'Fields'].includes(kind));
      if (problem) return problem;
      continue;
    }
    if (element.$type?.startsWith('bpmn:') !== true || !element.$instanceOf) continue;
    const at = element.id ?? owner(element)?.id;
    for (const extending of DESCRIPTOR.types.filter(t => t.extends?.some(on => element.$instanceOf(on)))) {
      const problem = failed(check(extending.name), attributes(element, extending), at, true);
      if (problem) return problem;
    }
    const held = (element.extensionElements?.values ?? []).filter(codaType);
    if (!held.length) continue;
    const grouped = {};
    for (const child of held) (grouped[lower(codaType(child).name)] ??= []).push(codaObject(child));
    const validate = check(`${element.$type.slice(5)}.children`);
    let problem = failed(validate, grouped, at, false);
    if (problem && validate.errors[0].keyword === 'x-ref') {
      const error = validate.errors[0], path = error.instancePath.split('/').slice(1);
      if (path[0] === 'field') {
        const id = grouped.field[path[1]].id;
        problem = `${at} 的 coda:field${id ? ` ${id}` : ''}：${description(error)}`;
      } else {
        let parent = grouped;
        for (const key of path.slice(0, -1)) parent = parent[key];
        problem = `${at} 的 coda:choice ${parent.id}：${description(error)}`;
      }
    }
    if (problem && validate.errors[0].keyword === 'x-unique-by' && validate.errors[0].instancePath === '/field')
      problem = `${at}：字段 id 重复：${validate.errors[0].message.slice('id 不能重复：'.length)}`;
    if (problem) return problem;
    // Report the field's own schema errors before any pairing error on its parent task.
    if (!pairing && element.$type === 'bpmn:UserTask' && grouped.field) {
      const issue = captureProblem(grouped.field, grouped.choice ?? [], { definition: true });
      if (issue) pairing = `${at}：${issue}`;
    }
  }
  return pairing;
}

// The names of its own inputs a coda:join asks of the card (`inputs`, comma or space separated), in order.
export function joinInputNames(join) {
  return (join.inputs ?? '').split(/[\s,]+/).filter(Boolean);
}
// What a coda:join asks of the card that its process does not take as text, or null: each name is once, and one of the
// process's own coda:input of type string (the default), since what the card gives is what was written.
function joinInputsProblem(root) {
  for (const process of (root.rootElements ?? []).filter(e => e.$type === 'bpmn:Process')) {
    const held = process.extensionElements?.values ?? [];
    const text = new Map(held.filter(e => e.$type === 'coda:Input' && (e.type ?? 'string') === 'string').map(e => [e.name, e]));
    const input = ajv.getSchema(`${options.$id}#/$defs/input`);
    for (const join of held.filter(e => e.$type === 'coda:Join')) {
      const at = `${process.id} 的 coda:join ${join.hook}`, names = joinInputNames(join);
      const repeated = names.find((name, i) => names.indexOf(name) !== i);
      if (repeated) return `${at}：inputs 里 ${repeated} 重复`;
      const stranger = names.find(name => !text.has(name));
      if (stranger) return `${at}：inputs 里的 ${stranger} 不是这个流程的文字参数（type 为 string 的 coda:input）`;
      // As hook-joiners gives it on the card (the label, or the name when none is written): what the list must take.
      for (const name of names) if (!input({ id: name, label: text.get(name).label ?? name }))
        return `${at}：inputs 里的 ${name} 上卡片时${description(input.errors[0])}${text.get(name).label === undefined ? '（没写 label 时用参数名）' : ''}`;
    }
  }
  return null;
}
// What is written in the trigger namespace that is not a condition of a coda:join that can be answered, or null.
function triggerProblem(root, file) {
  for (const element of [root, ...all(root)]) for (const name of triggerAttributes(element)) {
    const type = codaType(element);
    const at = type ? `${owner(element)?.id} 的 coda:${lower(type.name)}${element.hook ? ` ${element.hook}` : ''}` : `${element.id ?? owner(element)?.id ?? file} 的 ${element.$type}`;
    if (name !== 'when') return `${at}：没有 trigger:${name}，trigger: 只有 when`;
    if (element.$type !== 'coda:Join') return `${at}：trigger:when 只能写在 coda:join 上`;
    const problem = conditionProblem(joinCondition(element));
    if (problem) return `${at} 的 trigger:when：${problem}`;
  }
  return null;
}

// A workflow's definition (`file`, its name without `.bpmn`, for what is said) read with Coda's dialect: `{ root }`, the
// parsed definitions, or `{ problem }`, what of it the dialect does not have — not BPMN, a coda: attribute or element it
// does not know, an action it does not have, a parameter that action does not take or one it must be given — or a value of it its schema does
// not take, or a structure the workflow cannot run with.
export async function readWorkflow(source, file = 'workflow') {
  if (typeof source !== 'string' || source.length > SIZE_LIMIT) return { problem: `${file}.bpmn 过大` };
  const old = OLD.exec(source);
  if (old) return { problem: `${file}.bpmn 第 ${source.slice(0, old.index).split('\n').length} 行：${feelProblem(old[0])}` };
  let parsed;
  try { parsed = await new BpmnModdle({ coda: structuredClone(PARSER_DESCRIPTOR), trigger: structuredClone(TRIGGER_DESCRIPTOR) }).fromXML(source); }
  catch (e) { return { problem: `${file}.bpmn 不是有效的 BPMN 2.0：${e.message}` }; }
  const { rootElement: root } = parsed, warnings = parsed.warnings.filter(warning => !isTriggerWarning(warning));
  if (warnings.length) return { problem: `${file}.bpmn 有无法识别的内容：${warnings.slice(0, 3).map(w => w.message).join('；')}` };
  for (const { on, properties } of SCALARS) for (const element of all(root).filter(e => e.$type === on)) for (const { name, type } of properties) {
    const value = element[name];
    if (type === 'Boolean' && ['true', 'false'].includes(value)) element[name] = value === 'true';
    if (type === 'Integer' && typeof value === 'string' && /^[+-]?\d+$/.test(value)) element[name] = Number(value);
  }
  for (const task of all(root).filter(e => e.$type === 'bpmn:ServiceTask' && e.action !== undefined)) {
    if (!Object.hasOwn(CODA_ACTIONS, task.action)) return { problem: `${task.id}：coda:action 只能是 ${Object.keys(CODA_ACTIONS).join('、')}` };
    const params = CODA_ACTIONS[task.action];
    const given = (task.extensionElements?.values ?? []).filter(v => v.$type === 'coda:Param');
    if (given.some(p => !params.includes(p.name))) return { problem: `${task.id}：coda:action ${task.action} 只接受参数 ${params.join('、')}` };
    const missing = (REQUIRED_PARAMS[task.action] ?? []).filter(name => !given.some(p => p.name === name));
    if (missing.length) return { problem: `${task.id}：coda:action ${task.action} 须写参数 ${missing.join('、')}` };
    const exclusive = PARAM_RULES[task.action]?.exclusive ?? [];
    if (exclusive.filter(name => given.some(p => p.name === name)).length > 1) return { problem: `${task.id}：coda:action ${task.action} 的参数 ${exclusive.join('、')} 只能写一个` };
    for (const [name, listed] of Object.entries(PARAM_RULES[task.action]?.requires ?? {})) {
      const needs = listed.map(need => Array.isArray(need) ? need.find(one => given.some(p => p.name === one)) ?? need.join(' 或 ') : need);
      if (given.some(p => p.name === name) && needs.some(need => !given.some(p => p.name === need)))
        return { problem: `${task.id}：coda:action ${task.action} 写了参数 ${name} 就须写参数 ${needs.join('、')}` };
    }
    const oneOf = PARAM_RULES[task.action]?.oneOf;
    if (oneOf && given.filter(p => oneOf.includes(p.name)).length !== 1)
      return { problem: `${task.id}：coda:action ${task.action} 的参数 ${oneOf.join('、')} 须恰写一个` };
    for (const [name, { regex, hint }] of Object.entries(PARAM_RULES[task.action]?.pattern ?? {})) {
      const value = given.find(p => p.name === name)?.value;
      if (value !== undefined && !isExpression(value) && !value.includes('{{') && !new RegExp(regex, 'u').test(value))
        return { problem: `${task.id}：coda:action ${task.action} 的参数 ${name} 须为 ${hint}` };
    }
    for (const [name, values] of Object.entries(PARAM_RULES[task.action]?.enum ?? {})) {
      const value = given.find(p => p.name === name)?.value;
      if (value !== undefined && !isExpression(value) && !value.includes('{{') && !values.includes(value))
        return { problem: `${task.id}：coda:action ${task.action} 的参数 ${name} 只能是 ${values.join('、')}` };
    }
  }
  const problem = valuesProblem(root) ?? joinInputsProblem(root) ?? triggerProblem(root, file) ?? structureProblem(root, file);
  return problem ? { problem } : { root };
}
// What of a workflow's definition the dialect does not have, or null.
export async function workflowProblem(source, file) {
  return (await readWorkflow(source, file)).problem ?? null;
}
