// What a timer of an environment (the builtin type `timer`) is set to: the workflow it starts and the cycle it starts it by. Both are
// plain settings of the instance, drawn with the controls every setting has; this is how their values are written. Shared samples:
// vectors/timer-target.json.
import { cycleProblem } from './workflow/structure.mjs';

const WORKFLOW = /^[a-z][a-z0-9-]{0,39}$/;
const problem = (instanceId, workflow) => typeof instanceId !== 'string' || !instanceId || !instanceId.isWellFormed() ? '定时的目标要写明流程来自哪个实例'
  : typeof workflow !== 'string' || !WORKFLOW.test(workflow) ? '定时的目标要写明流程名：小写字母、数字和「-」，以字母开头，至多 40 个字符' : null;
function read(text) {
  try { return typeof text === 'string' ? JSON.parse(text) : null; } catch { return null; }
}

/** The target as it is stored and as a choice of `flow` is identified: the compact JSON text `[instance ID, workflow name]`, the same as
 * RFC 8785 writes it. null when it cannot be one. */
export const formatTimerTarget = (instanceId, workflow) => problem(instanceId, workflow) ? null : JSON.stringify([instanceId, workflow]);

/** Why `text` is no target; null when it is. There is one way to write each, so that equal texts are equal targets. */
export function timerTargetProblem(text) {
  const pair = read(text);
  if (!Array.isArray(pair) || pair.length !== 2) return '定时的目标须是 [实例 ID, 流程名] 的 JSON 文本';
  return problem(...pair) ?? (JSON.stringify(pair) === text ? null : '定时的目标须写成紧凑的 JSON 文本，不留空白，不多转义');
}

/** `{ instanceId, workflow }` of a target; null when it is none. */
export function parseTimerTarget(text) {
  if (timerTargetProblem(text)) return null;
  const [instanceId, workflow] = JSON.parse(text);
  return { instanceId, workflow };
}

/** Why `text` is no cycle; null when it is: an ISO 8601 interval repeated without end, five minutes apart at least, by the same rule as
 * a `timeCycle` written out in a workflow (never one `=vars...` reads), and written one way: `R/` first, no blanks. */
export const timerCycleProblem = text => cycleProblem(text, '定时的周期') ?? (/^R\/\S+$/.test(text) ? null : `定时的周期 须以 R/ 开头，不留空白，如 R/PT6H；现为 ${text}`);
