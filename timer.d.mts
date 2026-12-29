// Types of `@coda-console/protocol/timer`: what a timer of an environment starts, and how often.
export interface TimerTarget {
  /** 流程定义所在的实例，不是定时自己的。 */
  readonly instanceId: string;
  readonly workflow: string;
}
/** `flow` 一项的值：`JSON.stringify([instanceId, workflow])`；不能作目标时是 null。 */
export function formatTimerTarget(instanceId: unknown, workflow: unknown): string | null;
/** 严格：只收 formatTimerTarget 写得出的那一种写法。 */
export function parseTimerTarget(text: unknown): TimerTarget | null;
/** null 表示合法；否则是给人看的一句中文。 */
export function timerTargetProblem(text: unknown): string | null;
/** `time` 一项的值：无限重复的 ISO 8601 间隔，以 `R/` 开头，至少 5 分钟；不收 `=vars...` 表达式。null 表示合法。 */
export function timerCycleProblem(text: unknown): string | null;
