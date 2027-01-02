# 变更记录

版本规矩见 README 的[「版本」一节](README.md#版本)。协议自己的大版本写在协议名里（如 `coda/run@1`），与 npm 包版本、插件清单的 v2 独立；更早的版本见 git 历史。

## 6.118.0 — 2027-01-02

环境（`coda/work-environment@4`）多一个写操作 `reset`，把一层恢复成干净的默认层；写清哪些层不能用 `remove` 单独删除。只增不减，稳定面（`stable/`）未变。后端还没实现，客户端暂时不要用。

**重置**

- 新增 `reset({id,revision})`，回包同 `write`：`{id,revision,spec}`。它不标 `safe`、`idempotent`，是要审批的写操作。
- 保留上级、名称、下层环境，以及已登记目录对应的层默认的原目录挂载；清掉另外挂的插件和定时、开关覆写、参数声明与填值、图标、简介、说明和必需列表。机器根回 `invalid_state`，挡住时回 `instance_in_use`，版本不对回 `revision_conflict`。
- `client/common.schema.json` 新增 `env4ResetInput`，`env4Call` 收 `reset`；类型 `Operations` 多 `reset`；向量 `work-environment-v4` 新增 `reset` 段与相应的 `invalid`。

**删除**

- 操作说明与文档写明：机器根和跟随已登记目录的环境层不能单独删除，回 `invalid_state`；目录环境走 `coda/project@1` 的移除目录，两者成对删除。自建的非根环境照旧。

**升级要改**

- 后端要实现 `reset`，并让 `remove` 拒绝目录对应的环境层。
- `instance_in_use` 除了更新一层的 `write`，现在也答 `reset`；`environmentCallProblem` 照此核对。
- 按段列举向量 `work-environment-v4` 的代码要认 `reset` 段。

## 6.117.0 — 2027-01-02

人能发起的，替他做事的会话也能发起：能力不能再声明成只由人发起。6.116.0 的 `carriers` 写法还没有后端和插件在用，这里直接改掉。稳定面（`stable/`）未变。

**能力声明**

- `carriers` 写了 `client` 就要写 `session`，否则 Schema、`definitionProblem` 与 `loadDefinition` 都拒绝，并写明怎么改。要限制，就让操作要审批。只写 `session` 不带 `client` 照旧可以。
- 有 `events` 的能力，载体仍只能是 `plugin`、`host`。写了 `client` 或 `session`（不论成不成对），以前只有 `definitionProblem` 拒绝，现在 Schema 与 `loadDefinition` 也拒绝，三处报同一个原因。
- **兼容**：6.116.0 收下的 `["client"]`、`["client", "host"]` 这类写法，现在要补上 `session`。三个旧键和 `audiences` 写法照旧都收。

**归一**

- `plugin`（`permissions`）来的行，`carriers` 一律是 `plugin`、`session`、`host`；`owner`（`resourceCapabilities`）来的是 `client`、`session`；`friend` 来的不变。
- `sessions` 原样留在行上，只表示做不做成会话的 MCP 工具，不再决定会话能不能发起。
- `capabilitiesOpening` 向会话放行权限组的读记录。事件仍不放行，会话没有订阅的路；只问 `carrier: 'session'` 时，放事件的组也不再列出。

**降写**

- `olderDefinition` 对较早的两种写法结果不变。
- 用 `carriers` 写的 `plugin`、`session`、`host`（不可授出）写成 `permissions`，不再带 `sessions: true`：旧机器上会话用不了它，也不会多出工具。只放读记录的原来省略，现在同样写出。
- 认识 `carriers` 的机器会把 `permissions` 也向会话开放，所以降写结果只发给不认识 `capabilities` 的机器。

**升级要改**

- 靠行上的 `carriers` 里有没有 `session` 判断要不要做成会话工具的代码，改看 `sessions`。
- 向量 `capabilities` 的 `rows` 与 `older` 跟着改，`refused` 新增写了 `client` 没写 `session`，以及有 `events` 又写了 `client` 的各种情况。

## 6.116.0 — 2027-01-02

协议定义的能力可以按程序载体声明，不再写给哪类人；插件看到的调用人不再带「是不是机主」。稳定面（`stable/`）未变。后端还没按新写法放行，插件暂时不要用。

**能力声明**

- `capabilities` 的每项可写 `carriers`（`client`、`session`、`plugin`、`host`，至少一种）、`trial` 与 `grantable`（`conditions`、`give`），写了 `grantable` 才能授给别人。见[统一的能力声明](docs/protocol.md#统一的能力声明)。
- 三个旧键和 `capabilities` 加 `audiences` 照旧可用。三种写法在同一份定义里不能混用。
- 用 `carriers` 写的至多 150 项，不同能力可以列同一个操作、流或事件。
- `give` 新增 `install: { label }`，与 `open`、`agents: true` 三者至少有一个。一个种类仍至多一项能力写 `give`。

**归一与降写**

- 每行新增 `id`、`carriers`、`grantable`，原有字段都在。较早写法的同名能力按受众各成一行，不合并。用 `carriers` 写的行 `audience` 是 `null`，`capabilitiesFor`、`capabilityFor` 查不到它。
- 新增 `CAPABILITY_CARRIERS`、`capabilitiesOpening`（按载体、名字、操作、流、事件、读记录查；旧的 `sessions: true` 只向会话开放操作与流，不开放读记录）与 `grantedCapability`（读只存了能力名的授权账：先 `friend`，后 `owner`，跳过 `plugin`）。
- `olderDefinition` 对较早的写法结果不变。用 `carriers` 写的，旧键不能对同样几种载体说出来的整项省略，旧机器只会少开放，不会多开放。不可授出的能力从不写成 `resourceCapabilities`，因为旧机器允许按它签发授权。几项能力共用一个操作时，只发先声明的那项。
- 三种写法里的 `give.install` 都不发；`give` 只有它时整项省略，不会变成没有 `give` 的普通授权。
- 向量 `capabilities` 的各行跟着多了三个字段，新增 `carried` 段。

**插件类型**

- `CallerPrincipal` 移除 `owner`（内部面，按「版本」一节升次版本）。谁能调用由宿主在入口判定，处理器要区分各人的数据就按 `subject` 分。`TransactScope.owner` 不变。
- **兼容**：只影响按这个版本的类型做检查的代码。还在读 `principal.owner` 的插件升级类型包前要先改掉；运行时何时不再给这个字段，由后端按 API Level 决定。

## 6.115.0 — 2027-01-02

写清一次模型调用的用量由谁记。只改文档，稳定面、schema 与类型都没变。

**Agent 接入协议**

- `docs/agent-protocol.md`「每轮的用量」新增「谁来记账」：经 Coda 模型服务的，由 Coda 的入口按答复里的用量记，Agent 照报并写明 `service`，只用来显示；用自己的登录直连厂商，或用户自填地址的，Coda 看不到，Agent 必须报。没报的回合标成「没报用量」，不当成用了 0。
- 「实时用量」：走模型服务的部分照样写，由入口记账的会话，Coda 收下后会去掉它。
- 已有的字段和形状都没变。写了 `service` 的 Agent 不用改。

**模型服务**

- `docs/protocol.md`：服务要照接口的写法把用量写进答复，没写的不记。数字是估的，在答复头写 `x-coda-usage: estimated`，Coda 就不记。

**Coda 自带协议**

- `docs/coda-protocols.md` 跟上后端：`coda/usage@1` 的 `buckets` 多一个 `scope: 'friend'`，读好友用了本机哪些模型服务，`spec.capabilities.friendScope` 为 `true` 才有。

## 6.114.0 — 2027-01-01

提问卡：Agent 自带的提问能收答案之外的补充，流程的人工任务能带一组题目。稳定面未变，新增的都可选，旧插件和旧流程不受影响。

**Agent 接入协议**

- `elicitation/create` 表单的参数可带 `_meta.coda.supplement`，声明答案之外还收得下什么：`{}` 收一段文字，`{"images": true}` 另收图片内容。用户有补充时，`accept` 的结果在同一个键里带回 ACP 内容块。形状见新增的 `schemas/agent/elicitation-supplement.json`。
- `decline` 结果的 `_meta.coda.reason` 除了宿主拦下表单，也用来带用户不答时写的原因。已经把它交给模型的插件不用改。

**流程方言**

- 人工任务新增 `<coda:questions value="=…" />`：任务打开时读出一组题目，单选、多选或填文字，选项可带说明、推荐标记和图片。形状见新增的 `workflow/questions.json`，导出 `CODA_QUESTIONS` 与 `questionsProblem(questions, where)`。
- 流程从 `=<任务>.answers` 按题读答案。

## 6.113.0 — 2027-01-01

Agent 可以在一轮当中报出用量，供 Coda 实时显示。稳定面未变。

**Agent 接入协议**

- `session/update` 的 `session_info_update` 可带 `_meta.coda.liveUsage`：这个会话已经用掉、还没随任何批量上报交出的总数。值的形状见新增的 `schemas/agent/live-usage.json`，引用 `prompt-usage.json`，或为 `null`；没有这个键表示这条更新没说，手里的不动。只认 Coda 打开的那个会话。
- 后一个整个替换前一个。只供显示，不入账：`session/prompt` 的答复与错误、`_coda/wait` 三处批量上报照旧要报全。
- 三处批量上报入账多少，Coda 就在同一步从实时数里减去多少，所以「已入账加实时」的总数不因入账而变；Agent 每交出一批，紧接着再报一次此刻准确的总数或 `null`。Agent 进程退出或连接没了，整份丢掉。
- 没带 `at` 的部分按 Coda 收到的时刻算时段；跨了 UTC 10 分钟时，实时与批量两处都要带 `at`。
- `client-capabilities.json`：`_meta.coda` 新增 `liveUsage`（对象，通常为 `{}`）。Coda 没声明时 Agent 不发。
- 走 `session/update` 而不另开通知方法：借用经过的旧版中转只放行固定的方法名，新方法会让会话卡住。
- 新增向量 `vectors/live-usage.json`：值的收与拒，以及一串消息过后手里应剩的实时数，含只交出一部分的情形。
- 文档：`docs/agent-protocol.md` 新增「实时用量」一节。

## 6.112.0 — 2027-01-01

`principal` 多一个来源：本机会话的归属。类型与稳定面未变。

- 会话调插件工具、会话发布事件时，`ctx.caller.principal` 由宿主按会话归属现算（API Level 117 起），与这一轮由谁引起无关。它只说明会话归谁，不代表本人发了这一轮或刚同意过。
- 不变：只由宿主填写、不接受自报、不跨机转述；原生客户端与页面的入口按请求自带的人证另验。
- **兼容**：插件离不开这一语义的，`engines.coda` 写到至少 117。

## 6.111.0 — 2026-12-31

Agent 报的用量可以说明是什么时候用掉的，失败的轮次和一轮之外的处理也能报。稳定面未变。

**Agent 接入协议**

- `prompt-usage.json`：`breakdown` 每项可带 `at`（ISO 8601，时区写 `Z` 或带冒号的 `±HH:MM`），Coda 把这些 token 记进那个时刻所在的 UTC 10 分钟；没带的记在结束时，读不出的当没带，不影响这份用量，所以 schema 不校验它。
- `session/prompt` 的 JSON-RPC 错误可在 `error.data._meta.coda.usage` 带失败前用掉的 token，与 `failure` 并列。只计 Token，不计回合。
- `_coda/wait` 可带 `usage`，由让这一项离开 `handling` 的那条报告带上；没有这样的报告可带时，用一个没用过的 `waitId` 第一次就报 `done` 带上，它不登记。只计 Token，不计回合。不合格式只丢用量，不影响这条报告，`wait.json` 不校验它。
- 改正 `breakdown` 每项必须有 `model` 的说法：每项要么只写 `model`（未分层的标签），要么写 `service`、`asked`、`served` 中的至少一样；顶层可写 `service`、`asked`。Coda 早已这样收，schema 与正文现在跟上。`service` 可带查询参数，Coda 不留；参数名不能是 `id`、`kind`、`options`。同一身份（不再只按 `model`）的核心计数合计不超过安全整数上限。

**兼容**：三处新增都可选，老格式照旧有效，旧 Coda 忽略它不认识的键（失败与一轮之外的用量在旧 Coda 上不入账）。`service`、`asked`、`served` 以前在 schema 里是不校验的未知键，现在校验。与 `model` 混用或格式不对的不再通过，Coda 本来就整份丢弃这样的用量；Coda 收的，这里都照旧通过。

## 6.110.0 — 2026-12-29

环境只认显式挂载：什么能挂、怎么挂、怎么移除，定时怎么写，多仓的改动怎么报，流程按环境归属。稳定面未变。

**环境（`coda/work-environment@4`）**

- `sources` 加第四种问法 `{environmentId, kinds}`，`kinds` 是 `directory`、`repository`、`installed-plugin`、`shared-plugin`、`builtin` 中的几个。答的每行带 `kind`、`repeatable` 和按类别的字段。`{}`、`{path}`、`{id}` 三种旧问法的输入与回包不变，旧的行没有 `kind`。
- 实例可以带 `source`：从哪个候选来，供持有机 `write` 时重验。以前存下的实例没有它，照常有效。`source` 不是对象的（旧草稿自带的扩展键）照收照存，只有对象才按来源核对。带 `kind` 的行，草稿必带 `source`，`kind` 与各重验字段同这一行；旧的行不受约束。
- 草稿只有结构上的默认值，`required` 而没有值的项（如 `timer` 的 `flow`）先补填再 `write`。`repeatable:false` 的同层去重：`installed-plugin` 按插件 ID，`shared-plugin` 按 `(providerMachineId, grantRef)`。
- `write` 可以增装和移除本层的任何实例。不能移除时拒绝 `instance_in_use`，`effects` 恒为 `none`，`details` 是 `{instanceId, blockers[]}`，说的必须是这次从旧 `revision` 的实例集合里移除的那个。`remove`、`environment_in_use` 与访客的 `contents` 不变。
- `environmentCallProblem` 相应核对：回的行与问法相符、草稿的来源与所在的行相同、`instance_in_use` 只答更新一层的 `write` 且说的是这次移除的实例。
- 类型：`Refusal` 的 `code` 改为已知的几种，`instance_in_use` 必有 `effects:'none'` 与 `details`；不认识的用新的 `UnknownRefusal`。新增 `SourcesExchange`、`SourcesResult`，`sources` 每种问法对应自己的回包。

**定时**

- 新增 `@coda-console/protocol/timer`（`timer.mjs`、`timer.d.mts`）：`formatTimerTarget`、`parseTimerTarget`、`timerTargetProblem`、`timerCycleProblem`。目标是 `[实例 ID, 流程名]` 的紧凑 JSON 文本，周期与 `timeCycle` 字面量同一条规则、同一份实现，另须以 `R/` 开头、不留空白。间隔太长、算不出日期的（如 `R/P500000Y`），两处都给出说明，不再抛错。向量 `timer-target`。

**流程方言**

- 删去 `startEvent` 的 `coda:scope`。`timeCycle` 照常读取和检查，从此只是挂定时时的建议周期。
- `callActivity` 加 `coda:instance`，动作 `hook-joiners`、`run-workflows`、`fast-forward-repo` 加可选参数 `instance`：按环境里的仓实例指目标仓，与 `project` 只能写一个，其余要求相同。`callActivity` 用 `coda:instance` 而不写 `coda:commit` 时，取当前工作区里那个仓冻结的提交，没有 `origin` 的本地仓也能用。`project` 的写法不变。
- 动作参数二选一的依赖都没写时，报错两个都列出：`run-workflows` 的 `expectedOptions` 须写 `project 或 instance、only`。
- `session-environment-changes` 的清单升到第 2 版：新增 `workflow/environment-changes-v2.json`、`CODA_ENVIRONMENT_CHANGES_V2`、`environmentChangesV2Problem` 和向量 `environment-changes-v2`。成员是环境里的仓实例，没有入口，交付资格放在 `delivery`；`repo` 是规范的仓库身份，没有可用的远端 `origin` 是 null，有净改动时因 `NO_REMOTE` 挡住；不收 `local-project:`、带凭据的地址和宿主路径。`mount` 不收 Windows 盘符，重复与嵌套按 Unicode 大小写折叠判（`Σ` 与 `ς`、`ß` 与 `ss` 也算相同）。第 1 版的文件与两个导出原样保留，用来读历史运行。

**流程与运行**

- 新增 `coda/workflow@2`（`WORKFLOW_V2_PROTOCOL`）与 `coda/workflow-run@2`（`WORKFLOW_RUN_V2_PROTOCOL`），宿主登记，不进 `CORE_PROTOCOLS`。向量 `workflow-v2`。
- 对象地址 `coda://coda.workflow/workflow/<ID>`、`coda://coda.workflow/run/<ID>` 同时认 `@1` 与 `@2`：`BUILTIN_TYPES` 各加一个 Trait，`recordOf` 两版都给得出记录。向量 `address` 随之更新。

**兼容**

- 写了 `coda:scope` 的流程，升级后整份按「有无法识别的内容」拒绝：先删掉它，再升级协议包。
- 6.109.0 及以前的方言不认 `coda:instance` 和动作参数 `instance`；读第 1 版清单的脚本要改读第 2 版。
- 6.109.0 及以前的后端拒绝 `{environmentId, kinds}`，对增装或卸载挂载以外的实例答 `unsupported`。
- 旧引用 `coda://workflow-runs/<ID>` 读出的 `protocol` 仍是 `coda/workflow-run@1`，不变；它的 `address` 经 `recordOf` 对 `@1`、`@2` 都给得出记录。要认 `@2` 的入口按 `address` 判，不要拿 `protocol` 与 `coda/workflow-run@2` 相比。

## 6.109.0 — 2026-12-29

插件视图可以声明页面要用的设备权限。新增可选字段，稳定面未变。

- `contributes.views` 的每项加可选的 `permissions`：这个视图的页面要用的设备权限，现在只有 `microphone`。写时须是非空、不重复的数组；按视图分别声明，不写就是不要任何设备权限。
- 这里只定清单形状，向用户询问与放行由 Coda 后端和客户端另行接上。
- **兼容**：6.108.0 及以前的校验不收 `permissions`，用到它的插件须装在已升级到这一版协议的 Coda 上。

## 6.108.0 — 2026-12-29

没声明 `compact` 的 Agent，Coda 用它自带的 `/compact` 命令请它压缩上下文。新增可选声明，稳定面未变。

- Agent 能力 `_meta.coda` 加可选的 `compactCommand`（布尔）：`false` 表示 Coda 不替用户发它的 `/compact` 命令，给有这个命令、但不报 `compaction_update` 的 Agent 用。不写时照常发。
- 用量里的 `lastRequestAt`、`contextTokens`、`compactedAt`，这样压缩的 Agent 没报时由 Coda 补上，所以它不带 `_meta.coda` 时事实 `usage` 也可能不为 `null`，见 `docs/agent-protocol.md`「Coda 补的用量数据」。
- **兼容**：6.107.0 及以前的校验放过不认识的能力键，早于这项支持的 Coda 不读它，也不发这条命令。

## 6.107.0 — 2026-12-29

流程可以声明自己在目录中是否启用。新增可选属性，稳定面未变。

- 流程属性 `coda:enabled`：按它决定该流程在目录中是否启用：`true`、`false`，或插件的一项设置 `=vars.<插件>.<设置>`（如 `=vars.composer.developmentWorkflows`；列出或启动流程前还没有运行，别的都读不到，所以只收这种写法），不写为启用。
- **兼容**：6.106.0 及以前的方言不认这个属性，带它的流程整份按「有无法识别的内容」拒绝。插件要等支持它的 Coda Level 并写进 `engines.coda` 后才能用。

## 6.106.0 — 2026-12-28

资源从 Coda 登录可以有几种方式供人选。全是新增的可选项，稳定面未变。

- `coda/resource@1` 的 `spec.signIn` 加可选的 `methods`：2–5 项 `{ id, title, note? }`。`id` 不得重复，由 Coda 在写入时查，`resourceRecordsProblem` 同样查。不写的记录含义不变。
- 操作 `sign-in` 的输入加可选的 `method`：所选方式的 `id`。不带时由命令取默认的一种。目标记录没有列出的 `method`（含没写 `methods` 的记录），持有机须在交给命令之前以 `invalid_input` 拒绝。
- **兼容**：6.105.0 及以前的校验不收这两个键，插件要等支持它们的 Coda Level 并写进 `engines.coda` 后才能用。空间里还没有升级的机器不收带 `methods` 的副本，在那台上看不到这条资源类型和它的额度，升级后恢复。先升级各台的 Coda，再更新写 `methods` 的插件。

## 6.105.0 — 2026-12-27

对象有了统一的地址写法，协议定义的三套能力声明可以合写成一个 `capabilities`。全是新增，稳定面（`stable/`）没有改动；后端与客户端尚未接上。

- 新增 `@coda-console/protocol/address`（`address.mjs`、`address.d.mts`，纯函数、零依赖）：对称对象地址 `coda://<发布者.模块>/<类型>/<ID>[?参数]`，只有一种写法，`formatAddress(parseAddress(x)) === x`；参数只能用 `appendParameters` 追加。`decodeReference` 新旧引用都收，插件的旧记录只查 `createRegistrations(holder, entries)` 给出的持有机登记，插件自定义复数名经 `protocolForPlural` 换成协议名后同样查它，记录 ID 可以不是 UUID、区分大小写；另有 `recordOf`，以及只供审计显示的 `decodeScope`。见[对象地址](docs/protocol.md#对象地址)。
- 内置类型表 `BUILTIN_TYPES` 共 26 种，发布者都是 `coda`：`session/{thread,external}`、`agent/{instance,gateway,sandbox,runtime,runtime-gateway,quota}`（`gateway` 已退役）、`model/{source,receiver}`、`workflow/{workflow,run,group}`、`run/run`、`card/card`、`project/project`、`environment/{environment,external}`、`machine/{machine,inbox}`、`plugin/shared`、`resource/{type,sample}`、`access/{grant-book,share-receiver}`、`composer/composer`。没有地址的协议列在 `UNADDRESSABLE`。
- 协议定义新增可选键 `capabilities`：能力写一次，给 `plugin`、`owner`、`friend` 哪个受众在 `audiences` 里写明，每种受众至多 50 项。见[统一的能力声明](docs/protocol.md#统一的能力声明)。
- 新增 `@coda-console/protocol/capabilities`（`./protocol` 也导出同一组函数）在输入边界归一两种写法：`normalizeCapabilities` 读成按受众分开的行，`loadDefinition` 装载后只留 `capabilityRows`，查找用 `capabilitiesFor`、`capabilityFor`，都要给受众。
- `permissions`、`resourceCapabilities`、`friendCapabilities` 照旧可用，但不能与 `capabilities` 混写；本包自带的定义仍是旧写法。发给只认旧键的机器时，用 `olderDefinition` 做出站投影，归一结果不变。
- **兼容**：6.104.0 及以前的校验不收 `capabilities`，插件要等支持它的 Coda Level 并写进 `engines.coda` 后才能用。
- 新增跨语言测试向量 `address`、`address-failures`，以及只供 JS 用的 `capabilities`，各带 schema。

## 6.104.0 — 2026-12-27

好友授权的资源可以是语音合成服务。插件写法、稳定面不变。

- `coda/resource-grant@1` 的 `resource.kind`、`coda/share-receiver@1` 与会话消息引用的 `target.kind`，可用的宿主原生模型接口名加 `openai-speech`；`id` 照旧须是小写 UUID，`gemini-generate` 等其余不带 `@N` 的名字照旧拒绝。
- **兼容风险**：按旧 schema 校验授权簿的旧后端，读到一份 `openai-speech` 的授权会判整本不合法。签出这种授权的机器不要再退回旧版。

## 6.103.0 — 2026-12-26

协议包收录后端已有的三个视图贡献点的 schema，供提供方像登记 `composerModes` 一样从 `SCHEMAS` 按文件名引用。插件写法、校验规则、API Level 和稳定面不变。

- `contributes.fileViewers`（`file-viewers.json`）、`contributes.directoryViews`（`directory-views.json`）、`contributes.settingsFloat`（`settings-float.json`）分别用于文件预览、目录聚合与设置浮窗。
- 三项仍由 `contributionProblem` 在整份清单中校验视图引用，均不加入通用清单 `plugin.json` 或 `TYPES`。

## 6.102.0 — 2026-12-26

插件可以给文件菜单增加由自己视图处理的动作。全是新增，稳定面未变（`contributes.fileActions` 暂不进 `stable/manifest.json`）。

- 新增清单通用键 `contributes.fileActions`（`schemas/plugin/file-actions.json`），至多 10 项：文件的右键、长按与预览菜单里的单次动作，不改变单点默认预览，也不记为默认打开方式。
- 每项必填 `id`（不重复）、`view`（本插件 `contributes.views` 里的视图 ID）、`suffixes`（1–20 个小写文件名后缀，单段或两段，不带前导点，如 `md`、`board.json`）；可选 `title`、`icon`、`needs`（`path`、`write`）。
- `plugin.d.mts` 新增 `PluginFileAction`，`ManifestContributions` 加可选的 `fileActions`。
- 这里只定清单形状，菜单与打开行为由 Coda 宿主和客户端另行接上。

## 6.101.0 — 2026-12-26

新环境界面的接口：后端与 Mac、iPhone 客户端照同一份定义和样例对接。全是新增，`coda/work-environment@3` 与旧请求、旧应答的形状不变，稳定面未变。

- 新增 `coda/work-environment@4`（`WORK_ENVIRONMENT_V4_PROTOCOL`、`schemas/protocol/v1/work-environment-v4.json`）：`list`、`contents`、`act`、`write`、`remove`、`write-secrets`、`sources`。访客只能调 `contents`，回包是独立、封闭的一份。
- `submissions` 新增环境开场：`defaultTarget:{kind:"thread",open:true,environmentId,answers}`，不能同时带旧目标的字段；记录的结果可带 `environment`、`workspace` 与 `details:{parameter,field}`。
- 会话行与详情新增可选的 `environment`、`workspace`。行里是封闭的 `{id,name}`、`{id,state}`；`values`、`fields`、`mounts`、`error`、`retryCommandId` 只在详情里（`threadDetail`）。详情的 `environment.fields` 列出会话中途能改的几项，改动沿用现有的设置入口。
- 环境会话重试与原有会话同义：`requestId` 用详情的 `operation.requestId` 选中失败的写入，`commandId` 原样用持有机给的 `workspace.retryCommandId`。
- `http.json` 的 `thread-detail` 补登记可选、可为 null 的 `operation`（`requestId`、`stage`，其余不限制）。这是线上已有的字段，不是新行为。详情带 `workspace.retryCommandId` 时必须同时有 `operation.requestId`，且能原样用在重试请求里。
- `access-grants` 新增可选的 `environmentGrants`、`environmentInvites`；快照与变化登记了访客的 `access`，其中 `environments` 是新增的。
- `http.json` 登记了已有的入口：`access-invite-create`、`access-invite-cancel`、`access-grant-revoke`、`access-claim`，前后两个新增环境的形状；`environment-calls`、`environment-visitor-contents` 是 `POST /v1/calls` 上的新调用。没有新路由。
- 错误体登记了可选的 `details`；`environment_in_use` 恒带最新的删除阻挡。
- 环境变了用变化流已有的 `records["coda/work-environment@4"]` 通知，没有加字段。
- 带 `threadId` 读历史时，环境开场的记录与原有首投一样，只接受成功且会话相同的。
- 新增 `environmentCallProblem`（核对整个回包，外层也封闭）、类型 `@coda-console/protocol/types/work-environment-v4` 和共用向量 `work-environment-v4`。

## 6.100.0 — 2026-12-26

触发挂点时可以说清这次改动从哪里到哪里。全是新增的可选参数，稳定面未变。

- 流程动作 `hook-joiners`、`run-workflows` 新增可选参数 `before`（`requires` `commit`，前者另要 `hook`）：这次改动的起点提交，`commit` 是终点。写了它，宿主按这次改动求各流程的触发条件（`trigger:when`），不用跑的不列出、不启动。
- 两个动作新增可选参数 `pr`（`requires` `before`）：这次改动的 PR，`{ number, url, base, head }`，同 `event.pr`。写了 `before` 而不写 `pr`，就是没有 PR。
- 不写 `before` 时一切照旧。宿主另行接上，接上之前不要在流程里写。

## 6.99.0 — 2026-12-25

外部会话可以引用回复、@、撤回与表情回应。全是新增的可选项，协议定义是内部面，稳定面未变。

- `coda/session@1` 的 `read`：输入的 `accept` 另收 `"interactions"`。要了它，结果才可以带 `interactions: { reply?, mention?, recall?, reactions? }`，消息上才可以带 `quote`、`recalled`、`reactions`，`about` 里才可以带 `reactions`。没要就绝不给，结果仍合旧版 schema。
- `post`：输入另收 `about`（撤回、回应、取消回应）。带它时 `text` 是空串，不能有 `parts`、`replyTo`、`mentions`；不带它时输入的规矩不变。不收的 `unsupported`，目标不对的 `invalid_input`，都是 `effects: "none"`。
- 新增共用向量 `session-interactions`。

## 6.98.0 — 2026-12-25

具名进程可以跨代接回和停止。`plugin.d.mts` 只新增类型声明，执行在宿主（API Level 105）；是内部面新增，稳定面未变。

- 模块的 `coda` 对象加可选成员 `processes`（`NamedProcesses`）：`get(name)` 返回本插件清单 `contributes.processes` 里还在跑的进程（`NamedProcess`：`name`、`tag`、`exited`、`stop()`），没在跑返回 `null`，只读。插件用 `typeof coda.processes?.get === 'function'` 检测。
- `stop()` 停的是这次 `get` 到的实例（整个进程组），完成后才释放名字，幂等，不碰后来者。`exited` 在本后端仍持有子进程时给真实退出码，否则是 `{ code: null, signal: null }`。
- `SpawnOptions` 加 `tag`：只能和 `name` 一起用，非空，至多 256 个 UTF-8 字节，不含控制字符。
- `onDispose` 的注释写明：模块收尾不停具名进程，卸载插件时宿主才停。

## 6.97.0 — 2026-12-25

读外部会话时能问这个对话收哪些附件。全是新增的可选项，协议定义是内部面，稳定面未变。

- `coda/session@1` 的 `read`：输入的 `accept` 另收 `"attachments"`，可与 `"reference"` 同时写。要了它，结果才可以带 `attachments: { types, maxSize, maxCount }`，说 `post` 收 `image`、`video`、`file` 中哪几种、单个多大、一条最多几个；要了而没有就是不收。没要就绝不给，结果仍合旧版 schema。
- 语音仍看 `status.accepts.audio`；`status`、媒体片段、`post` 的输入与失败码都没变。
- 新增共用向量 `session-attachments`。

## 6.96.0 — 2026-12-24

加入挂点时可以写触发条件：`<coda:join hook="check" trigger:when="=event.repo = source.repo" />`，根元素声明 `xmlns:trigger="https://coda.pub/schema/trigger/1.0"`。目前宿主只检查和读出，不按它决定跑不跑；没写就是要跑；更早的 Coda 会忽略它。写法与出错规则见 README 的「触发条件」。流程方言是内部面，`coda:` 的写法没有变，稳定面未变。

- 条件是一个 FEEL 表达式，只能读 `event`（`hook`、`repo`、`from`、`to`、`files`、`defaultBranch`、`pr`）与 `source`（`repo`），由新增的 `workflow/trigger.json` 定义（`CODA_TRIGGER_FACTS`）。事实只能按字段读：`event`、`source`、`event.pr` 不能整个当值用（`event.pr` 可以直接和 `null` 比较），「.字段」只能从 `event`、`source` 开始。
- `readWorkflow` 检查这个命名空间：写错位置、别的属性、不认识的名字与字段、每次算结果会变的函数、内置函数收到不对的参数算不出结果、试算结果不是 true 或 false，都报错。这个命名空间以前写什么都放过，别的命名空间照旧不管。
- `@coda-console/protocol/workflow` 新增 `joinCondition(join)`（取条件原文）、`triggerOutcome(condition, { event, source })`（答要跑、不跑、出错和原因）与 `TRIGGER_NAMESPACE`。

## 6.95.0 — 2026-12-24

模块的 `coda` 对象加试行成员 `onDispose(fn)`：插件登记自建资源（定时器、文件监听、数据库句柄等）的清理，激活失败和模块正常停下时由宿主执行。只新增类型声明，执行在宿主；是内部面新增，稳定面未变。

## 6.94.0 — 2026-12-24

在好友对话里用 @ 把一样东西发给好友所需的格式。全是新增，没有字段变成必填；协议定义是内部面，稳定面未变。

- `friendCapabilities.<能力>` 加可选的 `give`：`{ agents, open?: { view, label }, note? }`。`open` 与 `agents: true` 至少有一个；一个种类至多一项能力写它，由 `definitionProblem` 查。更早的校验不收这个键，写了它的插件须提高 `engines.coda`。
- `coda/session@1`：消息与 `post` 的输入放行 `reference` 片段，`read` 的输入加可选 `accept`（目前只有 `"reference"`）。读的一方没要就只给文字，结果仍合旧版 schema。`status.accepts` 未改。
- `coda/resource-grant@1`：受让方的格式另收 `{ kind: "group", key: "grp:…" }`，目前只保证读得进、留得住，不表示可以放行；`issue` 仍只收 `rootAuthor`。
- 新增 `coda/share-receiver@1`（`SHARE_RECEIVER_PROTOCOL`、`schemas/protocol/v1/share-receiver.json`）：每台机器一条，由宿主写，`list` 列出收到的分享，`state` 按签发人与目标答 `active`、`stopped`、`unknown`。
- 新增共用向量 `friend-share`；`friend-resource-grant` 加 `give`、群受让方的样例与完整定义 `remote-browser/browser@1`。

## 6.93.0 — 2026-12-23

插件清单根新增可选字段 `requires`，列出安装机器必须自己实现的协议。它不授予调用权限，与 `uses` 独立。协议包只校验清单形状，本机是否实现由支持 `requires` 的 Coda 判断，更早的 Coda 不会据此拦截安装。稳定面新增 `requires[]`，`stable/manifest.json` 的 revision 升至 17。

## 6.92.0 — 2026-12-23

环境只有一种：机器、分组（原来的 Tag）、目录、无目录环境合成同一种记录 `coda/work-environment@3`，由宿主持有、计算和写入。`@2` 与每机一条的锚点删去。协议定义是内部面，删改升次版本，稳定面未变。会话、草稿、待发消息、提交与推送里的 `@1`、`@2` 引用照收。

- 不兼容：新增 `coda/work-environment@3`（`WORK_ENVIRONMENT_PROTOCOL`、`schemas/protocol/v1/work-environment.json`），删去 `coda/work-environment@2`（`WORK_ENVIRONMENT_V2_PROTOCOL`）与 `coda/environment-manager@1`（`ENVIRONMENT_MANAGER_PROTOCOL`）。spec 是 `{name, icon?, config?, mounts?, origin?, legacy?, local?}`：`config.plugins` 往下继承，`config.execution` 是 `@2` 的执行定义；`fileSource`、`capabilities.mode`、草稿与 `publication` 去掉。
- `@3` 的操作是 `get`、`save`、`set-plugin`、`mount`、`unmount`、`create`、`remove`、`bind`、`configure`。写操作都回修订号，去重用信封的 `requestId`。`admit` 不再是协议操作，准入由宿主自己判断。
- `get(manage)` 给出父环境、下面挂的东西和每个插件现在的开关与来源；加 `plugin` 只读一个插件的设置值与来源，密文只给是否已设。`get(use)` 的无席位环境不再带脱敏 spec，改给名字与状态。
- 快照与变化加 `environments` 区段（`environmentRow`），一次给出整台机器的树；`projects[]` 每行加 `environment` 与 `plugins`。不兼容：删去 `health.environmentManager`，有没有 `environments` 区段就是认不认 `@3`。
- `client/common.schema.json` 新增 `environmentRow`、`environmentRecordRef`、`environmentBelow`、`environmentPlugins`；`workEnvironmentRef` 另收 `@3`。
- 新增 `sameWorkEnvironment(a, b, legacy)`：`@2` 等同 ID 相同的 `@3`，`@1` 按旧编号对照。各校验函数比较归属时用同一规则，可信上下文可带 `legacy`。
- 不兼容：`workEnvironmentV2RecordProblem` 改名 `workEnvironmentRecordProblem`，查 `@3`；`effectiveEnvironment`、`environmentSizeProblem`、`environmentApproval` 改收 `@3` 的整份 spec。
- 读配方产出 `@3` 定义。新导入由客户端拆开交给父环境的 `create`，拉取原样 `save`；定义不能改挂载、往下继承的插件配置与旧编号。
- 文档写明宿主那几份协议的约定：`tags`、`disabledPlugins` 废弃恒空，`create-project` 可带 `plugins`，`plugin-contributions` 的插件带 `from`。

## 6.91.0 — 2026-12-22

清掉旧版工作环境 `coda/work-environment@1`。后端主干已只认 `@2`，不再读写 `@1` 记录，客户端也不再用它；已发出的后端与插件各自钉着旧版协议包，不受影响。协议定义是内部面，删改升次版本，稳定面未变。会话、草稿、提交与推送里的 `@1` 引用照收，旧会话仍能打开。

- 不兼容：删去 `coda/work-environment@1` 的定义（`WORK_ENVIRONMENT_PROTOCOL`、`schemas/protocol/v1/work-environment.json`）、`workEnvironmentRecordProblem`、`migrateEnvironment`，以及 `client/common.schema.json` 里只为它写的 `environmentSpec`、`environmentStatus`、`workEnvironmentV1Ref`、`environmentRow`、`presetEnvironmentRow` 等。后端与客户端都没有调用方；环境插件里的旧迁移代码仍引用 `migrateEnvironment`，它钉着自己的协议版本，升依赖前先删那段代码。
- 不兼容：`work-environments` 只剩 `read-blueprint` 与 `set-environment-secrets`，`list`、`get`、`configure`、`import`、`refresh`、`approve`、`bind`、`restore` 八个 `@1` 操作删去；`workEnvironmentCallProblem` 的可信上下文只剩 `holder`、`workEnvironment` 与 `current`，不再收 `fresh`。这些操作后端已撤，客户端不再调用。
- 不兼容：`coda/environment-manager@1` 的 `migrate` 删去迁移 `@1` 的输入（`environmentId`、`revision`、`spec`、`status`），只收 `{requestId, project}`。旧输入已没有实现，本机编排不再发它。
- 不兼容：`localSealedExecutionProblem` 的 `environment` 改为 `{state, minimumIsolation, requires?}`，形状同 `@2`，不再核对环境引用与 `workEnvironment` 归属。唯一的调用方是后端，随升依赖一起改。
- `GET /v1/health` 的契约删去 `workEnvironments`、`workEnvironmentPlugins`、`workEnvironmentSwitching`、`workEnvironmentBlueprints`、`workEnvironmentPresets`，环境能力看 `environmentManager`。旧后端多发这些字段不算错。
- 成品席位会话的读法以列表版本为准：`health.listing >= 3` 可用第 3 版，旧后端的 `listing: 2` 加 `workEnvironmentPresets: true` 也按可用处理，见 `client/README.md` 的「第 3 版的使用条件」。
- 成品席位的使用态黑盒、授权禁授范围、槽位物化等仍有效的规则移到 `docs/protocol.md` 的 `coda/work-environment@2` 一节。

## 6.90.0 — 2026-12-22

- `coda/work-environment@2` 的 `get(manage)` 结果多一个可选字段 `seatAgents`：本机每个 Agent 一项，写明名称、模型与强度，以及对各成品席位能否选用、不能选的原因。由宿主附上，使用态不给，已有字段不变。向量见 `vectors/work-environment.json` 的 `seatAgents`。

## 6.89.1 — 2026-12-22

- `definitionProblem` 与 `ownedProtocolsProblem` 查完一份定义就释放其中的 schema 与编译出的校验函数。原先它们一直留在进程级 Ajv 里，后端每轮重读插件商店都会多留一份。查的规则与说法不变。

## 6.89.0 — 2026-12-22

- 环境锚点的 `migrate` 多一种输入 `{requestId, project: {id, name, kind}}`，本机编排逐个登记目录型环境，`kind` 为 `directory` 或 `composition`。与迁移 @1 的输入二选一，旧输入与结果不变。

## 6.88.0 — 2026-12-22

- 客户端契约补上 `GET /v1/access/grants`（`access-grants`），回包可带 `unmigrated`：没能并入资源授权账的访客授权，附四种原因与能否修复。新增本机机主原生的机器操作 `repair-access-grant`（`access-grant-repair`），按 `sourceId` 幂等、带期望修订，用新 ID 重新发放。`coda/resource-grant@1` 未改。

## 6.87.0 — 2026-12-21

- 环境锚点增加可续做的 `migrate` 与新建初态，使用态可带来源 ID。共享 @1 转换与 @2 有效定义派生，修正席位只列一类工具时另一类的缺省范围。补齐拉取配方、本人恢复与只写密文的客户端契约。

## 6.86.0 — 2026-12-21

- 好友封装跨机验收允许签发时间超前或答复早于请求至多 5 秒。证书、到期和 30 秒寿命上限不变。补充宿主验收上下文、重启防重放条件及跨钟向量。

## 6.85.0 — 2026-12-21

- 新增 `coda/agent-sandbox@1`（`AGENT_SANDBOX_PROTOCOL`），由宿主登记。出借机用同一协议描述内置 MCP 和外部插件的沙箱、就绪状态与机主放行情况，提供复检和本人初始化操作。

## 6.84.0 — 2026-12-21

- 删除插件清单根字段 `optionalExtensionDependencies`。该字段未列入稳定面。

## 6.83.0 — 2026-12-20

- 插件清单根新增 `optionalExtensionDependencies`。可选依赖已安装且就绪时向依赖方进程提供当前版本目录，缺席不阻挡安装、更新或加载，只提供文件；重复项和非法 ID 由 schema 拒绝，同依赖重复与自依赖由宿主判定。

## 6.82.0 — 2026-12-20

- 更新目录封装助手好友事务的插件 TypeScript 类型。`messages` 的 `scope.operations` 表示本次调用的宿主操作上限，结果的 `allowed` 使用操作名数组并要求为该上限的子集；`messages` 本身不产生提交。移除 `apply` scope 的 `userSubmission`。线上格式、schema、向量和运行时代码不变。

## 6.81.0 — 2026-12-20

- [目录封装助手好友接入 v1](docs/friend-packaged-access-v1.md) 删除 `checkTarget`，取消默认完整档，调用方须显式指定档位。澄清发现答复的 `supported` 恒为 false，不作使用门禁，以及 `open` 的最近 64 条上限与 `refresh` 的增量游标。线上格式、向量数据和稳定面不变。
- 补全插件 `views.register` 的类型。提供方至少实现 `open` 或 `transact` 之一。同步事务支持 `apply`、`receipt`（API Level 91 起）和只读 `messages`（API Level 92 起）。未识别的动作必须返回 `{ error: 'unsupported' }`，不得写入。

## 6.80.0 — 2026-12-19

- [目录封装助手好友接入 v1](docs/friend-packaged-access-v1.md) 的 incoming-use、accept-use 只解 Forward，解码和验使用封套须显式指定完整档。`checkArrival` 与 `checkRelay` 按实际流验封套，A 在 `checkRelay` 后用 `checkUseTarget` 核原行的主体、提供方根、轮次、持有机、授权 ID 和代次，无需远端好友通道事实。旧校验器沿用默认档位，发现封套的到达与转送校验忽略调用方的档位。
- 新增 [apply 与 open 四跳向量](vectors/friend-packaged-use-v1.json)。发现仍为 `discovery/2`。记录、流名、签名域及稳定面不变，未启用运行时。

## 6.79.0 — 2026-12-19

- [目录封装助手好友接入 v1](docs/friend-packaged-access-v1.md) 的发现档由 `discovery/1` 换成 `discovery/2`。记录、流名、子协议 `friend-packaged-access/1` 与 `v=1` 不变。`discovery/1` 不再是合法 profile，解码即拒；完整档照旧拒 unsupported。不自动降档，不与旧档并行。
- 删除提示层：`Hint`、`HintAck`、网关记录的 `hint` 流、`coda:packaged-hint:1` 签名域、`checkHint`、Hint 的 60 秒期限，以及 Result 里的 `locate`（`hints`）分支。B 不再终结 locate、不再签答。
- locate 由持有机当场回答。R 把 locate 签给提供方根 P，`b` 仍绑定选定的 B。`checkRequest` 规定只有 locate 能用 P 作受众，discover 与 use 不能。B 把同一封套原样交给本空间至多 16 台候选 A，`acceptAddress` 与 accept-discovery 都收 locate，同一查询串。每台 A 以 `checkRelay` 核过、确对 R 开放了助手才签新增的 `Located`（新签名域 `coda:packaged-located:1`，绑定 requestHash 与 P 签发的 aCert，iat 到 exp 须落在请求与 aCert 的有效期之内）。B 只把有效答复放进不签名的 `Gathered`（至多 16 份，没有其他字段）回 C。新增 `checkLocated(located,request,now)` 与 `checkGathered(gathered,request,now)`：两者都先核原请求的签名、时效、动作（locate）与档（`discovery/2`），空结果也不例外；同一 a 重复、错请求摘要、伪造或替换的答复整份拒绝。
- `checkArrival` 的上下文参数 `audience` 改名 `b`，不再只收 locate：它在网关转送 locate 或 discover 之前核通道、轮次与 Owner。`checkRelay` 新增 `roundId`，收 locate（受众须为 p）与 discover（受众须为本机），`b` 须等于 sender。`checkTarget` 对所有动作都要求 accept 流与查询串。
- `discovery/2` 的 Reply 只能是至少一项的 discover 结果：未获授权的 A 回不签名的 Failure，不签空页或 Result.error，B 对 discover 统一回 `unconfirmed`，好友与 D 都分不出没有这台机器、离线还是拒绝；`discovery/2` 的 Failure 不能是 `holder_offline`。
- 同根挑战的 provider 方向改为 B 发起、A 应答（A 须有 friends 网关记录），校验函数不变。成员核验放宽为 B 按本机可见目录事实转发、A 最终裁决，B 不必持续绑定远端成员代次。防重放改为持有机按（本机机钥, r, proofId）消费，B 不消费，B=A 只消费一次。
- 向量：`friend-packaged-access-v1.json` 删 `hint`，locate 改签给 p，`located` 换成 `gathered`，signingText 的 `hint` 换成 `located`，补一条 use 受众为 p 的反例。`friend-packaged-location-v1.json` 的 provider 改为 B→A。`friend-packaged-discovery-v1.json` 全部换为 `discovery/2` 重签，删 `locating`、`discovering`，新增 `gathered`（a 与 b 两台持有机）、`relay.locateSearch`、`relay.reject`、`retired`（6.78.0 原样的旧封套、B 签答复与 Hint），`arrival` 改为网关侧反例。新签样本由 Node 24 生成，并用 Python 规范化与 OpenSSL Ed25519 复核。
- 包内部面删改，按版本规矩升次版本。`stable/` 不变，未登记核心协议。backend、plugins、client 仍锁 6.78.0，迁移另行交付。

## 6.78.0 — 2026-12-18

- [目录封装助手好友接入 v1](docs/friend-packaged-access-v1.md) 新增 B 侧组合校验 `checkArrival(forward,{stream,friend,p,roundId,audience,now})`：在 checkIncoming 与 checkOwner 之上只收 locate 且要求 request.audience 等于本机 B，固定只收 `discovery/1`。B 终结 locate 封套并以本机机钥签答。discover 一律转给 A，B=A 时转给本机 accept-discovery，由 checkRelay 裁决，sender 为本机。宿主与隔离处理器共用。checkRelay 仍只收 discover，A 的 accept-discovery 仍拒 locate。
- 删除导出 `delegationTarget` 与 `checkDelegation`，及其 `subject` 与 `coda:friend-delegation:1` 委托签名。转送地址改用 `acceptAddress(request,holderId)`，只回 `{record,name,method,suffix,search}`，accept 流名与 `?requestHash=` 构造不变，locate 报 binding（原为 invalid）。
- 向量：`friend-packaged-access-v1.json` 删除 `delegation`、`expected.signingText.delegation` 与两条 delegation 反例。`friend-packaged-discovery-v1.json` 新增 `arrival`（须被 B 拒绝的 B=A discover 与 Owner、locate 的 accept 查询串、22 条 B 侧反例）和 5 条 D 侧 locate 答复反例，由 Node 按同一 JCS 与 Ed25519 生成。
- 完整档 `root-lock-revoke-receipt-view/1` 本版暂停，协商只接受 `discovery/1`，提议完整档一律拒 unsupported。start-use、forward-use、incoming-use、accept-use 暂不受理，第 5 刀以封套接回 accept-use；逐请求互认后转送裸 Request 的路径删除，互认只为 Route 选路。宿主须显式传 profile。checkTarget 本版无调用路径，保留给第 5 刀。校验器代码与 schema 不变。
- 转发前持有机门禁改为现行规则：B 在开流前须按当前有效提示，以 (R,P,轮次,B,audience) 精确选出目标 A，无有效提示、已撤回或已失效即拒。
- 记录与 wire schema、委托试行权限组、checkTarget、`DelegatedFriend` 与资源授权向量不变，`stable/` 不变。

## 6.77.0 — 2026-12-18

- [目录封装助手好友接入 v1](docs/friend-packaged-access-v1.md) 的 incoming-discovery 与 accept-discovery 可原样传递 Forward。新增 checkOwner 和持有机 checkRelay，保留单跳委托。A 须先从真实连接独立核实 B 是 P 当前认可的同空间网关，核对成员机钥和 P 签发的有效未撤证书，再以该机钥作为 checkRelay 的 sender。B=A 的本机交接同样须核验。封套路径固定只收 `discovery/1`：两条发现流的 Forward 解码与 checkRelay 内部均不随调用方传入的 profile 放宽，checkRelay 去掉 profile 参数，完整档 Request 与 Owner 即使签名有效也拒 unsupported。B 在写出封套或委托前须过两条路径共用的持有机门禁：受众机钥即真实连接对端机钥，且该机持有 P 签发的有效未撤成员证书，否则写出前拒绝；按提示精确限定目标随第 4 刀恢复。记录与 wire schema 不变。

## 6.76.0 — 2026-12-17

- [目录封装助手好友接入 v1](docs/friend-packaged-access-v1.md) 在原 incoming-discovery 冻结跨根宿主只读互认，在原 manage 冻结机主单行回读。新增仅发现的 `discovery/1`、校验和跨语言向量。记录、流、签名域与稳定面不变，未开通运行时。

## 6.75.0 — 2026-12-17

- `coda/environment-manager@1` 的 `list` 环境行与 `coda/work-environment@2` 的 `get(use)` 无预设分支新增可选 `runtimes`：首投时的 Agent 候选，形状同 `environmentRow` 的 `runtimes`，由宿主按环境的有效要求和运行时就绪状态填写，插件不填；环境非 active 时全部不可用。预设环境（`get(use)` 预设分支、带 presets 的 list 行）照 `presetEnvironmentRow` 不带候选，`manage` 管理态不带。
- 候选定义 `runtimeChoice` 由 `scripts/sync-work-environment-v2.mjs` 从 `client/common.schema.json` 展开引用后复制进各结果 schema 的 `$defs`，测试核对一致。其他字段与操作、`@1`、`stable/` 不变。

## 6.74.0 — 2026-12-17

- 会话首投、会话记录与会话传输里的环境引用 `workEnvironmentRef` 改为同时接受 `coda/work-environment@1` 和 `@2`：成品席位与自由选型的首投目标、提交记录、输入框、会话行与详情、推送载荷。`@1` 引用的行为不变，其他种类（如 `coda/environment-manager@1`）照旧拒绝。
- 新增只收 `@1` 的 `workEnvironmentV1Ref`。`coda/machine@1` 的环境管理操作、`environmentRow`、`presetEnvironmentRow` 与 `localSealedExecutionProblem` 改用它，接受面不变。
- 机主 `/v1/health` 新增可选的封闭对象 `environmentManager`：`{enabled, record?: {kind: "coda/environment-manager@1", id}}`，报告插件环境开关与本机锚点引用。五种状态与客户端分流见 [client/README.md](client/README.md#管理与选择) 的「插件环境锚点」。
- 向量 `work-environment` 新增 `environmentKinds`（接受与拒绝的引用种类），`list`、`get`、`update` 反例补 `@2` 引用。`@1`、`@2`、锚点的定义与操作不变，`stable/` 不变。

## 6.73.0 — 2026-12-17

- 新增 [`coda/work-environment@2`](docs/protocol.md#codawork-environment2) 与锚点种类 [`coda/environment-manager@1`](docs/protocol.md#codaenvironment-manager1)，导出为 `WORK_ENVIRONMENT_V2_PROTOCOL`、`ENVIRONMENT_MANAGER_PROTOCOL`。不进 `CORE_PROTOCOLS`，`local`、`nativeOnly` 等宿主标记由宿主登记时加。
- `@2` 的 spec 只有 `name` 必填，一次定齐文件来源、插件、能力、设置、角色与指令、自带项、席位、导入来源、迁移来源与本机部分；status 是状态、配置是否齐全、草稿摘要与发布结果。密文只声明键名。
- 锚点操作 `list`、`draft`、`save`，`@2` 操作 `get`、`draft`、`save`、`bind`、`configure`、`retire`、`admit`。写操作输入带 `requestId`，`save`、`bind`、`configure`、`retire` 带 `expectedRevision`。除 `admit` 外每个操作各声明一项 `resourceCapabilities`。
- 锚点 `save`、`@2` `save` 与 `get(manage)` 回同一份管理态，密文只回 `{slot,set}`。`get(use)` 分两支：无预设环境给不含本机部分与席位的 spec，预设环境只给席位摘要与默认席位。`save` 给 spec 或草稿二选一，不能混搭。`admit` 的有效定义与记录 spec 同形。
- `bind` 的输入只核形状，点名的席位与槽位是否存在、种类是否相符、密文槽位不可绑定，由实现方按目标记录核对。记录级跨字段规则用新的 `workEnvironmentV2RecordProblem` 检查。
- `coda/work-environment@1` 及其客户端生成物不变，`stable/` 不变。

## 6.72.0 — 2026-12-17

- [目录封装助手好友接入 v1](docs/friend-packaged-access-v1.md) 冻结 friends 定向 Accord 网关候选及撤回形状、验签和向量。候选只给记录 UUID。跨根互验仍阻断，流、授权及稳定面不变。

## 6.71.0 — 2026-12-17

- [目录封装助手好友接入 v1](docs/friend-packaged-access-v1.md) 增加同根宿主只读网关定位签答、单端绑定核验和互验向量。沿用 select，原调用格式不变。缺少跨根首次定位承载时保持拒绝。未开放运行时入口，稳定面不变。

## 6.70.0 — 2026-12-17

- 新增[目录封装助手好友接入 v1](docs/friend-packaged-access-v1.md) 的独立记录流定义、线格式、签名与绑定校验器及跨语言向量。未登记核心协议，未开放运行时入口，稳定面不变。

## 6.69.0 — 2026-12-17

- 记录协议可用 `resourceCapabilities` 为原生调用逐项声明单个操作，默认关闭，不接流和条件。校验操作引用与好友能力重名。授权簿只更新能力来源说明，字段不变。
- 调用信封可带 `lookupOnly: true` 和空对象输入，按原请求号只读查回原写。沿用回答外壳，四种结局见[查回约定](docs/protocol.md#原生写调用的只读查回)和 [resource-calls 向量](vectors/resource-calls.json)。
- `CallerOrigin.source` 可由宿主标明原生或页面来源，不能凭机主身份推断来源。新入口须等宿主与提供方支持后启用。`stable/` 不变。

## 6.68.0 — 2026-12-16

- 撤掉寄宿成品工作台先导契约。删除直连认证与工作台 schema、专用向量、校验器、发现操作和机主错误定义。`coda/work-environment@1` 移除寄宿的四个操作、两条流及 `friendCapabilities.use` 和授权条件，本机席位不变。
- 插件清单不再接受 `coda.hosting`，升级前须移除此键。`CallerPrincipal` 移除 `hosted` 字段。通用好友能力、资源授权和 `stable/` 不变。
- [好友事实与同步](docs/friend-graph.md) 移除寄宿专用的扫描、拉取和推送输入，保留本机事实交接定义以兼容旧文件。

## 6.67.1 — 2026-12-16

- 文档修正，类型不变（`plugin.d.mts` 只改注释，签名一个字符没动；`stable/` 不动）：`coda.modelServices.provide` 的失败语义与宿主实现（Core API Level 81）对齐。6.67.0 写的是重名（`conflict`）、节点表已满与非正式宿主当前模块代次（`invalid_state`）都在调用处同步抛出；插件模块跑在独立进程里，这几项要靠宿主侧状态判定，同步拿不到。实际是：
  - 当场抛出 `invalid_input`，不登记，也不向宿主发请求：`id`（含与本插件清单里的 `modelProviders` 重复）、`api`、`incarnation` 不合规；`title` 不是字符串或去掉首尾空白后为空；`url` 宿主不收；`revision` 给了却不是字符串；`keySet` 给了却不是布尔。`url` 须是字符串、能解析成完整的地址，解析后的协议是 `http:`、主机是 `127.0.0.1`、`localhost` 或 `[::1]`，不带用户名和密码，给出的文本里没有 `?` 和 `#`；路径（解析、规范化后，末尾的 `/` 已去掉）至多 200 个字符，按 URL 编码后的字符数计。`update` 对 `url`、`revision`、`keySet` 同样同步校验。另外模块已在退出、机器还没有 ID 时当场抛出 `invalid_state`。
  - 由 `ready` 带同样的错误码拒绝，没有向节点交付任何东西、节点表不变：重名（`conflict`）、全机节点表已满 500 条（`invalid_state`）、非正式宿主当前模块代次（含预览，`invalid_state`）。节点拒收、节点收下前就被撤下（`invalid_state`）时 `ready` 同样失败。
  - `ready` 被拒不说明节点已停止转发：首次登记的节点表还在提交途中调用 `dispose()`，`ready` 立刻被拒，节点仍可能先收下那份在途的表。主动撤下调用 `dispose()`，本地服务继续应答并拒绝不再提供的请求（例如 404）。
  - `dispose()` 的先停接新请求、再撤出目录，只在节点接受了不含它的表的正常路径上成立；它可能在节点停止转发之前就兑现（例如被同一 `id` 的 `provide` 接替、节点拒收新表、节点没在运行、模块代次已结束，举例而非穷举），兑现后仍可能收到零星请求，不要据此关端口。
  - 补写接替：同一插件、同一 `id` 的旧登记正在撤下时，再 `provide` 这个 `id` 就接替它，不算重名；最常见的是模块换代，同一代次里 `dispose()` 后再 `provide` 也一样。`api` 与 `incarnation` 不影响是否接替，只影响服务 ID（两者都相同则不变）。接替同样受 500 条上限约束，已满时 `ready` 以 `invalid_state` 拒绝。模块代次结束时，它提供的全部服务由宿主撤下。
  - 同步改了 `ProvidedModelServiceHandle.ready` 的注释与 [docs/protocol.md](docs/protocol.md) 的 `modelServices` 段。6.67.0 条目不改，以本条为准。

## 6.67.0 — 2026-12-16

- 模块的 `coda.modelServices` 新增 `provide(id, { api, title, url, incarnation, revision?, keySet? })`（Core API Level 81）：插件运行时登记本机的空间物理模型服务，返回 `ProvidedModelServiceHandle`（`{ id, api, name, service, ready, update(), dispose() }`），新增类型 `ProvidedModelServiceApi`、`ProvidedModelServiceEntry`。只登记 `space` 范围，`api` 限 `openai-completions`、`openai-responses`、`anthropic-messages`，`url` 须为本机回环地址；`id` 与清单 `id` 同规则且不得与本插件清单里的模型服务重复。服务 ID 由机器、接口、ref 与 `incarnation` 派生，删除后重建须换 `incarnation`，旧授权不再生效。名称规范化后与已有服务重名（`conflict`）、全机节点表已满 500 条（`invalid_state`，节点表不变）、非正式宿主当前模块代次（含预览，`invalid_state`）当场拒绝；`ready` 只在节点收下后兑现，兑现后宿主再放进目录、`listPhysical` 与可授权列表；`dispose` 先停接新请求再撤下。Key 不交给宿主，由插件在本机最后一跳注入。只加类型与文档，`stable/` 不动。说明见 [docs/protocol.md](docs/protocol.md)。

## 6.66.0 — 2026-12-15

- `coda/resource-grant@1` 的 `resource.kind` 改为二选一：版本化协议名（规则不变），或宿主原生模型服务的接口名 `openai-completions`、`openai-responses`、`anthropic-messages`（各操作 schema 的 `$defs.modelKind`）；选后者时 `resource.id` 必须是小写 UUID（8-4-4-4-12），即模型服务引用 `coda://<接口名>/<UUID>` 里的 UUID，非 UUID、大写都拒绝；其余不带 `@N` 的名字（含 `openai-speech`、`gemini-generate`）照旧拒绝。六个操作各自的 `$defs` 都同步改了 `kind` 与 `resource`（`issue` 的输入，`issue`、`update-scope`、`revoke`、`get`、`list`、`lookup-request` 的结果及其中的授权），`list` 输入的 `resource` 筛选同样约束。原生模型资源的能力由宿主模型服务组件声明（如 `model-use`），本包只在文档里举例。
- **兼容风险**：仍按旧 schema 校验授权簿的旧后端，读到原生模型授权可能整本授权簿加载失败，具体行为由宿主说明。
- 向量 `friend-resource-grant` 每个操作补原生模型种类的正反例（`grant-4`、`grant-5`）。`stable/` 不动。说明见 [docs/protocol.md](docs/protocol.md#codaresource-grant1)。

## 6.65.0 — 2026-12-15

- 插件提供的模型服务（`contributes.modelProviders[]`）新增可选布尔 `ownerOnly`，省略即 `false`，旧清单照旧。`true` 表示这个本机模型服务只交给本机机主本人的会话使用：受限访客会话与借出的隔离运行时拿不到它，也不能把它的模型设成访客邀请或授权的默认值、锁定值；用于背后走好友授权的服务（如好友分享给机主本人的模型），免得转授给第三方。`ownerOnly: true` 须同时写明 `scope: "local"`（schema 条件约束，`scope` 省略或为 `space` 都拒绝），非布尔拒绝。由宿主执行，插件只声明；需要宿主支持 `ownerOnly` 的 API Level（由 Coda 宿主同批提升）。`stable/` 不动。说明见 [docs/protocol.md](docs/protocol.md)。

## 6.64.0 — 2026-12-15

- 插件提供的模型服务的接口（`contributes.modelProviders` 的 `api`，以及设置的 `modelApis` 可列的接口名）加 `gemini-generate`：Google Gemini API 的 generateContent 接口（`POST <根>/v1beta/models/<model>:generateContent` 与 `:streamGenerateContent?alt=sse`），Key 放在 `x-goog-api-key` 头或 `?key=` 查询参数。只加接口名，字段与语义不变。

## 6.63.0 — 2026-12-15

- 纯客户端直连持有机的[好友同步与寄宿认证 v1](https://github.com/coda-console/coda-protocol/blob/ca314fbcc64de204f54dbbf3595dcbfb1a22ac9b/docs/hosted-auth.md) 先导契约。新增 [好友事实与同步 schema](schemas/accord/friend-graph-v1.json)（声明、关闭、预留与分页同步）和 [直连认证 schema](https://github.com/coda-console/coda-protocol/blob/ca314fbcc64de204f54dbbf3595dcbfb1a22ac9b/client/hosted-auth.schema.json)（邀请、首握、配对、续握与请求证明）。随包提供 [friend-graph-v1](vectors/friend-graph-v1.json) 和 [hosted-workbench-v1](https://github.com/coda-console/coda-protocol/blob/ca314fbcc64de204f54dbbf3595dcbfb1a22ac9b/vectors/hosted-workbench-v1.json) 两组向量，覆盖签名、授权窗口、工作台读写、流与拒绝情形。Accord 保持不变。
- `coda/work-environment@1` 新增 `hosted-summary`、`hosted-draft`、`hosted-read`、`hosted-submit` 四个操作和 `hosted-changes`、`hosted-side` 两条流，由 `friendCapabilities.use` 映射并限定机主根、好友轮次和席位。`conditions.presetIds` 必须按 ASCII 严格升序，否则持有机和客户端均返回 `invalid_input`。[客户端线级 schema](https://github.com/coda-console/coda-protocol/blob/ca314fbcc64de204f54dbbf3595dcbfb1a22ac9b/client/hosted-workbench.schema.json) 定义发现、授权、工作台输入、结果、流帧与拒绝体。`validate` 新增 `hostedInputProblem` 和 `hostedProjectionProblem`，用法见[直连寄宿工作台](https://github.com/coda-console/coda-protocol/blob/ca314fbcc64de204f54dbbf3595dcbfb1a22ac9b/client/README.md#直连寄宿工作台-v1先导契约)。
- 插件清单可用 `coda.hosting` 声明只共享指定数据集（`shared-v1`）或按人隔离（`isolated-v1`）。旧清单仍有效，未声明的插件没有寄宿资格。`CallerPrincipal` 新增 `readonly hosted?: true`，仅寄宿者携带，机主和原访客不带。

## 6.62.0 — 2026-12-14

- 修正 6.60.0 [成品席位会话的写入口](client/README.md#成品席位会话的写入口)：原规定除 `/v1/submissions` 成品分支与 `thread-draft-save` 外一律 400 `invalid_state`，用户无法停止跑偏的成品助手，也无法回答它弹出的审批卡片。黑盒只保证执行配置不暴露、不被覆盖，不禁止会话控制。放宽限制，旧客户端不受影响：未声明 `listing=3` 仍一律 404 `not_found`。
  - **允许**（带 `listing=3`）：`thread-stop`、`thread-cancel-preview`、`thread-cancel`、`thread-retry`、`read-marks`，以及未写进 `http.json` 的卡片读、答与忽略，待发送消息改写、撤回，等待项释放，循环、后台任务与停止目标的停止，交互草图状态，输入框的 `enter`、`exit` 进出标记，回答卡片的推送回复，置顶、隐藏、折叠、归档、改名、已打开。`read-marks` 按整批判断：批次里有成品席位会话而没带 `listing=3` 整批 404，夹带执行字段整批硬拒，都什么也不推进。请求体任何深度夹带执行字段，与存草稿相同硬拒：400 `invalid_input`、`presetRefusal`、`effects: "none"`、固定文案「该助手不接受运行配置参数」。成功应答与其他错误同样不含执行字段。`thread-retry` 按会话当前席位重新解析并重验绑定，不退回自由选型、不换席位、不静默换绑。`thread-stop` 的成功应答必带会话 ID 与席位。
  - **拒绝**（400 `invalid_state`、`presetRefusal`、「成品席位会话只接受输入框提交」）：`thread-message`，以及未写进 `http.json` 的会话 `settings` 改运行配置、`wake`、`interject`、`/v1/composers/<id>/values` 写运行模式、发新消息的推送回复，以及转发、流程启动等能改执行配置或另起执行的入口。
- `client/http.json`：上述四个入口去掉 `invalid_state` 错误，补 `invalid_input` 硬拒说明，「成品席位会话：此入口不收」样例换成席位会话正例与夹带执行字段的硬拒样例（`thread-cancel-preview` 是 GET，只有正例）。`read-marks` 加 `listing` 查询参数、404 与硬拒的契约和样例。操作新增可选的 `preset`（`http.schema.json`）：成品席位会话按已解析的会话与请求选用的 `refusal` 与成功应答 `response` schema，七个会话写入口都写上；`common.schema.json` 新增 `presetInputRefusal`、`presetStateRefusal`。自由会话与普通参数错误照旧。
- `validate` 导出 `threadWriteProblem(id, {query, body}, {status, body}, context)`：先判 listing 门禁（没带 `listing=3` 只接受 404），再按 `operation.preset` 与请求选应答约束；不合形状的应答（含 null）返回问题而不抛异常。`threadDraftSaveProblem` 保留 6.60 的写法，等于已带 `listing=3` 的存草稿。
- [向量](vectors/README.md#work-environment) `presets.writeRoutes` 改为 `refused`（thread-message）与 `allowed`，每项写入口、404 样例、正例与硬拒样例；新增 `invalidWrites` 整份应答反例（`bySchema` 标出只凭发布的 schema 即应拒绝的）；`test/work-environment-presets.test.mjs` 同步。无新文件。
- 执行字段扫描不扫用户负载（[执行字段的扫描范围](client/README.md#执行字段的扫描范围)）。客户端联调发现：卡片答复的 `answer.options` 记的是勾选了哪些选项，与执行字段 `options` 同名，「请求体任何深度出现执行字段即硬拒」会误拒成品席位会话里的正常卡片作答，审批卡片答不了。现在硬拒只扫请求顶层与能表达执行配置的位置，按入口的排除路径表跳过用户负载子树：`/v1/submissions` 成品分支不扫 `text`、`attachments`、`quotes`（`agent`、`agent.settings`、整个 `defaultTarget` 含 `nextRuntime` 照扫）；`thread-draft-save` 不扫 `text`、`attachments`；卡片作答、忽略与推送里回答卡片只看顶层键名（排除路径 `/*`），不递归进 `answer`（卡片答复的 `content`、`choice`、`options`、`inputs`、`values`、`note` 等）、`attachments` 或其余子树；待发送消息改写不扫 `text`（改写只收 `text`，不收附件）；交互草图状态不扫 `state`。其余允许入口逐个核对过，没有用户负载，整份照扫；输入框 `enter`、`exit` 的请求体只有 `mode`，属执行配置位置，照扫。扫描只看键名与运行时引用，不看字符串内容；只决定是否硬拒，没命中照路由原有顺序检查，只有实际进入形状校验并失败才回普通 400（submissions 仍先查 requestId 身份，可能先回 409）。`http.json` 的 submissions 与存草稿说明、`http.schema.json` 的 `preset`、`presetSealedKeys` 的说明同步。
- `validate` 导出 `presetUserPayload`（深冻结的排除路径表，扫描器直接读它，表键为 `http.json` 的 operation id 或 `/v1/threads/<id>/` 之后去掉 ID 的路径段，值为 JSON Pointer 数组）与 `presetExecutionFieldsProblem(route, body)`；`submissionRequestProblem` 的成品分支与 `threadWriteProblem` 改按它扫描请求体，`presetProjectionProblem` 对应答仍整份扫描。
- 向量新增 `presets.scan`：每个排除路径一条负载里带 `options`、`mode`、`model` 等同名键仍放行的正例（含卡片答复带 `answer.options`），每个表中入口至少一条执行配置位置的反例。`presets.injections` 去掉「附件深处的 model」，它现在是 `scan` 的正例。

## 6.61.0 — 2026-12-14

- BPMN 的静态 `coda:field type="secret"` 可声明 `capture="loopbackCallback"`，接收从卡片链接打开的页面跳转到的回环地址。每张声明了 `capture` 的任务卡须恰有一个这样的字段、一个 HTTPS `link` 和一个顶层主按钮（`primary="true"`），主按钮的 `fields` 须显式且只列出该字段的 id。动态 `coda:fields` 不能声明 `capture`。
- `@coda-console/protocol/workflow` 导出 `captureProblem(fields, choices)`，开卡时用展开后的字段和顶层答复重验配对，返回 `null` 或问题文案。定义中用表达式或模板写的 `href` 在此时检查 HTTPS。`fieldProblem` 和 `fieldsProblem` 默认拒绝 `capture`，校验含静态声明的字段时第三参传 `{ captureId }`，取自该静态声明的 id。
- 旧客户端忽略 `capture`，用户仍可手动粘贴。旧后端解析 BPMN 时会拒绝未知属性，使用该属性的插件须提升 `engines.coda` 至支持它的后端版本。

## 6.60.0 — 2026-12-14

- 工作环境配方一期（本机先行）先行契约。新增独立版本化的[配方清单](docs/protocol.md#工作环境配方清单) `WORK_ENVIRONMENT_BLUEPRINT`（`.coda/work-environment.json`，`schemaVersion: 1`），描述名称、角色文件、`selectionMode`、私有插件来源与权限需求、三类槽位和成品席位，配方内不得出现任何本机事实。
- [工作环境](docs/protocol.md#codawork-environment1)增加可选的 `role`、`selectionMode`、`origin`、`slots`、`presets`（含机主私密 `binding`）、`defaultPresetId` 和持有机写的 `status.sync`。旧记录与旧 configure 请求不变。
- [客户端](client/README.md#配方同步与绑定)增加 `health.workEnvironmentBlueprints` 与管理态操作 `import-work-environment`、`refresh-work-environment`、`approve-work-environment`、`bind-work-environment`。Git 来源环境经 configure 只能改启停与密文，configure 请求不收 `status.sync`。使用态见下文成品席位一条。
- 记录槽位的绑定为 `record: {recordId, holder?}`，管理面绑定输入同形；首版只接受本机持有的记录，跨机留待 P2b。物化到 `allowedOperations` 的形状不变。密文槽位不走这条路。
- 批准上限只在导入（等于首份需求）与批准（整份替换为所批候选需求，不取并集）时变化，其余写入保留，写候选的刷新保留已采用快照。手动刷新带 `expectedRevision`，与新会话前的自动拉取一样在提交结果时按读取修订原子比对，过期结果丢弃。绑定只重算槽位派生授权与点名绑定，保留手写授权、未点名绑定与 status；派生授权与已有手写项重合时拒绝该绑定，bind 与本机来源的 configure 同规则。
- 导出 `workEnvironmentBlueprintSettingsProblem(blueprint, definitions)`：持有机解析插件锁后按插件设置定义（含列表、表格、列）拒绝写死的本机引用与密文字段，核对槽位类型；首版设置槽位只能指向本机引用格式的文本设置，列表、表格、对象（含 coda-agent）后续再扩。配方校验保证全部绑定后不超过记录容量（allowedOperations 32、每插件 settings 64）。
- 新增文件（后端打包 `protocolFs` 时核对）：`schemas/protocol/v1/work-environment-blueprint.json`、`vectors/work-environment-blueprint.json`、`vectors/work-environment-blueprint.schema.json`。
- `validate` 导出 `workEnvironmentBlueprintProblem`、`workEnvironmentRecordProblem`，`workEnvironmentCallProblem` 接受可信 `current` 并检查新操作。新增[向量](vectors/README.md#work-environment-blueprint) `work-environment-blueprint` 与 `test/work-environment-blueprint.test.mjs`。
- [成品席位使用态](client/README.md#成品席位使用态)：成品席位环境及其会话在所有使用态出口都不出现厂商、实例、运行时引用、model、effort、mode、options、settings 与绑定（`common.schema.json#/$defs/presetSealedKeys`、`presetSealed`），错误文案不回显请求值或锁定值。能力协商一次定死：`health.workEnvironmentPresets`（仅机主且本机开关开），list、get 的 `input.projection`（`use` 使用态、`manage` 管理态真值，缺省剔除成品席位环境、单读回 404），会话读面 `listing=3`（第 2 版加成品席位会话投影，按会话寻址的读取同样带 `listing=3`），推送注册体 `listing: 3`。未声明的客户端看不到成品席位环境与会话，整表校验不受影响。
- 新增闭合的 `presetEnvironmentRow`（席位 `{presetId,title,icon?,summary?,available,reason?}`，原因只两类 `setup-incomplete`、`unavailable`）。`/v1/submissions` 增加 `presetSubmissionRequest`：首投只带环境引用与可选 presetId（单席位可省略），续投只带会话，同会话切换显式带 presetId。请求体任意深度夹带执行字段时，在解析寻址后、顶层形状与 requestId 去重之前硬拒：400 `invalid_input`、`reason: "preset_sealed"`、`effects: "none"`、固定文案。提交记录以 `spec.preset` 替代 `spec.agent`；会话行与推送以 `preset` 替代执行字段。重放、查回、受理后不可用与冷恢复的语义写入文档并列为后端验收向量。
- `validate` 导出 `presetProjectionProblem`，`submissionRequestProblem`、`submissionRecordProblem`、`composerListingProblem`、`threadRowProblem`、`threadDetailProblem`、`pushPayloadProblem` 接受上下文 `presets`（与首投的 `presetId`），`workEnvironmentCallProblem` 按 `projection` 核对回包。`client/http.json`、`client/push.json`（新增 `presets` 组与泄漏反例）、[向量](vectors/README.md#work-environment) `work-environment.json` 的 `presets` 分组，新增 `test/work-environment-presets.test.mjs`。无新文件需后端 `protocolFs` 另行打包（新增的只有测试文件，不进包）。
- 成品席位不变量补全：使用态行整行（含 sideViews）递归脱敏；成品提交 refused 结果的 message 只取 `presetResultMessage` 两条文案；第 1、2 版快照与变化、未回显 `listing: 3` 的子会话与归档页不含成品席位行（`presetFreeRows`、`presetFreeSubmissions`）；`thread-detail` 的 HTTP schema 直接复用 `presetSealed`，历史分页、过程展开、单条记录带 `preset` 时共用 `presetThreadRead`；写入口定死为只有 `/v1/submissions` 成品分支与 `thread-draft-save`（只收席位形态），`thread-message`、`thread-retry`、`thread-cancel-preview`、`thread-cancel`、`thread-stop` 对成品席位会话回 `presetRefusal`（`invalid_state`、effects none、固定文案），未带 `listing=3` 一律 404。`validate` 增加 `threadChangesProblem`、`threadPageProblem`、`threadHistoryProblem`，`composerListingProblem` 按 threadId 核对会话输入框。 变化流的 sectionEntries 条目按 spec.thread 归属同样脱敏；会话输入框条目的记录键须等于 spec.thread；存草稿的应答按已解析的会话与请求选约束（`threadDraftSaveProblem`：成功为 `presetDraftSaved`，夹带执行字段为 `presetRefusal`），不看应答自身的 preset 或 reason；`presetRefusal` 顶层闭合、错误码与固定文案一一对应；`POST /v1/submissions` 不按 listing 协商。
- 修正：configure 回包的派生授权与手写授权重合检查只在可信 current 的 `revision` 等于请求 `expectedRevision` 时进行，同 requestId 重放旧 configure、中间有新写入时不再误报。

## 6.59.0 — 2026-12-13

- 净室 P2a 2A 先行契约。[工作环境](docs/protocol.md#codawork-environment1)增加可选私有插件绑定、运行时能力要求和候选偏好。兼容 1A、1B 记录。
- [客户端](client/README.md#管理与选择)增加 `health.workEnvironmentPlugins`、只写密文和配置回读。导出 `workEnvironmentRequirementsProblem`，补充[共用向量](vectors/README.md#work-environment)。

## 6.58.0 — 2026-12-13

- 净室 P2a 1B 先行契约。[工作环境](docs/protocol.md#codawork-environment1)可选 `allowedOperations`，按本机记录和协议操作授权。兼容 1A 记录。
- [客户端](client/README.md#工作环境的语义校验)新增可选候选模型与强度目录、会话行 `runtime` 和机主能力位 `health.workEnvironmentSwitching`。净室续投通过 `defaultTarget.nextRuntime` 原子切换，按冻结的实例与目标校验历史回执。同步脚本及[向量](vectors/README.md#work-environment)覆盖新增契约。
- 对齐退役环境更新的 400 和读取提交的 403、404 错误及示例。

## 6.57.0 — 2026-12-13

- 净室 P2a 第 1A 步先行契约。新增 [本机无目录工作环境](docs/protocol.md#codawork-environment1) `WORK_ENVIRONMENT_PROTOCOL` 与参与者绑定分支 `LOCAL_SEALED_BINDING`。宿主本机持有，按原生入口管理，无插件权限组或好友能力。修订号沿用记录信封。
- `AGENT_RUNTIME_PROTOCOL` 收入既有 `coda/agent-runtime@1`，增加资源展示，不改变原权限组、操作或流。它与工作环境均由宿主唯一登记，不进 `CORE_PROTOCOLS`。`RUNTIME_CATALOG_FIELDS` 从运行时定义导出独立可选的 capabilities、readiness，供后端与 friends 共用，新增 [agent-runtime 向量](vectors/README.md#agent-runtime)。
- [客户端契约](client/README.md)新增可选的 `health.workEnvironments`、既有 `/v1/calls` 的机主列表、单读与配置调用、`/v1/submissions` 的环境草稿与首投。扩展 composer 向量 schema、会话行、详情、增量与回执，明确环境引用、工作区挂载信号、侧栏和空 checkout。推送回复与卡片可用环境引用代替 projectId，新增 `push.json` 的 workEnvironments 正例组。旧目录输入与旧向量仍适用。先升级接收端再开放入口，不支持同会话切换运行时。
- 净室续投禁止显式 `run`（包括 false），归属解析后、受理前以 400 `invalid_input`、`effects: "none"` 拒绝。HTTP 与 composer 向量共用 `submissionRecord`，覆盖首投、续投在投递时环境停用的拒绝回执。客户端独立分发的环境字段由 `scripts/sync-work-environment.mjs` 从协议正本同步。
- 环境草稿独占输入框。POST 与既有 GET 查回、composer 向量共用提交记录形状和归属校验，区分进行中、成功与拒绝。新增 [validate 语义校验](client/README.md#工作环境的语义校验)和[工作环境反例](vectors/README.md#work-environment)，覆盖管理、投递、会话、推送与本机执行条件。
- 净室首投请求的 open 缺省 true，冻结记录与结果必须显式写出。校验附件、引用和清草稿版本。续投、查回和读取使用可信归属，新增整组替换及缺字段反例。
- `composerListingProblem` 改用客户端 `composerListing`。输入框和提交区段允许独立为空，快照与增量复用同一套记录定义。仅 composer 测试样例要求两个区段均有记录。
- `test/work-environment.test.mjs`、`test/client.test.mjs`、`test/vectors.test.mjs` 校验定义、绑定、元数据、原生调用与正反样例。内部契约扩展升次版本，`stable/`、外部会话和外部环境不变。

## 6.56.0 — 2026-12-11

- 协议事件新增可选作用域声明，全部为可选或新增内容、零破坏性变更：
  - 协议定义（`schemas/protocol/v1/definition.json`）的事件新增可选 `scope`（`project` 或 `machine`）：省略或写 `project` 为目录级，写 `machine` 为本机机器级、不绑定目录；非法值与未知键照旧被 `definitionProblem`、`ownedProtocolsProblem`（含插件内嵌的 `contributes.protocols`）拒绝。
  - 插件类型（`plugin.d.mts`，内部/试验面，见 `README.md#版本`）新增导出 `EventScope`、`EventOrigin`、`MachineEvent`、`ProtocolEvent`、`EmitEventOptions`、`EmitEventResult`；`Event` 原有 6 个字段（`name`、`kind`、`subject`、`project`、`data`、`publisher`）保持不变（`project` 仍可写），新增默认泛型 `T`（默认 `{ [key: string]: Json }`，独立参数化载荷 `data`，无索引签名约束）；`MachineEvent`、`ProtocolEvent` 的默认载荷为 `Json`（机器事件可声明 `null` 或标量载荷，未收窄的 `Object.keys(e.data)` 会被 `tsc --strict` 拦截）与只读的可选信封元数据 `id`、`owner`、`scope`、`origin`。`Coda` 新增 `emit(name, options)`，`EmitEventOptions.data` 为可选 `Json`，具体形状由事件自身的 `payload` schema 限定。`Coda.on` 改为三条重载：传 `{ scope: 'machine' }` 的机器重载在前，推断为 `MachineEvent`（`project: null`），与事件声明的作用域不符时由宿主在登记时以 `invalid_input` 拒绝，且不跨作用域投递；居中的泛型目录重载（可带 `{ scope: 'project' }`）照旧推断为 `Event`（`project: string` 可写）；最后一条保留原有非泛型二参签名，使 `Parameters<Coda['on']>` 提取到的仍是 `[name: string, fn: (event: Event) => void]`，包装转发照旧兼容。全部为可选或新增内容、零破坏性变更。
- 测试：`test/protocol.test.mjs` 补事件 `scope` 正反例，`test/types.test.mjs` 补新类型与 `emit`、`on` 的断言。另用 `tsc --strict --noEmit` 实测正反例（不入库）：`Parameters<Coda['on']>` 包装转发、二参目录回调（读写 `e.project`、读 `e.data.foo`）、带 `{ scope: 'project' }`、无索引签名的 `Payload` 与标量载荷、收窄后的机器事件对象载荷、共用的 `ProtocolEvent` 处理器、`coda.emit` 的 `null`、数字、数组与对象载荷均通过；机器事件未收窄的 `Object.keys(e.data)`、直接 `e.project.toUpperCase()`、传了 `{ scope: 'machine' }` 又手写 `(e: Event)`、漏传 `{ scope: 'machine' }` 却手写 `(e: MachineEvent)`、`emit` 传函数载荷均编译报错。`stable/` 不动。

## 6.55.0 — 2026-12-11

- 按提案「好友全空间统一与资源授权」（coda-env#62，`docs/proposals/unified-friend-space-and-resource-grants.md`）落地阶段 1 的协议契约，全部为新增或可选内容、零破坏性变更：不写 `friendCapabilities` 的定义、不读 `delegatedFriend` 的插件，读法与以前完全相同。
  - 插件类型（`plugin.d.mts`）新增并导出只读的 `DelegatedFriend`（`machine`、`bindingAuthor`、`author`、可选 `rootAuthor`、`channel`、`scope`、`viaMachine`；注释写明宿主核验的公钥绑定：`author` 恒等于 `bindingAuthor`，个人绑定的 `rootAuthor` 也等于它，裸机器绑定没有 `rootAuthor`、`machine` 也等于它）：只由宿主在单跳委托验签或本机绑定复核后注入，调用方自填无效；不随普通跨机调用转述、不可二次转授；与本机人证 `CallerPrincipal` 严格分开；自身不授予任何资源访问权，Resource Grant 准入须核对 `rootAuthor`，由持有机实时验证正本。`Caller` 的各分支与 `StreamCaller` 的非好友分支挂可选的 `readonly delegatedFriend?: DelegatedFriend`，`FriendCaller` 挂 `readonly delegatedFriend?: never`；`FriendCaller.friend` 只补可选只读的 `machine`、`bindingAuthor`、`rootAuthor`，`author: string` 不变。`CallerPrincipal`、`CallerOrigin`、`ServiceCaller` 与 `Context`、`ServeContext`、`StreamContext` 不变。
  - 协议定义（`schemas/protocol/v1/definition.json`）新增可选的 `friendCapabilities`：能力名 → `{ title, operations?, streams?, conditions? }`（`operations`、`streams` 至少一个，各不重复、至少一项），显式声明哪些操作与流可经资源授权共享给好友；不写就是没有共享能力，绝不把 `permissions` 权限组整体给好友。`definitionProblem` 另查：只有事件的定义不能写它；列的操作与流须是本定义自己的，报错写到能力名与数组项；`conditions` 是纯标准 JSON Schema 2020-12 的同步规则：按宿主编译协议 schema 的同一份严格 `Ajv2020` 配置（`{ allErrors: true, addUsedSchema: false, strict: true, strictTypes: false, strictRequired: false, allowUnionTypes: true }`，不挂任何自定义关键字）编译，不收非法 schema、严格模式拒绝的写法与 `$async`；且是自包含的一份：每个子 schema（只按 2020-12 的子 schema 位置找，另加 Ajv 也会应用的 `dependencies`；含没被引用到的 `$defs`、`definitions` 里的）只写标准关键字，`x-…` 等自定义关键字（含 Coda 内部清单专用的 `x-max-contains`、`x-ref`、`x-placeholders`、`x-unique-by`、`x-file`）、Ajv 自带的非标准扩展（如 `nullable`、`discriminator`、`$async`，`$async` 写 `false` 也不收）、空字符串键与未知关键字都不收，注解请用 `description`、`examples`、`$comment`；根以下的子 schema 不能写 `$id`；不收 `$dynamicRef`（不论指向别的文件、`#/$defs/…` 还是 `#<名>`）、`$dynamicAnchor`、`$anchor`、`$recursiveRef`、`$recursiveAnchor`；引用只用 `$ref`，只指向它自己的子 schema：`#` 或指向其中子 schema 的 `#/…`（可以自引用、递归引用），外部文件与 Ajv 预先认得的元 schema 都不收，报错写到所在的位置。`protocol.mjs` 导出 `compileFriendConditions(conditions, where = 'conditions')`，声明检查与持有机共用的条件编译入口：先做上述检查，再用那份严格配置编译，返回同步的校验函数，不合格抛 `TypeError`（消息与 `definitionProblem` 报的同一句）；每次调用另起一个 Ajv 编译、不留跨调用的缓存，同一个条件对象原地改过再编译，判的就是改后的规则。插件 `contributes.protocols` 里的定义经 `ownedProtocolsProblem` 同样查：`manifestProblem` 只查清单形状与既有跨键约束、不调 `definitionProblem`，须在它通过后再调 `ownedProtocolsProblem` 做协议语义检查（`README.md`、`docs/protocol.md` 写明分工与顺序）。
  - `coda/session@1` 新增流 `friend-read`（`http`，子协议 `friend-session-read/1`）：会话、历史、消息与附件的只读白名单 `GET` 读取由持有机宿主统一接管，外部会话 provider 无须实现。打开流的参数 `input` 是空对象，读什么写在流里的 HTTP 请求上：`docs/protocol.md` 写明子协议的只读 `GET` 白名单（`/status`、`/history`、`/messages`、`/history/process/<id>`、`/items/<id>`、`/media/<消息 ID>/<附件序号>[/preview]`，别的方法一律拒绝）、分页的查询参数与应答（空历史是正常的空页）、附件的 `Range` 与 `206`/`Content-Range`（本机上传或本机保存的附件宿主只处理 `Range`、不理 `If-Range`，只有 provider 流式服务给的附件才连同 `If-Range` 透传、由 provider 应答）、附件来源比普通 blob 读取更窄（原文件与 `/preview` 的指针 `owner` 须是当前持有机、不转去读别的机器持有的内容，指针落到插件服务时插件须是这条会话的 `provider`，否则答 `not_found`）、撤权中断在途读取，附历史翻页与附件分段读取的样例；新增好友共享能力 `session-read`（「查看会话（只读）」，只含这条流）。`permissions` 不变，`friend-read` 不在任何权限组里。
  - 新增协议定义 `coda/resource-grant@1`（`schemas/protocol/v1/resource-grant.json`，`protocol.mjs` 导出 `RESOURCE_GRANT_PROTOCOL`），通过 `definitionProblem` 全部检查，但**不加入 `CORE_PROTOCOLS`**：宿主实现后自己登记。对象 `grantId`、`requestId`、`resource { kind, id, holder }`、`subject { kind: "rootAuthor", key }`、Grant（`state` 为 `active`、`revoked`、`expired`，时间都是 Unix 毫秒，可选的按受众裁剪的 `display`）；`conditions` 由持有机按目标能力核对：能力声明了 `conditions` 的，`issue` 输入与完整的 Grant（各操作返回的授权）必须带且合它的 schema（允许不加具体限制就在那份 schema 里收 `{}`），`update-scope` 输入可以不写（原条件不变）、写了也须合它；没声明的，`issue`、`update-scope` 与 Grant 都不能带（`definition.json`、`resource-grant.json` 的描述与 `docs/protocol.md` 同步写明）；写操作 `issue`、`update-scope`、`revoke` 不标 `safe`、`idempotent`，按信封 `requestId` 在持有机的幂等保留窗口内去重，是通用调用契约「同一 `requestId` 重发只做一次」的例外（`docs/protocol.md` 的通用调用契约与 `request.json` 的描述写明协议可以这样声明、重发边界以协议规范为准）：自动重发只限调用方能确认仍在窗口内的短时连接重试，无法确认仍在窗口内（进程重启、离线恢复、跨会话恢复或超窗）时不得自动重发，须先用 `lookup-request` 查回，命中就采用它的 `result` 或 `error`，`not-found` 就进入「结果无法确认」、由用户核对目标实际状态后再决定是否以新的 `requestId` 重新发起，持有机不可达就保持待确认、稍后再查；只读操作 `get`、`list`、`lookup-request`（`safe`），`revoke` 的结果 `state` 恒为 `revoked`；`lookup-request` 凭原写请求的 `requestId` 查回 `found`（带该次的 `result` 或 `error`，`revoke` 的 `result` 同样恒为 `revoked`）或 `not-found`，不受保留窗口限制；权限组只有只读的 `inspect`，写操作不进权限组。
  - 新增共用测试向量 `vectors/friend-resource-grant.json`（配 `friend-resource-grant.schema.json`）：委托好友身份的正反例（含个人根身份与没有 `rootAuthor` 的裸机器绑定，正例都满足上述公钥绑定，另有格式合法却破坏绑定的语义反例）、好友共享能力默认关闭、显式能力的放行与拒绝（含未知的操作与流、`conditions` 的外部 `$ref`）、仅供测试的协议定义 `demo/exec@1`（能力 `restricted-exec` 声明了 `conditions`）、`coda/resource-grant@1` 各操作输入与结果的正反例（含 `revoke` 不得答 `active`、查回的 `found` 与 `not-found`；正例都合目标种类声明的能力与条件，带条件的都挂在 `demo/exec@1` 上，`session-read` 带 `dirs` 条件、`restricted-exec` 的 `issue` 输入与 Grant 省略 `conditions` 等合报文 schema 却违反能力约束的作语义反例，另有省略 `conditions`、只改 `expiresAt` 的 `restricted-exec` 授权 `update-scope` 正例）；`vectors/README.md` 新增同名一节。
  - `README.md`、`docs/protocol.md`（新增「好友共享能力」一节与 `coda/resource-grant@1` 一节，`coda/session@1` 补 `friend-read`）同步。
- 测试：`test/types.test.mjs` 导出清单加入 `DelegatedFriend`，新增用例覆盖它的字段、类型与 `readonly`，`Caller`、`StreamCaller`、`FriendCaller` 三处挂载与分支互斥，`FriendCaller.friend` 只增可选只读字段、`author` 不变，以及 `CallerPrincipal` 与各上下文不变；`test/protocol.test.mjs` 新增用例覆盖 `friendCapabilities` 的正反例（合法的操作与流、缺 `operations` 与 `streams`、空数组、未知的操作与流、重复项、多余的键、事件专用定义、非法与异步的 `conditions`，直接引用元 schema、没被引用到的 `$defs` 里有外部引用或指向不是子 schema 的位置（如 `#/type`）、`dependencies` 里的外部引用、任何 `$dynamicRef`（含 `#/$defs/…`、`#<名>` 与外部地址）、`$dynamicAnchor`、`$anchor` 与 `#<名>` 的 `$ref`、`$recursiveRef`、嵌套的 `$id`、`x-…` 与未知关键字（含 `x-example`、没被引用到的 `$defs`、`definitions` 里的，以及内部清单专用关键字）、Ajv 自带的 `nullable` 与 `$async`、没被引用到的 `$defs` 里的空字符串键、没写长度的 `prefixItems` 元组被拒，`$defs` 自引用、递归引用、标准注解（`title`、`description`、`examples`、`$comment`）与 `const` 等数据里的 `$ref` 通过；正反例都同时断言 `definitionProblem` 与 `compileFriendConditions`，正例还用编译出的函数校验合法与非法的条件值，如 `$ref` 到 `#/$defs/quota` 时 `{ quota: 1 }` 为真、`{ quota: "1" }`、`{ quota: 0 }` 为假），第三方清单内嵌定义经 `ownedProtocolsProblem`、`manifestProblem` 的正反例，`coda/session@1` 的 `friend-read` 与 `session-read`（且不在 `permissions` 里），以及 `RESOURCE_GRANT_PROTOCOL` 合法、不在 `CORE_PROTOCOLS` 里、六个操作的输入与结果（`revoke` 与查回的撤销成功分支只收 `revoked`，`active`、`expired` 被拒，撤销失败的 `{ error }` 照收）、`safe` 与未标 `idempotent`、权限组；`manifestProblem` 对未知的流与异步的 `conditions` 答 `null` 而 `ownedProtocolsProblem` 报错；`test/protocol.test.mjs` 与 `test/vectors.test.mjs` 直接读 `vectors/friend-resource-grant.json` 断言，授权里的条件值都经 `compileFriendConditions` 校验，不再各自另起 Ajv；两处能力约束核验区分 `issue` 输入与完整 Grant（能力声明了 `conditions` 就必须带）和 `update-scope` 输入（可以不写，写了必须合），断言 `restricted-exec` 省略 `conditions` 的 `issue` 与 Grant 被拒、`update-scope` 省略的通过；`compileFriendConditions` 的回归用例：同一个条件对象把 `maximum` 从 10 原地改为 5 后重新编译，`{ limit: 8 }` 为假、`{ limit: 5 }` 为真。这个仓库没有 TypeScript 编译器，测试对声明源码做断言；另用 `tsc` 对 `DelegatedFriend` 的只读与必填、三处挂载、`FriendCaller` 带 `delegatedFriend` 被拒、`ServiceCaller` 与 `ServeContext` 不带它、旧的 `ServiceCaller`、`FriendCaller` 值仍可赋给 `StreamCaller` 做了正反例，均符合预期（不入库）。
- 依据 README「版本」一节：新增可选内容与新类型，升次版本；`stable/` 不动，已有导出不变。`delegatedFriend`、`friend-read` 与 `coda/resource-grant@1` 是约定在先：宿主实现它们之前，不会注入、不会接管、不会登记。

## 6.54.0 — 2026-12-11

- 为「访客与托管资源消耗签认计费」（`coda/resource-usage`）新增客户端 HTTP 契约，全部为可选或新增内容、零破坏性变更：旧后端、旧客户端的读法与以前完全相同。
  - `client/common.schema.json` 新增 `accordAuthor`、`resourceUsageModel`、`resourceUsageSlot`（`[start, input, output, cacheRead, cacheWrite]`，`start` 对齐 30 分钟槽）、`resourceUsageItem`、`resourceUsageBody`、`pendingUsageReceipt`（提供机下发的待签草稿，不带 `sig` 与 `cert`）与 `signedUsageReceipt`（访客根签后的记录，带 `sig`、禁带 `cert`）；回执 `id` 抽成 `usageReceiptId`（`<providerSourceId>/<YYYY-MM-DD>`，provider 不含 `/` 与 NUL，UTF-8 至多 256 字节由两端另按字节执行），模型身份至少要有 `i`、`a`、`s`、`u`、`m` 之一。
  - `client/http.json` 的 `snapshot` 与 `changes` 应答新增可选 `pendingUsageReceipts`（仅受限访客有待签草稿时出现），各补一份样例；新增操作 `usage-receipt-submit`（`POST /v1/usage/receipts`）：交回签认后的回执，应答 `accepted` 或 `duplicate`（同一 `(author, id, version)` 幂等），错误 400 `invalid_input`、401 `unauthorized`、403 `forbidden`、409 `receipt_stale`；检查顺序为认证 → 形状与根签 → 已收过同一 `(author, id, version)` 且正文与签名一致先回 `duplicate`，同键但正文或签名不同回 `receipt_stale` → 没收过的首次提交与当前待签草稿不匹配或已过期也回 `receipt_stale`；样例的签名都是真实有效的 Ed25519 根签。
  - `client/README.md` 同步：操作索引、`common.schema.json` 的内容、新增「访客资源消耗签认回执」（10 分钟节拍、静默根签、双落点公布、兼容）。
- 测试：`test/client.test.mjs` 新增用例覆盖待签草稿与签认记录的正反例（`sig`、`cert`、槽对齐、`app`、`model`）与 `snapshot`、`changes` 的可选字段。
- 依据 README「版本」一节：新增可选内容，升次版本；`stable/` 不动，已有导出不变。`pendingUsageReceipts` 与 `/v1/usage/receipts` 是约定在先：主库实现它们之前，应答里不会出现，`http.json` 的 `source.commit` 仍是原提交。

## 6.53.0 — 2026-12-09

- 流程动作（`workflow/actions.json`）新增后端受控的 `fast-forward-repo`，向后兼容：不写该动作的既有流程读法与以前完全相同，稳定面与客户端协议不变。
  - 参数为 `branch`、`commit`（均必填，分别表示远端已确认合并的目标分支名与合并提交 SHA），以及可选的 `project`（精确本机注册项目 ID，供跨仓交付指定目标成员，由宿主限定为发起项目与冻结环境成员；省略时为运行所属项目）与 `repo`（期望仓库标识，供宿主二次核验托管克隆的 `origin`）。
  - 写入边界与输出契约：宿主只对位于 `<dataDir>/repos/` 下且规范化真实路径、主工作树与仓库身份核验通过的 Coda 托管克隆默认分支执行 `fetch + merge --ff-only`，且须满足远端分支包含已确认合并的 `commit`、主工作树当前正检出该分支、工作区与暂存区干净、无进行中 Git 操作并可快进，同时复用后端按仓库串行刷新队列；输出 `result`（`fast-forwarded`、`up-to-date`、`skipped` 或 `failed`）、可选 `reason`、`before`、`after`，本机同步跳过或失败绝不使已确认的合并失败。
- 测试：`test/workflow.test.mjs` 新增用例覆盖 `CODA_ACTIONS['fast-forward-repo']`、必填与可选参数（文字与表达式）合法通过、缺 `branch` / `commit` 被拒，以及未知参数被拒。
- 依据 README「版本」一节：新增流程动作，升次版本；`stable/` 与 `vectors/` 不动，已有导出不变。`fast-forward-repo` 是约定在先：主库实现它之前，旧宿主不识别该动作。

## 6.52.0 — 2026-12-09

- 插件类型（`plugin.d.mts`，内部面）为按项目作用域读取设置与启动子进程补上可选参数，全部为可选内容，向后兼容：不传它们的写法（无参的 `coda.settings.get()`，没有 `project` 的 `coda.spawn`、`ctx.spawn`）读法与以前完全相同。
  - `SpawnOptions` 新增可选 `project?: string`：按该本机活项目解析子进程的 `CODA_PLUGIN_SETTINGS` 与 `CODA_PLUGIN_SECRETS`（机器级 → Tag → 目录）；省略时保持机器级。该项目须是本机存在的活项目且本插件在该项目生效，否则拒绝；与 `name` 具名常驻进程互斥；经 `ctx.spawn` 在受限访客的调用下使用时，还须匹配访客授权的项目。
  - 新增并导出 `SettingsGetOptions`（可选 `project?: string`），`Settings.get()` 改为 `get(options?: SettingsGetOptions): Promise<Json>`：省略时返回机器级普通设置；传 `project` 时按该本机活项目且本插件生效解析普通设置，不含密文，不满足时拒绝。
  - `Coda` 与 `Context` 没有新增顶层成员：`Context['spawn']` 本就是 `Coda['spawn']`，自动带上 `SpawnOptions.project`。
- 测试：`test/types.test.mjs` 导出清单加入 `SettingsGetOptions`；新增用例覆盖 `SettingsGetOptions` 只有可选的字符串 `project`、`Settings.get` 的签名（不再有无参的旧写法声明，旧的无参调用仍可通过可选参数）、`SpawnOptions` 原有的 `cwd`、`env`、`name` 不变、两处 `project` 的注释写明语义与边界、`Context['spawn']` 仍是 `Coda['spawn']`、`Coda` 与 `Context` 无新增顶层成员，以及 `project` 不是字符串的类型声明不存在。这个仓库没有 TypeScript 编译器，测试对声明源码做断言；发版前另用 `tsc` 对 `coda.settings.get()`、`get({})`、`get({ project })`、`coda.spawn`、`ctx.spawn`（含与不含 `project`）与 `SettingsGetOptions` 的写法做了正例，对 `project` 为数字或布尔与多余字段做了负例，均符合预期（不入库）。README「插件的类型」同步列出 `SettingsGetOptions`。
- 依据 README「版本」一节：新增可选内容，升次版本；`stable/` 不动（只守清单键与页面接口，这里改的是模块的 `coda` 对象，属内部面），已有导出不变。`project` 是约定在先：主库实现它之前，宿主不一定识别这些参数。

## 6.51.0 — 2026-12-08

- 为匿名临时组合（在新建会话时现场合成、没有远端 `origin` 的本地项目组合）的主链路扩展协议，全部为可选内容、零破坏性变更：旧后端、旧客户端与旧流程的读法与以前完全相同。
  - `client/http.json` 的 `health` 新增可选能力声明 `ephemeralCompositions`（只能是 `true`，与 `immediateChanges` 同风格）：有它才允许在 `POST /v1/submissions` 的新建会话默认目标里带 `members`；没有的旧后端不展示多选组合入口。样例保留旧的，另补带它的一份。
  - `client/http.json` 补录现行 `POST /v1/submissions`（操作 `submissions`，依据主库 `Composers.submit`、`coda/submission@1` 的 schema 与客户端 `ComposerSubmission.swift` 的真实请求）：请求体是 `requestId`、`composer`（`new:<projectId>` 或会话 ID）、`text`、`agent`、`defaultTarget`，可选的 `attachments`、`quotes`、`trigger`、`draftRevision`，不带模式的快照（那是服务端的）；应答是 `coda/submission@1` 记录（`spec`、`status.results`，受理后某个目标被拒时整份仍是 200、那一条 `state` 为 `refused`），不再混用 `common.schema.json` 的写入回执 `submission`（旧定义不动，`thread-create`、`thread-message`、`thread-retry` 照旧）。补齐 `errors`（400 `invalid_input`、`invalid_environment`，401，403 `forbidden`，404 `not_found`，409 `idempotency_conflict`、`environment_cycle`、`checkout_conflict`）与样例：普通单项目新建、带 `members` 合成、成员集合相同顺序不同、同键异体、少于 2 项、重复项、与 `checkout` 并用、未登记的项目、受限访客、受理后目标被拒。
  - `defaultTarget`（`kind` 为 `thread`）新增可选 `members`：至少 2 个互异的、本机已登记的项目 ID（`minItems: 2`、`uniqueItems: true`）。成员没有主次，顺序不影响成员集合的语义与幂等规范化（同一 `requestId` 下集合相同顺序不同视为同一内容）；后端固定以受管本地入口走新工作副本，所以带 `members` 时不接受 `checkout` 与 `handoffSource`，也不接受受限访客。`members` 不进 `message`、`loop` 目标。
  - `client/common.schema.json` 新增 `projectRow`（快照与变化的 `projects` 条目，字段照旧、可以多出）并声明可选布尔 `ephemeral`：匿名临时组合为 `true`，普通项目省略或为 `false`，旧数据缺省按 `false`；`snapshot` 的 `projects` 与 `changes` 的 `sections.projects` 引用它。`client/README.md` 同步（操作索引、`common.schema.json` 的内容、能力判断、新增「输入框提交与匿名临时组合」）。
  - `workflow/environment-changes.json` 的 `repo` 说明明确：托管的匿名本地入口 `self` 没有远端 `origin`，用 `local-project:<projectId>`（小写 UUID）标识；成员仓仍是规范的远端仓库身份。`environmentChangesProblem` 补上这条不变量：`repo` 以 `local-project:` 开头只允许用在 `mount` 为 `self`、`mapping` 为 `entry` 且 `repo` 等于 `local-project:` 加 `entryProjectId` 的成员上（并要求是小写 UUID），本地根不会泄露到普通成员，也不能指向别的项目；`repo` 是远端身份的既有清单读法与以前完全相同。
  - `submissions` 的检查顺序、投递阶段与访客限制按主库现行行为写明（评审更正）：顶层不合先回 400，然后先按 `requestId` 查身份（换了内容回 409，`defaultTarget.kind` 是不认识的值也先回 409，不看目标），身份没用过才查整份提交的形状；`checkout` 受理只按形状收（`kind` 与可选 `baseRef`），`worktree` 缺 `baseRef` 等到投递才被拒，是 200 应答里 `refused`、`invalid_input` 的结果，不是 400，请求 schema 不再硬性要求 `baseRef`；受限访客（有项目授权）在受理前受 403 限制：不能带 `trigger`、非空 `attachments`，不能写 `defaultTarget.run`（含 `false`），目标只能是被授权项目的新会话或自己会话的消息，带 `members` 的 403 只适用于声明 `ephemeralCompositions: true` 的后端；记录里的目标（`spec.defaultTarget`、`spec.targets[]`、`status.results[].target`）共用一个定义，带可选布尔 `open`（客户端读它决定是否打开新会话）。`client/README.md` 的「身份」条同步写明 `POST /v1/submissions` 与 `POST /v1/threads` 的顺序不同。
- 测试：`test/client.test.mjs` 覆盖 `health.ephemeralCompositions`（可选、只能是 `true`、样例）、`submissions` 的请求（`members` 合法、少于 2 项、重复项、非字符串项、与 `checkout`、`handoffSource` 并用、放在 `message`、`loop` 目标里、多余的字段、缺必填字段）与应答（`coda/submission@1`、不是写入回执）、样例与错误清单，`projectRow` 的 `ephemeral` 与 `snapshot`、`changes` 的引用，既有的 `replays` 用例不变；`test/environment-changes.test.mjs` 覆盖合法的受管本地入口（单独或带远端成员）通过，别的项目的 UUID、非小写 UUID、非 `self` 成员、非入口的 `self` 被拒。
- 依据 README「版本」一节：新增可选内容，升次版本；`stable/` 不动，已有导出不变。`members`、`ephemeralCompositions`、`ephemeral` 与 `local-project:` 是约定在先：主库实现它们之前，这些字段不会出现在应答里，`http.json` 的 `source.commit` 仍是原提交。

## 6.50.0 — 2026-12-08

- 插件类型（`plugin.d.mts`，内部面）新增验签后的只读调用人身份与项目上下文，全部为可选内容，向后兼容：不用它们的插件读法与以前完全相同。
  - 新增并导出 `CallerPrincipal`：`subject`（宿主从人证验签得到的个人公钥，`ed25519:` 加 64 位小写十六进制）、`owner`（`true` 为本机管理员，`false` 为受限访客）、可选的 `grant`、`project`、`scopes`（受限访客命中访问授权时的授权 ID、项目 ID 与允许的 scope），字段均为只读。
  - `CallerOrigin` 新增可选 `principal`，由此 `Caller`（`Context.caller`）与 `ServiceCaller`（`ServeContext.caller`）一并带上；`FriendCaller` 同步声明 `principal?: never`，`StreamCaller` 的判别不变。`ViewInstance.caller` 新增可选 `principal`；`ViewInstance.context` 新增可选 `project`（`string | null`），为空白草稿态打开侧栏预留，`session`、`args` 与 `onContext` 不变。
  - 安全语义：`principal` 只由本机宿主从已验签的人证结果注入，绝不采信页面、请求体与参数或其他调用方的自报，也不凭信任转发；旧通道、旧宿主或无法由本机验签的跨机转发场景下缺省；缺少 `principal` 绝不得视为获得访客写权限。
  - 不改 `stable/`（`manifest.json`、`view.json`）与 `vectors/view-bridge.json`，不新增 `window.coda.project`。
- 测试：`test/types.test.mjs` 导出清单加入 `CallerOrigin`、`CallerPrincipal`；`FriendCaller` 的 `never` 断言覆盖 `principal`；新增用例覆盖 `CallerPrincipal` 的只读字段与安全边界注释、`CallerOrigin.principal`、`ViewInstance.caller.principal`、`ViewInstance.context.project`，不含具体业务插件名，且 `stable/view.json` 没有 `window.coda.project`。README「插件的类型」同步列出。
- 依据 README「版本」一节：新增可选内容，升次版本；`stable/` 不动，已有导出不变。

## 6.49.0 — 2026-12-08

- 流程动作（`workflow/actions.json`）为跨项目环境运行新增与扩展，向后兼容：不写新参数的流程读法与以前完全相同，已有流程不受影响。
  - 新增动作 `session-environment-changes`：无参数；读取发起会话冻结环境的入口与全部成员工作树的改动清单、本机注册的项目映射以及阻塞原因，只基于运行所属的会话与入口项目，不接收外部路径或仓库参数；输出 `snapshot`（JSON 文本），不回显宿主的绝对路径或凭据。
  - `snapshot` 的共享结构新增 `workflow/environment-changes.json`（JSON Schema 2020-12，`$id` 为 `https://coda.pub/schema/bpmn/1.0/environment-changes.json`，包内导出 `./workflow/*` 已覆盖）：`version`（1）、`checkoutId`、`entryProjectId`、`members`（至少一项，`mount` 不重复），每个成员有 `mount`、`repo`、`baseRef`、`frozenCommit`、`expectedBranch`、项目映射（`mapping`：entry、unique、missing、ambiguous，`projectId`、`candidates`）、工作树状态（`worktree`：present、absent、foreign、unreadable，及 `branch`、`head`、`dirty`、`descendsFromFrozen`、`treeChanged`）、`disposition`（unchanged、no-net-change、ready、blocked）与 `reasons`（DIRTY、WRONG_BRANCH、DETACHED、DIVERGED、NO_PROJECT、AMBIGUOUS_PROJECT、TREE_ABSENT、FOREIGN_TREE、READ_FAILED）。
  - 新增导出 `CODA_ENVIRONMENT_CHANGES`（该 schema）与 `environmentChangesProblem(snapshot, where = '环境改动清单')`（收已解析的对象，合法返回 `null`，否则返回「位置：说明」）：在 schema 之上检查跨字段的不变量：入口恰一个且在最前、其 `projectId` 等于 `entryProjectId`；映射与 `NO_PROJECT`、`AMBIGUOUS_PROJECT` 相互对应；工作树不是 present 时必须是 blocked、带对应的树状态原因、Git 字段全为 null（读不到、不存在、不是这个环境的树不会被当作没有改动）；present 时 `DETACHED`、`WRONG_BRANCH`、`DIRTY`、`DIVERGED` 与分支、`dirty`、`descendsFromFrozen` 互为充要；四种 `disposition` 各有唯一的含义（没改动的成员保留映射诊断但不阻断，有改动而项目没对上才阻断）。
  - `hook-joiners` 新增可选参数 `project`（精确的本机注册项目 ID），`requires` 为 `commit` 与 `hook`：显式指定时须同时给两者，由宿主限定为发起项目与冻结环境成员；省略时保持原同仓语义。显式项目模式除 `list`、`count` 外另返回 `optionsDigest`（`sha256:<64 位小写十六进制>`，不含查询的 commit）。
  - `run-workflows` 新增可选参数 `project`（`requires` `commit`，显式模式采用独立的插件副本根）与 `expectedOptions`（`requires` `project` 与 `only`，校验 `hook-joiners` 的 `optionsDigest`，失配报 `binding_conflict` 且不启动子运行）；省略 `project` 时保持原同仓语义。
  - 没有给旧动作加无条件的 `pattern.commit`，已有同仓流程的写法不受影响。静态检查沿用既有的 `params`、`required`、`requires` 规则（写成文字或表达式都按参数名检查），`workflow.mjs` 无需改动。
- 测试：`test/environment-changes.test.mjs` 覆盖各种合法成员状态与各类反例（不可读、缺失、异树伪装成无改动，映射与原因不符，四种 disposition 与事实不符，入口缺失、不在最前或重复，`mount` 重复，多余字段，非法 SHA）；`test/workflow.test.mjs` 覆盖 `session-environment-changes` 无参通过与多余参数被拒；`hook-joiners`、`run-workflows` 的旧用法、带 `project` 的合法写法（文字与表达式）、`project` 缺 `commit` 或 `hook`、`expectedOptions` 缺 `project` 或 `only`；`test/joins.test.mjs` 更新两个动作的参数列表。
- 依据 README「版本」一节：新增可选内容，升次版本；`stable/` 不动，已有导出不变。宿主须已实现这些语义才能运行写了新参数的流程。

## 6.48.0 — 2026-12-08

- 流程方言为 `bpmn:CallActivity` 新增两个可选属性（`moddle.json` 的 `CallActivityProperties`，`values.json` 同名定义），向后兼容：不写的流程读法与以前完全相同，已有流程不受影响。
  - `coda:project`：目标项目名或项目 ID，非空，可写静态值或「=」开头的 FEEL 表达式（不收 `{{ … }}`，至多 4000 个字符）；不写则沿用父运行所在的项目。
  - `coda:commit`：目标提交，7–40 位小写十六进制 SHA，或「=」开头的 FEEL 表达式（至多 4000 个字符）；不写则同项目沿用既有的查找规则，跨项目取目标仓远端默认分支。可以只写 `coda:commit` 而不写 `coda:project`。
  - 两者只能写在 `callActivity` 上，写在 process、scriptTask、userTask 等其他节点上仍报「无法识别」；与 `calledElement`、`coda:param` 可并用，`callActivity` 仍须有合法的 `calledElement`、仍不能写 `coda:output`。
  - 方言只检查写法与 FEEL 语法；项目与提交能否解析、`coda:mergedOnly` 的核对等由宿主在调用时检查。旧宿主读到这两个属性会按无法识别的内容拒绝，要运行写了它们的流程，宿主须已实现这一语义。
- 测试：`test/workflow.test.mjs` 覆盖静态与 FEEL 值、短与完整 SHA、单写与都省略、空串与纯空白、非法 SHA、空与非法 FEEL、`{{ … }}` 模板；`test/structure.test.mjs` 覆盖误放到其他节点、与 `calledElement`、`coda:param`、多实例并用、仍拒绝 `coda:output`。
- 依据 README「版本」一节：新增可选内容，升次版本；`stable/` 不动，已有导出不变。

## 6.47.0 — 2026-12-06

- 新增共用测试向量（`vectors/`），后端与各客户端各自对照同一版本核对实现，不再互相读源码。每个向量一份 JSON 正本加一份 JSON Schema（`$id` 为 `https://coda.pub/vectors/<名字>.schema.json`），说明见 `vectors/README.md`：
  - `timeline-kinds`：会话历史里的 kind，`stored`（存储的条目种类）与 `derived`（历史分页插入的 `process_summary`、`place`）。
  - `jcs`：RFC 8785 规范化，输入以 JSON 文本给出，含键序、转义、数字写法与必须拒绝的落单代理项。
  - `friend-invite-seal`：好友邀请封装 EnvelopeV1（X25519、HKDF-SHA256、AES-256-GCM），给出固定测试密钥、盐与 nonce 下的封装结果和中间值、改动后必须打不开的封装、不能封装的弱公钥、严格 base64url 的接受与拒绝。密钥都是仅供测试的固定值。
  - `composer-protocol`：`coda/composer@1` 与 `coda/submission@1` 的清单样例，作为唯一正本。
  - `telemetry-gap`：遥测事件 `gap` 在上报请求里的 JSON Schema（字段、类型、取值，含入队时补上的 `id`、`at`、`commit`）和正反样例，以及服务端收到它们的固定时刻 `receivedAt`：每个样例的 `at` 都在服务端信得过的范围里，`id` 各不相同，正反例直接送进主库遥测测试（时钟取 `receivedAt`）时正例都存、反例只因所说的字段被拒。
  - `view-bridge`：插件页面桥 `window.coda` 的成员，按 API Level 分组列出（截至 Level 61）；只列名字，承诺内容仍在 `stable/view.json`，那里的每个 `window.coda.*` 成员都在其中。
- 导出新增 `./vectors/*`（`./vectors/accord.json` 照旧）。
- 新增客户端与后端的 HTTP 契约（`client/`），客户端只靠它与后端对话、不读后端源码，说明见 `client/README.md`：
  - `http.json`：按客户端实际调用点整理的 30 个操作（健康检查、快照与列表版本协商、带增量的变化长轮询、选项、会话详情与历史分页、执行过程、子会话与归档分页、新建与发消息、草稿、重试、取消与停止、附件上传、附件与预览图的读回、记录的流、Blob 的读取与内容上传、旧的整份读文件、本机协议上报、已读回执、门房的状况与重启），每个写方法、路径、认证、请求与响应的 JSON Schema、错误、版本或能力条件、主库里的实现位置，并带请求/响应样例；形状由 `http.schema.json` 定义：几个方法同一入口时写成数组（如 GET 与 HEAD），路径模板的 `{/名字*}` 是零段或多段；`auth` 按入口分 `bearer`（`/v1`，认不出回 401）、`porter-caller`（门房重启，认不出回 403，从不回 401）、`bearer-optional`（门房状况）；`response.status` 可以是 `any`，这时凭 `answered` 给的响应头分开操作自己的应答与入口的拒绝；`contentType` 为 `*/*` 时由应答自己给出；样例可以用 `replays` 标明是另一个样例的重放。
  - `common.schema.json`：错误体、`readVersion`、`writeVersion`、`requestId`、附件、草稿、列表行、写入回执。
  - `push-payload.schema.json`：通知扩展与推送网关共用的推送载荷字段；`push.json` 是正反样例。
  - 正文分开写插件 API Level、HTTP `/v1` 版本、列表版本三种版本各自什么时候变、客户端怎么判断。
  - 来源为主库提交 `e560ffe52ce8b156f4bc29df88332ac8a23c5add`。所有 schema 的 `$id` 为 `https://coda.pub/client/<文件>`。
- 导出新增 `./client/*`。
- 测试：`test/vectors.test.mjs` 检查每份 schema 本身合法、正本符合 schema，并用测试内的 JCS 参考实现与 `node:crypto` 重新算出 JCS 输出和封装结果，逐条核对遥测正反样例（`at` 在 `receivedAt` 前 7 天到后 1 天之内、`id` 不重复）、页面桥成员与 `stable/view.json` 对齐。
- 测试：`test/client.test.mjs` 检查 `client/` 的每份 schema 本身合法、操作清单与推送样例符合各自的 schema，每个操作的 schema 都能编译，成功样例的查询参数、请求体与应答体符合操作的 schema，失败样例是共用错误体且列在该操作的错误里（声明了 `answered` 的操作凭那个响应头判断成败），400 以外的失败样例的请求也符合操作的 schema；重放样例与原样例请求相同、第一次写入定下的字段相同、整份应答不同；历史页的执行过程摘要正好构成展开它的请求；推送样例不超过 4096 字节，客户端能否认出目标、能否存成回复预览与样例所标相符。
- 整体评审后对照主库 `6db3479bee883dc478fdec9dbe6802fc675981e8`（契约涉及的实现文件与 `e560ffe5` 相同）更正的契约与样例：
  - 重试分清两个身份：`requestId` 选中失败的写入，`commandId` 是这一次重试的身份、每次投递复用，必填；同一 `commandId` 内容不同回 409 `idempotency_conflict`，此刻不能重试回 409 `unsafe_retry`（原写的 `invalid_state` 不对）。
  - 写入回执的重放回的是此刻重新读出的状态，不是第一次的整份回执；第一次写入定下、重放不变的只有 `operation` 的 `requestId`、`threadId`、`inputId`、`clearedDraftRevision`，这几项与 `stage` 在 schema 里改为必填。
  - 发消息清草稿还要求草稿的当前版本正好等于 `draftRevision`（文字去掉首尾空白后相同、附件 ID 与顺序相同），补上发送成功而草稿不清的样例和重放样例。
  - 新建会话的幂等冲突样例带上合法的 `baseRef`；`checkout` 的 schema 写明 worktree 必须带 `baseRef`、其余不收，并补上先回 400 的样例。
  - 新建会话的 `checkout.kind` 为 handoff 时 `handoffSource` 必填（至多 100 个字符、不能全是空白），补上成功与缺它回 400 的样例。
  - 取消预览的 `turn` 是必填的布尔值，`fingerprint` 是 64 位小写十六进制。
  - 历史页的执行过程摘要样例带全 `data`（含 `historyVersion` 与完整的 SHA-256 `revision`），展开请求从它原样构成。
  - 选项目录写明只有同一 epoch 内 1 ≤ `since` ≤ 当前修订号才回增量，`since=0` 回整份，补上样例。
  - 附件读回拆成 `upload-read` 与 `upload-preview-read`；记录的流的路径可接后缀、状态码由流决定（凭 `X-Coda-Stream: answered` 区分）、媒体类型由流给出；Blob 读取收 GET 与 HEAD、媒体类型是内容自己的；各补样例。Blob 读取另列出插件服务开始回答之前可能的失败（404、409 `forbidden` / `timeout` / 激活失败、500、503）与转取好友内容的 409 `peer_error`、413，每条用 `http.schema.json` 新增的 `errors[].schema` 给出应答体。
  - 门房重启认不出调用方回 403，通用认证不再笼统承诺 401。
  - `telemetry-gap` 的 `event` 收客户端发送的 `commit`，补正反样例；客户端在 `Telemetry.summary` 入队之后断言。
- 依据 README「版本」一节：新增内容，升次版本；`stable/` 不动，已有导出不变。共用测试向量与客户端 HTTP 契约合在这一个版本里发。

## 6.46.0 — 2026-12-06

- Agent 清单及 `AgentDeclaration` 支持 Core API Level 60 已有的可选 `isolated.command`。对象只收必填的 `command` 字段，字符串长度为 1–4096。
- 按清单内部面规则升次版本，稳定面不变。

## 6.45.0 — 2026-12-06

- 模块类型新增 `coda.isolated.stop({ runtime, scope, participant })`，需要 Core API Level 61。出借插件在核实清理授权后，等待自己托管的隔离进程退出，再清理会话目录。
- 这是模块内部面的新增接口，沿用次版本规则。`stable/` 和协议 Schema 不变。

## 6.44.0 — 2026-12-03

- 这是在 6.43.0 之上的次版本。依据 README「版本」一节：清单的 `contributes` 键与 `agents[]` 的可选字段属于内部面，只加可选的键与字段，升次版本；`stable/` 不动（`packagedAgents` 与 `packaged` 不在稳定面里），旧清单一律照旧通过。对应 Coda 的 API Level 48（封装 Agent）。
- 新增 `schemas/plugin/packaged-agents.json`：`contributes.packagedAgents`，每项 `id`、`displayName`、`description`、`agents`、`grants` 必填，`instructions`、`skills` 可省；`grants: []` 是只能对话。`id` 在插件里不重复。
- `schemas/plugin/agents.json`：`contributes.agents[]` 新增可选的 `packaged`，只能写 `true`（承诺启动环境带 `CODA_AGENT_POLICY=packaged` 时关掉自带工具与外部配置）。
- 固定禁授直接在清单校验时拒绝：`tool:spawn`、`new_session`、`send`、`answer_card`、`workflow_run`、`workflow_resume`、`plugin_check`、`workflow_check`；`coda/` 开头协议与 `remote-exec/machine@1` 的 `group:`、`operation:`；能力 `approve-command/approve-command`、`host/run-held`。写法不对的授予也拒绝。
- 有效的 `group:` 或 `operation:` 落到写流上，清单校验照常接受：展开时过滤、调用时拦截属于 Coda 后端行为，协议包不另造展开机制。
- 测试：`test/packaged-agents.test.mjs` 分开守住三件事：合法形状与空授予、固定禁授即拒，写流由 Coda 处理（清单不拒）；`test/validate.test.mjs` 的 schema 清单加上 `packaged-agents.json`。
- 文档：README 新增「封装 Agent」一节，写明清单只核对形状与禁授，不验证进程行为。

## 6.43.0 — 2026-12-03

- 这是在 6.42.0 之上的次版本，只改说明文字：流的声明、查询参数、形状与权限组一字未动，`stable/` 不动，旧记录照旧通过。依据 README「版本」一节，说明的含义有变化（`project-out` 多接受一种 `turn`）属于内部面，升次版本。
- `schemas/protocol/v1/agent.json`：`project-out` 的说明加「接续轮次」：`turn` 是持有方仍记得的那一轮时，再取是同一份快照；持有方对每个参与者只记最近一轮，不记得的轮次号都按接续轮次处理（没收过的新 UUID、之后又取过别的号而被替换掉的那一轮、持有方重启后不再记得的那一轮），这时持有方把副本此刻的状态重新固定为这一轮的结果，交出自上一次 `project-in` 的起点以来的累计结果（以那个起点为前置），用于 Agent 不经 `session/prompt` 改了副本之后取回；不记得的轮次号重新固定的是副本此刻的状态，所以借用方要保证同一份结果，只能在取下一个号之前重取；还有一轮没结束、或没有可接续的起点（没收过 `project-in`、副本已不在，如好友副本在持有方重启时被清掉）时以 `not_found` 拒绝。`project-in` 的说明补一句：持有方收下起点时，副本里还没取回的改动会被丢掉，借用方应先取回。`coda/agent-gateway@1` 的同名流照旧「同 `coda/agent@1`」，网关只转发、不看 `turn`。
- 文档：README、`docs/protocol.md` 同步。

## 6.42.0 — 2026-12-03

- 这是在 6.41.0 之上的次版本。依据 README「版本」一节：协议定义属于内部面，新增两条流升次版本；`stable/` 不动，已有流的声明和查询参数不变，`acp-out` 的问候新增可选字段 `root`，`acp-in` 的说明有变化，权限组 `read`、`spawn` 不变，`lend` 增加 `attachment-in` 和 `file-out`，旧记录照旧通过。
- `schemas/protocol/v1/agent.json`：新增流 `attachment-in`（`write`，字节流）：借用方把一个附件文件交给持有方，查询参数 `participant`、`attachment`（UUID）、`name`（文件名）必填，`grant` 可选；成功回 `200`、`application/json`，应答体 `{"path":"<绝对路径>"}`，是这个参与者的 Agent 进程能打开的路径。请求体大小、文件名的字节数上限、替换与保留的约定写在说明里。这个参与者此刻没有活着的接入时拒绝，什么也不留（按开始接收时判断）。加入权限组 `lend`。`acp-in` 的说明：借用方给的 `params.additionalDirectories` 不采用，持有方可以换成自己的目录。
- `schemas/protocol/v1/agent.json`：新增流 `file-out`（`read`，字节流）：借用方把 Agent 那边的一个文件取回来，查询参数 `participant`（UUID）、`path` 必填，`grant` 可选，没有 `connection`；只能取这个参与者的项目副本（没有项目副本时是工作目录）、经 `attachment-in` 收到的附件、它的临时目录里的普通文件；支持单段 `Range`（`200`、`206`、`416`），不设文件大小上限；失败是 `invalid_input`、`forbidden`、`not_found`，带 `grant` 时持有方另有出借限制，不满足时 `conflict`。加入权限组 `lend`。
- `schemas/protocol/v1/agent-gateway.json`：新增同名代理流 `attachment-in`、`file-out`，各多一个必填的 `target`，没有 `grant`，不进权限组；请求的 `Range`、成功的应答（状态与头）和失败都原样带回给调用方。
- `schemas/protocol/v1/agent.json`：`acp-out` 的问候多一个可选字段 `root`（字符串）：Agent 进程看到的项目副本根的绝对路径。这次接入有项目副本、且问候里的 `cwd` 不是按 Agent 进程看到的路径写的（现在就是带 `grant` 的接入）时才给；借用方只用它认出 Agent 发出的内容里落在它之下的路径，不得当成自己这台能打开的路径。`file-out` 的 `path` 的说法改清楚：必须是绝对路径，不收相对路径；可以是真实绝对路径，带 `grant` 时也可以是 `/project`、`/project/…` 的逻辑路径，指项目副本里的对应位置，没有项目副本时指 Agent 的工作目录。
- 文档：README、`docs/protocol.md` 同步（记录流一节补一段通用的话：`read` 的字节流可以认 `Range`，认不认由流的说明写明）；`test/protocol.test.mjs` 守住新流的参数、文件名与路径、权限组与两处流清单。

## 6.41.0 — 2026-12-03

- 这是在 6.40.0 之上的次版本，只改版本号与这条记录，包里的声明一字未动。对应 Coda 的 API Level 44：浮窗新增页面事件 `screens`（`window.coda.on('screens', 函数)`，只在浮窗里发出），载荷 `{ screens, frame }`，`screens` 与 `coda.screens()` 的回答同形（每块屏幕 `{ frame, visible, main }`，坐标同 `place`），`frame` 是窗口现在的位置 `{ x, y, width, height }`；屏幕变了或窗口被挪了，发一次，屏幕没变也没被挪就不发（只有缩放比例变了也算变了，载荷里没有缩放比例）；只有 iPhone 上，同一轮布局里的变化合并成一次通知，是这一轮结算后的状态，之后再变化会再通知一次。契约见 Coda 仓库 `docs/plugins.md` 的「视图」与「浮窗」两节。
- 为什么没有声明：包里没有任何页面事件的类型（`plugin.d.mts` 没有页面端的 `coda.on`），`stable/view.json` 的 `window.coda.on` 也只列 `toolbar`、`visibility`、`back`、`theme`、`context`，后加的 `header`、`keyboard`、`input`、`pointer` 同样没有。`screens` 照同样的做法，不进稳定面，`stable/` 不动、`revision` 不变。

## 6.40.0 — 2026-12-02

- 这是在 6.39.0 之上的次版本。依据 README「版本」一节：新增核心协议与 `coda/agent@1` 的新操作、新权限组、可选入参属于内部面，升次版本；`stable/` 不动，`read`、`spawn` 两组与 `spawn` 操作一字未改，四条流加了可选的 `grant`、改了说明，旧记录照旧通过。
- 新种类 `coda/agent-gateway@1`（`schemas/protocol/v1/agent-gateway.json`，复数名 `agent-gateways`，`AGENT_GATEWAY_PROTOCOL`，在 `CORE_PROTOCOLS` 里）：本机一个「可借 Agent 的来源」，由提供方插件实现。spec 为空；status `{ catalogRevision }`；查询操作 `catalog`，结果 `{ targets }`（至多 500 项，每项 `{ id, location, spec }`，`spec` 与 `coda/agent@1` 的相同）；四条流 `acp-out`、`acp-in`、`project-in`、`project-out` 同 `coda/agent@1` 的同名流、各多一个必填的 `target`，网关一侧没有 `grant`。不在任何权限组里：除 Coda 自己的组件外，只有提供方插件（定义或实现这个种类的）能调。目标号与借用端和空间里 Agent 记录的 UUID、其他网关的目标号共用一个寻址范围，按小写比较，须唯一（只写在说明里，机器不校验）；`catalog` 的回答按 `{ "result": { "targets": [...] } }` 整个编码后的 UTF-8 字节数计，不超过 1 MiB，超出时整次查询失败。
- `schemas/protocol/v1/agent.json`：四条流各加可选入参 `grant`；新操作 `forget`（`idempotent`，输入 `{ grant }`，清掉这份授权在本机的借出状态；不要求这条 Agent 此刻可借，记录在就能调；清不干净时调用以错误失败，可以重试；这条 Agent 记录已不在（Agent 已卸载）时调不到，本机留下的状态没有定时清理：持有方在启动时清掉所有好友的项目副本，并在启动时、之后每次收到带 `grant` 的 `project-in` 或 `acp-out` 时，回收闲置超过 7 天的好友原生状态）；新权限组 `lend`（四条流加 `forget`）；四条流的说明改为只在 `lend` 组里，`acp-out`、`acp-in` 的说明另写带 `grant` 时的不同。
- 文档：README、`docs/protocol.md` 同步。

## 6.39.0 — 2026-12-02

- 这是在 6.38.0 之上的次版本。依据 README「版本」一节：只加清单的 `contributes` 键与模块的 `coda` 方法（内部面），升次版本；`stable/` 不动。
- 清单 `contributes.friendTunnels`（`schemas/plugin/friend-tunnels.json`，作公开数据放在包里，**不**接进通用清单 `plugin.json`、不在 `TYPES` 里、不改 `stable/manifest.json`，同 `friendStreams`：由登记这个键的 Coda 贡献点引用 `SCHEMAS['friend-tunnels.json']`，用 `contributionProblem` 校验；`manifestProblem` 不查它）：对象 `{ relay?, endpoints? }`，`relay` 是布尔，`endpoints` 是 1 到 64 个不重复的端点名；至少有效声明一项（`relay` 为 `true` 或 `endpoints` 非空），不收别的键。只校验形状。`ManifestContributions` 加可选的 `friendTunnels`。
- `./types`（`plugin.d.mts`）：`Coda` 新增 `openTunnel(options)`（拨一条端到端认证的好友隧道，直连或经中继，返回支持半关闭的 `Duplex`）与 `serveTunnel(handlers)`（注册中继放行策略与端点，`dispose()` 撤回并中断活动交换）。新增导出 `TunnelNode`、`TunnelEndpoint`、`TunnelError`、`OpenTunnelOptions`、`TunnelRelayOpening`、`TunnelRelayDecision`、`TunnelPeer`、`TunnelEndpointHandler`、`ServeTunnelHandlers`；`node:stream` 的导入加了 `Duplex`。
- 文档：`docs/protocol.md` 在 `friendStreams` 之后写 `friendTunnels`；README 的清单键与类型清单同步。
- 没有补的：权限组 `coda/accord@1` 的 `friend-tunnels`。同 `friend-streams`，这个协议由 Coda 自己登记，定义不在本包里。

## 6.38.0 — 2026-12-02

- 这是在 6.37.0 之上的次版本。依据 README「版本」一节：`coda/agent@1` 只加两条流，升次版本；`stable/` 不动，`spawn`、权限组与已有的流不变。
- `schemas/protocol/v1/agent.json`：新增流 `project-in`（`write`）与 `project-out`（`read`），都是字节流，查询参数 `participant`、`turn`（UUID，都必填，不收别的参数）：借用方把一轮的起点交给持有方，轮末取回结果，传的是 git bundle。不在任何权限组里。

## 6.37.0 — 2026-12-02

- 这是在 6.36.0 之上的次版本。依据 README「版本」一节：只加可选的 format 与字段、放宽限制，升次版本；`stable/manifest.json` 只增不减，`revision` 由 6 增到 16（新增 9 条路径，另有 1 个新取值，每项加一），旧设置照旧通过。
- `schemas/plugin/setting.json`：设置新增通用的空间记录选择格式 `format: coda-record`（文本），用新字段 `recordKinds` 声明能选哪些协议的记录，不再为每种业务对象新增 `coda-xxx` 格式（例如飞书账号写 `recordKinds: ["feishu/account@1"]`）。原有 7 个 format 不变。
  - `recordKinds` 是 1–20 个不重复的协议名（与协议定义的 `name` 同一写法，如 `feishu/account@1`）；写了 `format: coda-record` 必须写 `recordKinds`，写了 `recordKinds` 必须是 `format: coda-record`，所以普通文本、`coda-model-provider`、密文（`writeOnly`）、数组顶层都不能写它。`coda-record` 不能同时写 `enum`。
  - 能用在顶层的单值设置、表格的单值项（`additionalProperties`）、表格与一列行的列；多选写成 `type: array`、`items: { type: string, format: coda-record, recordKinds }`（可写 `uniqueItems: true`），`items` 只收这三个键，数组层不写 `format`、`minimum`、`maximum`、`recordKinds`。
- `stable/manifest.json`：新增 `contributes.configuration.properties.*` 下的 `format`（`coda-record`）、`recordKinds`、`items.format`、`items.recordKinds`、`additionalProperties.format`、`additionalProperties.recordKinds`、`additionalProperties.properties.*.recordKinds`、`items.properties.*.format`、`items.properties.*.recordKinds`；`additionalProperties.properties.*.format` 的取值加 `coda-record`。
- 测试：`test/validate.test.mjs` 加正反例，`test/stable.test.mjs` 加覆盖这些路径的样本。

## 6.36.0 — 2026-12-02

- 这是在 6.35.0 之上的次版本。依据 README「版本」一节：两样都是内部面（清单的 `contributes` 键、模块的 `coda` 对象），移除升次版本；`stable/` 不动。
- 撤掉清单 `contributes.agentEntrances`（6.34.0 加入）：删 `schemas/plugin/agent-entrances.json`，`SCHEMAS` 里不再有 `agent-entrances.json`；`./types` 的 `ManifestContributions` 去掉 `agentEntrances`；README、`docs/protocol.md` 的说明同步。仍写着这个键的清单照旧：它不在任何已登记的类型里，`manifestProblem` 不作判断，返回 `null`。
- 撤掉模块方法 `coda.spawnAgent` 及其权限说明 `spawn-agent`（6.32.0 加入）：`./types` 的 `Coda` 去掉它。
- 原因：唯一的使用者 relay 插件已退役，跨机器接 Agent 由 Coda 后端自带。
- `coda/agent@1` 的 `tiers`、`acp-out`、`acp-in` 与 `coda.openStream` 不变。

## 6.35.0 — 2026-12-01

- 这是在 6.34.0 之上的次版本。依据 README「版本」一节：协议定义属于内部面，`coda/agent@1` 只加两条流，升次版本；`stable/` 不动，`spawn` 与权限组（`read`、`spawn`）一字未改，旧记录照旧通过。两条流不进任何权限组，不影响 Coda 的插件接口面，所以这一版不对应新的 API Level。
- 更正：6.34.0 一节说「给 Coda API Level 31 用」，实际落在 Level 33（main 上先后合进了别的需求）；6.34.0 一节的原文不改。
- `schemas/protocol/v1/agent.json`：`coda/agent@1` 新增 `streams`，让会话用空间里另一台机器上的 Agent（会话和项目在这台，Agent 程序在那台）：另一台的后端打开这两条流，就等于在持有记录的机器上干净启动这个 Agent、把 ACP 接上。记录的流是半双工的，所以分成一条常开的下行和一条逐条提交的上行。
  - `acp-out`（`read`，`frames: true`）：查询参数 `participant`（借用方会话里这个参与者的 UUID，持有方用它连同来访机器、记录一起定出工作目录）与 `connection`（这一次接入的 UUID，每次新取），都必填，不收别的参数。打开即启动 Agent；成功后第一帧是一个非 JSON-RPC 的对象 `{"cwd":"<实际工作目录，绝对路径>"}`，其后每帧是 Agent 标准输出的一行 JSON 对象：持有方把读到的每一行用 JavaScript 的 JSON 解析后重新序列化成一帧，不保证逐字节相同（如 `{ "x": 1 }` 发出去是 `{"x":1}`，超出双精度的数字会变），也不校验它是不是 ACP 消息（正常情况下就是一条 ACP JSON-RPC 消息，不作保证）；持有方从 Agent 读到的一行超过 16 MiB（量的是读到的那一行，不是发出的帧：重新序列化后长度可能不同；读的一方按自己的上限量收到的帧，Coda 的借用方也是 16 MiB，超过的同样结束这次接入），或非空白的一行不是 JSON 对象（数组、坏的 JSON 等；空白行跳过），这条流出错结束，这次接入随之结束、Agent 进程被结束；空闲时每 30 秒补一个空行；读的一方断开，持有方就结束这个 Agent 进程；握手之前的失败按开流错误回答。
  - `acp-in`（`write`，`frames: true`）：查询参数 `connection`（同一次接入的那个，必填）。一次请求交一帧 JSON-RPC 消息，至多 16 MiB。持有方只核对这一帧形如 JSON-RPC 2.0（`jsonrpc` 是 `"2.0"`；要么是带字符串 `method` 的请求或通知，要么是带 `id`、且 `result` 与 `error` 恰有其一的答复；`id` 出现时须是字符串、数字或 `null`，请求、答复都一样），不核对 ACP 的方法和参数；通过了才按到达顺序写进 Agent 的标准输入、回 204（写进去的不保证与交来的逐字相同：借出什么由持有方说了算，它可以在写入前改写消息。现在只改两种：方法是 `session/new`、`session/load` 的，`params.cwd` 换成持有方的工作目录（就是 `acp-out` 问候里的 `cwd`），`params.mcpServers` 置为空数组，`params.additionalDirectories` 去掉；别的消息、别的字段持有方不改写（同样是 JSON 解析后重新序列化））；多于一帧、形状不对、超过 16 MiB、请求体没传完，都拒绝且什么也不写。204 只表示已交给 Agent，回答从 `acp-out` 回来；连接号对不上活着的进程时拒绝。
  - 两条流都不放进任何权限组（组仍只有 `read`、`spawn`），不对插件开放，由 Coda 自己的组件开和答。UUID 用 `pattern` 约束；16 MiB 的单帧上限（`acp-in` 量请求体里的那一帧，`acp-out` 量持有方从 Agent 读到的那一行）与 30 秒保活写在说明文字里：流的声明里没有大小字段。
- 文档：`docs/protocol.md` 的 `coda/agent@1` 部分、README 的 `coda/agent@1` 一句同步；`test/protocol.test.mjs` 守住两条流的声明、`spawn` 与权限组不变、旧记录照旧通过。

## 6.34.0 — 2026-12-01

- 这是在 6.33.0（模型服务的 `scope` 与 `modelServices`）之上的次版本。依据 README「版本」一节：协议定义、清单的 `contributes` 键与流程方言属于内部面，只加可选的字段与键，升次版本；`stable/` 不动，旧记录（没有 `tiers`）一律照旧被接受。这是给 Coda API Level 31 用的：各台机器发布 Agent 记录时多带审批档位，Agent 选择器里选别台的 Agent、派子会话时按那台的档位选模式。
- `schemas/protocol/v1/agent.json`：`coda/agent@1` 的 spec 多了可选的 `tiers`（不进 `required`）：对象或 `null`；对象的 `manual`、`auto`、`full` 各是哪个模式的 id（插件声明的档位各对应哪个模式；字符串，1–200 个字符，或 `null` 为没有这一档），`safe` 是安全模式的 id 数组，`default` 是 ACP 没报当前模式时相当于哪一档（`safe`、`manual`、`auto`、`full` 或 `null`），五个键都必填，不收别的键；提供它的插件没声明档位的为 `null`。这些 id 取自提供它的插件声明的档位，**不保证出现在这条记录的 `modes` 里**（`modes` 是 Agent 报上来的，目录没读到时为空）；读它的一方用之前自己看它在不在 `modes` 里，包不替它校验。
- 清单 `contributes.agentEntrances`（接线入口；`schemas/plugin/agent-entrances.json`，后端按 `SCHEMAS['agent-entrances.json']` 取，作公开数据放在包里，**不**接进通用清单 `plugin.json`、不在 `TYPES` 里，同 `friendStreams`、`agents`：由登记这个键的 Coda 贡献点引用，用 `contributionProblem` 校验；`manifestProblem` 不查它）：会话用别台的 Agent（会话和项目在这台，Agent 程序在那台）时，Coda 不起本机 Agent，而是起本机插件声明的入口，经 ACP 驱动它。每项 `{ command, via }`，`command` 是一行命令，`via` 是它靠目标机器上的哪种记录接过去（协议名，如 `relay/host@1`），同一种记录只写一项（`x-unique-by: ["via"]`），至多 16 项，不收别的键。入口不是 Agent：不出现在 Agent 列表里、不被探测、不发布。只校验形状。`ManifestContributions` 加可选的 `agentEntrances`。这个键暂不进稳定面。
- 流程方言：`coda:input` 类型 `agent` 的值（Agent 组合：`agent`，可选 `model`、`effort`、`mode`、`options`）多一个可选的 `agentTarget`：用别台的 Agent、会话在这台时，写那台 Agent 记录的 `coda://agents/<UUID>` 引用或 UUID，`agent` 仍写真 Agent 的 ID。`workflow/moddle.json` 里 `coda:input` 的说明同步；包里没有别处用 schema 穷举这组字段（设置的 `coda-agent` 格式只要求对象），所以没有别的 schema 要改。
- 文档：`docs/protocol.md`、README 的 `coda/agent@1` 字段表与 `agentEntrances` 同步；`test/protocol.test.mjs` 守住 `tiers` 的取值与拒收，`test/validate.test.mjs`、`test/types.test.mjs` 守住 `agentEntrances`。

## 6.33.0 — 2026-12-01

- 这是在 6.32.0 之上的次版本。依据 README「版本」一节：模块的 `coda` 对象与清单的 `contributes` 键属于内部面，只加可选的成员、类型与键，升次版本；`stable/` 不动，旧清单、旧插件一律照旧（`node scripts/stable-grows.mjs npm:latest` 通过）。为 Coda 的「去中心化空间模型路由」基座原语补齐协议：本机作用域的逻辑模型服务，以及查询全空间物理模型服务的模块接口。
- `schemas/plugin/model-providers.json`：每项新增可选的 `scope`（`space` 或 `local`，省略即 `space`）。`space` 是发布为空间里这台机器的物理模型服务；`local` 只在本机作为不带机器哈希的稳定名逻辑入口提供，不进空间目录、不跨机交付，其本机回环地址可在运行时经 `coda.modelServices.registerLocal()` 登记。`url` 不再无条件必填：`scope` 省略或为 `space` 时仍必填（行为与原来一致，错误说「缺 url：scope 省略或为 space 时 url 必填」），`scope` 为 `local` 时可写可不写；用 `if/then/else` 写成（`required` 只剩 `id`、`title`、`api`）。`key` 不受 `scope` 限制，只在 description 里说明 `local` 入口通常不配 `key`。`scope` 为别的值被拒绝。
- `./types`（`plugin.d.mts`）：`Coda` 新增 Trial 成员 `modelServices`：`listPhysical(options?: { api?: ModelServiceApi })`（只列 `scope` 为 `space` 的物理模型服务，不含 `local`）、`registerLocal(id, { url, revision? })`（登记本插件声明的 `scope: "local"` 模型服务的运行时本机地址与模型目录 revision，回答 `LocalModelServiceHandle`）、`onPhysicalChanged(fn)`（物理模型服务列表变化时回调，回答 `Disposable`）。新增导出 `ModelServiceApi`、`PhysicalModelService`（`kind`、`id`、`name`、`owner`、`location`、`ref`、`title`、`url`、`path`、`stamp`、`local`、`offline`、`heardAt`）、`LocalModelServiceHandle`（继承 `Disposable`；`id`、`api`、`name`、`service` 只读，`update({ url?, revision? })`，仅地址或 revision 变了才触发刷新）。
- 文档：`docs/protocol.md` 在 `friendStreams` 之后写 `modelProviders` 的 `scope` 与 `coda.modelServices`；README 的类型清单同步。

## 6.32.0 — 2026-12-01

- 这是在 6.31.0 之上的次版本。依据 README「版本」一节：模块的 `coda` 对象与清单的 `contributes` 键属于内部面，只加可选的成员、类型与键，升次版本；`stable/` 不动，旧清单、旧插件一律照旧。对应 Coda 的 API Level 28（需求分支 `req/67644b48-4e15-47a4-a9a2-17235870c476`）。
- `./types`（`plugin.d.mts`）：`Coda` 新增 `openStream(record, name, options?)`（以插件的身份打开一条记录的流，本机的、空间里别台的、经 `coda/accord@1` 的流 `friend` 的好友的都行，回答 Web 标准的 `Response`）与 `spawnAgent(agent, { cwd, signal? })`（起这台机器上已装的 Agent 程序，回答 `Process`）；新增导出 `OpenStreamOptions`（`method`、`suffix`、`search`、`headers`、`body`、`signal`）。
- `./types`：流处理函数的 `caller` 多了一种好友 `{ friend: { author, channel, scope } }`，只出现在对好友开放的流，不带 `machine`、`plugin`、`parent`。新增导出 `FriendCaller`、`ServiceCaller`（原 `StreamCaller` 的三种）；`StreamCaller` 现为 `ServiceCaller | FriendCaller`，`StreamContext.caller` 是它，`ServeContext.caller`（`coda.serve`，好友到不了）改用 `ServiceCaller`，形状与原来相同。读 `StreamCaller` 的插件用 `'friend' in caller` 先分出好友（别的分支上没有 `friend`，直接写 `caller.friend` 编译不过）。
- `Coda.openStream` 与 `Coda.spawnAgent` 的注释写明权限口径（同 Coda 文档「用到的权限」）：`openStream` 打开的协议是插件自己定义（`contributes.protocols`）或生效实现的，直接放行，Coda 自己维护、记录只在本机的协议（`coda/accord@1`、`coda/plugin@1` 等）除外；否则要在清单 `uses` 或 `optionalUses` 里写了含这条流的权限组，不在任何组里的流对插件不开放；向好友开流是 `coda/accord@1` 的 `friend-streams`。`spawnAgent` 的协议 `coda/plugin@1` 属于除外的那些，只看 `uses` 或 `optionalUses` 里有没有 `spawn-agent`。
- 清单 `contributes.friendStreams`（`schemas/plugin/friend-streams.json`，作公开数据放在包里，**不**接进通用清单 `plugin.json`、不在 `TYPES` 里，同 `agents`、`modelProviders`、`gitCredentials`、`repositories`：由登记这个键的 Coda 贡献点引用 `SCHEMAS['friend-streams.json']`，用 `contributionProblem` 校验；`manifestProblem` 不查它）：每项 `{ kind, streams }`，`kind` 是协议名，同一种类只写一项，至多 100 项；`streams` 是 1 到 64 个不重复的流名；不收别的键。只校验形状，没有跨键规则。同一个键因此只有包里这一份 schema。`ManifestContributions` 加可选的 `friendStreams`。这个键暂不进稳定面。
- 文档：`docs/protocol.md` 在 `optionalProtocolImplementations`、`reservedAccordKinds` 之后写 `friendStreams`；README 的清单键与类型清单同步。
- 没有补的：权限组 `coda/accord@1` 的 `friend-streams`、`coda/plugin@1` 的 `spawn-agent` 与 `coda/accord@1` 的流 `friend`。这两个协议由 Coda 自己登记，定义不在本包里（本包没有它们的协议定义、权限组清单），所以这里不新开一类。

## 6.31.0 — 2026-11-30

- 这是在 6.30.0 之上的次版本。依据 README「版本」一节：Agent 接入协议是内部面，新增一条可选的扩展请求与一个能力声明升次版本；`stable/` 不动，清单 schema 没改，既有的 `_coda/wait`、`compact`、`_session/steering` 字段与语义不变，旧用法一律照旧。
- 新增 Coda → Agent 请求 `_coda/session/state`（会话状态对账，只读、可选、按能力协商）：Agent 的 `_coda/wait` 是单向通知，漏发终态时 Coda 账上的 `handling` 与自主轮次会一直悬空，Coda 自己无从核对。参数 `{ sessionId, handlingWaitIds? }`（`handlingWaitIds` 至多 200 项、不重复，省略同空数组），答复 `{ execution, waits? }`：`execution` 为 `running`、`requires_action`、`idle`、`unknown`；`waits` 逐项 `{ waitId, state, at?, detail? }`，`state` 为 `handling`、`waiting`、`done`、`failed`、`cancelled`、`ended_unknown`（已退出但成败不明）、`unknown`，`waitId` 不能重复。见新增的 `schemas/agent/session-state.json`，已登记在 `schemas/agent/messages.json`；与 `compact.json` 一样不禁止额外键。
- `schemas/agent/agent-capabilities.json`：`_meta.coda` 新增可选的 `sessionState`（对象，通常为 `{}`）。只有 Agent 能读到独立于自己 wait 投影的权威原生执行状态时才声明。
- 文档：`docs/agent-protocol.md` 新增「会话状态对账」一节，写明只读无副作用、必须依据独立权威数据源、缺省即未知（不得用「没列出」冒充已完成）、`ended_unknown` 不等于成功、前台空闲不推出后台已结束、逐项核对与过时答复丢弃；收尾条件看账上全部剩余的 `handling`（答复只更新被问到的项、按 `sessionId` 匹配、含超过 200 项没问到的与子会话下的项）；并在「规则」第 3 条澄清停止无 prompt 自主轮时 `session/cancel` 与对账的配合：Agent 对有明确去向的项经 `_coda/wait` 报出，成败不明的不伪造 `cancelled` 或 `done`（`_coda/wait` 的状态集合不变，`ended_unknown` 只出现在对账答复里）；对已声明 `sessionState` 的 Agent，Coda 发出 `session/cancel` 后立即对账，确认发起该轮的父／根会话自身 `idle`（子会话的 `idle` 不能代替）且账上无剩余 `handling`（含 `ended_unknown`）就按结果未知收尾，不等满 30 秒，否则照旧；在途答复被同轮新事件作废时，在原 30 秒期限内针对剩余项重新对账。`agentMessageProblem('_coda/session/state', params)`、`agentResultProblem('_coda/session/state', result)`、`agentCapabilitiesProblem` 可校验。

## 6.30.0 — 2026-11-28

- 这是在 6.29.0 之上的次版本。依据 README「版本」一节：Agent 接入协议是内部面，新增一条扩展通知升次版本；`stable/` 不动，清单 schema 没改，旧用法一律照旧。
- 新增 Agent → Coda 通知 `_coda/quota`：Agent 会话收到账号额度变化时，把额度窗口报给 Coda，由 Coda 写进自己的记录（`coda/agent-quota@1`，记录形状属于 Coda，不在本协议里）。参数 `{ sessionId, resourceType, accountId, windows }` 四个都必填，不许带别的键，见新增的 `schemas/agent/quota.json`，已登记在 `schemas/agent/messages.json`：`resourceType` 是插件明写的 `coda/resource@1` 资源组 key（1–256 个字符，不含 NUL，协议不取默认值）；`accountId` 是插件给的稳定账号标识（1–128 个字符，不含 NUL，不含明文，可关联、不是匿名的）；`windows` 为 1–16 项 `{ id, label, usedFraction, resetsAt }`，`usedFraction` 在 [0, 1]，`resetsAt` 须为 `YYYY-MM-DDTHH:MM:SS`，可带 1–9 位小数秒，以 `Z` 结尾，不接受时区偏移。窗口 `id` 在一条通知里唯一、一条通知的 JSON 编码不超过 16 KiB、`usedFraction` 为有限数，这三条 schema 表达不了，由宿主校验。
- `agent.mjs` 给 Agent schema 的校验器新增严格的 `date-time` 格式（真实日期与时刻，只此一处使用，旧的 `date-parse` 不变）。
- 文档：`docs/agent-protocol.md` 新增「账号额度」一节，写明窗口按局部更新、何时发、宿主怎么认来源（插件取自会话的 Agent 注册来源，不信通知自报；探测与加载历史期间的通知略过，不暂存不补发；校验不过的丢弃，不影响会话和轮次）以及与每轮 `usage` 的区别。`agentMessageProblem('_coda/quota', params)` 可校验。

## 6.29.0 — 2026-11-27

- 这是在 6.28.0 之上的次版本。依据 README「版本」一节：新增导出与测试向量升次版本；`stable/manifest.json`、`stable/view.json` 不动，清单 schema 没改，旧用法一律照旧。
- 新增 `@coda-console/protocol/accord`（`accord.mjs`，类型 `accord.d.mts`）：Accord 公钥 `author` 怎样给人看的单一实现，供 Coda（Swift、后端、WebView 标准库）与各插件共用，不再各写一份。零依赖，只用标准 JS，不 import `node:*`、不用 `Buffer`，Node 与浏览器原生 ESM 都能直接加载。导出 `isAuthor`、`parseAuthor`、`shortAuthor`、`nicknameOf`、`tailOf`、`accordIdentity`、`identityTitle`、`disambiguateTails`、`identityTitles`、`identiconPattern`；算法与现行 Coda、`friends`、`friend-chat` 逐位一致：昵称按每 7 位一组至多读 36 组，尾号是公钥的 78 位十进制，同昵称撞号逐位向左加位消歧，头像是 5×5 水平轴对称的几何纹。
- 新增跨语言共用测试向量 `vectors/accord.json`，包内导出为 `@coda-console/protocol/vectors/accord.json`：昵称与尾号（含 `AccordChecks.swift` 的全部向量）、撞号消歧（含真实公钥构造的碰撞）、头像网格。契约见 `docs/protocol.md` 的「Accord 身份的显示」。
- `package.json` 的 `files` 与 `exports` 加入这三项；`test/accord.test.mjs` 守住全部导出、向量、边界入参，以及 `accord.mjs` 不含 `node:` 导入与 `Buffer`。

## 6.28.0 — 2026-11-27

- 这是在 6.27.0 之上的次版本。依据 README「版本」一节：Agent 清单的 `modes` 只加可选键并放宽 `auto`、`full`，升次版本；旧清单一律照旧合法（`test/fixtures/stable/` 的 Pi 样本与不写 `modes` 的清单都不变）。`stable/manifest.json` 的 revision 从 3 升到 6（每登记一条加一），新登记 `modes.manual`、`modes.safe[]`、`modes.default` 三条路径。
- `schemas/plugin/agents.json`：`contributes.agents[].modes` 新增 `manual`（人工审批档的 ACP 模式 ID）、`safe`（只读、规划等安全模式的 ID 数组，不重复，不写同空数组）、`default`（ACP 没报当前模式、`currentModeId` 为空串时，这个 Agent 默认相当于哪一档：`safe`、`manual`、`auto`、`full` 或 `null`）；`auto`、`full` 放宽为模式 ID 或 `null`（新增 `$defs/modeIdOrNull`），`null` 表示没有这一档、不可选。
- `validate.mjs` 的 `contributionProblem` 校验 `agents` 时多查两条：一，同一个模式 ID 不能放进多个档位（`manual`、`auto`、`full` 与 `safe` 之间）；二，`engines.coda` ≥ 21 的清单里每个 Agent 须写 `modes`，并显式写齐 `manual`、`auto`、`full`（值可为 `null`），没写 `engines.coda` 或小于 21 的清单不受此限。导出不变。同一模式 ID 不跨档的检查只对 `engines.coda` ≥ 21 或写了新键（`manual`、`safe`、`default`，或 `auto`、`full` 为 `null`）的清单生效；更早且没用新键的清单仍可让 `auto` 与 `full` 用同一个 ID。`contributionProblem` 只对内置的 `agents.json` 加这两条，传别的 schema 照旧只按它校验。
- `schemas/protocol/v1/agent.json`：`coda/agent@1` 的 `spawn` 输入新增可选 `parentApproval`（`safe`、`manual`、`auto`、`full`）；`parentUnattended` 不再必填，改为与 `parentApproval` 至少写一个；两个都传以 `parentApproval` 为准，只传 `parentUnattended`（旧字段，已废弃）时 `true` 当作 `auto`、`false` 当作 `manual`。只传 `parentUnattended` 的旧调用方照旧合法。
- 文档：`docs/agent-protocol.md` 新增「权限档位」一节，写明四档偏序 `safe < manual < auto < full`、没登记的模式按 `auto` 算、`null` 与 API Level 21 的写齐要求、父会话的定级顺序（当前模式、`modes.default`、保守按 `manual`）和委派省略 `mode` 时的选档规则；`docs/protocol.md` 同步 `spawn` 的 `parentApproval`。

## 6.27.0 — 2026-11-24

- 这是在 6.26.0 之上的次版本。依据 README「版本」一节：新增可选的清单键升次版本；这两个键暂不进稳定面，`stable/` 不动，旧清单不受影响（没写这两个键的清单照旧合法）。
- `contributes` 加两个可选键，各有一份 schema：`optionalProtocolImplementations`（`schemas/plugin/optional-protocol-implementations.json`）是可选实现的协议名数组，每项同 `protocolImplementations` 的文本项，不收 `{ kind, commands }`，至多 100 项、不重复；协议本机没有时插件照常运行、这一项不生效。`reservedAccordKinds`（`schemas/plugin/reserved-accord-kinds.json`）是只归本插件的 Accord 签名记录种类数组，每项匹配 `^[a-z0-9-]{1,64}/[a-z0-9-]{1,64}$`（命名空间必带），至多 32 项、不重复；只有本插件能直接发布、撤回、读这些种类。
- 两条跨键规则，由 `validate.mjs` 的 `manifestProblem` 在整份清单的 schema 通过后用代码查（没有新增 schema 关键字，两个键的 schema 文件单独用时只校验形状）：`optionalProtocolImplementations` 的每项不能已在 `protocolImplementations` 里（文本项或对象项的 `kind` 都算）；`reservedAccordKinds` 每项的命名空间须等于清单的 `id`（没写 `id` 用 `name`）。报错说明是哪个键、哪一项。`TYPES` 随之多这两个键。
- `./types`（`plugin.d.mts`）新增导出 `ManifestContributions`，只含这两个可选键；清单的其余键还没有类型。
- 协议包只校验形状；协议在不在、这一项生不生效、谁被拒绝由 Coda 宿主判定。

## 6.26.0 — 2026-11-24

- 这是在 6.25.0 之上的次版本。依据 README「版本」一节：流程方言与 Agent 接入协议是内部面，只加可选属性与约定，升次版本；`stable/` 不动，清单 schema 没改。6.25.0 下合法的流程仍合法。
- 流程属性 `coda:questionDenial`（字符串）：写了它，运行期间，持有这个运行或它的子运行里没结束的 agent 任务的会话向用户提问时，宿主当场拒绝，把这段文字回给 Agent；不写就不拦。权限审批、链接表单、密钥卡、请用户操作桌面、指给用户的流程任务都不拦。父子运行都声明时：从会话所持任务所在的运行开始往上找，用离它最近的一段；子运行没声明，就沿用祖先的声明。写了就须非空白，1–2000 个字符（以 `workflow/values.json` 里的定义为准），空串与全空白读流程时报错（不想拦就不写）。README 的流程方言补这条。
- Agent 接入协议：宿主因流程声明（`coda:questionDenial`）拦下轮内的 `elicitation/create` 表单时，回 `action: decline` 且必须带 `_meta.coda.reason`；Agent 插件见到 reason 就把这段文字原样交给模型。没带 reason 的 `decline` 语义不变，仍是用户拒绝；轮次限制无条件，拦截只适用于轮内 form，轮次之外的表单照旧回 `cancel`。`docs/agent-protocol.md` 补 `_meta.coda.reason`，新增 `schemas/agent/elicitation-denial.json`（`reason` 须为非空字符串，只出现在 `decline` 的表单结果里，不带 reason 的普通 `decline` 仍合法），登记在文中的 schema 索引表，`agentValueProblem('elicitation-denial.json', result)` 可校验。

## 6.25.0 — 2026-11-24

- 这是在 6.24.0 之上的次版本。依据 README「版本」一节：协议定义是内部面，只加可选的键和类型字段，升次版本；`stable/` 不动，清单 schema 没改。三处都是只增：6.24.0 下合法的定义仍合法。
- 协议定义顶层加可选键 `resource`：`{ columns, symbol? }`，展示声明。写了它的种类成为可列出、可引用的资源；`columns` 非空、不重复、至多 8 项，每项是 `spec` 的顶层字段名，列表里按此顺序显示，第一列是名字，所在机器那一列由宿主自己加；`symbol` 是客户端画的 SF Symbol 名。`definitionProblem` 另查：每一列须是 `spec.properties` 里声明的标量字段（`type` 为 string、number、integer、boolean 之一，数组形式去掉 `"null"` 后只剩一种标量也算；有 `enum` 而无 `type` 不算）；没写 `spec` 的定义不能写 `resource`。
- 权限组加布尔键 `sessions`：为 true 表示这组里的操作与流开放给会话（会话经工具调用），不只是开放给插件。`definitionProblem` 另查两条：有 `events` 的组不能出现 `sessions`（写成 `false` 也不行）；写了 `sessions` 的组（`true`、`false` 都算）须至少有一个操作或一条流，只有 `read` 不够。
- `./types`：`Caller` 与 `StreamCaller` 的各分支都可再带可选的 `machine`（发起调用的那台后端的 ID）、`plugin`（以哪个插件的身份发起）、`parent`（`{ kind, id }`，直接的发起方，不透明引用），共用新类型 `CallerOrigin`；已有字段与分支的形状不变。`machine` 由接收方按信封来源自己核验；`plugin`、`parent` 与页面打开者（`device`、`name`、`local`）是来源后端转述的，接收方无法独立核验；只给直接的调用方，不给整条父链。`Context.caller` 的注释同步：Coda 填写时，查询与插件、会话发起的调用也带。
- 需要你知道：`Caller`、`StreamCaller` 的收窄是类型层面的变化（运行时的形状只增不改）。`machine`、`plugin` 现在可能出现在任何分支上，用 `in` 判断分支的 TypeScript 代码要改成按值判断，`in` 收窄后这两个字段的类型是 `string | undefined`。改写示例分两件事。一，字段有没有值：`caller.machine !== undefined`、`s.plugin !== undefined`，这只是说有没有值，不等于原来的哪个分支。二，判断跨机来源：原来的 `'machine' in caller` 写成 `caller.machine !== undefined && caller.machine !== selfId`（`selfId` 是本机自己的 ID），它只说明「这次调用是别台后端发来的」，不说明是不是页面发起的：查询、插件与会话发起的调用也带 `machine`。现有调用方字段不能在所有情况下判定是不是页面发起的：别台本机客户端打开页面转来的调用只带 `machine`（不带 `local`），与别台没有 `plugin`、`parent` 的其他调用形状相同；要靠「是不是页面」做判断的插件不要只依赖这几个字段。有 `device`（或 `local: true`）时才说明调用前面有个页面打开者；原来的 `'plugin' in s`（`StreamCaller` 的插件分支：本机上的插件来问，本机按令牌核验过）写成 `s.plugin !== undefined && !('device' in s) && !('local' in s)`，因为别台转来的 `{ device, role: 'backend', plugin }` 的 `plugin` 是转述的，只看有没有值会把它当成本机核验过的（类型上联合没有公共的 `device`，所以写 `'device' in s`，不能写 `s.device === undefined`）。`'local' in caller`、`'device' in caller`、`'role' in caller` 照旧可用。两个字段在各分支上含义一致：`machine` 一律是发起调用的那台后端的 ID（接收方按信封核验）；`StreamCaller` 的 `plugin` 是以哪个插件的身份来问，最后一跳是本机时由本机核验，最后一跳是别台后端（`role: 'backend'`）时是转述的、本机无法核验。

## 6.24.0 — 2026-11-23

- 这是在 6.23.0 之上的次版本。依据 README「版本」一节：协议定义是内部面，放宽限制和新增路径种类，升次版本；`stable/` 不动，清单 schema 没改。`coda/session@1` 只加不删，协议名不变：6.23.0 里有效的记录和 `read` 结果照旧有效。
- 指针 `blob` 的 `path` 新增第三类 `content/<sha256>`：内容寻址，`<sha256>` 是 64 位小写十六进制，后面不带别的段；大写、63 或 65 位、非十六进制字符、百分号编码、多余的斜杠或段都不收。供后端内容寻址缓存、头像与跨尾网小图复用同一套 `BlobPointer`。媒体 part 的 `blob`、`preview` 与头像的指针都照此放宽。
- `./blob` 的 `BLOB_PATHS` 追加第 3 行 `content`，`parseBlobPath` 对这类路径给 `{ kind: 'content', sha256 }`；schema 的 `pattern` 与它判得一样，`test/blob.test.mjs` 守着。已有两类路径的判断与返回不变。

## 6.23.0 — 2026-11-23

- 这是在 6.22.0 之上的次版本。依据 README「版本」一节：新增导出是内部面，升次版本；`stable/` 不动，清单与协议的 schema 没改。这一版把 `@coda-console/plugin-check` 里不依赖 Coda 宿主运行时的两样迁进本包，供 Coda 与各插件仓库直接依赖。
- 新增导出 `./types`（`plugin.d.mts`）：插件模块的公开 TypeScript 类型（`Json`、`Ref`、`KeyRef`、`Context`、`Handler`、`Coda`、`ViewInstance` 等），与此前 `plugin-check` 的 `./types` 同源，只去掉了测试宿主专用的声明（`TestHost`、`TestPlugin`、`TestCallOptions`、`ProtocolImplementation`、`createTestHost`、`TEST_OWNER`）。TypeScript 与 `@ts-check` 的 JSDoc 都能解析。
- `./validate` 新增 `resourceRecordsProblem(output)`：一个插件为 `coda/resource@1` 写的记录（命令输出，已解析）按 Coda 收的标准查，合乎返回 `null`，否则是第一处问题的说明，按记录在数组里的位置说。查的是：顶层为数组；每条序列化后至多 64 KiB（不能序列化的，如循环引用、BigInt，说出原因，不抛）；每条是不带 `id` 的对象，`key` 为 1–256 个字符、不含 NUL 且不重复；除 `key` 外只有 `spec`、`status`、`labels`，`labels` 写了须为 `null` 或值为文本的对象；`spec`、`status`（写了才查）合 `RESOURCE_PROTOCOL` 的 schema；`spec.type` 与 `key` 相同；按钮的 `args` 序列化后至多 4096 字节。纯函数，不读文件、不跑命令。`validate.mjs` 与 `protocol.mjs` 共用同一份 `RESOURCE_PROTOCOL`（新增内部文件 `resource-protocol.mjs`，随包发布，不是导出）；`./protocol` 的导出不变。
- `./types` 引用了 `node:http`、`node:stream` 的类型，类型检查时使用方须自己装 `@types/node`；本包不依赖它。

## 6.22.0 — 2026-11-22

- 这是在 6.21.0 之上的次版本。依据 README「版本」一节：新增可选的清单键升次版本；`optionalUses` 暂不进稳定面，`stable/` 不动，旧清单不受影响。
- 插件清单根上加可选键 `optionalUses`，形状与 `uses` 完全相同：协议名（带大版本）→ 至少一项、不重复的权限组名数组，至多 100 个协议、每个至多 50 组。它声明插件可选用到的别的协议的权限：对应的协议、权限组或提供方缺席、未启用、停用时不阻止插件运行；运行时可用不可用的判定与鉴权由 Coda 宿主负责，协议包只校验清单形状。`validate.mjs` 由 schema 驱动，没有改动。
- README、`docs/protocol.md` 与 `definition.json` 里讲权限声明的说明同改：`uses` 是必需权限，`optionalUses` 是可选权限；只改 `description`，约束没动。

## 6.21.0 — 2026-11-22

- 这是在 6.20.0 之上的次版本。依据 README「版本」一节：协议定义是内部面，只加可选字段、放宽限制和新导出，升次版本；`stable/` 不动，清单 schema 没改。`coda/session@1` 只加不删，协议名不变：6.20.0 里有效的记录和 `read` 结果照旧有效。
- `coda/session@1` 加指针 `blob`：`{ owner, path, name?, size?, mime?, sha256? }`，`owner`、`path` 必写，不许别的键，说内容在哪台后端的哪个地址。`owner` 是机器 ID（小写 UUID）；`path` 是 URL 路径，已按段百分号编码，至多 2048 个字符，只收 `uploads/<上传 ID>`、`uploads/<上传 ID>/preview` 和 `plugins/<插件 ID>/services/<服务 ID>/<路径>`，不收空段、`.`、`..`（含百分号写法）、编码过的斜杠和反斜杠、`?`、`#`；`sha256` 是写的一方的声明。
- `operations.read.result` 的媒体 part 加可选的 `blob`（原文件的指针），`preview` 放宽成字符串或指针；`blob` 与 `service`、`path` 互斥，字符串的 `preview` 照旧要求 `service`，指针的 `preview` 不能和 `service` 同写。`status` 里 `participants[].avatar` 放宽成 `{ service, path }` 或指针。`post` 的输入不动，发消息用 `upload`。
- 旧写法（媒体 part 的 `service`、`path`、字符串的 `preview`，头像的 `{ service, path }`）标「将退役」，改写指针；现在照收。
- 新增导出 `./blob`（`blob.mjs`）：`BLOB_PATHS` 列出两类路径，`parseBlobPath(path)` 给出是哪一类和它的各部分，不认得给 `null`；与 schema 的 `pattern` 判得一样。不依赖 Node 的模块。
- 本包只管指针的写法；怎样取、跨机怎样转、取的时候判什么由 Coda 实现，schema 不核对 `owner`、插件和写的一方是不是同一个。

## 6.20.0 — 2026-11-22

- 这是在 6.19.0 之上的次版本。依据 README「版本」一节：协议定义与核心协议是内部面，只加可选字段、新流和新导出，升次版本；`stable/` 不动，清单 schema 没改，旧插件不受影响；不写新键的旧定义照旧有效，意思不变。
- 协议定义的流（`definition.json` 的 `stream`）加三个可选的键，约束都写在 schema 里，`definitionProblem` 没有新判断：`shape` 是 `read`（不写就是它：GET，应答体是流）、`write`（POST，请求体是流，结束时给一个短应答）、`http`（原样的 HTTP：GET、POST，请求和应答都有限，地址后面可以带路径后缀）；`frames` 只能写 `true`，表示内容是帧流（ndjson，一行一个 JSON 对象，空行是心跳），`shape` 为 `http` 时不能写；`subprotocol` 是带版本的名字（如 `git-smart-http/2`），`shape` 为 `http` 时必须写，其余形状不能写。流不再只是只读的，说明跟着改准。
- 新增导出 `./frames`（`frames.mjs`）：`readFrames(stream, { maxBytes })` 把 `ReadableStream<Uint8Array>` 读成逐帧的异步迭代器，`writeFrames(iterable, { heartbeatMs, timers })` 反过来，坏帧抛带 `code`（`truncated`、`too_large`、`invalid`）的 `FrameError`。只用 Web 标准，不依赖 Node 的模块。
- `coda/session@1` 加流 `draft`（`shape: write`、`frames: true`，没有查询参数）：外部会话输入框的击键流，一帧是 `{ text, version, steps? }`，含义同 `draft` 操作的输入，序列化后至多 1 MiB，放不下时发送方去掉 `steps`；不在任何权限组里，不对插件开放。`draft` 操作的定义不改，标「将退役，改用流 `draft`」。
- 本包只管声明的形状与帧的读写；流的路由、心跳与空闲中止的落实、客户端的改动由 Coda 实现。

## 6.19.0 — 2026-11-21

- 这是在 6.18.0 之上的次版本。依据 README「版本」一节：流程方言是内部面，新增字段类型升次版本；`stable/` 不动。
- 卡片字段新增类型 `operations`（`workflow/fields.json`）：一组客户端操作，用户点一下，客户端按顺序在本机执行。属性 `steps`（必写）、`label`（可选）、`id`；显示字段，不进答复，不能写 `required`、`default`。`steps` 是 1–20 项的 JSON 数组（或它的文字，可写表达式在任务打开时读，同 `options`），不超过 32768 字节；每项 `{ op, args?, into? }`，不许别的键。`op` 是小写点分名字，正则 `^[a-z][a-z0-9]*(\.[a-z][a-z0-9-]*)+$`，至多 64 个字符；`args` 是 JSON 对象，值只能是字符串、数字或布尔；`into` 是字段 id 的写法。操作有哪些、怎么执行不进协议，由客户端决定。
- `workflow/moddle.json` 的 `coda:Field` 加属性 `steps`（String，承载 JSON 文字，同 `view` 的 `args`）。
- `into` 须指向同一张卡上已声明的 `text` 或 `secret` 字段，且不能指向自己：由协议校验，复用 `x-ref`，写在 `values.json` 的 `UserTask.children`（整卡）里，没有新关键字。目标只认 `text`、`secret`，`operations` 字段自己是 `operations`，所以自然不能指向自己。`steps` 是数组或 JSON 文字都查；表达式或含 `{{ }}` 的 `steps` 定义时不查。读定义时查静态字段，卡上有 `coda:fields` 时留到展开后；`fieldsProblem` 查展开后的整张卡，错误说「ask 的字段 go：步骤的 into 里的 … 不是这个任务的 text 或 secret 字段」（`workflowProblem` 说「… 的 coda:field go：…」）。单独的 `fieldProblem` 只看一个字段，只查 `into` 的写法。
- `fieldsProblem` 改按整张卡（`{ field: 列表 }`）对 `UserTask.children` 校验，字段 id 重复的说法不变。
- 字段 `type` 的枚举与说明加上 `operations`。

## 6.18.0 — 2026-11-20

- 这是在 6.17.0 之上的次版本。依据 README「版本」一节：这三个键都不在 `stable/manifest.json`，是内部面，删内部键升次版本；`stable-grows` 与 `test/stable.test.mjs` 不受影响（Coda 宿主设计 coda#2749 H9-C）。
- 不兼容：删掉清单 `contributes.extensionPoints`、`contributes.extensions`、`contributes.self` 三个类型：删去 `schemas/plugin/extension-points.json`、`extensions.json`、`self.json` 与 `plugin.json` 里的三处引用，`TYPES` 少这三项。`extensionDependencies` 是独立的顶层键，不动。
- 原因：H9-C 删旧槽位（扩展点）、删预留（`contributes.self` 的命令形式，只留模块的 `coda.self.handle`）。`plugin.json` 的说明同改：`contributes` 里只有 Coda 认得的键。
- 这三个键已退役，由 Coda 宿主判「需要更新」，协议 schema 不再定义它们：写了它们的清单，`manifestProblem` 与别的不认识的键一样放过，不查形状（先例见 6.14.0、6.15.0 删 `events`、`endpoints`）；schema 只做静态校验，「需要更新」是宿主读到退役键时的诊断，两件事分开。

## 6.17.0 — 2026-11-20

- 这是在 6.16.0 之上的次版本。依据 README「版本」一节：核心协议是内部面，新增协议升次版本；`stable/` 不动。新增核心协议 `coda/resource@1`（`schemas/protocol/v1/resource.json`，导出 `RESOURCE_PROTOCOL`，加入 `CORE_PROTOCOLS`，复数名 `resource-types`），插件用命令写这种记录，见 Coda 文档「资源」。

## 6.16.0 — 2026-11-20

- 这是在 6.15.0 之上的次版本。依据 README「版本」一节：Agent 接入协议是内部面，新增 schema 与文档小节升次版本；`stable/` 不动，`stable-grows` 与 `test/stable.test.mjs` 不受影响（每轮 Token 用量采集，coda#1824）。
- 新增 `schemas/agent/prompt-usage.json`：`session/prompt` 成功答复顶层 `result.usage` 的形状。`inputTokens`（未缓存输入）、`outputTokens`、`cachedReadTokens`、`cachedWriteTokens`、`totalTokens`、`thoughtTokens` 都是 0 到 9007199254740991 的整数，缺失或 `null` 即未报告；顶层须至少有一个非 `null` 的前四项计数，或带 `breakdown`；只有 `totalTokens`、`thoughtTokens` 不算。可选 `breakdown` 非空，每项须有 `model`（1 到 200 个 UTF-16 字符，用 `x-length` 按 `string.length` 计，不含 NUL，不全是空白）和至少一个非 `null` 的前四项计数；同一 `model` 的多项按四个核心计数（`inputTokens`、`outputTokens`、`cachedReadTokens`、`cachedWriteTokens`）分别相加，各自合计不得超过 9007199254740991，`totalTokens`、`thoughtTokens` 与其他键不参与（`agent.mjs` 的 `x-sum-max` 关键字检查）。未知键照旧允许。`agentValueProblem('prompt-usage.json', …)` 即可校验，`AGENT_SCHEMAS` 自动收录。
- `docs/agent-protocol.md` 加「每轮的用量」一节，写明位置（`result.usage`，不放 `_meta`）、`inputTokens` 不含缓存、只报本轮增量、`breakdown` 为分模型的唯一来源，同一模型分项的合并规则与安全整数上限，顶层汇总只供支持本约定、不处理 `breakdown` 的读取方使用（与 ACP 实验版按累计口径的 `usage` 不互通），以及不许带提示词、路径、代码和费用。
- `session/prompt` 仍由 ACP SDK 校验，不进 `AGENT_METHODS`；`usage.json`（`usage_update._meta.coda`）、`messages.json`、清单 schema 与 `stable/` 都没动。

## 6.15.0 — 2026-11-19

- 这是在 6.14.0 之上的次版本（页面绑定需求二，协议包成员）。依据 README「版本」一节：`contributes.endpoints`、`records`、`self` 都不在 `stable/manifest.json`，是内部面，新增可选键、删内部键升次版本；`stable-grows` 与 `test/stable.test.mjs` 不受影响。H6 的协议成员（6.14.0）先合，本成员顺延为 6.15.0。
- 清单 `contributes` 加可选的 `records`：数组，每种记录一项 `{ kind, command, every? }`，不许别的键，至多 20 项，按 `kind` 去重。`kind` 是协议名（复用 `definition.json` 的 `name`）；`command` 是插件目录里的文件（`x-file`，写法同 `protocolImplementations` 的 `commands`）；`every` 可选，写法与 Coda 资源面板的 `maxAge` 同一套（ISO 8601 风格：周 `W`、天 `D`、时 `H`、分 `M`、秒 `S`，只有秒能带小数点，不收年、月，如 `PT5M`、`PT90S`、`P1W1D`），以后资源面板迁成记录时 `maxAge` 就对应 `every`。`every` 不短于 `PT1M` 的下限 schema 表达不了，由 Coda 判，schema 只查时长的写法。`kind` 是不是这个插件 `protocolImplementations` 里的种类，也由 Coda 装载时查。
- 清单 `contributes` 加可选的 `self`：对象，名字（复用 `operationName`）→ 插件目录里的文件（`x-file`），至多 50 个。
- 不兼容：删掉 `contributes.endpoints`：删去 `schemas/plugin/endpoints.json` 与 `plugin.json` 里的引用。`extension-points.json` 里保留键名单的 `endpoints` 留着，第三方仍不能把它当扩展点的键；保留名单另加 `records`、`self`。清单里再写 `contributes.endpoints` 的结果与别的不认识的键一样：不查形状，`manifestProblem` 通过；旧清单判不判兼容由 Coda 定。

## 6.14.0 — 2026-11-19

- 这是在 6.13.0 之上的次版本。依据 README「版本」一节：协议定义是内部面，新增可选字段升次版本；`contributes.events` 是试行面，不在 `stable/` 里，删它不动稳定面（先例见 6.12.0 删 `contributes.groups`），`stable-grows` 与 `test/stable.test.mjs` 不受影响（Coda 宿主设计 coda#2749 H6）。
- 协议定义加可选的顶层 `events`：事件名 → `{ description?, payload, starts?, ends? }`，不许别的键，至少一条、至多 50 条。事件名是点分的全名（沿用原 `contributes.events` 的写法：「域.名」，小写字母、数字和「_」，以字母开头，至少两段，至多 100 个字符），`coda/` 以外的协议不能用 `workflow`、`session`、`user` 做域。`payload` 是载荷的 JSON Schema，顶层不能定义 `coda`（留给宿主）；`starts: false` 表示不开新流程、只交给已在跟这个主体的运行，`ends: true` 表示这个事件结束它的主体。事件的版本就是协议的大版本。`definitionProblem` 还查每个事件的 `payload` 能编译。
- 权限组加可选的 `events: [事件名…]`（不重复）。`definitionProblem`：组里列的事件必须在 `events` 里；每个事件最多属于一组；有 `events` 的组只放事件：`events` 至少一项，`operations`、`streams`、`read` 这几个键不能出现，按键在不在判断，写成 `[]` 或 `false` 也不行；「每组至少管一样东西」把 `events` 算进去。不在任何组里的事件不对插件开放。
- 只有事件的协议：写了 `events` 的定义可以不写 `spec`、`status`、`operations`；`spec` 与 `status` 要么都写要么都不写。没写 `events` 的定义照旧三者必填。没有记录（没写 `spec`、`status`）的协议不能有非空的 `operations`、非空的 `streams`，也不能有 `read: true` 的组，这些都按记录寻址；要就须同时写 `spec` 和 `status`。`protocol.mjs` 导出 `protocolHasRecords(definition)`：有 `spec` 才有记录，Coda 据此不把只有事件的协议列成记录种类。
- 不兼容：删掉 `contributes.events`：删去 `schemas/plugin/events.json`。事件改写在协议定义里。`extension-points.json` 里保留键名单的 `events` 留着，第三方仍不能把它当扩展点的键。清单里再写 `contributes.events` 的结果与别的不认识的键一样：不查形状，`manifestProblem` 通过。

## 6.13.0 — 2026-11-19

- 这是在 6.12.0 之上的次版本（6.12.0 由 H9-B 在途，版本号暂排其后，合并时跟上 main 再顺延）。依据 README「版本」一节：清单新增可选根键，旧清单照旧通过；这一键进稳定面，`stable/manifest.json` 加 `engines.coda`，`revision` 加到 3（Coda 宿主设计 H7-A，第 10 题）。
- 插件清单根加可选的 `engines.coda`：插件要的最低 Coda API Level，正整数；不写视为不限。写了 `0`、负数、小数或字符串，`manifestProblem` 报 `engines.coda`。`engines` 里的其余键（如 `node`）照旧不管，不报错。本包只管形状；API Level 的常量、快照与兼容判定由 Coda 实现。

## 6.12.0 — 2026-11-18

- 这是在 6.11.0 之上的次版本。依据 README「版本」一节：`contributes.groups` 与流程方言都是内部面，删改、新增可选参数升次版本。`stable/manifest.json` 里没有 `groups`，删它不动稳定面，`stable-grows` 与 `test/stable.test.mjs` 不受影响。
- 流程方言：`hold-group` 加参数 `select`，按池子借：逗号分隔的 `键=值`，全部与组记录的 `attributes` 相等才算匹配，只匹配 `attributes`，如 `platform=android`、`platform=ios,model=duo`；`group`、`select` 恰写一个，两个都写或都不写，读流程就拒（`group、select 须恰写一个`）。`select` 写成纯文本时读流程就按 `键=值(,键=值)*` 查（键是 1–100 个不含空白、「=」「,」的字符；值是 1–100 个不含「=」「,」的字符，中间可有空格如 `model=Mi 10 Pro`，首尾不能是空白；长度按字符计，补充平面字符算一个），写成表达式或含 `{{ … }}` 时留到运行时。输出 `group` 是实际排到的那个组的名字。脚本步骤上的 `coda:group` 不加选择器。`workflow/actions.json` 的动作定义因此多了 `oneOf`（列出的参数恰写一个）与 `pattern`（参数写成文字时的写法）。
- 不兼容：删掉 `contributes.groups`：删去 `schemas/plugin/groups.json`。名额不再由插件在清单里声明，改由插件写 `coda/group@1` 记录，容量取记录的 `capacity`（不写为 1）。`extension-points.json` 里保留键名单的 `groups` 留着，第三方仍不能把它当扩展点的键。清单里再写 `contributes.groups` 的结果与别的不认识的键一样：不查形状，`manifestProblem` 通过。README 里 `contributionProblem` 的示例改用 `modelProviders`。

## 6.11.0 — 2026-11-18

- 这是在 6.10.0 之上的次版本。依据 README「版本」一节：协议定义是内部面，新增可选字段升次版本；`stable/` 不动，`stable/manifest.json` 与 `stable/view.json` 没有任何协议定义的字段，清单与页面接口都没变，旧清单、旧定义照旧通过（Coda 宿主设计 coda#2749 第 12 节，只读记录流）。
- 协议定义加可选的顶层 `streams`：流名（写法同操作名，复用 `operationName`）→ `{ description?, input }`，不许别的键，至多 50 条。流是挂在记录 `{ kind, id }` 上的只读字节流入口，和查询、操作并列；`input` 是参数的 JSON Schema（与操作的 `input` 同一写法），参数都来自查询串，是字符串。`definitionProblem` 还查每条流的 `input` 能编译。
- 权限组加可选的 `streams: [流名…]`（不重复）。`definitionProblem` 的规则与操作同构：每条流最多属于一组；组里列的流必须在 `streams` 里；「每组至少管一样东西」把 `streams` 算进去（有操作、有流，或 `read` 为 true），所以只管流的组合法。不在任何组里的流不对插件开放，只有 Coda 自己和它的客户端读；不写 `streams` 的定义照旧合法。
- 本包只管声明的形状；路由、放行与出流由 Coda 实现。核心协议的定义本版不声明流，由 Coda 后续随实现一起加。

## 6.10.0 — 2026-11-18

- 这是在 6.9.0 之上的次版本。依据 README「版本」一节：协议定义是内部面，新增可选字段升次版本；清单新增可选根键 `uses`，旧清单照旧通过（Coda 宿主设计 coda#2749 H3）。
- 协议定义加可选的顶层 `permissions`：权限组名（写法同操作名）→ `{ title, trial?, operations?, read? }`，不许别的键。`title` 是给用户看的一句话；`trial` 标试行；`operations` 是归这组管的操作（不重复）；`read` 管读这个协议的记录（get、list、watch）；写记录只许实现方，不分给插件，所以没有 `write`。写了 `permissions` 的定义，`definitionProblem` 还查：每个操作最多属于一组；组里列的操作都存在；每组至少管一样东西（有操作，或 `read` 为 true）。不在任何组里的操作不对插件开放，只有 Coda 自己和它的客户端调；不写的定义照旧合法，整个协议都不对插件开放。
- 插件清单根加可选的 `uses`：键是带大版本的协议名，值是权限组名的数组，至少一项、不重复；组名与操作名共用 `definition.json` 的 `operationName`。放在根上而不是 `contributes` 里：Coda 把不认识的 `contributes` 键当扩展点，旧版本会因此拒装；根上的未知键旧版本会忽略。本包只管形状，协议和组在不在目录里由 Coda 校验。`stable/manifest.json` 加 `uses.*[]`，`revision` 加到 2。
- `coda/run@1`、`coda/agent@1`、`coda/session@1`、`coda/environment@1` 写上权限组，全部标 `trial: true`（它们都不在 `stable/` 的稳定面里）：`coda/run@1` 的 `read`、`cancel`；`coda/agent@1` 的 `read`、`spawn`；`coda/session@1` 的 `read`、`post`（`draft` 是客户端输入框的击键流，不分组，不对插件开放）；`coda/environment@1` 的 `read`。分组与说明见 `docs/protocol.md`「权限组」。`coda/card@1` 不动（`coda/executor@1` 已在 6.9.0 删除）。
- 定义的 `permissions` 不入稳定面：协议定义本来就是内部面，`stable/` 里没有任何定义的字段；只有清单的 `uses` 是第三方会写的正式键。

## 6.9.0 — 2026-11-18

- 这是在 6.8.0 之上的次版本。依据 README「版本」一节：协议定义是内部面，删改升次版本，先例见 6.4.0（删去 `coda/run@1` 的 `answer`）。
- 不兼容：删掉 `coda/executor@1`（执行器子系统退役：步骤只在本机跑，这种记录已经没有读者；Coda 宿主设计 coda#2749 第 11 节）。删去 `schemas/protocol/v1/executor.json` 与导出 `EXECUTOR_PROTOCOL`，`CORE_PROTOCOLS` 由六项变五项（`coda/run@1`、`coda/agent@1`、`coda/session@1`、`coda/environment@1`、`coda/card@1`），README 与 `docs/protocol.md` 的介绍和测试同步。别的协议没有引用它。流程里的 `coda:runsOn` 与插件清单不受影响。

## 6.8.0 — 2026-11-17

- 这是在 6.7.0 之上的次版本。依据 README「版本」一节：清单的通用键放宽写法、旧写法照旧通过，升次版本（Coda 宿主设计 coda#2749 第 4、5 节与 6.7 节）。
- `contributes.protocolImplementations` 的每一项除了协议名（文本，这个协议的全部操作由模块实现），也可以是对象 `{ kind, commands }`：`kind` 是协议名；`commands` 至少一项，键是操作名（只按定义里 `operations` 键名的格式校验，在不在定义里由 Coda 装载时查），值是插件目录里的文件（`x-file`）；没列在 `commands` 里的操作由模块实现；不允许别的键。上限仍是 100 项。
- 同一个协议在数组里只能出现一次，文本加对象、两个对象也算重复（原来的 `uniqueItems` 管不到混写）。为此 `x-unique-by` 加写法 `{ key, text: true }`：文本项按它自己的值、对象项按 `key` 属性的值一并查重；`docs/protocol.md` 同步写清两种写法。已有的纯文本写法不受影响。
- `contributes.commands` 的保留名单改了：宿主 H5 在同一次交付里把 `coda-run`、`coda-event`、`coda-resources` 并成一个 `coda`、删掉旧名（coda#2749 6.7 节第 3 条）。现在插件的命令不能叫 `coda`；`coda-run`、`coda-event`、`coda-resources` 不再保留，可以用。`schemas/plugin/commands.json` 的 `name` 描述同步。
- 版本判断：不升主版本，升到 6.8.0。`contributes.commands[].name` 虽在稳定面，但稳定面条目没有登记取值（`values`），承诺的只是「这个键存在、可写命令名」；保留名是 Coda 自己占用的命令名，插件写 `coda` 会盖掉宿主工具，本就不是被承诺的用法。三个旧名放开是放宽，只多接受；新增的 `coda` 只会拒掉一个从未被承诺、也没有已知插件在用的名字（样本里没有），三道检查都不受影响。

## 6.7.0 — 2026-11-17

- 这是在 6.6.0 之上的次版本。依据 README「版本」一节：协议定义是内部面，新增可选字段升次版本，先例见 6.4.0（`deadline`）。
- `coda/session@1` 的 `status` 加可选布尔字段 `notify`：Provider 写 `true` 表示这条记录来了新消息要提醒用户（观察方推到手机、电脑弹横幅，读到 `head` 后撤掉）；不写或 `false` 不提醒，是缺省，旧 Provider 的记录不会开始提醒。`docs/protocol.md` 的 status 表与说明同步。

## 6.6.0 — 2026-11-17

- 这是在 6.5.0 之上的次版本。依据 README「版本」一节：Agent 接入协议是内部面，新增类别与可选字段升次版本，先例见 6.2.0（`auth_required`）。
- Agent 的执行失败类别（`schemas/agent/failure.json`）加 `kind: session_ended`：Agent 的原生会话或进程已经结束（被杀、崩溃、查询自行结束），不是上游服务问题，不得再借 `service_unavailable` 报告。可带可选的 `input`（`accepted` / `not_accepted`），**不必填**：插件确定时才写，不确定就不写，Coda 按「先核对」处理；不带 `retryAfterMs`、`resetAt`、`login`，带了也不检查。`docs/agent-protocol.md` 新增「原生会话已结束」一节，写清何时报、`input` 三种取值（含不写）的含义，以及插件不重试、策略归 Coda。已有三个类别的含义与必填项不变，旧插件不受影响。

## 6.5.0 — 2026-11-16

- 这是在 6.4.0 之上的次版本。依据 README「版本」一节：Agent 接入协议是内部面，新增可选字段、放宽限制升次版本。
- Agent 接入协议新增「配置探测」（`docs/agent-protocol.md`）：Coda 探测 Agent 的模型与模式目录时，对声明了该能力的 Agent，在 `session/new` 里带 `_meta.coda.probe: true`；入口返回一个只在当前连接里有效的虚拟会话，不建原生会话、不执行 prompt。正文写明声明、请求、会话、配置（逐模型 `session/set_config_option`、恢复默认思考档位、只有 `models` 的 Agent 支持 `session/set_model`）、错误（prompt 回 -32602，未知或失效的 ID 回 -32002）与通知的约定。
- `agent-capabilities.json` 的 `coda` 加 `probe`：用对象声明（通常为 `{}`），允许以后加键，null、数组、布尔、字符串不合。
- 新增 `schemas/agent/probe.json`，校验整个 `session/new` 参数的 `_meta`：`coda.probe` 只能是 `true`，其他键保留；经 `agentValueProblem('probe.json', params._meta, …)` 使用，`_meta` 缺省由调用方跳过。`session/new` 仍是 ACP 的方法，没有加进 `AGENT_METHODS`。可选字段与新 schema，旧 Agent 与旧调用方不受影响。

## 6.4.0 — 2026-11-16

- 这是在 6.3.0 之上的次版本。依据 README「版本」一节：协议定义是内部面，删改升次版本，先例见 6.3.0（#59）、6.2.0（#58）。
- 统一调用的请求信封（`schemas/protocol/v1/request.json`）加可选字段 `deadline`：调用方给的截止时刻，绝对时刻的毫秒时间戳（自 1970 年起的毫秒数，正整数），与调用内核 `@coda-console/kernel` 定时器的 `due` 同一表示；持有方到点触发处理函数的取消，不带时持有方从收到请求起按操作定义里的 `timeout` 算，操作没写就用宿主的默认期限。`invocationRequestProblem` 不带照样通过，带了必须是正整数，字符串、负数、零、小数、null 报问题。可选字段，旧请求不受影响（Coda 宿主设计 coda#2749 6.4）。
- 操作定义（`schemas/protocol/v1/definition.json`）加可选字段 `timeout`：这个操作的默认期限，毫秒数，正整数；调用方没给 `deadline` 时，持有方从收到请求起按它算，不写就用宿主的默认期限，具体数由宿主定，协议不规定。`definitionProblem` 认它，0、负数、小数、字符串、null 报问题。可选字段，已有定义不受影响。
- 不兼容：`coda/run@1` 删去操作 `answer`（连同它的输入、结果格式与测试）；它没有实现也没有调用方，卡片的回答已改走调用内核（coda#2749 6.1）。现在 `coda/run@1` 只有 `cancel`，`idempotent` 的核心操作只剩 `coda/session@1 draft`。`coda/card@1` 的说明不再写「回答走运行的 `answer`」。

## 6.3.0 — 2026-11-15

- 这是在 6.2.0 之上的次版本（6.2.0 见下）。
- 不兼容：删去 Coda A3-3-0（coda#2641）已经删掉的能力的声明。依据 README「版本」一节：协议定义与流程方言是内部面，删改升次版本（6.2.0 是 failure.json 加 `auth_required`，见 #58）。
  - 流程方言删去 `coda:reportTo`、`coda:reportOn`（moddle、取值校验与「reportOn 必须配 reportTo」、结构校验里的分支）和 `coda:placement`（`PlacementProperties`）；写了它们的流程读时按认不出的属性拒绝。定时开始事件的 `coda:scope` 及其只写在定时开始事件上的约束不变。
  - `coda/executor@1` 删去操作 `execute`（连同它的 `$defs`：源码快照 `git/snapshot@1`、`source` 输入等），现在没有操作；spec、status、`EXECUTOR_PROTOCOL` 与 `CORE_PROTOCOLS` 里的登记不变。
  - 删去 `schemas/protocol/v1/remote-caller.json`（记录的远端入口，含 `file_ticket`）与 `docs/protocol.md` 里的对应正文。
  - `coda/session@1` 的 `post`、`draft`，以及 `coda:runsOn`、`coda:source`、`group`、`hold-group`、`coda/run@1` 都保留；`coda:runsOn` 的说明改成：对本机执行环境的要求，不符合就一开始失败，不会把步骤交给别台。

## 6.2.0 — 2026-11-14

- Agent 的执行失败类别（`schemas/agent/failure.json`）加 `kind: auth_required`：Agent 的登录凭据失效（OAuth 令牌过期或被撤销），须用户重新登录才能继续；可带可选的 `login`（1 到 200 字，指出要重新登录的账号或登录方式），不带 `input`、`retryAfterMs`、`resetAt`，带了也不检查。`docs/agent-protocol.md` 的「执行失败」写清三类的用途：`service_unavailable` 会自己好，Coda 退避后在同一会话续；`quota_exhausted` 到恢复时间再续；`auth_required` 提醒用户重新登录，登录后续；额度不足与要重新登录两类本轮内不即时重试、也不进入服务故障重试，之后的续跑由 Coda 在同一会话里决定；并写明什么时候该报它、什么时候不该报（API key 配错、权限不足仍是普通错误）。握手阶段回 -32000 的「未登录」不变。新增类别与可选字段，旧插件不受影响（Coda #2642）。
- 额度不足（`kind: quota_exhausted`）可带可选的 `input`（`accepted` 或 `not_accepted`），含义与何时报同 `service_unavailable`（`accepted` 是输入已经进入原生会话，`not_accepted` 是明确拒绝、输入尚未进入原生会话，无法确定就省略）；写了就校验取值，写别的值校验不过。Coda 只用它决定续跑时发什么（`not_accepted` 重发原输入，`accepted` 接着做，没报按不确定处理：带上原输入、先核对再接着做），不会因它进入服务故障重试；`retryAfterMs` 仍不采用。可选字段，旧发送端可不写、旧接收端可忽略。
- 动作 `send-session` 加可选参数 `resumes`（要续跑的那条输入的 ID，须是 `session` 指定的会话、不写就是运行所属的会话里的输入）与 `how`（`original` 原样重发那条输入的完整内容，`verify` 先核对已经做了什么、再接着做，同样带上完整内容；只写 `resumes` 时按 `original`）：写了 `resumes` 时 `text` 只是存在会话里给人看的一句短说明，发给 Agent 的是那条输入的完整内容（附件、引用都在），不再抄成一条新消息的文字（Coda quota-resume 流程）。`actions.json` 的动作加两种约束：`requires`（写了某参数就须写它列出的参数）与 `enum`（某参数写成文字时的取值，表达式与 `{{ … }}` 不查），读流程时检查：`how` 须与 `resumes` 一起写，且只能是 `original` 或 `verify`；`resumes` 是否这个会话里的输入由实现方在运行时检查。只加参数与约束，已有流程不变。

## 6.1.0 — 2026-11-14

- 卡片字段加多选 `choices`（输入字段，须有 `id`、`label`，`required` 默认 true，表示至少勾一项）：`options` 是选项表，`default` 是初始勾上的选项 id，两者都是内容属性，可写表达式在任务打开时读，读出（或写下）的是 JSON 数组或它的文字。选项 `{ id, label, detail?, disabled? }`：`id` 一行、1–64 个字、前后不带空白、表中不重复，`label` 一行、1–80 个字、前后不带空白，`detail` 一行不超过 200 字，`disabled` 为 true 的列出但不能勾；1–32 项，至少一项能勾。`default` 的 id 不重复，每个须是 options 里能勾的一项（两者都已知时读流程就查）。答复是勾中项的 id 组成的数组，按 options 的顺序，在 `answer.values.<id>` 里交来，流程读 `=<任务>.values.<id>`（FEEL 列表），`filled.<id>` 为勾了至少一项。choices 是输入字段：答复的 `fields` 可以引用它，带它的任务只交给用户（`structure.json` 的 `inputFields` 加上它）。moddle 的 `coda:field` 加属性 `options`。
- 值的关键字加 `x-among`（`{ property, key, match? }`）：数组的每一项是同一对象里 `property`（数组或它的 JSON 文字）某一项的 `key`，且那一项合乎 `match`；`property` 还没读出（定义里的表达式）时不查。
- 动作 `check-setting` 加参数 `machines`（建议写入的机器：空间里机器的 ID 或名字，JSON 数组或逗号分隔；不写时是空间里装了这个插件的每一台，不在空间里时是本机，写了 `project` 时只有目录所在的那台）；`valid` 加输出 `machines`（choices 字段的 options：各台，`id` 为机器 ID，离线、不合法的在 `detail` 写明，不合法的 `disabled`）与 `selected`（choices 字段的 default），`before` 改为各台这一层的现值，值相同的合成一份，`after` 仍是一个。`apply-setting` 写到卡片最后一个 choices 字段勾中的各台（卡片没有 choices 字段时同 6.0，只写本机或目录所在的那台），逐台写、部分成功保留、不重试，加输出 `results`（逐台 `machine`、`name`、`result` 为 `written`、`offline`、`not-installed`、`refused` 或 `failed`，以及 `reason` 或 `layer`、`value`）、`written`、`failed`；`layer`、`value` 照旧，为第一台写成的那台的。参数与输出都只加不改，已有流程不变（Coda 内置能力 change-setting 写到多台）。
- 有输入字段的任务只交给用户这条报错的末尾加「（choices 字段也是输入字段）」，前面的说法不变。

## 6.0.0 — 2026-11-14

- 不兼容：流程方言删去流程种类，流程只靠挂点（`<coda:join hook=…/>`）互相找到，「只运行已合并的提交」只由 `coda:mergedOnly` 声明。删去流程属性 `coda:kind` 与 `coda:deploy`（moddle 与 `values.json` 里都没有了，写了的流程读时按认不出的属性拒绝）；`dialect.json` 删去 `kinds` 与 `deploying`，`workflow.mjs` 不再导出 `WORKFLOW_KINDS`、`DEPLOYING_KINDS`；删去动作 `workflow-kinds`；`run-workflows` 删去参数 `kind`，`hook` 必写（`actions.json` 的动作加 `required`，读流程时没写的报「须写参数」）；设置的 `items.anyOf` 选项删去 `workflowKind`，写了的清单校验不过（Coda #2521 第 5 步）。
- 不写 `coda:mergedOnly` 就是 false：任何提交都能跑，不再由种类推出。

## 5.17.0 — 2026-11-13

- 勾选项可带输入：`coda:join` 加 `inputs`（加入者要从卡片拿的自己的文字参数，逗号或空格分隔，最多 4 个；读流程时检查每个都是本流程 type 为 string 的 `coda:input`、不重复，且上卡片时的 id 与 label（没写 label 用参数名）合乎勾选项输入的限制），`joinInputNames(join)` 读出这些名字。`workflow/options.json` 的勾选项加可选的 `inputs: [{ id, label }]`（一项最多 4 个、id 不重复），勾上这一项时卡片上出现这些文字输入，几项带同一个 id 时只出一个；`hook-joiners` 的列表项带上它们。只加写法，已有流程不变（Coda #2521 第 4 步）。

## 5.16.0 — 2026-11-13

- 不兼容：删去三个没人用的清单键。`contributes.executors`（连同 `schemas/plugin/executors.json`，`SCHEMAS` 里不再有它；扩展点仍不能取名 `executors`）、`contributes.agents[].lifecycle`、`contributes.endpoints[].checks`（`x-unique-by` 只剩 `id`）。写了 `lifecycle` 或 `checks` 的清单校验不过。这三个键没有第三方在用，不在稳定面里，属于内部面，按 coda#2463 内部面不为它升大版本，只升次版本；`$id` 不变。

## 5.15.0 — 2026-11-13

- 流程动作加 `check-setting`（参数 `plugin`、`setting`、`value`、`project`）与 `apply-setting`（另加 `approval`）：Agent 提议改一项插件设置，`check-setting` 按设置接口写入的同一套规则检查并给出卡片显示的改前改后（不给 `value` 时读出当前值），`apply-setting` 在用户于 `approval` 任务的卡片上按了主按钮、卡片最后一个 `code` 字段与改后的值逐字相同后写入，流程须来自已装的插件或默认分支。只加动作，已有流程不变（Coda 内置能力 change-setting）。

## 5.14.0 — 2026-11-13

- 流程方言加挂点：流程可写多个 `coda:join`（`hook` 必填，`name`、`detail`、`default` 为 true/false、`order` 为整数，同一流程 hook 不重复），流程属性加 `coda:mergedOnly`（只运行已合并进默认分支的提交，由流程自己声明）。动作加 `hook-joiners`（参数 `hook`、`commit`），`run-workflows` 加参数 `hook`、`only`。只加写法，`coda:kind` 与 `coda:deploy` 不变（Coda #2521 第 2 步）。
- 报错位置里 `coda:join` 以 hook 称呼。
- `coda:mergedOnly` 只认 true、false：与字段的布尔、整数属性一样先按文字读、核对拼写后才换成布尔值，写错的读流程时拒绝，不会被当成 false 放开只跑已合并提交的限制。

## 5.13.0 — 2026-11-13

- 流程方言的答复加 `coda:optionList`：`value` 是表达式，任务打开时读出一组勾选项，在它写的位置展开，与 `coda:option` 按写的顺序排（moddle 里两者同属答复的 `options`，类型 `ChoiceOption`）。打开后的整组由新的 `workflow/options.json` 定义（`{ id, name, detail?, default? }`，最多 12 项，id 不重复），`optionsProblem` 检查它，`CODA_OPTIONS` 导出同一份 schema。只加写法，已有流程不变（Coda #2521 第 1 步）。

## 5.12.0 — 2026-11-13

- 圈定第三方稳定面：随包发布 53 条清单路径及页面接口、外观清单，各从 revision 1 起；增加只增不减、schema 路径可达与第三方清单样本校验，PR 对目标分支、发布前对 npm latest 检查。补充清单的 displayName、version；稳定面只增不减，内部面删改不升主版本（coda#2463）。

## 5.11.0 — 2026-11-11

- Agent 的额度不足标记（`failure.json` 的 `kind: quota_exhausted`）加可选的 `resetAt`：上游给出的额度预计重置时间，UTC ISO 8601 字符串，以 `Z` 结尾，可带 1 到 9 位小数秒；没有确切时间时省略。校验拒绝非法格式；这是兼容扩展，旧发送端可不写、旧接收端可忽略，`service_unavailable` 的约束与语义不变。
- 流程动作加 `send-session`（参数 `text`、`key`、`session`）：在指定会话（默认运行所属的）里提交普通消息，和用户发的一样开始一轮，供额度重置后发送「继续」；同一个 key 只发一次，已归档就不发。

## 5.10.0 — 2026-11-10

- 视图（`contributes.views` 的每项）加可选的 `provides`：作为附件来源时能交回的 part 类型，与 `coda/session@1` status 的 `accepts` 的键同一套，现在只有 `audio`。写了的视图出现在外部会话输入框的「+」里，只列会话 accepts 里有的类型；交回的方式由 Coda 客户端的视图桥定（Coda #2398）。

## 5.9.0 — 2026-11-10

- 流程方言的脚本步骤加 `coda:source`：这一步在哪个工作副本目录里跑（本机绝对路径，可写 FEEL 表达式），只用于 `coda:checkout="false"` 的步骤，须与它同时写。本机就地跑、不检出；交给别的执行环境时，调用方给这个目录所在的工作副本拍快照（含未提交、未跟踪的改动，不含忽略的文件），对方检出快照并在对应的子目录里跑，用的是 `coda/executor@1` 的 `execute` 输入里已有的 `source.snapshot` 与 `workingDirectory`，执行器协议不改（Coda #2078 B2 前置）。

## 5.8.0 — 2026-11-10

- `coda/session@1` 的 status 加可选的 `activity: { participant, text }`：参与者正在做什么，单行、至多 200 字符；停下时删掉，不是消息，不进 `read`，不推进 `head`。
- 新增记录的远端入口（`schemas/protocol/v1/remote-caller.json`）：令牌只通往一条 `coda/session@1` 记录，支持绑定、`hello`、六个只读工具与白名单流程工单 `file_ticket`；调用以记录为 `parent`，结束结果按通知规则以 `self` `post` 回记录。旧 Agent 远端入口保留，随 grok-bot 0.4.0 退役。

## 5.7.0 — 2026-11-10

- 插件提供的模型服务的接口（`contributes.modelProviders` 的 `api`，以及设置的 `modelApis` 可列的接口名）加 `openai-speech`：OpenAI 语音合成接口（`POST /v1/audio/speech`）。只加接口名，字段与语义不变。

## 5.6.0 — 2026-11-10

- 流程种类 `develop`（开发流程）：把一项改动从开工做到合进默认分支，结果交回发起它的会话；任何提交都能跑，不算部署类。设置选项的 `workflowKind` 也接受它。

## 5.5.0 — 2026-11-10

- `coda/session@1` 的参与者（`status.participants` 的每一项）加可选的 `avatar`：`{ service, path }`，头像图片在 provider 插件登记的本机流式服务里的路径，取法同媒体 part 的 `path`。不写或读不到时观察方用名字代替；头像换了 Provider 换一个 `path`，观察方按路径缓存（Coda #2393 之后的外部会话头像）。

## 5.4.0 — 2026-11-10

- Agent 接入协议加通知 `_coda/unrecognized`（`schemas/agent/unrecognized.json`，登记在 `messages.json`）：入口把没适配的东西报给 Coda，参数 `{ sessionId, kind, name, lost, detail? }`。`kind` 为 `output`（上游 Agent 发来、入口没按登记处理的东西，含没送到 Coda 的用户可见文字）或 `tool`（模型能用、入口没登记的原生工具）；`name` 是至多 200 字的稳定标识，只含类型名、字段名与取值，不含用户内容；`lost` 表示用户本该看到的没显示出来，`tool` 一律 `false`；`detail` 至多 2000 字，只用于会话里的说明。Coda 对 `lost: true` 在会话里记一条说明（同一会话同一 `name` 一次），所有上报按 Agent ID、Agent 版本、`kind`、`name`、`lost` 计数，随后端遥测上报，不带 `detail`；缺必填、超长、`kind` 不认识的整条丢弃。
- `clientCapabilities._meta.coda.unrecognized`：Coda 收这条通知；没看到它，Agent 不发。
- 内置入口的说明：Codex 照常显示 `delivery: "async"` 的消息，异步提问（`request_user_input_async`）转成这一轮里的表单卡片，字段写法同 Claude 的提问；Codex 与 Claude 的入口登记上游的每种输出，没登记的、没送到的经 `_coda/unrecognized` 报，会话开始时对照原生工具清单，新工具报 `kind: tool`。

## 5.3.0 — 2026-11-09

- `coda/session@1` 的媒体 part（`read` 的消息与 `post` 的输入）加 `type: "audio"`：一段语音消息（对方平台的「语音条」），不是任意音频文件；用 `name`、`size`、`mime`、`duration`、`service`、`path`，`width`、`height`、`thumb`、`preview` 不用。`path` 给的文件应是常见播放器能直接播放的格式（如 AAC/M4A、MP3、WAV），`mime` 写实际格式，原始编码不能直接播时由 Provider 转换；Provider 给语音消息写可读的 `text` 兜底（例如「[语音] 5″」）。`duration` 改为视频和语音用。
- `post` 输入里的媒体 part 加 `upload`：持有这条记录的机器上 Coda 上传的 ID（`POST /v1/uploads` 返回的，1 到 200 字符），与 `service`、`path`、`preview` 互斥；`read` 的消息里没有。调用方先把文件传到持有方再引用，持有方的 Coda 把上传交给 Provider 读取，Provider 不经网络取；本版本只要求 Provider 对 `audio` 支持。
- status 加可选的 `accepts`：`post` 除文字以外还收哪些媒体 part，形状是 `{ audio?: { maxDuration? } }`，本版本只有 `audio` 一个键，`maxDuration` 是语音最长秒数（大于 0）；不写就是只收文字，客户端据此显示录音入口并到时自动停止。`post` 收到没声明的媒体 part 或超出限制时运行 `failed`，`code` 为 `unsupported`（Coda #2364）。

## 5.2.0 — 2026-11-09

- 新核心协议 `coda/card@1`（复数名 `cards`，`CARD_PROTOCOL`，在 `CORE_PROTOCOLS` 里）：会话向用户或上层 Agent 要的一个输入，由提出它的会话所在的后端持有，可按持有方自己的表读穿给出、不另存。spec 是 `{ kind, title, thread, location?, answers: "user"|"any", shown? }`，不带答案的 schema；status 是 `{ state: "pending"|"submitting"|"answered"|"expired"|"unknown", holder?, reason?, note?, toldAlong?, setAside? }`，`holder` 是字符串（`user` 或会话 ID），不是引用；没有操作。
- `coda/run@1` 加操作 `answer`（立即结果 `{ state? }`，`idempotent`）：回答运行在等的卡片，输入 `{ card, answer, answeredBy?, attachments? }`，`card` 须等于 `status.awaiting`。答案里可能有密钥原文，调用双方都不按 `requestId` 保存这次调用，重复提交由持有者按卡片挡住。`answer` 和 `cancel` 一样按 `spec.record.kind` 交给运行的持有者；`status.awaiting` 指向 `coda/card@1`（Coda S2）。
- `coda/agent@1` 的说明补上：`spawn` 的 `parent` 不是会话、是登记过的调用方记录时，开的是顶层会话，不是子会话。

## 5.1.0 — 2026-11-09

- `coda/session@1` 的媒体 part（`read` 的消息与 `post` 的输入）加可选的 `preview`：同一个 `service` 里预览图的服务内路径（1 到 2048 字符，须和 `service` 一起出现），图片是长边一般不超过约 1280 像素的静图，视频是封面帧。文档把媒体写成三档：内嵌的 `thumb`（只限至多 8192 字符，自己生成时长边取 64 像素左右，Provider 已有的小缩略图可原样放）、会话里画的 `preview`、打开时才取的原文件 `path`；取 `path` 回 404 而有 `preview` 时显示预览图并注明原图不在持有方，不当成文件已清理，`preview` 也取不到时退回 `thumb`，都没有时显示文件卡（Coda #2342）。

## 5.0.0 — 2026-11-09

不兼容变更：

- `coda/session@1` 的 `post` 从立即结果改为开运行（`run: true`），输入不变：发一条消息可能要十几秒到几十秒（排队、按真人节奏输入、发出后确认）。发送者固定是 `self`，重发同一个 `requestId` 得到同一个运行、只发一次；`completed` 的 `result` 是 `{ message: { id, cursor } }`，即以后 `read` 读到的那条；`failed` 的 `result` 是 `{ code, message }`，不确定发没发出去时 `code` 为 `unknown`，调用方显示「结果未知」、不自动重发；取消沿用 `coda/run@1`。协议名仍是 `coda/session@1`，不升大版本：目前还没有第三方实现 `post`。

新增：

- 操作定义的 `idempotent: true`：可以改状态、但重发做的是同一件事的立即结果操作；调用双方和 `safe` 一样，都不按 `requestId` 留请求和回答。只能与 `result` 一起写，不能与 `run` 同时出现；`safe` 已含 `idempotent`，两者不同时写。
- `coda/session@1` 的操作 `draft`（`idempotent`）：设定 `self` 还没发出去的草稿，结果 `{}`。输入 `{ text, version, steps? }`：`text` 是全文（空串为清空），`version` 是非负整数、比大小，Provider 丢掉不大于已见最大版本的，建议用毫秒时间；`steps` 是从上一版到这一版的中间状态 `{ text, delayMs }`，可照节奏回放，最后一步等于 `text`。用户发出时仍调 `post`，全文在 `post` 的输入里，没写过草稿的 `post` 也照常发。

## 4.2.0 — 2026-11-09

- `coda/session@1` 的媒体 part（`read` 的消息与 `post` 的输入）加可选的 `width`、`height`（像素，已按拍摄方向转正）、`duration`（秒）、`thumb`（内嵌 JPEG 的 base64，长边不超过 64 像素，至多 8192 字符）与 `path`（服务内路径，须和 `service` 一起出现）；文档写清原文件在记录持有方的 `/v1/plugins/<provider 插件>/services/<service>/<path>`，Range 与流中断沿用本机流式服务，以及缺尺寸、缩略图、`service` 时怎么显示（Coda #2342 第 1 步）。

## 4.1.0 — 2026-11-09

- 流程属性 `coda:autoRun`：事件（如 PR）来时，会话与目录都没设「自动运行」的，按它决定起不起运行：`true`、`false`，或插件的一项设置 `=vars.<插件>.<设置>`（如 `=vars.review.autoRun`；事件来时还没有运行，别的都读不到，所以只收这种写法），不写为起。手动发起不受它影响（Coda #2303 后续：在插件设置里关掉 PR 生命流程的自动运行）。

## 4.0.0 — 2026-11-09

不兼容变更：

- 插件清单 `plugin.json` 的 `contributes` 只列 11 个通用键（`configuration`、`extensionPoints`、`extensions`、`services`、`setup`、`environment`、`path`、`endpoints`、`views`、`protocols`、`protocolImplementations`）。`capabilities`、`instructions`、`agents`、`groups`、`events`、`commands`、`gitCredentials`、`repositories`、`skills`、`mcpServers`、`modelProviders`、`executors`、`composerModes` 由 Coda 的贡献点登记表声明（Coda #1917）：`manifestProblem` 不再校验它们的形状，只按 `propertyNames` 查键的写法；它们的 schema 文件留在 `schemas/plugin/`，照旧能按文件名从 `SCHEMAS` 取到。
- `validate.mjs` 的 `TYPES` 只含这 11 个通用键。

新增：

- `validate.mjs` 导出 `contributionProblem(schema, manifest, key, dir?)`：把一个键按声明方给的 schema 放在整份清单里校验，指针从清单的根算（如 `groups` 的 `capacity`、`modelProviders` 的 `${config:…}` 指向本插件的设置），`x-file` 在给出插件目录时查；说法同 `manifestProblem`。
- 协议定义的可选 `plural`：给人寻址的复数名（Kubernetes CRD 的 `names.plural`），`^[a-z][a-z0-9-]{0,62}$`，不写就是短名；同一大版本内不可改。
- `coda/agent@1`：`"plural": "agents"`；spec 加可选 `plugin`（提供 Agent 程序的插件 ID，记录的 provider 是写记录的编排）；操作 `spawn`（`run: true`），输入同 Coda 的 `agents`/`spawn`。

## 3.5.0 — 2026-11-09

- 流程参数的 `agent` 类型：值是一组 Agent 选择，与插件设置的 Agent 组合（`format: coda-agent`）相同：`agent`，以及可选的 `model`、`effort`、`mode`、`options`。不写 `default`；`defaultFrom="session.agent"` 是从会话发起、没给值时取那个会话的 Agent 选择，只用于这种参数（Coda #2303 第 4 步）。

## 3.4.0 — 2026-11-09

- `coda/session@1` 的 `read`：都不带游标时读最新的 `limit` 条；写清 `before` 是这个游标之前最新的 `limit` 条、`more` 表示更早还有没有；消息总按先后排；`after` 与 `before` 不能同时带（Coda #2311）。
- `coda/session@1` 的消息加可选的 `senderName`：发送者当时的显示名，大群不必把每个发送者都写进 `status.participants`。

## 3.3.0 — 2026-11-09

- `coda:choice` 的 `note`：`required` 时选它必须附言（写说明或附上文件），默认 `optional`（Coda #2303 第 3 步：卡片在输入框里填写）。

## 3.2.0 — 2026-11-09

- 人工任务的 `coda:wake`：`false` 时派出不叫醒 Agent，任务随会话的下一条输入告诉它（如用户在会话里开启的开发流程，Agent 下次说话时才读到）；只写在交给 Agent 的任务上，默认 `true`。
- `coda:assignee` 的说明跟上 Coda 的处理人规则：先交给 Agent，它处理不了才逐层往上（Coda #2303）。

## 3.1.0 — 2026-11-08

- 流程种类 `prebuild`（预编）：开发流程推出执行者的提交后，在审查的同时调用一次、不等它的结果，为随后验收要装的客户端先编好；任何提交都能跑，不算部署类。设置选项的 `workflowKind` 也接受它。

## 3.0.0 — 2026-11-05

不兼容变更：

- 删除 `executor`、`execution` 两个公共对象协议、`schemas/executor/v1/` 与 `@coda-console/protocol/executor`（`EXECUTOR_PROTOCOL`、`EXECUTION_PROTOCOL`）。
- 执行请求并入 `coda/executor@1` 的 `execute` 操作，运行改由 `coda/run@1` 表达；不再有 `target`、`executor`、`assignmentId` 绑定，也不回写调用方的记录。
- 插件清单的 `contributes.protocolImplementations` 从草案里的 `{ kind, version, id }` 改为协议名列表。
- 删除流程动作 `hand-to-user` 与人工任务的 `coda:handback`；`coda:choice` 的 `id` 不再保留 `handback`。人工任务先给运行所属会话的 Agent 一轮，没答就逐层往上，最上面是用户；`coda:assignee="user"` 与有输入字段的直接到用户。

新增：

- 协议定义格式与 `schemas/protocol/v1/definition.json`；`protocol.mjs` 导出名字解析、格式化、短名、定义校验与命名空间校验。短名至多 63 个字符，超长的协议名被拒绝，不截断、不哈希。
- `contributes.protocols`，以及协议名列表形式的 `contributes.protocolImplementations`。
- 统一调用信封 `schemas/protocol/v1/request.json`、`response.json`；请求带 `parent` 与 `awaited`，记录引用的 `kind` 是协议名。
- 核心协议 `coda/run@1`、`coda/executor@1`、`coda/agent@1`；`execute` 的源码引用使用 `git/snapshot@1`、`git/source@1`。`coda/run@1` 的 `canceled` 可带 `result`，`failed` 的 `result` 约定为 `{ code, message }`，`code: "unknown"` 表示结局不明。
- `_coda/wait` 增加可选 `awaited`；Agent 活动默认在等、挡会话静止，`false` 为单向的「不等它了」；Agent 协议按调用只交回一次改写。
- 核心协议 `coda/session@1`（外部会话：参与者、`head` 游标，操作 `read`、`post`；撤回、编辑、表情用 `about` 指向旧消息）与只读的 `coda/environment@1`（操作 `list`、`read`），导出 `SESSION_PROTOCOL`、`ENVIRONMENT_PROTOCOL`。
- 操作定义的 `safe: true`：只读、没有副作用、立即给结果，只能与 `result` 一起写；调用双方都不按 `requestId` 留它的请求和回答，重发就再做一次。`coda/session@1` 的 `read` 与 `coda/environment@1` 的 `list`、`read` 标为 `safe`。
- `coda/session@1` 消息的 `mentions`：回复一条消息就算 @ 了它的发送者，Provider 把被回复消息的发送者也写进来。
- `docs/protocol.md`：名字、版本、短名推导、调用信封与五个核心协议。

## 2.6.0 — 2026-11-07

- 工作流卡片的链接接受 iOS OTA 安装链接：新 format `link-url` 接受 https 网址，或 `action=download-manifest` 且 `url` 解码后为 https 网址的 `itms-services:` 链接（#25）。

## 2.5.0 — 2026-11-07

- 插件清单加 `icon`：插件目录里的 PDF（`light` 必填，`dark`、`template` 可选，同 Agent 的图标），或 SF Symbols 符号加系统色底（`symbol`、`color`）（#24）。
- `description` 写明是一句话简介，长说明放插件目录的 `README.md`。

## 2.4.0 — 2026-11-06

- `contributes.views` 加 `frame`：`document` 由客户端整页滚动、横向锁死；`canvas` 铺满视图、自己滚动；不写暂与 `canvas` 相同（#23）。
