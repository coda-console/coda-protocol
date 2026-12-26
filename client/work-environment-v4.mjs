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

const RESULTS = { list: 'env4ListResult', contents: 'env4Contents', act: 'env4Changed', write: 'env4WriteResult', remove: 'env4RemoveResult', 'write-secrets': 'env4Changed', sources: 'env4SourcesResult' };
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
  if (refusal) return response.error.code === 'environment_in_use' && operation !== 'remove' ? '只有删除会答 environment_in_use' : null;
  const { result } = response, invalid = shape(visitor ? 'env4VisitorContents' : RESULTS[operation], result);
  if (invalid) return invalid;
  if (operation === 'list') return repeated(result.environments) ? '重复的环境 ID' : null;
  if (operation === 'sources') return Object.hasOwn(result, 'branches') === Object.hasOwn(input, 'id') ? null : '来源回包与请求不符';
  const answered = visitor ? result.environment.id : operation === 'contents' ? result.layer : result.id;
  if (answered !== (id ?? input.id)) return '回包不是请求的环境';
  return operation === 'write' || operation === 'contents' && !visitor ? specProblem(result.spec) : null;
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
