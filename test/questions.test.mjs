// The questions a user task puts on its card (coda:questions): one expression that holds them as they open, in a task of
// the user's with no other fields; and the opened list, as whoever asks writes it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODA_MODDLE, CODA_QUESTIONS, questionsProblem, readWorkflow, workflowProblem } from '../workflow.mjs';

// A user task `ask` that holds `inside`, answered or declined.
const asking = (inside, assignee = ' coda:assignee="user"') => `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:coda="${CODA_MODDLE.uri}" targetNamespace="https://coda.pub/test">
  <process id="p" isExecutable="true">
    <startEvent id="start" /><sequenceFlow id="in" sourceRef="start" targetRef="ask" />
    <userTask id="ask"${assignee}><extensionElements>${inside}<coda:choice id="answer" name="答复" primary="true" /><coda:choice id="decline" name="不答" fields="" /></extensionElements></userTask>
    <sequenceFlow id="out" sourceRef="ask" targetRef="end" /><endEvent id="end" />
  </process>
</definitions>`;
const questions = '<coda:questions value="=inputs.questions" />';

test('coda:questions is one expression, in a task of the user\'s that has no other fields', async () => {
  const { root, problem } = await readWorkflow(asking(questions), 'w');
  assert.equal(problem, undefined);
  const [first] = root.rootElements[0].flowElements.find(e => e.id === 'ask').extensionElements.values;
  assert.deepEqual([first.$type, first.value], ['coda:Questions', '=inputs.questions']);
  const cases = [
    ['<coda:questions />', undefined, /^ask 的 coda:questions 需要 value：coda:questions 须用 value 写一个「=」开头的表达式（题目的列表）$/],
    ['<coda:questions value="[]" />', undefined, /^ask 的 coda:questions：coda:questions 须用 value 写一个「=」开头的表达式（题目的列表）$/],
    [questions + questions, undefined, /^ask：一个任务最多一个 coda:questions$/],
    [`${questions}<coda:field type="text" id="name" label="名字" />`, undefined, /^ask：coda:questions 不和 coda:field、coda:fields 写在同一个任务里$/],
    [`${questions}<coda:fields value="=inputs.fields" />`, undefined, /^ask：coda:questions 不和 coda:field、coda:fields 写在同一个任务里$/],
    [questions, '', /^ask：有 coda:questions 的任务只交给用户，写 coda:assignee="user"$/],
  ];
  for (const [inside, assignee, said] of cases) assert.match(String(await workflowProblem(asking(inside, assignee), 'w')), said, inside);
});

test('opened questions: one or more choices, a choice given as its words or with more, or words alone', () => {
  assert.equal(CODA_QUESTIONS.$id, 'https://coda.pub/schema/bpmn/1.0/questions.json');
  for (const list of [
    [],
    [{ options: ['旧接口', '新接口'] }],
    [{ question: '导出文件叫什么？' }],
    [{ question: '草图外观？', options: [{ label: '跟随 Coda', detail: '随当前外观切换', recommended: true, image: '/work/auto.png' }, '深色'] },
      { question: '适配哪些内容？', multiple: true, options: ['图表', '代码'] }, { question: '还有要说的吗？' }],
    Array.from({ length: 12 }, (_, i) => ({ question: `第 ${i} 题？` })),
  ]) assert.equal(questionsProblem(list, 'ask'), null, JSON.stringify(list));
});

test('an opened list that will not do says which question and why', () => {
  const two = (...rest) => [{ question: '第一题？' }, ...rest];
  const cases = [
    ['[]', /^ask：题目须为数组$/],
    [Array.from({ length: 13 }, (_, i) => ({ question: `第 ${i} 题？` })), /^ask：最多 12 道题$/],
    [['用哪个？'], /^ask 的第 1 题：题目须为对象，可有 question、options 与 multiple$/],
    [two({ options: ['A'] }), /^ask 的第 2 题：多道题时每题都要写 question$/],
    [[{ question: ' ' }], /^ask 的第 1 题：question 须为一行、1–500 个字$/],
    [[{ question: '两\n行' }], /^ask 的第 1 题：question 须为一行、1–500 个字$/],
    [[{ question: '用哪个？', choices: ['A'] }], /^ask 的第 1 题：题目须为对象，可有 question、options 与 multiple$/],
    [[{ question: '用哪个？', options: [] }], /^ask 的第 1 题：options 须有 1–32 个选项$/],
    [[{ question: '用哪个？', options: 'A' }], /^ask 的第 1 题：options 须为选项的数组$/],
    [[{ question: '用哪个？', options: [1] }], /^ask 的第 1 题：选项须为文字，或有 label 的对象，可有 detail、recommended 与 image$/],
    [[{ question: '用哪个？', options: [{ detail: '没有名字' }] }], /^ask 的第 1 题：选项须为文字，或有 label 的对象，可有 detail、recommended 与 image$/],
    [[{ question: '用哪个？', options: [''] }], /^ask 的第 1 题：选项的文字须为一行、1–200 个字$/],
    [[{ question: '用哪个？', options: [{ label: 'A', recommended: 'yes' }] }], /^ask 的第 1 题：选项的 recommended 须为 true 或 false$/],
    [[{ question: '用哪个？', options: [{ label: 'A', image: 'https://example.org/a.png' }] }], /^ask 的第 1 题：选项的 image 须为本机图片的绝对路径$/],
    [[{ question: '用哪个？', options: ['A', { label: ' A ' }] }], /^ask 的第 1 题：选项不能重复：A$/],
    [[{ question: '哪些？', multiple: true }], /^ask 的第 1 题：多选题要有 options$/],
    [[{ question: '哪些？', multiple: 1, options: ['A'] }], /^ask 的第 1 题：multiple 须为 true 或 false$/],
  ];
  for (const [list, said] of cases) assert.match(String(questionsProblem(list, 'ask')), said, JSON.stringify(list).slice(0, 80));
});
