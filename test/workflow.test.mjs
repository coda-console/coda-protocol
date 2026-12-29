// Reading a workflow with Coda's dialect: one written in it is read, and each kind of thing the dialect does not have is
// said, one at a time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CANCEL_EVENT, captureProblem, CODA_ACTIONS, CODA_EVENTS, CODA_MODDLE, CODA_VALUES, DISPATCH_EVENT, feelProblem, INPUT_SOURCES, INPUT_TYPES, isDuration,
  readWorkflow, SESSION_FACTS, SESSION_OPENED, workflowProblem } from '../workflow.mjs';

// A workflow of one process holding `body`, `process` the process element's own attributes.
const workflow = (body, process = '') => `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:coda="${CODA_MODDLE.uri}" targetNamespace="https://coda.pub/test">
  <process id="p" isExecutable="true"${process}>${body}</process>
</definitions>`;

test('a workflow written in the dialect is read: Coda\'s attributes and elements, an action with the parameters it takes', async () => {
  const source = workflow(`
    <startEvent id="start" /><sequenceFlow id="a" sourceRef="start" targetRef="build"/><sequenceFlow id="b" sourceRef="build" targetRef="deploy"/><sequenceFlow id="c" sourceRef="deploy" targetRef="approve"/>
    <scriptTask id="build" coda:timeout="10" coda:checkout="false" coda:status="构建中" scriptFormat="bash">
      <extensionElements><coda:env name="HEAD" value="=inputs.head" /><coda:output name="version" /></extensionElements>
      <script>echo "version=1" >> "$GITHUB_OUTPUT"</script>
    </scriptTask>
    <serviceTask id="deploy" coda:action="run-workflows">
      <extensionElements><coda:param name="hook" value="deploy" /><coda:param name="commit" value="=inputs.head" /></extensionElements>
    </serviceTask>
    <userTask id="approve" coda:assignee="user">
      <extensionElements><coda:choice id="merge" name="合并" primary="true"><coda:option id="deploy" name="部署" /></coda:choice><coda:choice id="stop" name="暂不合并" note="required" /></extensionElements>
    </userTask><sequenceFlow id="d" sourceRef="approve" targetRef="brief"/><userTask id="brief" coda:wake="false" />`, ' coda:mergedOnly="true" coda:title="部署" coda:questionDenial="这个流程由上层会话主控，别向用户提问，自己决定"');
  const { root, problem } = await readWorkflow(source, 'deploy');
  assert.equal(problem, undefined);
  const [process] = root.rootElements;
  assert.deepEqual([process.mergedOnly, process.flowElements.find(e => e.id === 'build').timeout, process.flowElements.find(e => e.id === 'brief').wake], [true, 10, 'false']);
  assert.equal(process.questionDenial, '这个流程由上层会话主控，别向用户提问，自己决定');
  assert.equal(await workflowProblem(source, 'deploy'), null);
});

test('what the dialect does not have is said: not BPMN, an attribute or element of Coda\'s it does not know, an action or a parameter', async () => {
  assert.match(await workflowProblem('<definitions', 'w'), /^w\.bpmn 不是有效的 BPMN 2\.0：/);
  assert.equal(await workflowProblem('x'.repeat(1_000_001), 'w'), 'w.bpmn 过大');
  assert.match(await workflowProblem(workflow('<startEvent id="s" />', ' coda:knd="deploy"'), 'w'), /^w\.bpmn 有无法识别的内容：unknown attribute <coda:knd>/);
  // Whether an event starts it is known before any run: what it reads is the plugin's settings.
  const asked = '<startEvent id="s" /><sequenceFlow id="f" sourceRef="s" targetRef="ask" /><userTask id="ask" />';
  for (const value of ['true', 'false', '=vars.review.autoRun']) assert.equal(await workflowProblem(workflow(asked, ` coda:autoRun="${value}"`), 'w'), null, value);
  // Whether it is enabled is known before any run too, and moddle keeps it as written.
  for (const value of ['true', 'false', '=vars.composer.developmentWorkflows', '=vars.composer.nested.flag']) {
    const source = workflow(asked, ` coda:enabled="${value}"`);
    assert.equal(await workflowProblem(source, 'w'), null, value);
    assert.equal((await readWorkflow(source, 'w')).root.rootElements[0].enabled, value, value);
  }
  assert.match(await workflowProblem(workflow('<scriptTask id="s"><extensionElements><coda:envv name="A" /></extensionElements></scriptTask>'), 'w'),
    /^w\.bpmn 有无法识别的内容：unparsable content <coda:envv>[\s\S]*unknown type <coda:Envv>/);
  assert.match(await workflowProblem(workflow('<userTask id="ask" coda:handback="false" />'), 'w'), /^w\.bpmn 有无法识别的内容：unknown attribute <coda:handback>/);
  assert.match(await workflowProblem(workflow('<serviceTask id="go" coda:action="hand-to-user" />'), 'w'), /^go：coda:action 只能是 /);
  // In a subprocess as at the top.
  assert.match(await workflowProblem(workflow('<subProcess id="sub"><serviceTask id="go" coda:action="deploy-all" /></subProcess>'), 'w'),
    /^go：coda:action 只能是 publish-stage、/);
  // A name an object has of its own kind is no action either, with a parameter or without.
  assert.match(await workflowProblem(workflow('<serviceTask id="go" coda:action="constructor" />'), 'w'), /^go：coda:action 只能是 /);
  assert.match(await workflowProblem(workflow('<serviceTask id="go" coda:action="toString"><extensionElements><coda:param name="x" value="1" /></extensionElements></serviceTask>'), 'w'),
    /^go：coda:action 只能是 /);
  // However deep it is nested.
  let nested = '<serviceTask id="deep" coda:action="nope" />';
  for (let i = 5000; i > 0; i--) nested = `<subProcess id="s${i}">${nested}</subProcess>`;
  assert.match(await workflowProblem(workflow(nested), 'w'), /^deep：coda:action 只能是 /);
  // And however many there are in one place.
  assert.match(await workflowProblem(workflow(`${'<task/>'.repeat(140_000)}<serviceTask id="wide" coda:action="nope" />`), 'w'), /^wide：coda:action 只能是 /);
  const run = params => workflow(`<serviceTask id="go" coda:action="run-workflows"><extensionElements>${params}</extensionElements></serviceTask>`);
  assert.equal(await workflowProblem(run('<coda:param name="hook" value="check" /><coda:param name="branch" value="main" />'), 'w'),
    'go：coda:action run-workflows 只接受参数 hook、only、commit、inputs、project、instance、expectedOptions、before、pr');
  // Workflows are found by the hooks they join: there are no kinds to run, list or declare, and no coda:deploy.
  assert.equal(await workflowProblem(run('<coda:param name="hook" value="deploy" /><coda:param name="kind" value="deploy" />'), 'w'),
    'go：coda:action run-workflows 只接受参数 hook、only、commit、inputs、project、instance、expectedOptions、before、pr');
  assert.equal(await workflowProblem(run('<coda:param name="only" value="a" /><coda:param name="commit" value="=inputs.head" />'), 'w'),
    'go：coda:action run-workflows 须写参数 hook');
  assert.equal(await workflowProblem(workflow('<serviceTask id="go" coda:action="run-workflows" />'), 'w'), 'go：coda:action run-workflows 须写参数 hook');
  assert.equal(await workflowProblem(workflow(`<startEvent id="s" /><sequenceFlow id="f" sourceRef="s" targetRef="go" />
    <serviceTask id="go" coda:action="run-workflows"><extensionElements><coda:param name="hook" value="deploy" /></extensionElements></serviceTask>`), 'w'), null);
  assert.match(await workflowProblem(workflow('<serviceTask id="go" coda:action="workflow-kinds" />'), 'w'), /^go：coda:action 只能是 /);
  for (const attribute of ['kind', 'deploy']) assert.match(await workflowProblem(workflow('<startEvent id="s" />', ` coda:${attribute}="deploy"`), 'w'),
    new RegExp(`^w\\.bpmn 有无法识别的内容：unknown attribute <coda:${attribute}>`));
  // Absent coda:mergedOnly is false: the workflow runs any commit.
  assert.equal((await readWorkflow(workflow(asked), 'w')).root.rootElements[0].mergedOnly, undefined);
  // Absent coda:enabled is left unset: the host takes it as enabled.
  assert.equal((await readWorkflow(workflow(asked), 'w')).root.rootElements[0].enabled, undefined);
});

test('expire-tool-details accepts olderThan and rejects other parameter names; cold-store remains compatible', async () => {
  const task = (action, params) => workflow(`<startEvent id="start" />
    <sequenceFlow id="f" sourceRef="start" targetRef="clean" />
    <serviceTask id="clean" coda:action="${action}"><extensionElements>${params}</extensionElements></serviceTask>`);
  assert.equal(await workflowProblem(task('expire-tool-details', '<coda:param name="olderThan" value="P7D" />'), 'w'), null);
  assert.equal(await workflowProblem(task('expire-tool-details', '<coda:param name="anyAfter" value="P7D" />'), 'w'),
    'clean：coda:action expire-tool-details 只接受参数 olderThan');
  assert.equal(await workflowProblem(task('cold-store', '<coda:param name="anyAfter" value="P7D" /><coda:param name="archivedAfter" value="P1D" />'), 'w'), null);
});

test('send-session accepts text, key and an optional session, like tell-session', async () => {
  for (const action of ['send-session', 'tell-session']) {
    const task = params => workflow(`<startEvent id="start" />
      <sequenceFlow id="f" sourceRef="start" targetRef="send" />
      <serviceTask id="send" coda:action="${action}"><extensionElements>${params}</extensionElements></serviceTask>`);
    const params = '<coda:param name="text" value="继续" /><coda:param name="key" value="quota-resume" />';
    assert.equal(await workflowProblem(task(params), 'w'), null);
    assert.equal(await workflowProblem(task(`${params}<coda:param name="session" value="s1" />`), 'w'), null);
    assert.equal(await workflowProblem(task(`${params}<coda:param name="unknown" value="x" />`), 'w'),
      `send：coda:action ${action} 只接受参数 ${action === 'send-session' ? 'text、key、session、resumes、how' : 'text、key、session'}`);
  }
});

test('send-session resumes an input of the session: how needs resumes and is original or verify', async () => {
  const task = params => workflow(`<startEvent id="start" />
    <sequenceFlow id="f" sourceRef="start" targetRef="send" />
    <serviceTask id="send" coda:action="send-session"><extensionElements>${params}</extensionElements></serviceTask>`);
  const param = (name, value) => `<coda:param name="${name}" value="${value}" />`;
  const text = param('text', '额度已重置，继续');
  assert.deepEqual(CODA_ACTIONS['send-session'], ['text', 'key', 'session', 'resumes', 'how']);
  for (const params of [text + param('resumes', 'm1'), text + param('resumes', 'm1') + param('how', 'original'), text + param('resumes', 'm1') + param('how', 'verify') + param('session', 's1'),
    text + param('resumes', '=inputs.message') + param('how', '=inputs.how'), text + param('resumes', 'm1') + param('how', ' =inputs.how'), text + param('resumes', 'm1') + param('how', '{{inputs.how}}')])
    assert.equal(await workflowProblem(task(params), 'w'), null);
  assert.equal(await workflowProblem(task(text + param('how', 'verify')), 'w'), 'send：coda:action send-session 写了参数 how 就须写参数 resumes');
  assert.equal(await workflowProblem(task(text + param('resumes', 'm1') + param('how', 'again')), 'w'), 'send：coda:action send-session 的参数 how 只能是 original、verify');
});

test('hold-group takes a group by its name or a pool by select, exactly one; plain-text select is key=value pairs', async () => {
  const task = params => workflow(`<startEvent id="start" />
    <sequenceFlow id="f" sourceRef="start" targetRef="hold" />
    <serviceTask id="hold" coda:action="hold-group"><extensionElements>${params}</extensionElements></serviceTask>`);
  const param = (name, value) => `<coda:param name="${name}" value="${value}" />`;
  for (const params of [param('group', 'device:xiaomi'), param('group', 'host') + param('capacity', '2'), param('select', 'platform=android'),
    param('select', 'platform=ios,model=duo') + param('borrow', 'no'), param('select', 'model=Mi 10 Pro'), param('select', 'platform=android,model=Mi 10 Pro'),
    param('select', `${'😀'.repeat(100)}=${'😀'.repeat(100)}`), param('select', '=inputs.select'), param('select', 'platform={{inputs.platform}}'), param('group', '=inputs.group')])
    assert.equal(await workflowProblem(task(params), 'w'), null, params);
  const exactlyOne = 'hold：coda:action hold-group 的参数 group、select 须恰写一个';
  assert.equal(await workflowProblem(task(param('group', 'host') + param('select', 'platform=android')), 'w'), exactlyOne);
  assert.equal(await workflowProblem(task(param('capacity', '2')), 'w'), exactlyOne);
  assert.equal(await workflowProblem(task(''), 'w'), exactlyOne);
  const form = 'hold：coda:action hold-group 的参数 select 须为 键=值，多个用逗号隔开，值的首尾不能是空白，如 platform=android,model=Mi 10 Pro';
  for (const select of ['android', 'platform=', 'platform=android,', ',platform=android', 'platform=android,model', 'platform = android', 'a=b=c', 'model= Mi', 'model=Mi ', `${'😀'.repeat(101)}=x`, `x=${'😀'.repeat(101)}`, ''])
    assert.equal(await workflowProblem(task(param('select', select)), 'w'), form, select);
});

test('check-setting and apply-setting take a plugin setting\'s change; check-setting also the machines suggested, apply-setting the approving task', async () => {
  const task = (action, params) => workflow(`<startEvent id="start" />
    <sequenceFlow id="f" sourceRef="start" targetRef="step" />
    <serviceTask id="step" coda:action="${action}"><extensionElements>${params}</extensionElements></serviceTask>`);
  const change = '<coda:param name="plugin" value="composer" /><coda:param name="setting" value="composer.templates" /><coda:param name="value" value="[]" /><coda:param name="project" value="" />';
  assert.deepEqual(CODA_ACTIONS['check-setting'], ['plugin', 'setting', 'value', 'project', 'machines']);
  assert.deepEqual(CODA_ACTIONS['apply-setting'], ['plugin', 'setting', 'value', 'project', 'approval']);
  assert.equal(await workflowProblem(task('check-setting', change), 'w'), null);
  for (const machines of ['=inputs.machines', '["rig","macmini2"]', 'rig, macmini2', ''])
    assert.equal(await workflowProblem(task('check-setting', `${change}<coda:param name="machines" value="${machines.replaceAll('"', '&quot;')}" />`), 'w'), null);
  assert.equal(await workflowProblem(task('apply-setting', `${change}<coda:param name="approval" value="ask" />`), 'w'), null);
  assert.equal(await workflowProblem(task('check-setting', `${change}<coda:param name="approval" value="ask" />`), 'w'),
    'step：coda:action check-setting 只接受参数 plugin、setting、value、project、machines');
  // Where apply-setting writes is what the user ticked on the approving card, not a parameter.
  assert.equal(await workflowProblem(task('apply-setting', `${change}<coda:param name="approval" value="ask" /><coda:param name="machines" value="rig" />`), 'w'),
    'step：coda:action apply-setting 只接受参数 plugin、setting、value、project、approval');
});

test('loopback capture pairs one secret with one HTTPS link and the explicit primary answer', async () => {
  const task = body => workflow(`<startEvent id="start"/><sequenceFlow id="go" sourceRef="start" targetRef="login"/>
    <userTask id="login" coda:assignee="user"><extensionElements>${body}</extensionElements></userTask>`);
  const link = '<coda:field type="link" label="GitHub 授权" href="https://github.com/login/oauth/authorize"/>';
  const callback = '<coda:field id="callbackUrl" type="secret" label="回调地址" capture="loopbackCallback"/>';
  const submit = '<coda:choice id="submit" name="提交" primary="true" fields="callbackUrl"/>';
  const extra = '<coda:field id="note" type="text" label="备注"/>';
  const { root, problem } = await readWorkflow(task(link + callback + submit));
  assert.equal(problem, undefined);
  const login = root.rootElements[0].flowElements.find(e => e.id === 'login');
  assert.equal(login.extensionElements.values[1].capture, 'loopbackCallback');
  assert.equal(await workflowProblem(task(link + callback.replace(' capture="loopbackCallback"', '') + submit)), null);
  for (const href of ['=inputs.url', '{{ inputs.url }}'])
    assert.equal(await workflowProblem(task(link.replace(/href="[^"]+"/, `href="${href}"`) + callback + submit)), null);
  for (const [body, pattern] of [
    [link + callback + callback.replace('callbackUrl', 'other') + submit, /只能有一个字段声明 capture/],
    [callback + submit, /恰有一个 link/],
    [link + link + callback + submit, /恰有一个 link/],
    [link.replace('https:', 'http:') + callback + submit, /href 须为 https/],
    [link.replace(/https:[^"]+/, 'itms-services://?action=download-manifest&amp;url=https://example.com/app') + callback + submit, /capture.*href 须为 https/],
    [link + callback, /恰有一个顶层主按钮/],
    [link + callback + submit.replace('true', 'false'), /恰有一个顶层主按钮/],
    [link + callback + submit + submit.replace('submit', 'other'), /最多一个主按钮/],
    [link + callback + submit.replace(' fields="callbackUrl"', ''), /主按钮 submit 的 fields.*callbackUrl/],
    ...['', 'note', 'callbackUrl,note', 'callbackUrl callbackUrl'].map(ids =>
      [link + callback + extra + submit.replace('callbackUrl', ids), /主按钮 submit 的 fields.*callbackUrl/]),
  ]) assert.match(await workflowProblem(task(body)), pattern, body);
});

test('captureProblem rechecks resolved links and projected choices at task opening', () => {
  const callback = { type: 'secret', id: 'callbackUrl', capture: 'loopbackCallback' };
  const link = { type: 'link', href: 'https://github.com/login/oauth/authorize' };
  const submit = { id: 'submit', primary: true, fields: ['callbackUrl'] };
  assert.equal(captureProblem([], []), null);
  assert.equal(captureProblem([link, callback], [submit]), null);
  for (const href of ['http://example.com', '=inputs.url', '{{ inputs.url }}', 'itms-services://?action=download-manifest&url=https://example.com/app'])
    assert.match(captureProblem([{ ...link, href }, callback], [submit]), /href 须为 https/);
  assert.match(captureProblem([link, callback, link], [submit]), /恰有一个 link/);
  assert.match(captureProblem([link, callback], [submit, { ...submit, id: 'other' }]), /恰有一个顶层主按钮/);
  assert.match(captureProblem([link, callback], [{ ...submit, fields: [] }]), /fields.*callbackUrl/);
});

test('a card approving a setting on several machines: check-setting\'s machines and selected feed a choices field the primary answer sends', async () => {
  const flow = (field, fields = 'machines', assignee = ' coda:assignee="user"') => workflow(`<startEvent id="start" />
    <sequenceFlow id="f1" sourceRef="start" targetRef="check" />
    <serviceTask id="check" coda:action="check-setting"><extensionElements><coda:param name="plugin" value="=inputs.plugin" /><coda:param name="setting" value="=inputs.setting" />
      <coda:param name="value" value="=inputs.value" /><coda:param name="machines" value="=inputs.machines" /></extensionElements></serviceTask>
    <sequenceFlow id="f2" sourceRef="check" targetRef="ask" />
    <userTask id="ask"${assignee}><extensionElements>
      <coda:field id="before" type="code" label="现在" text="=check.before" />
      <coda:field id="after" type="code" label="改后" text="=check.after" />
      ${field}
      <coda:field id="note" type="text" label="拒绝理由" required="false" />
      <coda:choice id="apply" name="应用" primary="true" fields="${fields}" /><coda:choice id="decline" name="拒绝" fields="note" />
    </extensionElements></userTask>
    <sequenceFlow id="f3" sourceRef="ask" targetRef="apply" />
    <serviceTask id="apply" coda:action="apply-setting"><extensionElements><coda:param name="plugin" value="=inputs.plugin" /><coda:param name="setting" value="=inputs.setting" />
      <coda:param name="value" value="=inputs.value" /><coda:param name="approval" value="ask" /></extensionElements></serviceTask>
    <sequenceFlow id="f4" sourceRef="apply" targetRef="end" />
    <endEvent id="end"><extensionElements><coda:output name="results" value="=apply.results" /><coda:output name="failed" value="=apply.failed" /></extensionElements></endEvent>`);
  const machines = '<coda:field id="machines" type="choices" label="写到" options="=check.machines" default="=check.selected" />';
  assert.equal(await workflowProblem(flow(machines), 'w'), null);
  assert.equal(await workflowProblem(flow(machines.replace(' default="=check.selected"', '')), 'w'), null);
  assert.equal(await workflowProblem(flow(machines, 'machines, nope'), 'w'), 'ask 的 coda:choice apply：fields 里的 nope 不是这个任务的输入字段');
  assert.equal(await workflowProblem(flow(machines.replace(' options="=check.machines"', '')), 'w'), 'ask 的 coda:field machines：须写 options');
  assert.equal(await workflowProblem(flow(machines, 'machines', ''), 'w'), 'ask：有输入字段（text、secret 或 coda:fields）的任务只交给用户，写 coda:assignee="user"（choices 字段也是输入字段）');
});

test('the names workflows share are the dialect\'s: the events Coda sends, and the actions with their parameters', () => {
  assert.deepEqual(CODA_EVENTS, [SESSION_OPENED, SESSION_FACTS, DISPATCH_EVENT, CANCEL_EVENT]);
  assert.deepEqual(CODA_ACTIONS['hold-group'], ['group', 'select', 'capacity', 'borrow', 'exclusive']);
});

// Each coda: value is checked against its schema (values.json), and what is wrong is said where it is, as Coda says it.
test('a coda: value its schema does not take is said where it is: an attribute, a coda: element, the elements of one kind together', async () => {
  const step = (attrs, inside = '') => workflow(`<scriptTask id="say" scriptFormat="bash"${attrs}>${inside ? `<extensionElements>${inside}</extensionElements>` : ''}<script>echo</script></scriptTask>`);
  const task = inside => workflow(`<userTask id="ask"><extensionElements>${inside}</extensionElements></userTask>`);
  const cases = [
    [workflow('', ` coda:title="${'长'.repeat(201)}"`), /^p：coda:title 须为 1–200 个字符$/],
    [workflow('', ' coda:agents=",,"'), /^p：coda:agents 写 Agent 的 ID/],
    [workflow('', ' coda:questionDenial=""'), /^p：coda:questionDenial 须为 1–2000 个字符/],
    [workflow('', ' coda:questionDenial="  "'), /^p：coda:questionDenial 须为 1–2000 个字符/],
    [workflow('', ` coda:questionDenial="${'长'.repeat(2001)}"`), /^p：coda:questionDenial 须为 1–2000 个字符/],
    // Whether an event starts it is decided before any run: a setting of the plugin's is all there is to read.
    ...['sometimes', '=inputs.autoRun', '=session.autoRun', '=review.verdict', '=vars.review.autoRun and inputs.go', '=not(vars.review.autoRun)'].map(value =>
      [workflow('', ` coda:autoRun="${value}"`), /^p：coda:autoRun 须为 true、false 或 =vars\.<插件>\.<设置>/]),
    // Whether it is enabled is decided before any run as well.
    ...['', 'sometimes', '=inputs.enabled', '=session.enabled', '=review.verdict', '=vars.composer', '=vars.composer.developmentWorkflows and inputs.go', '=not(vars.x.y)'].map(value =>
      [workflow('', ` coda:enabled="${value}"`), /^p：coda:enabled 须为 true、false 或 =vars\.<插件>\.<设置>/]),
    [step(' coda:retry="9"'), /^say：coda:retry 是失败后最多再试几次，须为 1 到 5 的整数$/],
    [step(' coda:timeout="0"'), /^say：coda:timeout 须为 0–1440 之间的分钟数$/],
    [step(' coda:checkout="no"'), /^say：coda:checkout 只能是 true 或 false$/],
    [step(' coda:runsOn="Linux"'), /^say：coda:runsOn 写逗号分隔的标签/],
    [step(' coda:status="{{ 1 + }}"'), /^say 的 coda:status：「1 \+」不是有效的 FEEL 表达式/],
    [step('', '<coda:env name="A" />'), /^say 的 coda:env A 需要 value$/],
    [step('', '<coda:env name="A" value="${{ inputs.a }}" />'), /^say 的 coda:env A：value 不超过 20000 字；这里的表达式以「=」开头/],
    [step('', '<coda:output name="bad-name" />'), /^say 的 coda:output bad-name：名字不合法/],
    [workflow('<extensionElements><coda:input name="a" /><coda:input name="a" /></extensionElements>'), /^p：name 不能重复：a$/],
    // A run keeps its inputs by name: a name an object has of itself is none it can keep.
    ...['__proto__', 'constructor', 'toString'].map(name =>
      [workflow(`<extensionElements><coda:input name="${name}" /></extensionElements>`), new RegExp(`^p 的 coda:input ${name}：name 不合法：.*不是 JavaScript 对象自带的名字`)]),
    [workflow('<extensionElements><coda:input name="n" type="number" default="many" /></extensionElements>'), /^p 的 coda:input n：default 须为数字/],
    // A number that reads as more than a number holds is none.
    ...['1e999', '-1e999', '9'.repeat(400)].map(huge =>
      [workflow(`<extensionElements><coda:input name="n" type="number" default="${huge}" /></extensionElements>`), /^p 的 coda:input n：default 须为数字/]),
    [workflow('<extensionElements><coda:input name="b" type="boolean" defaultFrom="session.branch" /></extensionElements>'), /^p 的 coda:input b：defaultFrom="session\.branch" 只用于 type 为 branch、string 的参数$/],
    // An Agent choice is the session's or what the form chooses: no text writes one.
    [workflow('<extensionElements><coda:input name="a" type="string" defaultFrom="session.agent" /></extensionElements>'), /^p 的 coda:input a：defaultFrom="session\.agent" 只用于 type 为 agent 的参数$/],
    [workflow('<extensionElements><coda:input name="a" defaultFrom="session.agent" /></extensionElements>'), /^p 的 coda:input a 需要 type：defaultFrom="session\.agent" 只用于 type 为 agent 的参数$/],
    [workflow('<extensionElements><coda:input name="a" type="agent" defaultFrom="session.branch" /></extensionElements>'), /^p 的 coda:input a：defaultFrom="session\.branch" 只用于 type 为 branch、string 的参数$/],
    [workflow('<extensionElements><coda:input name="a" type="agent" default="codex" /></extensionElements>'), /^p 的 coda:input a：type 为 agent 的参数不写 default/],
    [task('<coda:choice id="a" name="甲" primary="true" /><coda:choice id="b" name="乙" primary="true" />'), /^ask：最多 6 个 coda:choice，最多一个主按钮；/],
    [task('<coda:choice id="a" name="甲"><coda:choice id="b" name="乙" primary="true" /></coda:choice>'), /^ask 的 coda:choice b：只有最外层的选项能是主按钮$/],
    // Answers are told apart by id across the task: one inside another, or inside two others, is not to have one twice.
    [task('<coda:choice id="yes" name="是"><coda:choice id="yes" name="也是" /></coda:choice>'), /^ask：id 不能重复：yes$/],
    [task('<coda:choice id="a" name="甲"><coda:choice id="same" name="一" /></coda:choice><coda:choice id="b" name="乙"><coda:choice id="same" name="二" /></coda:choice>'),
      /^ask：id 不能重复：same$/],
    [task('<coda:choice id="a" name="甲"><coda:option id="o" name="部署" shown="true" /></coda:choice>'), /^ask 的 coda:option o：coda:shown 须为表达式（以 = 开头）$/],
    [task('<coda:choice id="no" name="不行" note="always" />'), /^ask 的 coda:choice no：note 只能是 required/],
    [workflow('<userTask id="ask" coda:assignee="me" />'), /^ask：coda:assignee 只能是 agent/],
    [workflow('<userTask id="ask" coda:wake="later" />'), /^ask：coda:wake 只能是 true（默认，派出就叫醒 Agent）或 false/],
    [workflow('<subProcess id="sub" coda:expect="soon" />'), /^sub：coda:expect 须为 ISO 8601 时长，如 PT1H，或读出时长的表达式$/],
    [workflow('<task id="each"><multiInstanceLoopCharacteristics coda:inputCollection="inputs.items" coda:inputElement="item" /></task>'),
      /^each：coda:inputCollection 须为「=」开头的 FEEL 表达式/],
    [workflow('<task id="each"><multiInstanceLoopCharacteristics coda:inputCollection="=inputs.items" /></task>'), /^each 需要 coda:inputElement：写 coda:inputElement/],
  ];
  for (const [source, said] of cases) assert.match(await workflowProblem(source, 'w'), said, source);
  // handback is an id like any other.
  assert.equal(await workflowProblem(workflow('<startEvent id="start"/><sequenceFlow id="f" sourceRef="start" targetRef="ask"/><userTask id="ask"><extensionElements><coda:choice id="handback" name="交回" /></extensionElements></userTask>'), 'w'), null);
  // Any number that is one: however large, small or precise.
  for (const number of ['-1.5e99', '1e100', '1e-100', `0.${'3'.repeat(40)}`, '1e308'])
    assert.equal(await workflowProblem(workflow(`<extensionElements><coda:input name="n" type="number" default="${number}" /></extensionElements><startEvent id="start"/><userTask id="ask"/><sequenceFlow id="f" sourceRef="start" targetRef="ask"/>`), 'w'), null, number);
  // What it reads by name is the workflow's: a node's id with a dash reads as one name.
  assert.equal(await workflowProblem(step(' coda:status="还在：{{in-queue.count}}"').replace('<scriptTask id="say"', '<startEvent id="start"/><sequenceFlow id="f" sourceRef="start" targetRef="say"/><task id="in-queue" /><scriptTask id="say"'), 'w'), null);
});

test('coda:source names the working copy directory a script step runs in, on script steps only', async () => {
  const step = attrs => workflow(`<startEvent id="start" /><sequenceFlow id="f" sourceRef="start" targetRef="say" />
    <scriptTask id="say" scriptFormat="bash"${attrs}><script>echo</script></scriptTask>`);
  for (const source of ['/Users/me/src/coda', '=inputs.worktree'])
    assert.equal(await workflowProblem(step(` coda:checkout="false" coda:source="${source}"`), 'w'), null, source);
  assert.match(await workflowProblem(workflow('<startEvent id="start" /><sequenceFlow id="f" sourceRef="start" targetRef="ask" /><userTask id="ask" coda:source="/tmp/x" />'), 'w'),
    /^w\.bpmn 有无法识别的内容：unknown attribute <coda:source>/);
});

test('coda:project and coda:commit are optional on callActivity: static or FEEL, kept as written, each alone or together', async () => {
  const call = attrs => workflow(`<startEvent id="start" /><sequenceFlow id="f" sourceRef="start" targetRef="call" />
    <callActivity id="call" calledElement="deploy"${attrs} />`);
  const node = async attrs => (await readWorkflow(call(attrs), 'w')).root?.rootElements[0].flowElements.find(e => e.id === 'call');
  const sha40 = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
  for (const [project, commit] of [['demo', 'abcdef1'], ['demo', sha40], ['Coda Console/项目 1', '0123456'], ['=inputs.project', '=prepare.client_sha'],
    [' =inputs.project', ' = prepare.client_sha'], ['demo', undefined], [undefined, 'abcdef1'], [undefined, '=prepare.client_sha'], [undefined, undefined]]) {
    const attrs = `${project === undefined ? '' : ` coda:project="${project}"`}${commit === undefined ? '' : ` coda:commit="${commit}"`}`;
    assert.equal(await workflowProblem(call(attrs), 'w'), null, attrs);
    const read = await node(attrs);
    assert.equal(read.project, project, attrs);
    assert.equal(read.commit, commit, attrs);
  }
  assert.equal((await node('')).project, undefined);
  assert.equal((await node('')).commit, undefined);
  const project = 'n：coda:project 须为非空的项目名或项目 ID，或「=」开头的 FEEL 表达式', commit = 'n：coda:commit 须为 7–40 位小写十六进制提交 SHA，或「=」开头的 FEEL 表达式';
  const problem = async attrs => (await workflowProblem(call(attrs).replace('id="call"', 'id="n"').replace('targetRef="call"', 'targetRef="n"'), 'w'));
  for (const bad of ['', '   ', 'repo-{{ inputs.name }}', '{{ inputs.project }}'])
    assert.equal(await problem(` coda:project="${bad}"`), project, JSON.stringify(bad));
  for (const bad of ['', 'abcdef', 'a'.repeat(41), 'ABCDEF1', 'abcdefg', 'abcdef1 ', ' abcdef1', '{{ inputs.sha }}', 'main'])
    assert.equal(await problem(` coda:commit="${bad}"`), commit, JSON.stringify(bad));
  for (const [name, bad] of [['project', '='], ['project', ' = '], ['commit', '='], ['commit', ' = ']])
    assert.equal(await problem(` coda:${name}="${bad}"`), `n 的 coda:${name}：表达式是空的`);
  for (const name of ['project', 'commit'])
    assert.match(await problem(` coda:${name}="=("`), new RegExp(`^n 的 coda:${name}：「\\(」不是有效的 FEEL 表达式`));
});

test('coda:instance on a callActivity names a repository instance of the environment, as coda:project does a project, and never both', async () => {
  const call = attrs => workflow(`<startEvent id="start" /><sequenceFlow id="f" sourceRef="start" targetRef="n" />
    <callActivity id="n" calledElement="deploy"${attrs} />`);
  const read = async attrs => (await readWorkflow(call(attrs), 'w')).root?.rootElements[0].flowElements.find(e => e.id === 'n');
  for (const instance of ['inst-1', '10000000-0000-4000-8000-000000000001', '=inputs.instance', ' =member.instanceId']) for (const commit of ['', ' coda:commit="abcdef1"', ' coda:commit="=inputs.sha"']) {
    const attrs = ` coda:instance="${instance}"${commit}`;
    assert.equal(await workflowProblem(call(attrs), 'w'), null, attrs);
    assert.equal((await read(attrs)).instance, instance, attrs);
  }
  assert.equal((await read('')).instance, undefined);
  for (const bad of ['', '   ', 'inst-{{ inputs.name }}', '{{ inputs.instance }}'])
    assert.equal(await workflowProblem(call(` coda:instance="${bad}"`), 'w'), 'n：coda:instance 须为非空的仓实例 ID，或「=」开头的 FEEL 表达式', JSON.stringify(bad));
  for (const bad of ['=', ' = ']) assert.equal(await workflowProblem(call(` coda:instance="${bad}"`), 'w'), 'n 的 coda:instance：表达式是空的');
  assert.match(await workflowProblem(call(' coda:instance="=("'), 'w'), /^n 的 coda:instance：「\(」不是有效的 FEEL 表达式/);
  for (const attrs of [' coda:project="demo" coda:instance="inst-1"', ' coda:project="=inputs.project" coda:instance="=inputs.instance" coda:commit="=inputs.sha"'])
    assert.match(await workflowProblem(call(attrs), 'w'), /^n：coda:project 与 coda:instance 只能写一个/);
});

test('the actions of another repository take its instance in place of its project: what it needs, and not both', async () => {
  const param = (name, value) => `<coda:param name="${name}" value="${value}" />`;
  const problem = (action, given) => workflowProblem(workflow(`<startEvent id="start" /><sequenceFlow id="f" sourceRef="start" targetRef="go" />
    <serviceTask id="go" coda:action="${action}"><extensionElements>${Object.entries(given).map(([name, value]) => param(name, value)).join('')}</extensionElements></serviceTask>`), 'w');
  const said = async (action, given, message) => assert.equal(await problem(action, given), message && `go：coda:action ${action} ${message}`, `${action} ${JSON.stringify(given)}`);
  const hook = 'after-merge', commit = 'abcdef1', instance = 'inst-1', project = 'p1', expectedOptions = '=joiners.optionsDigest';
  await said('hook-joiners', { hook, commit, instance }, null);
  await said('hook-joiners', { hook, instance: '=member.instanceId', commit: '=inputs.head', before: '=inputs.before', pr: '=inputs.pr' }, null);
  await said('hook-joiners', { hook, instance }, '写了参数 instance 就须写参数 commit、hook');
  await said('hook-joiners', { commit, instance }, '写了参数 instance 就须写参数 commit、hook');
  await said('run-workflows', { hook, commit, instance }, null);
  await said('run-workflows', { hook, instance }, '写了参数 instance 就须写参数 commit');
  await said('run-workflows', { hook, commit, instance, only: 'a', expectedOptions }, null);
  await said('run-workflows', { hook, commit, instance, expectedOptions }, '写了参数 expectedOptions 就须写参数 instance、only');
  await said('run-workflows', { hook, commit, only: 'a', expectedOptions }, '写了参数 expectedOptions 就须写参数 project 或 instance、only');
  await said('run-workflows', { hook, commit, project, expectedOptions }, '写了参数 expectedOptions 就须写参数 project、only');
  await said('fast-forward-repo', { branch: 'main', commit, instance }, null);
  for (const [action, rest] of [['hook-joiners', { hook, commit }], ['run-workflows', { hook, commit }], ['fast-forward-repo', { branch: 'main', commit }]]) {
    await said(action, { ...rest, project }, null);
    await said(action, { ...rest, project, instance }, '的参数 project、instance 只能写一个');
    await said(action, { ...rest, project: '=inputs.project', instance: '=inputs.instance' }, '的参数 project、instance 只能写一个');
  }
});

test('FEEL and durations are read as Coda reads them, and the schemas say the names the dialect has', () => {
  assert.equal(feelProblem('=review.verdict = "APPROVE"'), null);
  assert.equal(feelProblem('还在验证：{{verifying.what}}'), null);
  assert.equal(feelProblem('= '), '表达式是空的');
  assert.match(feelProblem('${environment.vars.x}'), /^表达式改用 FEEL/);
  assert.match(feelProblem('=in-queue.count'), /不是有效的 FEEL 表达式/);
  assert.equal(feelProblem('=in-queue.count', { 'in-queue': null }), null);
  assert.deepEqual([isDuration('PT1H'), isDuration('-PT1H'), isDuration('soon')], [true, false, false]);
  const defs = CODA_VALUES.$defs;
  assert.deepEqual(defs.Input.properties.type.enum, INPUT_TYPES);
  assert.deepEqual(defs.Input.properties.defaultFrom.enum, Object.keys(INPUT_SOURCES));
  assert.deepEqual(defs.Input.allOf[0].then.properties.type.enum, INPUT_SOURCES['session.branch'].types);
  assert.deepEqual(defs.Input.allOf[1].then.properties.type.enum, INPUT_SOURCES['session.agent'].types);
  assert.deepEqual(defs.Input.properties.name.not.enum, Object.getOwnPropertyNames(Object.prototype).filter(name => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)).sort());
  for (const name of Object.keys(defs).filter(name => !name.endsWith('.children') && name !== 'NestedChoice'))
    assert.ok(CODA_MODDLE.types.some(type => type.name === name), `values.json 的 ${name} 是 moddle.json 的一个类型`);
});

test('session-environment-changes takes no parameter', async () => {
  const task = params => workflow(`<startEvent id="start" />
    <sequenceFlow id="f" sourceRef="start" targetRef="env" />
    <serviceTask id="env" coda:action="session-environment-changes">${params}</serviceTask>`);
  assert.deepEqual(CODA_ACTIONS['session-environment-changes'], []);
  assert.equal(await workflowProblem(task(''), 'w'), null);
  assert.equal(await workflowProblem(task('<extensionElements><coda:param name="path" value="/tmp/x" /></extensionElements>'), 'w'),
    'env：coda:action session-environment-changes 只接受参数 ');
  assert.equal(await workflowProblem(task('<extensionElements><coda:param name="project" value="p1" /></extensionElements>'), 'w'),
    'env：coda:action session-environment-changes 只接受参数 ');
});

test('hook-joiners and run-workflows take an optional project, which needs the commit (and hook, expectedOptions the project and only)', async () => {
  const task = (action, params) => workflow(`<startEvent id="start" />
    <sequenceFlow id="f" sourceRef="start" targetRef="go" />
    <serviceTask id="go" coda:action="${action}"><extensionElements>${params}</extensionElements></serviceTask>`);
  const param = (name, value) => `<coda:param name="${name}" value="${value}" />`;
  assert.deepEqual(CODA_ACTIONS['hook-joiners'], ['hook', 'commit', 'project', 'instance', 'before', 'pr']);
  assert.deepEqual(CODA_ACTIONS['run-workflows'], ['hook', 'only', 'commit', 'inputs', 'project', 'instance', 'expectedOptions', 'before', 'pr']);
  // hook-joiners: the old use stays, project needs commit and hook, as a value or an expression.
  const joiners = params => workflowProblem(task('hook-joiners', params), 'w');
  assert.equal(await joiners(param('hook', 'after-merge')), null);
  assert.equal(await joiners(param('hook', 'after-merge') + param('commit', 'abcdef1')), null);
  assert.equal(await joiners(param('hook', 'after-merge') + param('commit', 'abcdef1') + param('project', 'p1')), null);
  assert.equal(await joiners(param('hook', '=inputs.hook') + param('commit', '=inputs.head') + param('project', '=inputs.project')), null);
  assert.equal(await joiners(param('hook', 'after-merge') + param('project', 'p1')), 'go：coda:action hook-joiners 写了参数 project 就须写参数 commit、hook');
  assert.equal(await joiners(param('commit', 'abcdef1') + param('project', 'p1')), 'go：coda:action hook-joiners 写了参数 project 就须写参数 commit、hook');
  assert.equal(await joiners(param('project', '=inputs.project')), 'go：coda:action hook-joiners 写了参数 project 就须写参数 commit、hook');
  // run-workflows: the old use stays, project needs commit, expectedOptions needs project and only.
  const run = params => workflowProblem(task('run-workflows', params), 'w');
  assert.equal(await run(param('hook', 'after-merge')), null);
  assert.equal(await run(param('hook', 'after-merge') + param('only', 'a') + param('commit', 'abcdef1') + param('inputs', '{}')), null);
  assert.equal(await run(param('hook', 'after-merge') + param('commit', 'abcdef1') + param('project', 'p1')), null);
  assert.equal(await run(param('hook', 'after-merge') + param('commit', '=inputs.head') + param('project', '=inputs.project')), null);
  assert.equal(await run(param('hook', 'after-merge') + param('project', 'p1')), 'go：coda:action run-workflows 写了参数 project 就须写参数 commit');
  assert.equal(await run(param('hook', 'after-merge') + param('project', '=inputs.project')), 'go：coda:action run-workflows 写了参数 project 就须写参数 commit');
  const options = param('hook', 'after-merge') + param('project', 'p1') + param('commit', 'abcdef1') + param('only', 'a') + param('expectedOptions', 'sha256:' + 'a'.repeat(64));
  assert.equal(await run(options), null);
  assert.equal(await run(options.replace(param('only', 'a'), param('only', '=inputs.only'))), null);
  assert.equal(await run(param('hook', 'after-merge') + param('project', 'p1') + param('commit', 'abcdef1') + param('expectedOptions', '=joiners.optionsDigest')),
    'go：coda:action run-workflows 写了参数 expectedOptions 就须写参数 project、only');
  assert.equal(await run(param('hook', 'after-merge') + param('only', 'a') + param('expectedOptions', '=joiners.optionsDigest')),
    'go：coda:action run-workflows 写了参数 expectedOptions 就须写参数 project 或 instance、only');
  assert.equal(await run(param('hook', 'after-merge') + param('expectedOptions', 'x')), 'go：coda:action run-workflows 写了参数 expectedOptions 就须写参数 project 或 instance、only');
});

test('hook-joiners and run-workflows take the start of a change, which needs its end, and its PR, which needs the start', async () => {
  const task = (action, params) => workflow(`<startEvent id="start" />
    <sequenceFlow id="f" sourceRef="start" targetRef="go" />
    <serviceTask id="go" coda:action="${action}"><extensionElements>${params}</extensionElements></serviceTask>`);
  const param = (name, value) => `<coda:param name="${name}" value="${value}" />`;
  const hook = param('hook', 'after-merge'), commit = param('commit', '=inputs.head'), before = param('before', '=inputs.before'), pr = param('pr', '=inputs.pr');
  for (const [action, needs] of [['hook-joiners', 'commit、hook'], ['run-workflows', 'commit']]) {
    const problem = params => workflowProblem(task(action, params), 'w');
    assert.equal(await problem(hook + commit + before), null);
    assert.equal(await problem(hook + commit + before + pr), null);
    assert.equal(await problem(hook + commit + param('project', 'p1') + before + pr), null);
    assert.equal(await problem(hook + before), `go：coda:action ${action} 写了参数 before 就须写参数 ${needs}`);
    assert.equal(await problem(hook + commit + pr), `go：coda:action ${action} 写了参数 pr 就须写参数 before`);
  }
});

test('fast-forward-repo requires branch and commit, with optional project and repo', async () => {
  const task = params => workflow(`<startEvent id="start" />
    <sequenceFlow id="f" sourceRef="start" targetRef="sync" />
    <serviceTask id="sync" coda:action="fast-forward-repo">${params ? `<extensionElements>${params}</extensionElements>` : ''}</serviceTask>`);
  const param = (name, value) => `<coda:param name="${name}" value="${value}" />`;
  assert.deepEqual(CODA_ACTIONS['fast-forward-repo'], ['branch', 'commit', 'project', 'instance', 'repo']);
  const check = params => workflowProblem(task(params), 'w');
  assert.equal(await check(param('branch', 'main') + param('commit', 'abcdef1234567890abcdef1234567890abcdef12')), null);
  assert.equal(await check(param('branch', 'main') + param('commit', 'abcdef1') + param('project', 'p1')), null);
  assert.equal(await check(param('branch', 'main') + param('commit', 'abcdef1') + param('repo', 'coda-console/coda')), null);
  assert.equal(await check(param('branch', '=inputs.branch') + param('commit', '=inputs.commit') + param('project', '=inputs.project') + param('repo', '=inputs.repo')), null);
  assert.equal(await check(''), 'sync：coda:action fast-forward-repo 须写参数 branch、commit');
  assert.equal(await check(param('branch', 'main')), 'sync：coda:action fast-forward-repo 须写参数 commit');
  assert.equal(await check(param('commit', 'abcdef1')), 'sync：coda:action fast-forward-repo 须写参数 branch');
  assert.equal(await check(param('branch', 'main') + param('commit', 'abcdef1') + param('path', '/tmp/x')),
    'sync：coda:action fast-forward-repo 只接受参数 branch、commit、project、instance、repo');
});
