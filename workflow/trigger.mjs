// When a workflow that joins a hook runs: the FEEL condition in `trigger:when`, on its coda:join. Its attribute is in a
// namespace of its own, which readers from before it leave alone. What a condition may read, and the samples it is tried
// on, all come from trigger.json. Reading a workflow and answering for an event use the same check and the same evaluation.
import { evaluate, parseExpression } from 'feelin';
import facts from './trigger.json' with { type: 'json' };

export const TRIGGER_NAMESPACE = 'https://coda.pub/schema/trigger/1.0';
// The descriptor bpmn-moddle maps the namespace with, whatever prefix a file gives it. It declares nothing, so that no
// bare `when` reads as this one; `@` is in no XML name, so that a file writes the prefix only by declaring the namespace.
const PREFIX = 'trigger@1.0';
export const TRIGGER_DESCRIPTOR = { name: 'Trigger', prefix: PREFIX, uri: TRIGGER_NAMESPACE, types: [] };
// The names of the attributes an element has in the namespace. One of an unknown namespace holds its own as properties.
export const triggerAttributes = element => Object.keys(element.$attrs ?? element).filter(name => name.startsWith(`${PREFIX}:`)).map(name => name.slice(PREFIX.length + 1));
export const isTriggerWarning = warning => warning.property?.startsWith(`${PREFIX}:`) === true;
// The condition of a coda:join as written, or undefined when it has none.
export const joinCondition = join => join.$attrs[`${PREFIX}:when`];

// Every value the schema's examples make: an object of each combination of its properties', and null where it may be.
const samples = schema => !schema.properties ? schema.examples : [
  ...Object.entries(schema.properties).reduce((made, [name, property]) => made.flatMap(object => samples(property).map(value => ({ ...object, [name]: value }))), [{}]),
  ...(schema.type.includes('null') ? [null] : [])];
const SAMPLES = samples(facts);
const situation = ({ event, source }) => `${event.pr ? '有' : '没有'} PR、${event.repo === source.repo ? '同仓' : '异仓'}、${event.files.length ? '有' : '没有'}改动文件时`;

// Each time it is asked, the same event gets the same answer.
const CHANGING = ['now', 'today', 'random number'];
const ROOTS = Object.keys(facts.properties).join('、');
class ConditionProblem extends Error {}
const fail = message => { throw new ConditionProblem(message); };
// What feelin finds by a name in `scope`, by its own rules for names; undefined for nothing.
const lookup = (expression, scope) => { const { value, warnings } = evaluate(expression, scope); return warnings.length ? undefined : value; };

// feelin answers a built-in function given what it cannot take with null, often with no warning, which a comparison,
// `some` or a filter then reads as false. So a null from arguments none of which is null cannot be worked out.
function guarded(name) {
  // The name alone does not find one with `and` in it, unless it is a name of the context.
  const builtin = lookup(name, { [name]: undefined });
  const call = (...args) => {
    const result = builtin(...args);
    if (result === null && !args.includes(null)) fail(`内置函数 ${name}() 收到不对的参数，算不出结果`);
    return result;
  };
  return Object.assign(call, { $args: builtin.$args });
}

// Checks every name and field an expression reads, in the branches no sample takes too, and gives the built-in functions
// it names, guarded. A fact is read only by its path from `event` or `source`, never handed on whole, so that a field is
// always known where it is written.
function namesChecked(expression) {
  const called = {};
  const guard = name => { called[name] = guarded(name); };
  const text = node => expression.slice(node.from, node.to);
  const nodes = node => {
    const found = [];
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.type.isError) fail(`「${expression.trim()}」不是有效的 FEEL 表达式（第 ${child.from + 1} 个字符附近）`);
      if (!child.type.isSkipped) found.push(child);
    }
    return found;
  };
  // The schema of the fact at a path. In `scope` are the schemas of `event` and `source`, and `true` for each name the
  // expression binds itself.
  function fact(node, scope) {
    if (node.name === 'VariableName') { const found = lookup(text(node), scope); return typeof found === 'object' ? found : undefined; }
    if (node.name !== 'PathExpression') return undefined;
    const [target, , last] = nodes(node), name = text(last), from = fact(target, scope);
    if (!from) { check(target, scope); fail(`「${text(node)}」读不了字段：「.字段」只能从 ${ROOTS} 开始`); }
    const known = Object.keys(from.properties ?? {});
    if (!known.includes(name)) fail(`「${text(node)}」没有 ${name} 这个字段${known.length ? `，能读的是 ${known.join('、')}` : ''}`);
    return from.properties[name];
  }
  // Checks a node, and gives the scope what follows it is read in.
  function check(node, scope) {
    const found = fact(node, scope);
    if (found?.properties) fail(`「${text(node)}」不能整个当值用，写成 ${text(node)}.字段${found.type.includes('null') ? '，或直接和 null 比较' : ''}`);
    if (found) return scope;
    const name = text(node).replace(/\s+/g, ' ');
    // The built-in functions feelin reads as syntax rather than as a name.
    if (['DateTimeConstructor', 'SpecialFunctionName'].includes(node.name)) { guard(name); return scope; }
    if (['?', 'VariableName', 'QualifiedName'].includes(node.name)) {
      // A type is found by naming one: `string`, `Any`.
      const value = lookup(node.name === 'QualifiedName' ? `null instance of ${name}` : name, scope);
      if (value !== true && CHANGING.includes(name)) fail(`不能用 ${name}()：同一件事每次算必须是同一个结果`);
      if (value === undefined) fail(`不认识 ${name}：只能读 ${ROOTS} 和表达式自己绑定的名字`);
      if (typeof value === 'function') guard(name);
      return scope;
    }
    const parts = nodes(node);
    // Whether there is a PR: the one way to read `event.pr` itself.
    if (node.name === 'Comparison' && ['=', '!='].includes(text(parts[1])) && parts.some(part => part.name === 'null')
      && parts.some(part => fact(part, scope)?.type.includes('null'))) return scope;
    let inner = scope;
    for (const part of parts) {
      inner = check(part, inner);
      if (node.name === 'FilterExpression') inner = { ...inner, item: true };
    }
    if (node.name === 'return') return { ...scope, partial: true };
    if (['InExpression', 'ContextEntry', 'FormalParameter'].includes(node.name)) return { ...scope, [text(parts[0]).replace(/^"|"$/g, '')]: true };
    return ['InExpressions', 'FormalParameters'].includes(node.name) ? inner : scope;
  }
  check(parseExpression(expression, SAMPLES[0]).topNode, facts.properties);
  return called;
}

export function conditionChecker(ajv, { feelProblem, isExpression }) {
  const validate = ajv.compile(facts);
  const body = condition => condition.trimStart().slice(1);
  // Whether the condition holds of the facts; it fails with anything but true or false, and with any warning but that of
  // a field read of null (`event.pr.base` when there is no PR), which FEEL gives as null.
  function holds(condition, given) {
    const { value, warnings } = evaluate(body(condition), { ...namesChecked(body(condition)), ...given });
    const warning = warnings.find(({ type, details }) => type !== 'NO_PROPERTY_FOUND' || details.values.target !== null);
    if (warning) fail(`算的时候有警告：${warning.message}`);
    if (typeof value !== 'boolean') fail(`结果不是 true 或 false，是 ${JSON.stringify(value) ?? '函数'}`);
    return value;
  }
  // What `ask` fails with, or null.
  const problemOf = ask => {
    try { ask(); return null; }
    catch (error) { return error instanceof ConditionProblem ? error.message : `算不出来：${error.message}`; }
  };
  function conditionProblem(condition) {
    if (!isExpression(condition)) return '须为「=」开头的 FEEL 表达式';
    const problem = feelProblem(condition, facts.properties) ?? problemOf(() => namesChecked(body(condition)));
    if (problem) return problem;
    for (const sample of SAMPLES) {
      const wrong = problemOf(() => holds(condition, sample));
      if (wrong) return `${situation(sample)}${wrong}`;
    }
    return null;
  }
  function factsProblem(given) {
    if (validate(given)) return null;
    const [{ keyword, instancePath, params, parentSchema }] = validate.errors, at = instancePath.slice(1).replaceAll('/', '.') || '事实';
    if (keyword === 'required') return `${at} 需要 ${params.missingProperty}`;
    if (keyword === 'additionalProperties') return `${at} 没有 ${params.additionalProperty} 这个字段`;
    return parentSchema.description;
  }
  // Whether a joiner runs for what happened: `{ outcome: 'run' }`, `{ outcome: 'skip' }`, or `{ outcome: 'error', problem }`,
  // never thrown and never taken for a skip. No condition is a run, of facts that are still to be whole.
  function triggerOutcome(condition, given) {
    let run = true;
    const problem = factsProblem(given) ?? (condition === undefined ? null
      : conditionProblem(condition) ?? problemOf(() => { run = holds(condition, given); }));
    return problem ? { outcome: 'error', problem } : { outcome: run ? 'run' : 'skip' };
  }
  return { conditionProblem, triggerOutcome };
}
