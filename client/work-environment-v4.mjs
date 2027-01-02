// Whether an exchange about coda/work-environment@4 is as agreed: its schemas (common.schema.json, env4*), and what they cannot say —
// that the target named twice is one, that IDs do not repeat, and that an answer is of what was asked. No message holds a value given.
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual as equal } from 'node:util';
import Ajv from 'ajv/dist/2020.js';

let shapes;
function shape(name, value) {
  shapes ??= new Ajv({ strict: true, allowUnionTypes: true, ownProperties: true }).addSchema(JSON.parse(readFileSync(new URL('common.schema.json', import.meta.url), 'utf8')));
  const check = shapes.getSchema('https://coda.pub/client/common.schema.json#/$defs/' + name);
  if (check(value)) return null;
  const [{ instancePath, message }] = check.errors;
  return name + instancePath + ' ' + message;
}
const repeated = (values, key = 'id') => { const all = values.map(value => value[key]).filter(value => value !== undefined); return new Set(all).size !== all.length; };

function specProblem({ instances, parameters = [] }) {
  if (repeated(instances)) return '重复的实例 ID';
  if (repeated(parameters, 'name')) return '重复的参数名';
  return parameters.some(({ options = [] }) => repeated(options)) ? '重复的候选 ID' : null;
}

// Of a removal refused: only a write that leaves an instance of an existing layer out is, and a reset, and it is one of those taken out. A
// reset does not say which those are: the holder alone knows. What holds it is something else: whether that is itself taken out by the same
// call, the holder alone knows too, from the layer before.
function useProblem({ operation, input }, { instanceId, blockers }) {
  if (operation !== 'reset' && (operation !== 'write' || input.revision === null)) return '只有更新或重置一层会答 instance_in_use';
  return operation === 'write' && input.spec.instances.some(({ id }) => id === instanceId) ? 'instance_in_use 说的实例没有被移除'
    : blockers.some(({ id }) => id === instanceId) ? '挡住移除的不能是它自己' : null;
}

// Of what can be mounted: rows with a kind answer `kinds` alone, are of those asked for, and a draft's source (which it must
// have) says what its row does, no more and no less.
const SOURCE_FIELDS = ['kind', 'path', 'projectId', 'packageVersion', 'sourceRef', 'providerMachineId', 'grantRef', 'type'];
function sourcesProblem({ id, kinds }, { branches, sources }) {
  if ((branches !== undefined) !== (id !== undefined)) return '来源回包与请求不符';
  if (!sources) return null;
  if (sources.some(row => kinds ? !kinds.includes(row.kind) : Object.hasOwn(row, 'kind'))) return '来源行的类别与请求不符';
  if (!kinds) return null;
  if (sources.some(({ instance: { source }, ...row }) => SOURCE_FIELDS.some(key => source[key] !== row[key]))) return '草稿的来源与这一行不符';
  return kinds.some(kind => repeated(sources.filter(row => row.kind === kind))) ? '重复的来源 ID' : null;
}

const RESULTS = { list: 'env4ListResult', contents: 'env4Contents', act: 'env4Changed', write: 'env4WriteResult', remove: 'env4RemoveResult', reset: 'env4WriteResult', 'write-secrets': 'env4Changed', sources: 'env4SourcesResult' };
// The environment a call is of; none for one of the machine's own.
const aimed = ({ operation, input }) => operation === 'act' ? input.action.layer : operation === 'write' && input.revision === null || ['list', 'sources'].includes(operation) ? null : input.id;

/** Why `request`, the body of POST /v1/calls, or `response`, `{ result }` or `{ error }`, is not as agreed; null when they are.
 * `context.holder`: the machine's ID, when known. `context.visitor`: a visiting person asks, who reads the opening form alone and is
 * answered in the closed shape of their own. */
export function environmentCallProblem(request, response, { holder, visitor = false } = {}) {
  const problem = shape('env4Call', request);
  if (problem) return problem;
  const { operation, input, record } = request, id = aimed(request);
  if (visitor && operation !== 'contents') return '访客只能读开场表单';
  if (id === null ? holder !== undefined && record.id !== holder : record.id !== id) return '调用目标与输入不符';
  const written = operation === 'write' ? specProblem(input.spec) : null;
  if (written) return written;
  if (response === undefined) return null;
  // The whole answer first: what is beside `result` or `error` is as much a leak as what is inside.
  const refusal = response !== null && typeof response === 'object' && Object.hasOwn(response, 'error');
  const outside = shape(refusal ? 'env4RefusalBody' : 'env4ResultBody', response);
  if (outside) return outside;
  if (refusal) {
    const { code, details } = response.error;
    return code === 'environment_in_use' && operation !== 'remove' ? '只有删除会答 environment_in_use' : code === 'instance_in_use' ? useProblem(request, details) : null;
  }
  const { result } = response, invalid = shape(visitor ? 'env4VisitorContents' : RESULTS[operation], result);
  if (invalid) return invalid;
  if (operation === 'list') return repeated(result.environments) ? '重复的环境 ID' : null;
  if (operation === 'sources') return sourcesProblem(input, result);
  const answered = visitor ? result.environment.id : operation === 'contents' ? result.layer : result.id;
  if (answered !== (id ?? input.id)) return '回包不是请求的环境';
  return ['write', 'reset'].includes(operation) || operation === 'contents' && !visitor ? specProblem(result.spec) : null;
}

/** Why the request that opens a session in an environment is not as agreed: its shape, and the composer being of the environment aimed at. */
export function environmentOpenProblem(request) {
  return shape('environmentOpenRequest', request) || (request.composer === 'new-environment:' + request.defaultTarget.environmentId ? null : '草稿键与目标环境不符');
}

/** Why its record is not as agreed; `request`: what was sent, when at hand. */
export function environmentOpenRecordProblem(record, request) {
  const problem = shape('environmentOpenRecord', record);
  if (problem) return problem;
  const { id, spec, status } = record, { composer, text, attachments, quotes, defaultTarget } = spec;
  const opening = environmentOpenProblem({ requestId: id, composer, text, attachments, quotes, defaultTarget });
  if (opening) return opening;
  if (request && !equal({ requestId: id, composer, text, attachments, quotes, defaultTarget }, { attachments: [], quotes: [], ...request })) return '冻结的内容与原请求不符';
  return status.results.every(result => result.requestId === id && equal(result.target, defaultTarget) && (result.environment?.id ?? defaultTarget.environmentId) === defaultTarget.environmentId)
    ? null : '结果与冻结的提交不符';
}
