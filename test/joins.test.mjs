// Hooks: a workflow says which hooks it joins (coda:join) and whether it runs only merged commits (coda:mergedOnly); the
// hosts find the joiners of a hook (hook-joiners) and run them, all or those chosen (run-workflows hook, only).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODA_ACTIONS, CODA_MODDLE, CODA_TRIGGER_FACTS, joinCondition, joinInputNames, readWorkflow, TRIGGER_NAMESPACE, triggerOutcome, workflowProblem } from '../workflow.mjs';

// A runnable process with `head` in its extensionElements and `attributes` on it.
const process = (head, attributes = '', body = '<startEvent id="s" /><sequenceFlow id="f" sourceRef="s" targetRef="t" /><userTask id="t" /><sequenceFlow id="g" sourceRef="t" targetRef="e" /><endEvent id="e" />') => `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:coda="${CODA_MODDLE.uri}" targetNamespace="https://coda.pub/test">
  <process id="deploy" name="部署" isExecutable="true"${attributes}><extensionElements>${head}</extensionElements>${body}</process>
</definitions>`;

test('a workflow joins hooks with how it shows there, and says whether it runs only merged commits', async () => {
  const source = process(`<coda:join hook="after-merge" name="部署" detail="预览空间后端与 Coda β" default="false" order="10" />
    <coda:join hook="check" />`, ' coda:mergedOnly="true"');
  const { root, problem } = await readWorkflow(source, 'deploy');
  assert.equal(problem, undefined);
  const [definition] = root.rootElements;
  assert.equal(definition.mergedOnly, true);
  assert.deepEqual(definition.extensionElements.values.map(j => [j.$type, j.hook, j.name, j.detail, j.default, j.order]),
    [['coda:Join', 'after-merge', '部署', '预览空间后端与 Coda β', 'false', '10'], ['coda:Join', 'check', undefined, undefined, undefined, undefined]]);
  for (const order of ['0', '-5', '999999']) assert.equal(await workflowProblem(process(`<coda:join hook="h" order="${order}" />`), 'w'), null, order);
  assert.equal((await readWorkflow(process('', ' coda:mergedOnly="false"'), 'w')).root.rootElements[0].mergedOnly, false);
  // Spelled exactly: anything else would quietly read as false and run commits not merged.
  for (const value of ['tru', 'TRUE', 'no', '1', '', '=inputs.merged'])
    assert.equal(await workflowProblem(process('', ` coda:mergedOnly="${value}"`), 'w'), 'deploy：coda:mergedOnly 只能是 true 或 false', value);
});

test('what a join may not be is said: no hook, a hook not a name, the same hook twice, a default read in a run, an order not a number', async () => {
  const cases = [
    ['<coda:join name="部署" />', /^deploy 的 coda:join 部署 需要 hook：coda:join 需要 hook$/],
    ['<coda:join hook="After_Merge" />', /^deploy 的 coda:join After_Merge：hook 须为小写字母开头的小写字母、数字、「-」/],
    ['<coda:join hook="after-merge" /><coda:join hook="after-merge" name="又一次" />', /^deploy：coda:join 的 hook 不能重复|hook 不能重复：after-merge/],
    ['<coda:join hook="h" name=" " />', /^deploy 的 coda:join h：name 须为 1–40 个字$/],
    ['<coda:join hook="h" detail="' + '字'.repeat(201) + '" />', /^deploy 的 coda:join h：detail 不超过 200 字$/],
    ['<coda:join hook="h" default="=inputs.on" />', /^deploy 的 coda:join h：default 只能是 true 或 false/],
    ['<coda:join hook="h" order="1.5" />', /^deploy 的 coda:join h：order 须为整数/],
    ['<coda:join hook="h" when="always" />', /有无法识别的内容：unknown attribute <when>/],
  ];
  for (const [head, said] of cases) assert.match(await workflowProblem(process(head), 'w'), said, head);
});

test('the hosts\' actions: hook-joiners takes a hook and a commit, run-workflows a hook and the ones chosen', async () => {
  assert.deepEqual(CODA_ACTIONS['hook-joiners'], ['hook', 'commit', 'project', 'instance', 'before', 'pr']);
  assert.deepEqual(CODA_ACTIONS['run-workflows'], ['hook', 'only', 'commit', 'inputs', 'project', 'instance', 'expectedOptions', 'before', 'pr']);
  const body = `<startEvent id="s" /><sequenceFlow id="a" sourceRef="s" targetRef="joiners" />
    <serviceTask id="joiners" coda:action="hook-joiners"><extensionElements><coda:param name="hook" value="after-merge" /></extensionElements></serviceTask>
    <sequenceFlow id="b" sourceRef="joiners" targetRef="ask" />
    <userTask id="ask" coda:assignee="user"><extensionElements><coda:choice id="merge" name="合并" primary="true"><coda:optionList value="=joiners.list" /></coda:choice></extensionElements></userTask>
    <sequenceFlow id="c" sourceRef="ask" targetRef="go" />
    <serviceTask id="go" coda:action="run-workflows"><extensionElements><coda:param name="hook" value="after-merge" />
      <coda:param name="only" value="=get entries(ask.options)[value].key" /></extensionElements></serviceTask>
    <sequenceFlow id="d" sourceRef="go" targetRef="e" /><endEvent id="e" />`;
  assert.equal(await workflowProblem(process('', '', body), 'host'), null);
  assert.equal(await workflowProblem(process('', '', body.replace('name="hook" value="after-merge" />', 'name="hooks" value="after-merge" />')), 'host'),
    'joiners：coda:action hook-joiners 只接受参数 hook、commit、project、instance、before、pr');
});

test('a join asks the card for its own text inputs, each once', async () => {
  const inputs = '<coda:input name="notes" label="发布说明" /><coda:input name="title" type="string" /><coda:input name="publish" type="boolean" default="false" />';
  const { root, problem } = await readWorkflow(process(`${inputs}<coda:join hook="merged" name="发布预览版" inputs="notes, title" />`), 'deploy');
  assert.equal(problem, undefined);
  const join = root.rootElements[0].extensionElements.values.find(v => v.$type === 'coda:Join');
  assert.deepEqual(joinInputNames(join), ['notes', 'title']);
  assert.deepEqual(joinInputNames({}), []);
  for (const written of ['notes', ' notes title ', 'notes,title']) assert.equal(await workflowProblem(process(`${inputs}<coda:join hook="h" inputs="${written}" />`), 'w'), null, written);
  const cases = [
    ['inputs="missing"', /^deploy 的 coda:join h：inputs 里的 missing 不是这个流程的文字参数（type 为 string 的 coda:input）$/],
    ['inputs="publish"', /^deploy 的 coda:join h：inputs 里的 publish 不是这个流程的文字参数/],
    ['inputs="notes notes"', /^deploy 的 coda:join h：inputs 里 notes 重复$/],
    ['inputs="notes;title"', /^deploy 的 coda:join h：inputs 须为这个流程的参数名，逗号或空格分隔，最多 4 个$/],
    ['inputs="a b c d e"', /^deploy 的 coda:join h：inputs 须为这个流程的参数名/],
  ];
  for (const [attribute, said] of cases) assert.match(await workflowProblem(process(`${inputs}<coda:join hook="h" ${attribute} />`), 'w'), said, attribute);
});

test('what a join asks of the card is what an option on the card may bring: an id of at most 64, a label of at most 40', async () => {
  const join = '<coda:join hook="h" inputs="n" />';
  assert.equal(await workflowProblem(process(`<coda:input name="${'n'.repeat(40)}" />${join.replace('"n"', `"${'n'.repeat(40)}"`)}`), 'w'), null);
  assert.equal(await workflowProblem(process(`<coda:input name="${'n'.repeat(64)}" label="说明" />${join.replace('"n"', `"${'n'.repeat(64)}"`)}`), 'w'), null);
  // No label: the name shows, and must fit as one.
  assert.equal(await workflowProblem(process(`<coda:input name="${'n'.repeat(41)}" />${join.replace('"n"', `"${'n'.repeat(41)}"`)}`), 'w'),
    `deploy 的 coda:join h：inputs 里的 ${'n'.repeat(41)} 上卡片时输入的 label 须为 1–40 个字（没写 label 时用参数名）`);
  assert.equal(await workflowProblem(process(`<coda:input name="${'n'.repeat(65)}" label="说明" />${join.replace('"n"', `"${'n'.repeat(65)}"`)}`), 'w'),
    `deploy 的 coda:join h：inputs 里的 ${'n'.repeat(65)} 上卡片时输入的 id 须为字母开头的字母、数字、「_」`);
});

// trigger:when: whether a joiner runs for what happened, in a namespace of its own.
const triggered = (head, { prefix = 'trigger', uri = TRIGGER_NAMESPACE, attributes, body } = {}) => process(head, attributes, body).replace('<definitions ', `<definitions xmlns:${prefix}="${uri}" `);
const quoted = condition => condition.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
const conditionSaid = async condition => (await workflowProblem(triggered(`<coda:join hook="check" trigger:when="${quoted(condition)}" />`), 'w'))?.replace(/^deploy 的 coda:join check 的 trigger:when：/, '') ?? null;
const PR = { number: 7, url: 'https://github.com/acme/app/pull/7', base: 'main', head: 'b'.repeat(40) };
const happened = (event = {}, source = {}) => ({ event: { hook: 'check', repo: 'app', from: 'a'.repeat(40), to: 'b'.repeat(40), files: ['README.md'], defaultBranch: 'main', pr: null, ...event }, source: { repo: 'app', ...source } });
const MINE = '=event.repo = source.repo';
const BACKEND = '=event.repo = source.repo and (list contains(event.files, "package.json") or (some f in event.files satisfies starts with(f, "backend/")))';
const TO_DEFAULT = '=event.pr != null and event.pr.base = event.defaultBranch';

test('the three usual conditions read, and each runs and skips', async () => {
  const cases = [
    [MINE, [happened()], [happened({ repo: 'other' })]],
    [BACKEND, [happened({ files: ['docs/a.md', 'backend/app.mjs'] }), happened({ files: ['package.json'] })],
      [happened(), happened({ files: [] }), happened({ repo: 'other', files: ['package.json'] })]],
    [TO_DEFAULT, [happened({ pr: PR })], [happened(), happened({ pr: { ...PR, base: 'release' } })]],
    // A field of a PR that is not there is null, as FEEL has it.
    ['=event.pr.base = event.defaultBranch', [happened({ pr: PR })], [happened()]],
  ];
  for (const [condition, runs, skips] of cases) {
    assert.equal(await conditionSaid(condition), null, condition);
    for (const facts of runs) assert.deepEqual(triggerOutcome(condition, facts), { outcome: 'run' }, condition);
    for (const facts of skips) assert.deepEqual(triggerOutcome(condition, facts), { outcome: 'skip' }, condition);
  }
});

test('each join has its own condition, read as written, and none when it has none', async () => {
  const { root, problem } = await readWorkflow(triggered(`<coda:join hook="check" trigger:when="${MINE}" /><coda:join hook="merged" trigger:when="${TO_DEFAULT}" /><coda:join hook="nightly" />`), 'deploy');
  assert.equal(problem, undefined);
  assert.deepEqual(root.rootElements[0].extensionElements.values.map(joinCondition), [MINE, TO_DEFAULT, undefined]);
});

test('the namespace is known by its URI: under another prefix it is read, and another\'s trigger: is left alone', async () => {
  const { root } = await readWorkflow(triggered(`<coda:join hook="check" t:when="${MINE}" />`, { prefix: 't' }), 'deploy');
  assert.equal(joinCondition(root.rootElements[0].extensionElements.values[0]), MINE);
  const other = await readWorkflow(triggered('<coda:join hook="check" trigger:when="always" trigger:if="x" />', { uri: 'https://example.com/trigger' }), 'deploy');
  assert.equal(other.problem, undefined);
  const [join] = other.root.rootElements[0].extensionElements.values;
  assert.deepEqual([joinCondition(join), join.$attrs['trigger:when']], [undefined, 'always']);
  assert.match(await workflowProblem(process(`<coda:join hook="check" trigger:when="${MINE}" />`), 'w'), /missing namespace for prefix <trigger>/);
});

test('trigger: holds only when, and only on a coda:join', async () => {
  const cases = [
    [triggered(`<coda:join hook="check" trigger:if="${MINE}" />`), 'deploy 的 coda:join check：没有 trigger:if，trigger: 只有 when'],
    [triggered(`<coda:input name="notes" trigger:when="${MINE}" />`), 'deploy 的 coda:input：trigger:when 只能写在 coda:join 上'],
    [triggered('', { attributes: ` trigger:when="${MINE}"` }), 'deploy 的 bpmn:Process：trigger:when 只能写在 coda:join 上'],
    [triggered('').replace('<userTask id="t"', `<userTask id="t" trigger:when="${MINE}"`), 't 的 bpmn:UserTask：trigger:when 只能写在 coda:join 上'],
    [triggered('').replace('<definitions ', `<definitions trigger:when="${MINE}" `), 'w 的 bpmn:Definitions：trigger:when 只能写在 coda:join 上'],
    [triggered(`<x:note xmlns:x="https://example.com/x" trigger:when="${MINE}" />`), 'deploy 的 x:note：trigger:when 只能写在 coda:join 上'],
  ];
  for (const [source, said] of cases) assert.equal(await workflowProblem(source, 'w'), said);
});

test('a condition that cannot be answered is said where it is written', async () => {
  const names = '只能读 event、source 和表达式自己绑定的名字', fields = '能读的是 hook、repo、from、to、files、defaultBranch、pr';
  const cases = [
    ['', '须为「=」开头的 FEEL 表达式'],
    ['event.repo = source.repo', '须为「=」开头的 FEEL 表达式'],
    ['{{ event.repo = source.repo }}', '须为「=」开头的 FEEL 表达式'],
    ['=', '表达式是空的'],
    ['=event.repo =', '「event.repo =」不是有效的 FEEL 表达式（第 10 个字符附近）'],
    ['=event.every = true', '「event.every = true」不是有效的 FEEL 表达式（第 7 个字符附近）'],
    ...['inputs', 'run', 'vars', 'eventt'].map(name => [`=${name}.repo = "app"`, `不认识 ${name}：${names}`]),
    ['=event.repo instance of eventt', `不认识 eventt：${names}`],
    ['=(some f in event.files satisfies true) and f = "x"', `不认识 f：${names}`],
    ['=event.typo', `「event.typo」没有 typo 这个字段，${fields}`],
    ['=event.pr.branch = "main"', '「event.pr.branch」没有 branch 这个字段，能读的是 number、url、base、head'],
    ['=source.hook = "check"', '「source.hook」没有 hook 这个字段，能读的是 repo'],
    ['=if true then true else event.repo.name = "app"', '「event.repo.name」没有 name 这个字段'],
    ['=now() != null', '不能用 now()：同一件事每次算必须是同一个结果'],
    ['=if true then true else today() = null', '不能用 today()：同一件事每次算必须是同一个结果'],
    ['=random number() > 0.5', '不能用 random number()：同一件事每次算必须是同一个结果'],
    ['=event.defaultBranch', '有 PR、同仓、有改动文件时结果不是 true 或 false，是 "main"'],
    ['=event.pr.number > 1', '没有 PR、同仓、有改动文件时结果不是 true 或 false，是 null'],
    ['=event.repo = source.repo or starts with(event.files[1], "backend/")', '有 PR、异仓、没有改动文件时结果不是 true 或 false，是 null'],
    ['=starts with(1, "x")', '有 PR、同仓、有改动文件时内置函数 starts with() 收到不对的参数，算不出结果'],
    ['=event.repo + 1 = null', '有 PR、同仓、有改动文件时算的时候有警告：Can\'t add \'1\' to \'"repo-a"\''],
    ['=matches("a", "a", "x")', '有 PR、同仓、有改动文件时算不出来：not implemented: matches <x> flag'],
  ];
  for (const [condition, said] of cases) assert.equal(await conditionSaid(condition), said, condition);
});

test('a fact is read by its field only, in a branch not taken too', async () => {
  const whole = name => `「${name}」不能整个当值用，写成 ${name}.字段${name === 'event.pr' ? '，或直接和 null 比较' : ''}`;
  const reached = at => `「${at}」读不了字段：「.字段」只能从 event、source 开始`;
  const cases = [
    ['=get value(event, "typo") = null', whole('event')],
    ['=if false then get value(event, "pr").branch = null else true', whole('event')],
    ['=if false then append([], event)[1].typo = null else true', whole('event')],
    ['=if false then (some f in event.files satisfies f.base = "main") else true', reached('f.base')],
    ['=if false then event.typo else true', '「event.typo」没有 typo 这个字段，能读的是 hook、repo、from、to、files、defaultBranch、pr'],
    ['=[source] = null', whole('source')],
    ['={one: event} = null', whole('event')],
    ['=some pr in [event.pr] satisfies true', whole('event.pr')],
    ['=count(for f in event.files return event) > 0', whole('event')],
    ['=event = null', whole('event')],
    ['=event.pr = event.pr', whole('event.pr')],
    ['={a: 1}.a = 1', reached('{a: 1}.a')],
    ['=[source.repo][1].x = 1', reached('[source.repo][1].x')],
  ];
  for (const [condition, said] of cases) assert.equal(await conditionSaid(condition), said, condition);
});

test('event.pr is compared with null on either side', () => {
  for (const condition of ['=event.pr = null', '=null = event.pr', '=not(event.pr != null)', '=not(null != event.pr)'])
    assert.deepEqual([happened(), happened({ pr: PR })].map(facts => triggerOutcome(condition, facts).outcome), ['run', 'skip'], condition);
});

test('the names an expression binds are its own', async () => {
  for (const condition of ['=some now in event.files satisfies now = "x"', '=count(for f in event.files, g in [f] return g) > 1', '=count(event.files[starts with(item, "backend/") = true]) > 0',
    '={files: event.files, n: count(files)} != null', '=count(for f in event.files return count(partial)) > 1', '=sort(event.files, function(a, b) a < b) = event.files'])
    assert.equal(await conditionSaid(condition), null, condition);
});

test('no condition runs, of facts that are whole', () => {
  assert.deepEqual(triggerOutcome(undefined, happened()), { outcome: 'run' });
  assert.deepEqual(triggerOutcome(undefined, { event: happened().event }), { outcome: 'error', problem: '事实 需要 source' });
});

test('facts not of the schema are an error, said by what is wrong of them', () => {
  const { pr, ...unknown } = happened().event;
  const cases = [
    [undefined, '触发的事实须为对象，有 event 与 source'],
    [{ event: unknown, source: { repo: 'app' } }, 'event 需要 pr'],
    [happened({ branch: 'main' }), 'event 没有 branch 这个字段'],
    [happened({ hook: 'Check' }), 'hook 须为小写字母开头的小写字母、数字、「-」（至多 64 个字符）'],
    [happened({ from: 'abc1234' }), 'event.from 须为完整提交：40 位小写十六进制'],
    [happened({ files: null }), /^event\.files 须为改动文件的数组/],
    [happened({ files: ['a', 'a'] }), /^event\.files 须为改动文件的数组，不能重复/],
    ...['', '/a', './a', '../a', 'a/', 'a//b', 'a/.', 'a/..', 'backend/../README.md']
      .map(file => [happened({ files: [file] }), 'event.files 的每一项须为仓根相对路径，用「/」分开的每一段都不能是空的、「.」或「..」']),
    [happened({ pr: { ...PR, head: 'main' } }), 'event.pr.head 须为完整提交：40 位小写十六进制'],
    [happened({}, { repo: '' }), 'source.repo 须为非空文字：这条流程所在仓的目录 ID'],
  ];
  for (const [facts, said] of cases) {
    const { outcome, problem } = triggerOutcome(MINE, facts);
    assert.equal(outcome, 'error');
    if (said instanceof RegExp) assert.match(problem, said); else assert.equal(problem, said);
  }
});

test('a dot in a file\'s name is a name still', () => {
  assert.deepEqual(triggerOutcome(MINE, happened({ files: ['.coda/x', 'a..b', '...', 'a/.b', 'a/b.'] })), { outcome: 'run' });
});

test('a condition that fails on the facts at hand is an error, never a skip', () => {
  const cases = [
    // What reading a workflow refuses, the evaluation does too.
    ['=event.typo = 1', happened(), '「event.typo」没有 typo 这个字段，能读的是 hook、repo、from、to、files、defaultBranch、pr'],
    [null, happened(), '须为「=」开头的 FEEL 表达式'],
    // Right on every sample, and not on these.
    ['=if event.hook = "check" then true else starts with(1, "x")', happened({ hook: 'merged' }), '内置函数 starts with() 收到不对的参数，算不出结果'],
    ['=if event.hook = "check" then true else event.repo + 1 = null', happened({ hook: 'merged' }), '算的时候有警告：Can\'t add \'1\' to \'"app"\''],
    ['=if event.hook = "check" then true else matches("a", "a", "x")', happened({ hook: 'merged' }), '算不出来：not implemented: matches <x> flag'],
  ];
  for (const [condition, facts, problem] of cases) assert.deepEqual(triggerOutcome(condition, facts), { outcome: 'error', problem });
});

test('a built-in function that answers null to arguments none of which is null is an error, never false', async () => {
  const cases = [
    ['=some f in event.files satisfies starts with(event.files, "backend/")', 'starts with'],
    ['=starts with(event.files, "backend/") = true', 'starts with'],
    ['=count(event.files[starts with(item, 1) = true]) > 0', 'starts with'],
    ['=not(event.repo) = true', 'not'],
    // A name written with more spaces, a named argument left out, and the ones feelin reads as syntax.
    ['=starts  with(event.files, "backend/") = true', 'starts with'],
    ['=starts with(string: event.repo) = true', 'starts with'],
    ['=duration(1) = null', 'duration'],
    ['=date and time(1, 2) = null', 'date and time'],
    ['=years and months duration(1, 2) = null', 'years and months duration'],
  ];
  for (const [condition, name] of cases) {
    const problem = `内置函数 ${name}() 收到不对的参数，算不出结果`;
    assert.equal(await conditionSaid(condition), `有 PR、同仓、有改动文件时${problem}`, condition);
    assert.deepEqual(triggerOutcome(condition, happened()), { outcome: 'error', problem: `有 PR、同仓、有改动文件时${problem}` }, condition);
  }
  // Right on every sample, and not on these.
  assert.deepEqual(triggerOutcome('=if event.hook = "check" then true else not(event.repo) = true', happened({ hook: 'merged' })),
    { outcome: 'error', problem: '内置函数 not() 收到不对的参数，算不出结果' });
});

test('built-in functions answer as they did: null of a null argument, by named arguments, and not where the name is bound', async () => {
  const cases = [
    ['=event.pr != null and starts with(event.pr.base, "release/")', happened({ pr: { ...PR, base: 'release/1' } }), happened()],
    ['=starts with(match: "backend/", string: event.repo)', happened({ repo: 'backend/x' }), happened()],
    ['=every f in event.files satisfies ends with(f, ".md")', happened(), happened({ files: ['a.mjs'] })],
    ['=list contains(for f in event.files return upper case(f), "A")', happened({ files: ['a'] }), happened()],
    ['=some count in [count(event.files)] satisfies count = 1', happened(), happened({ files: [] })],
    ['=some date in event.files satisfies date = "a"', happened({ files: ['a'] }), happened()],
    ['=date("2026-01-02") = date(2026, 1, count(event.files) + 1)', happened(), happened({ files: ['a', 'b'] })],
  ];
  for (const [condition, runs, skips] of cases) {
    assert.equal(await conditionSaid(condition), null, condition);
    assert.deepEqual([runs, skips].map(facts => triggerOutcome(condition, facts).outcome), ['run', 'skip'], condition);
  }
});

test('the samples a condition is tried on are facts themselves, of every situation', () => {
  const { event, source } = CODA_TRIGGER_FACTS.properties;
  const first = properties => Object.fromEntries(Object.entries(properties).map(([name, schema]) => [name, schema.properties ? first(schema.properties) : schema.examples[0]]));
  assert.deepEqual(triggerOutcome(undefined, { event: first(event.properties), source: first(source.properties) }), { outcome: 'run' });
  assert.deepEqual([event.properties.files.examples.map(files => files.length > 0), source.properties.repo.examples.map(repo => repo === event.properties.repo.examples[0])], [[true, false], [true, false]]);
});
