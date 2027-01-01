# Agent 接入协议

Coda 用 [ACP](https://agentclientprotocol.com)（Agent Client Protocol）接 Agent，把[会话指令](#会话指令)交给 Agent（ACP 的 `systemPrompt`；不收它的由 Coda 在第一轮送入），
可选支持[插话](#插话)（`_session/steering`），另收 Agent 活动报告（`_coda/wait`）、入口[没适配的东西](#没适配的东西)（`_coda/unrecognized`）、账号[额度](#账号额度)（`_coda/quota`）、[实时用量](#实时用量)（`session_info_update` 的 `_meta.coda.liveUsage`）、[执行失败事实](#执行失败)（ACP 错误数据里的 `_meta.coda.failure`）、[工具调用的审核](#工具调用的审核)（`_meta.coda.review`）和[每轮的用量](#每轮的用量)（`session/prompt` 答复、它的错误和 `_coda/wait` 里的 `usage`）。本文是这份协议的唯一正文，写给要让一个 Agent（比如 Cursor 的）接入 Coda 的人：照它实现，
Coda 就知道这个 Agent 在一轮之外还在做什么，如实显示、不回收它的进程，把它处理这些东西时的输出、审批和提问放进正确的一轮，
并在这次调用结清时把结果只交回一次。产品上这些规则的来由见会话行为契约（Coda 的 docs/session-contracts.md）与完成唤醒契约（Coda 的 docs/subagent-design.md「完成唤醒契约」）。

**改协议**：本文在 `coda-console/coda-protocol`，与插件清单的类型（`schemas/`）同一个仓库、同一个版本（npm 包 `@coda-console/protocol`）。Coda 与公开仓库 `coda-console/coda-plugins` 的契约检查包都依赖这个包：改协议就在这里开 PR，发布新版本后两边各自升依赖。检查要换判定方式时（新的请求怎么发、怎样算合格），另给 coda-plugins 开 PR 改检查本身。文中提到的 Coda 文档与源码在 Coda 的仓库里。

## 可执行的形状定义

扩展的字段、必填项和取值以 [`schemas/agent/`](../schemas/agent/) 为准（JSON Schema draft 2020-12，
`$id` 为 `https://coda.pub/schemas/agent/v1/<文件>`）。本文解释方向、生命周期与处理方式；
[`messages.json`](../schemas/agent/messages.json) 是方法到 schema 的数据索引，标明请求／通知与方向。
ACP 的消息、内容块、会话指令和能力由 ACP SDK 校验，这里只补 Coda 的部分，不代替 ACP 校验。

| 扩展或位置 | schema |
| --- | --- |
| `_coda/wait` 通知参数 | [wait.json](../schemas/agent/wait.json) |
| `_coda/wait/stop` 参数、答复 | [wait-stop.json](../schemas/agent/wait-stop.json) 的 `$defs/params`、`$defs/result` |
| `_coda/unrecognized` 通知参数 | [unrecognized.json](../schemas/agent/unrecognized.json) |
| `_coda/quota` 通知参数 | [quota.json](../schemas/agent/quota.json) |
| `_coda/session/compact` 参数、答复 | [compact.json](../schemas/agent/compact.json) 的 `$defs/params`、`$defs/result` |
| `_coda/session/state` 参数、答复 | [session-state.json](../schemas/agent/session-state.json) 的 `$defs/params`、`$defs/result` |
| `_coda/remote/code` 参数、答复 | [remote-code.json](../schemas/agent/remote-code.json) 的 `$defs/params`、`$defs/result` |
| `_coda/remote` 参数、答复 | [remote.json](../schemas/agent/remote.json) 的 `$defs/params`、`$defs/result` |
| `clientCapabilities._meta`、`agentCapabilities._meta` 的 Coda 声明 | [client-capabilities.json](../schemas/agent/client-capabilities.json)、[agent-capabilities.json](../schemas/agent/agent-capabilities.json) |
| `session/new` 参数的 `_meta`（[配置探测](#配置探测)标记） | [probe.json](../schemas/agent/probe.json)（传入整个 `params._meta`，缺省则跳过） |
| `_session/steering` 的 Coda 约定 | [steering.json](../schemas/agent/steering.json) 的 `$defs/params`、`$defs/result`、`$defs/capabilities`（initialize 顶层 `_meta`）；`prompt` 内容仍由 ACP SDK 校验 |
| `error.data._meta.coda.failure` | [failure.json](../schemas/agent/failure.json) |
| 工具更新的 `_meta.coda.review` | [review.json](../schemas/agent/review.json)；已知风险值见 `$defs/risk` |
| 用量更新的 `_meta.coda` | [usage.json](../schemas/agent/usage.json) |
| `session_info_update` 的 `_meta.coda.liveUsage` | [live-usage.json](../schemas/agent/live-usage.json)（传入这个键的值；不是 `null` 时按 [prompt-usage.json](../schemas/agent/prompt-usage.json)） |
| `session/prompt` 答复的 `usage`、`error.data._meta.coda.usage`、`_coda/wait` 的 `usage` | [prompt-usage.json](../schemas/agent/prompt-usage.json) |
| 配置选项的 `_meta.coda.default` | [default.json](../schemas/agent/default.json)（传入 `_meta.coda` 对象） |
| 模型、模式、配置项及其选项的 `_meta.coda.shortName` | [display.json](../schemas/agent/display.json)（传入 `_meta.coda` 对象） |
| `elicitation/create` 表单的 `_meta.coda.supplement`（答案之外的补充） | [elicitation-supplement.json](../schemas/agent/elicitation-supplement.json) 的 `$defs/params`（传入整个参数）、`$defs/result`（传入整个结果对象） |
| `elicitation/create` 表单结果的 `_meta.coda.reason`（宿主拦下表单，或用户不答时写了原因） | [elicitation-denial.json](../schemas/agent/elicitation-denial.json)（传入整个结果对象，如 `{"action":"decline","_meta":…}`） |

`@coda-console/protocol/agent` 导出 `agentMessageProblem(method, params)`、`agentResultProblem(method, result)`、
`agentCapabilitiesProblem(meta, party = 'agent')` 和 `agentValueProblem(ref, value, where)`，合法返回 `null`，
不合则返回「位置：schema 的 description」。前两个函数也接受第三个 `where`；能力校验接受第三个 `where`，
`meta` 是能力声明的整个 `_meta`（缺省合法），`party` 是 `agent` 或 `client`；`ref` 是上述文件名，可带 `#/$defs/…`。
不认识的方法返回问题，调用方须先按 `AGENT_METHODS` 区分 ACP、Coda 扩展和其他扩展；通知没有答复 schema。
`AGENT_SCHEMAS` 导出按文件名索引的同一份 schema。

保留现有接收规则：未知键允许并且不改写；活动的 `kind` 不限于本文列出的词，文本上限用 `x-length` 按 UTF-16 长度计算；
`date-parse` format 沿用 `Date.parse`，发送端仍应使用 ISO 8601。`x-json` 复用流程的 JSON 字节预算检查。
API 接受 [json.json](../schemas/agent/json.json) 所述的 JSON 值，额外以显式栈检查不在 JSON 中的值（非有限数字、循环引用等），不设不必要的嵌套层数或数组长度上限。
Coda 过去静默丢弃的值，契约检查现在可得到具体位置；过去没有独立报错的字段补了 description，已有报错沿用原句，
不把原始输入拼入错误（避免巨大值或深层对象导致报错本身失败）。

**校验不是整理或运行状态判断**：审核未知 `risk` 不影响整条审核有效，宿主仍只保存 `$defs/risk` 接受的值；
额度不足按 `kind` 判断，可选的 `resetAt` 须符合下文的 UTC 时间格式，可选的 `input` 须是 `accepted` 或 `not_accepted`，不校验也不采用它附带的 `retryAfterMs`；压缩答复的未知字段照样允许，
宿主仍只保存已知字段、裁剪原因，畸形答复仍按原有兜底处理，不应把整个答复的校验失败改成执行失败。
压缩的 `before`／`after` 沿用有限数要求，不新增整数或非负限制。能力声明 schema 描述对象声明，
不代替能力探测：未声明、不合法的声明仍按宿主原有方式处理（旧 `supportsRemote` 还把数组视为声明，不能直接用 schema 替换该谓词）。
会话归属、能力是否协商、活动是否存在／终结、调用起因、轮次、顺序、重试、超时、绑定码有效期和授权仍由 Coda 处理。

## ACP 部分

Coda 是 ACP 的客户端。每个会话的 Agent 进程由一个会话托管进程（Coda 的 docs/session-host.md）持有，经标准输入输出说 JSON-RPC；
后端重启只断开连接，进程照跑，后端不在期间 Agent 发来的消息记在托管日志里，新后端按顺序续读，每条只处理一次。

| 方法 | 方向 | Coda 怎么用 |
| --- | --- | --- |
| `initialize` | Coda → Agent | 握手。`clientCapabilities` 带 `elicitation.form`、`elicitation.url`、`session.compaction`、`session.configOptions.boolean`、`_meta.coda.waits`（见[能力协商](#能力协商)）、`_meta.coda.unrecognized`（见[没适配的东西](#没适配的东西)）、`_meta.coda.liveUsage`（见[实时用量](#实时用量)）与 `_meta.coda.remote`（见[远端入口](#远端入口)） |
| `session/new`、`session/load`、`session/resume` | Coda → Agent | 新建或恢复原生会话，会话 ID 由 Agent 给；Agent 声明 `loadSession` 才会被要求恢复，用哪个方法见[恢复会话](#恢复会话)。Agent 声明了才带 `systemPrompt`（[会话指令](#会话指令)）。带 `_meta.coda.probe: true` 时改为连接内虚拟会话，见[配置探测](#配置探测)。结果里要报出当前模型（见下）。`session/load` 期间重放的历史 Coda 不收（它有自己的），只收命令与标题 |
| `session/prompt` | Coda → Agent | 一轮：Coda 送出用户的消息或它自己合成的输入（子会话结果等），Agent 回复 `stopReason` 即本轮结束；答复可带本轮的 `usage`，失败时放在错误里，见[每轮的用量](#每轮的用量)。唯一的例外是 Coda 自己发的 `/compact`，它不是一轮，见[代发 `/compact`](#代发-compact) |
| `_session/steering` | Coda → Agent | [插话](#插话)：把用户的消息加进正在进行的一轮；只对声明支持的 Agent 发 |
| `session/cancel` | Coda → Agent | 停止：本轮在进行时取消本轮；Agent 在一轮之外处理活动（`handling`）时，停止处理 |
| `_coda/session/compact` | Coda → Agent | [压缩上下文](#压缩上下文)：请 Agent 压缩这个会话的上下文；只对声明支持的 Agent 发，两轮之间也发 |
| `_coda/session/state` | Coda → Agent | [会话状态对账](#会话状态对账_codasessionstate)：只读，问会话根执行是否空闲、哪些 `handling` 已退出；只对声明支持的 Agent 发，两轮之间也发 |
| `session/set_config_option`、`session/set_mode`、`session/set_model` | Coda → Agent | 模型、推理强度与模式 |
| `session/update` | Agent → Coda | 回复、思考、工具调用（可带它的[审核](#工具调用的审核)）、计划、用量（可带给流程的[数据](#用量里的数据)）、可用命令、会话信息（可带[实时用量](#实时用量)）；只收本会话与它的子会话的 |
| `session/request_permission`、`elicitation/create`（`mode: form` 或 `mode: url`） | Agent → Coda | 审批与提问，作为卡片交给用户；只在一轮里受理（轮次限制无条件，见[规则](#规则)第 3 条）；拦截只适用于轮内 `mode: form` 表单：若被流程声明拦下（`coda:questionDenial`），不展示卡片，当场回 `decline` 并带 `_meta.coda.reason`（见下文「宿主当场拒绝表单」） |
| `_coda/unrecognized` | Agent → Coda | [没适配的东西](#没适配的东西)：入口报上游发来、它没按登记处理的输出，以及模型能用、它没登记的原生工具；用户因此没看到的在会话里记一条说明，都计入遥测 |
| `_coda/quota` | Agent → Coda | [账号额度](#账号额度)：Agent 把账号的额度窗口读数报给 Coda，由 Coda 记到账号名下 |
| `_coda/remote/code`、`_coda/remote` | Agent → Coda、Coda → Agent | [远端入口](#远端入口)：Agent 要绑定码；Coda 转交远端来的请求 |
| `$/cancel_request` | Agent → Coda | 撤回它发出、还没得到回答的审批或提问：卡片失效，Coda 回 `cancelled`（表单回 `cancel`），之后用户的回答不再转交 |

ACP 只允许在一轮（`session/prompt`）进行时交互。Agent 在两轮之间（[代发 `/compact`](#代发-compact) 期间也算）发来的审批或提问，Coda 拒绝（审批回 `cancelled`，表单回 `cancel`）
并在会话里记一条说明；它正在处理某项活动时例外，那时请求属于处理它的那一轮。两轮之间的 `session/update` 照收。

- **审批**：选项由 Agent 列出，Coda 原样展示，用户选哪个回哪个；授权的范围、对象与期限写在选项名里，Coda 不另分栏、不自行扩展授权。
- **表单**：`requestedSchema` 是标准 JSON Schema，Coda 按它展示并校验回答；单选、多选用
  `enum` 或 `oneOf`/`anyOf` 的 `{const, title}`，不认私有键。
- **答案之外的补充**：表单参数带 `_meta.coda.supplement`（对象）时，卡片上另有「补充说明」和附件入口；不带时只收 `requestedSchema` 里的字段。
  `{}` 表示收一段文字，附件以路径写在里面；`{"images": true}` 表示另收图片内容。用户写了补充或加了附件时，`accept` 的结果带 `_meta.coda.supplement`：ACP 内容块的数组，
  第一块是文字（用户的话，接着列出附件；借用时是 Agent 读得到的路径），其后是图片块（声明了 `images` 才有，读不了或太大的图片只留路径）。没有补充就不带这个键。
  Agent 插件把它和答案一起交给模型，不丢弃：`{"action":"accept","content":{…},"_meta":{"coda":{"supplement":[{"type":"text","text":"……"}]}}}`。
- **用户不答时写的原因**：放在 `decline` 结果的 `_meta.coda.reason` 里，与下面的「宿主当场拒绝表单」同一个键，插件同样原样交给模型；没写原因的 `decline` 不带它。
- **链接**（`mode: url`）：带 `url` 与 `elicitationId`，没有要填的字段；Coda 展示链接，用户打开、办完后确认，回 `{action}`（`accept`、`decline` 或 `cancel`）。
- **宿主当场拒绝表单**：流程可以声明运行期间拦下会话向用户的提问（流程属性 `coda:questionDenial`，见 README 的流程方言）。被拦的 `elicitation/create` 表单，Coda 不展示卡片，回 `{action: "decline"}`，且**必须**在结果的 `_meta.coda.reason` 里带一段文字（拦它的流程写的）：`{"action":"decline","_meta":{"coda":{"reason":"……"}}}`。Agent 插件见到 `_meta.coda.reason` 就把这段文字原样交给模型（作为这次提问的结果），不改写、不丢弃；`reason` 须为非空字符串，只出现在 `action: "decline"` 的结果里（[elicitation-denial.json](../schemas/agent/elicitation-denial.json)）；没有 `_meta.coda.reason` 的 `decline` 仍合法，语义不变，仍是用户拒绝。轮次之外的表单照旧回 `cancel`（见上文），不在此例。审批、链接（`mode: url`）不被这样拦。
- **模型的分组**：`category: model` 的配置项可以按来源分组，用 ACP 选择型配置项的分组写法：`options` 是一组 `{ group, name, options }`，
  如 Agent 自己的模型一组、它接的每个模型服务一组（模型服务（Coda 的 docs/plugins.md「模型服务」））。Coda 记下每个模型所在组的 `name`，两端选模型时按组分段、
  以组名为段标题，组内与输入框上只写模型的 `name`；不分组的照旧列成一串。模型 ID 在各组之间不重复，设模型照旧按 ID。
- **当前模型**：`session/new`、`session/load` 的结果要报出会话当前用的模型：配置项里 `category: model` 那一项的 `currentValue`，或 `models.currentModelId`；
  之后 `config_option_update` 与 `session/set_config_option`、`session/set_model` 的结果改了它，以改后的为准。Coda 每轮开始前把会话设置设给 Agent，
  再读当前模型记作这一轮的实际模型；读不到就拒绝这一轮（「适配器未报告实际模型」），不发 `session/prompt`。
- **设置**：会话设置里选了的模型、推理强度与模式，每轮开始前设给 Agent；没选的保持会话现状。当前模式是空字符串表示还没有选模式（Agent 按它自己的配置），按没有设置显示。模型或推理强度的选择型配置项里，
  可以有一项带 `_meta.coda.default: true`（[default.json](../schemas/agent/default.json)），表示交给 Agent 自己的默认：会话设置里没选时，Coda 把配置项切回这一项。这一项不进模型或强度的列表，
  当前值是它时按没有设置显示。
- **其他配置项**：模型、推理强度与模式之外的配置项，Coda 原样列给用户：选择型是一组选项，开关型（`type: boolean`）是一个开关；Coda 在 `initialize` 的
  `clientCapabilities.session.configOptions.boolean` 里声明接受开关型。会话设置里按配置项 ID 给的值，每轮开始前设给 Agent；当前模型没有这一项就不设。
  Coda 设过、会话设置里又去掉的（用户选回「Agent 默认」），切回 Agent 标了 `_meta.coda.default` 的那一项，没标就切回 Coda 第一次设它之前、
  同一模型下 Agent 报的值，两样都不知道就不改。Agent 自己改的 Coda 不去改回；用户在会话里用命令改的（如 Codex 的 `/fast`）记进会话设置。名字与说明照 Agent 给的显示。
  模型、模式、配置项及其选项可在 `_meta.coda.shortName` 声明紧凑显示名（[display.json](../schemas/agent/display.json)），
  适用于 `configOptions` 的项与叶子选项，以及 `availableModels`、`availableModes` 的项。例如
  `{ "value": "read-only", "name": "Ask for approval", "_meta": { "coda": { "shortName": "审批" } } }`。
  工具栏优先短名，再取完整 `name`，最后取 ID；选择面板和辅助功能保留完整名称。短名由插件声明，客户端不猜测或改写模型 ID，
  不影响设置、分组与执行；插件应保留版本、上下文变体等辨认所需的信息。没声明时保持原有显示。
- <a id="恢复会话"></a>**恢复会话**：`session/load` 会把整段历史重放一遍，`session/resume` 只接上上下文、不重放。会话在另一台机器借来的 Agent 上时，重放要整段跨机传，
  所以 Agent 除 `loadSession: true` 外还声明了 `sessionCapabilities.resume` 就用 `session/resume`；没声明的，以及本机会话，用 `session/load`。只声明 `resume`、没声明 `loadSession` 的，Coda 当它不能恢复会话。两者带的参数相同（`cwd`、`mcpServers`、`additionalDirectories`、`systemPrompt`），
  声明了 `resume` 的 Agent 对两者要同样处理：指令照样生效，MCP 工具照样连上，模型与配置项照样在结果里报出，命令列表与标题照样发。`session/resume` 回了
  JSON-RPC 错误（整数 `code`）时，Coda 在同一条连接上改用 `session/load` 再问一次，以它的结果为准；平常打开会话，和断流续传时在新起的 Agent 上补开会话，都是这样。两种错误不再问、直接按原错误处理：
  `code` 为 -32000（未登录），以及 `error.data.code` 是非空字符串的，不论写的是什么、`code` 是多少；所以想让 Coda 改用 `session/load`，就不要填 `error.data.code`。连接断开、超时不是 Agent 的回答，也不再问。
  仍用 `session/load` 时，出借端在答复之前不转发重放的用户消息、回复、思考、工具记录和计划，其他更新照常转发。这由出借端的 Coda 后端过滤，要它更新到带这项过滤的版本才有；
  更旧的出借端仍会把重放的历史整段传过来，借用端收到后丢弃，不当作会话内容。Agent 不用为此做什么，照 ACP 重放即可。
- **未登录**：Agent 在 `initialize`、`session/new`、`session/load` 或 `session/resume` 回错误 -32000（ACP 的 `auth_required`）时，Coda 告诉用户这个 Agent 未登录，
  到「资源」里添加（面板的登录（Coda 的 docs/plugins.md「面板的登录」））；Coda 不调用 `authenticate`，也不按错误文字猜。
- **Agent 版本**：`initialize` 结果的 `agentInfo`（ACP 的 `name`、`version`）填**实际运行的那个 Agent**：包装了别家 CLI 或 SDK 的插件，
  报那个 CLI 或 SDK 的名字与版本（如 `codex`、`0.130.0`），不报插件自己的版本（插件版本 Coda 已从清单知道）。
  Coda 记下每个 Agent 最近一次握手报的值，随后端遥测上报（Coda 遥测服务（Coda 的 docs/../telemetry/README.md「后端上报」）），用于复盘 Agent 版本带来的兼容问题；
  只取版本号式的字符（字母、数字与 `.+()-_` 空格，至多 64 个），其他写法不记。不报不影响会话。

## 权限档位

Agent 的审批模式（ACP 的 mode）按权限高低归到四档，偏序是 `safe < manual < auto < full`。Agent 插件在清单 `contributes.agents[].modes`（[agents.json](../schemas/plugin/agents.json)）里登记：

| 键 | 含义 |
| --- | --- |
| `manual` | 人工审批档的 ACP 模式 ID |
| `auto` | 自动审批档的 ACP 模式 ID |
| `full` | 完全放行档的 ACP 模式 ID |
| `safe` | 只读、规划等安全模式的 ACP 模式 ID 列表（如 `plan`、`ask`、`dontAsk`），不写同空列表，不重复 |
| `default` | ACP 没报当前模式（`currentModeId` 为空串）时，这个 Agent 默认相当于哪一档：`safe`、`manual`、`auto`、`full` 或 `null` |

- `manual`、`auto`、`full` 都可以写 `null`（或不写），表示 Agent 没有这一档、不可选。API Level 21 起（`engines.coda` ≥ 21）Agent 插件须写 `modes` 并显式写齐这三个键，没有的一档写 `null`；更早的清单不受此限。
- 同一个模式 ID 只能属于一档：`manual`、`auto`、`full` 与 `safe` 里的 ID 两两不能相同。这条对 API Level ≥ 21 的清单，或写了新版档位特性（`manual`、`safe`、`default`，或 `auto`/`full` 为 `null`）的清单检查；只用旧版 `auto`/`full` 字符串的旧清单按稳定面保持兼容，不查。没登记在这四处的其余模式 ID 按 `auto` 算。
- **父会话的档位**：委派时先定父会话的档位。优先取运行中 ACP 实际报告的当前模式；它为空就读 `modes.default`；仍为空则保守按 `manual`。
- **委派选档**：委派（`spawn`、`new_session` 等）省略 `mode` 时，向下取不高于父会话档位的最高已登记档位：`full` 父依次试 `full`、`auto`、`manual`；`auto` 父试 `auto`、`manual`；`manual` 父只试 `manual`；`safe` 父取 `safe` 列表的第一个，不会自动落到 `safe`（从更高档往下止步于 `manual`）。没有可用档位时拒绝派出。
- 首轮 `session/prompt` 之前设档（`session/set_mode`）失败，拒绝启动这个会话，不带着未知档位开跑。

## 配置探测

Coda 读 Agent 的模型与模式目录时，不必建一个真实的原生会话：对声明了该能力的 Agent，改请它开一个只在当前连接里有效的虚拟会话。

**声明**：Agent 在 `initialize` 结果的 `agentCapabilities` 里带 `_meta.coda.probe: {}`（[agent-capabilities.json](../schemas/agent/agent-capabilities.json)），表示接受只查询配置的虚拟会话。`session/close`、`session/delete`、`loadSession` 都不算支持这个约定。

```json
{"jsonrpc":"2.0","id":0,"result":{"protocolVersion":1,"agentCapabilities":{"loadSession":true,"_meta":{"coda":{"probe":{}}}}}}
```

**请求**：Coda 只在内部目录探测、且 Agent 声明了该能力时，才在 `session/new` 的参数里带 `_meta.coda.probe: true`，其他元数据原样保留。没声明的 Agent 照常收普通 `session/new`。支持本约定的入口满足不了探测时必须报错，不能去掉标记、当普通会话转发；标记格式不对（整个 `_meta` 合乎 [probe.json](../schemas/agent/probe.json)；`probe` 只能是 `true`，普通会话省略它）回 -32602。

```json
{"jsonrpc":"2.0","id":1,"method":"session/new","params":{"cwd":"/work","mcpServers":[],"_meta":{"coda":{"probe":true}}}}
```

**会话**：返回合乎 ACP 的 `session/new` 结果：非空的 `sessionId`，以及模型、模式与配置选项。这个 `sessionId` 只在当前连接里有效，不能恢复，也不出现在会话列表里；入口不执行 prompt，不启动项目的工具或 MCP。连接一断就释放全部虚拟会话的状态，不要求客户端发 `session/delete` 或 `session/close`。若入口为了维护自己的目录缓存而建了真实会话，那不是返回给 Coda 的虚拟会话，由入口自己约束次数与副作用。

**配置**：Coda 逐个模型读配置：用 `session/set_config_option` 设 `category: model` 那一项，每次返回这个模型完整的 `configOptions`，不能留着上一个模型才适用的档位。之后可能再对思考档位发 `session/set_config_option`，把它恢复成 Agent 标了默认（`_meta.coda.default`）的值，入口要接受。只有 `models`、没有 `category: model` 配置项的 Agent，要支持 `session/set_model`，并按 ACP 的方式报告变化；只报 `models`、却拒绝切换模型，不算满足本约定。当前的探测不会设模式，`session/set_mode` 不是必需的。入口若允许设其他已公开的选项，也只能改虚拟会话的状态；不支持的请求必须报错，不能转给真实会话。

**错误与收尾**：虚拟会话收到 `session/prompt` 回 -32602（配置探测会话不接受 prompt）；不认识或已失效的 `sessionId` 回 -32002；拿不到目录就报明确的错误；未登录照旧回 -32000。`session/close` 若支持，释放内存并回 `{}`，不触发原生的 close 或 delete。会话列表与恢复不暴露、不接受旧的虚拟 ID。

**通知**：入口可以报与目录相关的配置或可用命令更新（命令发现可选）；不得借探测执行命令，也不得向用户发审批。

## 会话指令

本节形状由 ACP SDK 的 `systemPrompt` schema 定义，不在 Coda schema 中重复。

Coda 给每个会话一份指令：回复怎样在 Mac 与 iPhone 上显示、默认回复语言，再接目录启用的插件说明（插件（Coda 的 docs/plugins.md）的 `contributes.instructions`），
正文在 `backend/src/components/session-config/client-instructions.mjs`。它走 ACP 的 [`systemPrompt`](https://agentclientprotocol.com/protocol/draft/session-setup#system-prompt-unstable)（unstable），
有原生入口的 Agent 声明并接收它；没有的不必声明，由 Coda 自己送入（见本节最后一条）：

- **声明**：`initialize` 结果的 `agentCapabilities.sessionCapabilities.systemPrompt: {}`。Coda 只用 `append` 模式，不需要声明 `mode.override`。
- **传入**：`session/new`、`session/load` 与 `session/resume` 都带同一份 `{"mode": "append", "content": [{"type": "text", "text": …}]}`，只有一个文本块。
  每次打开时按目录当时启用的插件生成，插件说明变了，下次打开会话时带的就是新的。
- **生效**：在会话的第一轮执行之前进入上下文。Agent 有原生的系统提示词或 developer instructions 入口就放在那里（Claude 追加到系统提示词，Codex 是 `developerInstructions`）；
  没有原生入口的，由插件在这个原生会话**第一次** `session/prompt` 时把指令作为单独、明确分隔的一段放在用户输入前面一起送入，之后不再送（第一轮是斜杠命令时顺延到下一轮，免得命令不再被认出）；
  恢复的会话（`session/load`、`session/resume`）已经送过，不再送。Coda 显示与保存的用户原文不变。首条消息里的指令分量不如系统提示词，这是没有原生入口时的近似。
- **失败**：应用不了（不认识的模式、内容超出上限）时 `session/new`、`session/load`、`session/resume` 回错误，不建立会话（ACP 建议 -32602）。
- **没声明的 Agent**：Coda 照 ACP 的规矩不发 `systemPrompt`，由 Coda 自己在这个原生会话**第一次** `session/prompt` 时把指令作为单独的一个文本块放在用户输入前面一起送入，之后不再送。这一块以 `<coda-session-instructions>` 起、`</coda-session-instructions>` 止，开头写明它来自 Coda、不是用户消息的一部分。第一轮是斜杠命令时顺延到下一轮，免得命令不再被认出；恢复的会话已经送过，不再送。Coda 显示与保存的用户原文不变；Agent 拿这一轮的开头起的标题，Coda 不采用。首条消息里的指令分量不如系统提示词，这是没有原生入口时的近似。插件不用为此写代码。

Coda 的 MCP 服务器只提供工具，不带 `instructions`。

```json
{"jsonrpc":"2.0","id":1,"method":"session/new","params":{"cwd":"/work/app","mcpServers":[],"systemPrompt":{"mode":"append","content":[{"type":"text","text":"# Coda client\n\nYour replies are shown in Coda…"}]}}}
```

## 插话

Coda 使用的形状见 [steering.json](../schemas/agent/steering.json)；`prompt` 内容块仍使用 ACP schema。

用户在一轮进行中「立即插话」时，支持插话的 Agent 把这条消息加进正在进行的一轮，不打断它；不支持的，Coda 停止这一轮，
在它结束后把消息作为下一轮送出（会话行为契约（Coda 的 docs/session-contracts.md「发送行为」））。父会话给正为它跑一轮的子会话发消息（`send`）时同样插话；
不支持的 Agent，这条消息只排到这一轮结束，Coda 不为它停止（工具面（Coda 的 docs/subagent-design.md「工具面」））。插话用生态里已有的 `_session/steering` 扩展：

- **声明**：`initialize` 结果顶层的 `_meta.steering.supported: true`（与 `agentCapabilities` 并列，沿用上游的写法）。声明了就要支持下面的 `promptRequired`。
- **请求**：`_session/steering`，参数 `{sessionId, prompt, _meta: {steering: {idleBehavior: "promptRequired"}}}`。`prompt` 与 `session/prompt` 的一样（Coda 只发一个文本块，附件写成路径）。
  Coda 只在自己发起的一轮（`session/prompt`）进行中、Agent 已开始执行时发，斜杠命令那一轮不发。
- **回复**：
  - `{"outcome": "injected"}`：消息加进了正在进行的一轮。之后的输出、审批与结束都属于原来那次 `session/prompt`，Coda 把这条消息记进那一轮。
  - `{"outcome": "promptRequired", "reason": "noRunningTurn"}`：那一轮已经结束，消息**没有**被接收。Agent 不得自己另开一轮；Coda 在那一轮结束后把它作为下一轮送出。
  - 其他（`startedNewTurn`、`failed`）或错误：Coda 不知道这条消息有没有进到原生会话，记为结果未知，不自动重发，用户可以自己再发。
- 同一会话同时只有一条插话在途：Coda 等上一条的回复再发下一条。

```json
{"jsonrpc":"2.0","id":"steer-1","method":"_session/steering","params":{"sessionId":"s1","prompt":[{"type":"text","text":"先别改测试，只看实现"}],"_meta":{"steering":{"idleBehavior":"promptRequired"}}}}
{"jsonrpc":"2.0","id":"steer-1","result":{"outcome":"injected"}}
```

## 执行失败

扩展值的形状见 [failure.json](../schemas/agent/failure.json)。

插件负责将上游错误归为通用类别，Coda 负责显示与重试策略；Coda 不依赖 Agent 名字、错误文字或私有上游错误码。
`session/prompt` 的 JSON-RPC 错误通过 `error.data._meta.coda.failure` 报告类别。标准 `error.message` 保留可读的失败原因；
其他 ACP 客户端可以忽略扩展。未标记、未知或不合格式的类别按普通错误处理，不自动重试。

失败前已经用掉的 token 写在 `error.data._meta.coda.usage`，与 `failure` 并列，形状同[每轮的用量](#每轮的用量)。两者互不依赖：没有类别的普通错误也能带 `usage`，
`usage` 不合格式只丢用量，不影响这次失败怎么处理。它只计 Token，不计回合；自动重试的每一次失败各报各的，只写那一次用掉的，不要累计。

```json
{"jsonrpc":"2.0","id":"prompt-1","error":{"code":-32603,"message":"服务暂不可用","data":{"_meta":{"coda":{"failure":{"kind":"service_unavailable","input":"accepted"},"usage":{"breakdown":[{"model":"claude-sonnet-5-5","at":"2026-12-31T23:52:10Z","inputTokens":900,"outputTokens":60}]}}}}}}
```

四个类别说的是故障的性质，Coda 据此决定怎么恢复：

| 类别 | 性质 | Coda 的恢复 |
| --- | --- | --- |
| `service_unavailable` | 服务端暂时故障，会自己好 | 退避后在同一会话续 |
| `quota_exhausted` | 额度用尽，要等重置或补额度 | 到恢复时间再续 |
| `auth_required` | 登录凭据失效，要用户重新登录 | 提醒用户重新登录，登录后续 |
| `session_ended` | Agent 的原生会话或进程已经结束，不是上游服务的问题 | 按 `input` 决定续跑发什么，在同一会话续或重建 |

责任分两段。本轮内：插件报类别并结束本轮；额度不足、要重新登录、原生会话已结束三类不即时重试，也不进入服务故障重试，服务暂不可用才按下文在本轮内即时重试。
之后：由 Coda（发起这次工作的一方）决定什么时候续、怎么续，在同一会话里续；服务暂不可用重试用尽后同样如此。协议只约定插件报什么、本轮怎么结束。

### 额度不足

`kind: quota_exhausted` 表示可用额度已耗尽，例如订阅用量窗口已满或余额不足。插件须有明确的上游原因，不能仅凭 HTTP 403、
HTTP 429 或上游的认证错误分类判断。认证失败按[需要重新登录](#需要重新登录)或握手阶段的 ACP `auth_required` 报告，不得报为额度不足。

```json
{"jsonrpc":"2.0","id":"prompt-1","error":{"code":-32603,"message":"当前用量窗口的额度已耗尽，<t:2026-10-24T18:10:00.000Z> 重置","data":{"_meta":{"coda":{"failure":{"kind":"quota_exhausted","resetAt":"2026-10-24T18:10:00.000Z"}}}}}}
```

Coda 按该类别显示「额度不足」，保留完整原因；本轮内不即时重试，也不进入服务故障重试，之后由 Coda 到 `resetAt` 在同一会话续（没有 `resetAt` 时按 Coda 自己的间隔再试）。
可选 `input`（`accepted` 或 `not_accepted`）含义与何时报沿用[服务暂不可用](#服务暂不可用)里 `input: accepted`、`input: not_accepted` 的定义：`accepted` 是输入已经进入原生会话；`not_accepted` 是明确拒绝，输入尚未进入原生会话；无法确定就省略。
Coda 只用它决定续跑时发什么——`not_accepted` 重发原输入，`accepted` 从已有进度接着做，没报则按「不确定」处理，带上原输入、先核对已经做了什么再接着做；
它不会让额度不足进入服务故障重试。`retryAfterMs` 不采用。
该回执确认本轮因额度不足而结束，轮次记为 `ended`、`stopReason: quota_exhausted` 并保留 `error`，操作记为 `completed`；
操作已结算不代表任务成功，子会话向调用方交回 `failed`。两端同一原因只显示一次，不再标作「执行结果未知」。
交回 `failed` 的状态文案为「失败」，涵盖准备与执行阶段。调用结清前，后续轮次的额度错误仍连同原因算进这次调用的结果，即使没有正文或还有其他活动在等；结清后不再另交。
插件以普通执行错误返回（例如 -32603），不得把额度耗尽伪装成要求重新登录的 -32000。
可选 `resetAt` 表示上游给出的额度预计重置时间，须为 UTC ISO 8601 时间字符串：`YYYY-MM-DDTHH:mm:ssZ`，
可带 1 到 9 位小数秒，例如 `2026-11-11T19:00:00Z` 或 `2026-11-11T19:00:00.000Z`；必须以 `Z` 结尾。
上游没有给出确切时间时省略，不推算时间。该字段是兼容扩展：旧发送端可不写，旧接收端可忽略；不改变失败类别或服务故障重试语义。
恢复条件（等待窗口重置、补充额度等）仍由插件放在原因中，重置时刻按[文字里的时刻](#文字里的时刻)写。

### 需要重新登录

`kind: auth_required` 表示 Agent 的登录凭据已失效，须用户重新登录才能继续，例如 OAuth 令牌过期或被撤销、会话被上游登出。
这是 `session/prompt` 执行中的失败，与握手阶段的「未登录」（`initialize`、`session/new`、`session/load`、`session/resume` 回 -32000）不同：
后者是还没登录，这里是执行中途登录失效。插件以普通执行错误返回（例如 -32603），不要回 -32000。

```json
{"jsonrpc":"2.0","id":"prompt-1","error":{"code":-32603,"message":"登录已过期，请重新登录","data":{"_meta":{"coda":{"failure":{"kind":"auth_required","login":"ChatGPT 账号"}}}}}}
```

- 插件**该**报它：上游明确表明登录凭据过期或被撤销，重新登录能解决（如刷新令牌失效、令牌被撤销）。
- 插件**不该**报它：API key 配错或缺失、权限不足、套餐或模型无权使用这类配置错误，重新登录解决不了，仍按未标记的普通错误报告；
  额度耗尽按[额度不足](#额度不足)、服务故障按[服务暂不可用](#服务暂不可用)报告。不能仅凭 HTTP 401 或 403 判断，须有上游明确的凭据失效原因。
- 可选 `login`：1 到 200 字的文本，指出要重新登录的账号或登录方式，例如 `ChatGPT 账号`、`Anthropic OAuth`；不知道时省略。
  只作显示，Coda 不据此选择登录方式。
- 不带 `input`、`retryAfterMs`、`resetAt`：带了也不检查，不影响处理。本轮内不即时重试，也不进入服务故障重试；之后由 Coda 提醒用户重新登录，登录后在同一会话续。
- 错误文字始终放在标准 `error.message`，写明失效的原因；其他 ACP 客户端可以忽略扩展。

### 原生会话已结束

`kind: session_ended` 表示 Agent 的原生会话或进程已经结束，例如进程被系统杀掉或崩溃、查询自行结束，而不是上游服务出了问题。
插件只如实报告「原生会话已结束」，不要借 `service_unavailable` 报告：那会被显示成「服务暂不可用」，并触发 Coda 对已结束会话的退避重试。

```json
{"jsonrpc":"2.0","id":"prompt-1","error":{"code":-32603,"message":"Agent 进程已退出（信号 SIGKILL）","data":{"_meta":{"coda":{"failure":{"kind":"session_ended","input":"accepted"}}}}}}
```

- 可选 `input`（`accepted` 或 `not_accepted`）说明本次输入是否已被接收，**不必填**：插件确定时才写，不确定就不写。
  - `accepted`：输入已经进入原生会话，之后才结束；Coda 从已有进度继续。
  - `not_accepted`：输入没有进入原生会话（例如进程在收到输入前就已退出）；Coda 整条重发原输入。
  - 不写：无法确定输入是否被接收；Coda 带上原输入，先核对已经做了什么再接着做。
- 不带 `retryAfterMs`、`resetAt`、`login`：带了也不检查，不影响处理。
- 插件不在本轮内重试，也不自己重启会话；结束本轮后，是否续、怎么续（包括会话是否要重建）的策略归 Coda。本轮内也不进入服务故障重试。
- 错误文字始终放在标准 `error.message`，写明结束的原因；其他 ACP 客户端可以忽略扩展。

### 服务暂不可用

插件负责识别服务端临时故障；**重试策略归 Coda**，不依赖 Agent 名字、错误文字或私有上游错误码。
`session/prompt` 的 JSON-RPC 错误可以在 `error.data._meta.coda.failure` 中报告：

```json
{"jsonrpc":"2.0","id":"prompt-1","error":{"code":-32603,"message":"服务暂不可用","data":{"_meta":{"coda":{"failure":{"kind":"service_unavailable","input":"accepted"}}}}}}
```

- `kind: service_unavailable`：服务端暂时无法处理；额度耗尽、需要重新登录、原生会话已结束、配置或参数错误不得这样报告。
- `input: accepted`：输入已经进入原生会话；故障回执确认本次原生执行已结束。Coda 在同一会话发送从已有进度继续的指令。
- `input: not_accepted`：明确拒绝，输入尚未进入原生会话，也没有执行它的操作。仅当原输入从未被接收时重投相同内容与附件；已有接收证据（包括已保存的 `delivered`）时只续跑。
- 可选 `retryAfterMs`：上游要求或原生 Agent 实际安排的剩余等待，单位毫秒，须为非负有限数；不是预计恢复时间。
  Coda 不早于这段等待重试；超过一分钟时不安排自动重试。缺省沿用 Coda 的退避，格式不合法的标记按普通错误处理。

输入是否被接收或执行是否已结束无法确定时，不带此标记。错误文字始终放在标准 `error.message`；其他 ACP 客户端可以忽略扩展。
Agent 自己仍在重连或重试时，不得提前返回本次 `session/prompt` 的失败；Coda 只在失败回执后安排重试。
Agent 自己的重试要等一分钟以上（比 Coda 的退避更久，例如服务的 `Retry-After` 指向用量窗口重置）时，不得一直等而不报告：
停下原生执行后以失败结束本轮，在原因中写明服务给出的恢复条件和原生 Agent 实际安排的等待。
上游明确属于服务临时故障时，带 `service_unavailable`、`input: accepted` 与 `retryAfterMs`，由 Coda 判定不再自动重试；
上游明确说明额度耗尽时，按[额度不足](#额度不足)报告；只有长等待而没有明确原因时仍按普通错误报告。

`input: accepted` 的服务故障回执在不再重试时确认本轮已结束：轮次记为 `ended`、`stopReason: service_unavailable` 并保留原因，
操作记为 `completed`，子会话交回 `failed`。两端显示「服务暂不可用」，同一原因只显示一次，不再标作「执行结果未知」。
重试用尽或斜杠命令不重试时也如此；未接收输入的回执不单凭失败类别认定输入已送达。

Coda 统一按 15、30、60 秒退避，每次执行最多重试三次，沿用原生会话、执行设置、原输入与轮次身份，
每次 ACP 请求使用新 ID。等待中保持执行状态，可随时停止；斜杠命令不自动重试。次数耗尽或遇到未标记错误时结束并保留最后原因。
退避只在当前执行期间保留，后端重启或连接中断即结束等待；已发出的请求、整机中断沿用现有会话接管和恢复规则。

## 用量里的数据

扩展对象及大小限制见 [usage.json](../schemas/agent/usage.json)。

Agent 在 `session/update` 的 `usage_update` 里可以带 `_meta.coda`：一个 JSON 对象，放生命周期流程用得着的数据。Coda 不改写里面的字段，
作为会话事实 `usage` 交给生命周期流程（Coda 的 docs/workflows.md「生命周期流程」），由流程（通常是同一个插件带的）读、判断。
事实 `usage` 由两部分组成：Agent 报的这个对象，和 Coda 给[符合条件的 Agent](#coda-补的用量数据) 补上的几项。其余 Agent 的事实就是它报的对象，原样不动。

```json
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"s1","update":{"sessionUpdate":"usage_update","used":53000,"size":200000,"_meta":{"coda":{"lastRequestAt":"2026-10-28T01:06:12.418Z","contextTokens":53000,"cacheTtl":"PT1H","compactedAt":"2026-10-27T22:40:03.120Z"}}}}}
```

- Coda 只收会话本身（不是子 Agent 的会话）报来的，按会话记下最新的一个，后端重启后还在；之后的 `usage_update` 不带 `_meta.coda` 的，Agent 报的部分不变。
- 不是对象的丢弃；序列化后超过 4 KiB 的丢弃，并在后端日志里记一行。内容变了，Coda 重新发布会话事实。Agent 没报过、Coda 也没补过时，事实 `usage` 为 `null`。
- 时刻写 ISO 8601，Coda 原样转交、不换算，流程可以直接拿来当计时起点（`{{facts.usage.lastRequestAt}}/PT54M`）或比较。
- Claude 插件（Agent `claude-sdk`）每轮结束发 `usage_update` 时都带上，自主轮次也带：
  `lastRequestAt`（主线程最后一次请求模型的时刻，提示词缓存从这一刻起算；比一轮结束早一段输出的时间）、`contextTokens`（那次请求带的上下文 token 数）、
  `cacheTtl`（缓存时长，`PT1H` 或 `PT5M`）、`compactedAt`（最近一次压缩的时刻）。

### Coda 补的用量数据

由 Coda [代发 `/compact`](#代发-compact) 压缩的 Agent，不带 `_meta.coda` 也会有事实 `usage`。Coda 按已收到的补下面几项，同名的以 Agent 报的为准：

| 字段 | 取值 | 什么时候补 |
| --- | --- | --- |
| `lastRequestAt` | 这一轮里最后一次收到带 `used` 的 `usage_update` 的时刻 | 一轮结束时；这一轮没收到过的不补，有压缩的只算最后一次压缩之后的 |
| `contextTokens` | 那一次的 `used` | 同上 |
| `compactedAt` | 收到 `compaction_update` 报 `completed` 的时刻 | 每次压缩完成，不管是谁发起的 |

三项都没补过、Agent 也没报过的仍为 `null`：如刚打开的会话，或从不报 `used` 也没压缩过的 Agent。只补了 `compactedAt` 的，没有前两项。

## 每轮的用量

`usage` 的形状见 [prompt-usage.json](../schemas/agent/prompt-usage.json)，下面三处共用。

Agent 报的是新用掉的 token（增量），Coda 据此按时间、按模型统计用量。同一批 token 只在一处报一次：

| 在哪里报 | 报什么 | 计回合 |
| --- | --- | --- |
| `session/prompt` 成功答复的 `result.usage` | 这一轮用掉的 | 计一回合 |
| `session/prompt` 错误的 `error.data._meta.coda.usage` | 这次失败前用掉的，见[执行失败](#执行失败) | 只计 Token，不计回合 |
| [`_coda/wait`](#_codawait) 报告的 `usage` | Agent 在一轮之外处理活动时用掉、没有随任何 `session/prompt` 答复或错误报过的 | 只计 Token，不计回合 |

成功答复的 `usage` 在 `result` 顶层，不放 `_meta`，Coda 不解析 `result._meta.usage`；JSON-RPC 错误没有这样的位置，才放在 `_meta.coda` 里。没有用掉就不带这个字段。没带只表示没报，不代表用了 0。

**谁来记账**。每次模型调用只记一次，看它怎么走：

| 怎么走 | 谁记 | Agent 要做的 |
| --- | --- | --- |
| 经 Coda 的模型服务（`CODA_MODEL_PROVIDERS` 给的地址） | Coda 的模型服务入口，按每次答复里的用量记 | 照报，并写明 `service`。Coda 用它显示这一轮用了多少，不再入账 |
| 用 Agent 自己的登录直连厂商，或用户自填的地址 | Coda 看不到，只能按 Agent 报的记 | **必须报**。没报的回合会标成「没报用量」，不当成用了 0 |

- 算作走了模型服务的：写了 `service` 的；顶层写了 `service` 时，分项里只写 `model` 标签的；`asked` 是 Coda 服务里的模型 ID（`models/<服务>/<模型>`）的。其余按直连入账。
- 所以走模型服务却不写 `service`，又给了别的模型名的，会和入口记的重复，必须写。
- 借来的 Agent（它在别的机器上跑）、后端还不会在入口记账的、后端升级时正跑着的旧会话，仍全部按 Agent 报的入账。Agent 不用区分，照上面报就行。

这三处是批量上报，Agent 报的用量只按它们入账。一轮还没结束时给人看的数另走[实时用量](#实时用量)（`_meta.coda.liveUsage`），它不入账，不替代也不减少这三处。

```json
{"jsonrpc":"2.0","id":7,"result":{"stopReason":"end_turn","usage":{"inputTokens":1200,"outputTokens":480,"cachedReadTokens":53000,"cachedWriteTokens":null,"totalTokens":54680,"thoughtTokens":150,"breakdown":[{"model":"claude-sonnet-5-5","at":"2026-12-31T23:58:41Z","inputTokens":700,"outputTokens":300,"cachedReadTokens":20000},{"model":"claude-sonnet-5-5","at":"2027-01-01T00:03:05Z","inputTokens":300,"outputTokens":100,"cachedReadTokens":30000},{"model":"claude-haiku-5-5","inputTokens":200,"outputTokens":80,"cachedReadTokens":3000}]}}}
```

- 计数都是 0 到 9007199254740991（安全整数上限）的整数；缺失或 `null` 表示没报告，不代表 0。顶层须至少有一个非 `null` 的 `inputTokens`、`outputTokens`、`cachedReadTokens`、`cachedWriteTokens`，或带 `breakdown`；只有 `totalTokens`、`thoughtTokens` 不算。
- `inputTokens` 是未缓存的输入，不含 `cachedReadTokens`、`cachedWriteTokens`；`outputTokens` 若来源已含思考 token，不再另加 `thoughtTokens`。`totalTokens` 与 `thoughtTokens` 只作同一轮的展示，Coda 不拿 `totalTokens` 求和。
- 只报增量，绝不传会话累计的总量。连接断开、进程被强制关闭而没有答复的轮次，没有地方报，不计入。
- `breakdown` 可选，非空数组，每项是身份、可选的 `at` 加上述计数，且至少有一个非 `null` 的 `inputTokens`、`outputTokens`、`cachedReadTokens`、`cachedWriteTokens`。有 `breakdown` 时它是各模型用量的唯一来源，Coda 绝不把它与顶层相加。
- 每项的身份有两种写法，两种不能混用，一样都没写也不行；写成 `null` 等于没写：
  - 只写 `model`：未分层的标签，分不清是请求的还是实际跑的模型时用。
  - 写 `service`、`asked`、`served` 中的至少一样：`service` 是模型服务的资源引用 `coda://<模型接口种类>/<UUID>`（种类如 `anthropic-messages`），`asked` 是请求里写的模型 ID，`served` 是实际跑的模型 ID。
  - `service` 写到 UUID 为止就够。后面带查询参数的也收，Coda 不留参数，带不带都算同一项服务。但参数名用了 `id`、`kind`、`options`，或既不是 `option.<名>`、又不是小写字母开头且只含小写字母、数字与 `-`（至多 63 字）的，以及带 `#` 片段的，整份用量都会被丢弃。
  - `model`、`asked`、`served` 都是 1 到 200 个 UTF-16 字符（即 JS 的 `string.length`），不含 NUL，不全是空白。
- 顶层也可以写 `service`、`asked`，说明这一轮请求的是哪项服务、哪个模型；顶层不收 `model`、`served`。
- 同一身份可以出现在多项里，Coda 把它们的 `inputTokens`、`outputTokens`、`cachedReadTokens`、`cachedWriteTokens` 分别相加；这四个核心计数同一身份的合计各自不得超过 9007199254740991，不论 `at` 是否相同，超过即整份 `usage` 不合法。`totalTokens`、`thoughtTokens` 与其他键不参与合并，也不检查合计。
- 每项可带 `at`：这些 token 用掉的时刻，ISO 8601 文本，推荐 UTC、以 `Z` 结尾（JS 的 `toISOString()`）。写法是 `YYYY-MM-DDTHH:MM`，后面可接 `:SS` 与小数秒，最后必须是时区：`Z` 或 `±HH:MM`。时区里的冒号不能省，`+0800` 这样的读不出。
  - Coda 把它们记进那个时刻所在的 UTC 10 分钟。发送方按「身份 + UTC 10 分钟」合并，不必一次请求一项；`at` 写这 10 分钟里的任一时刻。
  - 没带 `at` 的记在结束时，即 Coda 入账的时刻。不合上面写法的 `at`（没有时区、时区没有冒号、只有日期等）当没带，绝不因此丢用量。
  - 早于会话创建的按创建时刻算，晚于入账时刻的按入账时刻算。
  - 顶层没有 `at`：只用了一个模型、又要说明时间的，也写成 `breakdown`。
  - 时间只决定 token 记在哪 10 分钟；回合仍在结束时计一次，一轮里跨了几段也只算一回合。
- 顶层汇总写不写都行：它供支持本节每轮增量约定、但不处理 `breakdown` 的读取方使用，建议填各项之和。它不与 ACP 实验版的 `usage`（要求三项同时存在，按累计口径）互通，不要当成通用 ACP 客户端能读的字段。
- 不许带提示词、文件路径、项目名、代码或费用，只许上面说的身份、时间与计数。未知键照旧允许、不改写，Coda 只读本节列出的字段。

## 实时用量

值的形状见 [live-usage.json](../schemas/agent/live-usage.json)。

[每轮的用量](#每轮的用量)的三处要等一轮、一次失败或一次处理结束才报，一轮跑一小时，这一小时里 Coda 什么都不知道。
Agent 在一轮当中就用 `session/update` 报出用量。**它只供显示，不入账。**

- **能力**：Coda 在 `initialize` 的 `clientCapabilities` 里带 `_meta.coda.liveUsage: {}`；没看到它的客户端，Agent 不发。Agent 那边没有对应的声明。
- **载体**：`session/update` 里 `sessionUpdate` 为 `session_info_update` 的一条，键是 `update._meta.coda.liveUsage`。一轮之内、两轮之间都可以发。同一条里可以有 `title` 等别的内容，各管各的。

| `liveUsage` | 意思 |
| --- | --- |
| 对象 | 这个会话已经用掉、但还没随任何批量上报交出去的总数 |
| `null` | 此刻没有未交出的 |
| 没有这个键 | 这条更新没说实时用量，手里的不动 |

- 只认 Coda 打开的那个会话的 `session_info_update`。子会话 ID 发的、别的 `sessionUpdate` 种类里带的，都不认。子 Agent 会话用掉的并在打开的那个会话里。
- 不要放进 `usage_update` 的 `_meta.coda`：那里的整个对象会存下来交给生命周期流程（见[用量里的数据](#用量里的数据)），`usage_update` 本身还要写上下文占用、刷新会话列表。

**为什么不另开一个通知方法**（以后想加新通知的也先看这条）：借用的会话要经过几跳，每一跳的借用方只放行固定的几个方法名。旧版的中转收到不认识的通知，
既不应用也不确认，同一条反复重放，会话就卡住。能力声明会原样传到 Agent，发起方是新版、中间一跳是旧版时，新方法就会撞上这一条。
`session/update` 每一跳都放行，旧版后端收到只带未知 `_meta.coda` 键的 `session_info_update` 什么也不改。

**对象里是什么**

- 形状与[每轮的用量](#每轮的用量)完全相同，`breakdown`、`at`、`service`、`asked`、`served`、`model` 的规则照用，只有没带 `at` 的算在哪个时段不同（见下）。
- 是还没交出的总数，不是「本轮累计」：失败重试会先随错误交一次，子 Agent 的用量可能跨到下一轮才交。
- **覆盖，不累加**：后一个整个替换前一个。丢一条、重发一条都不影响结果。
- 只报将来会随批量上报交出去的。例如压缩上下文用掉的现在不报，这里也不能报，否则轮末数字会往下掉。
- 归属口径与这个 Agent 的批量上报一致，子 Agent 会话的也是。
- 走 Coda 模型服务的部分也照样写进来，Agent 不用区分。由入口记账的会话，Coda 收下后会去掉这部分：入口已经随每次请求入账了。
- 跨了几个 UTC 10 分钟时，与批量上报一样用 `breakdown` 的 `at` 分段，按「身份 + UTC 10 分钟」合并。同一批 token 在这里标的时段，要和之后批量上报里标的一致。
- 没带 `at`（以及 `at` 读不出）的部分，Coda 按收到这条的时刻算时段；批量上报里没带的记在入账时刻。所以发实时用量的 Agent，跨了 UTC 10 分钟时，实时与批量两处都要带 `at`，否则入账时数字会挪段。
- 隐私要求与批量上报相同：只有身份、时间与计数。

**和批量上报的关系**

- 三处批量上报照旧要报全，就当没发过实时用量。借用结算、额度、回执只看批量上报。
- **入账多少，减多少**：三处里任何一处带来一份合格的 `usage`（子会话的 `sessionId` 报的 [`_coda/wait`](#_codawait) 也算），Coda 在入账的同一步，从手里这个会话的实时数里减去同样多，剩下的留着。所以「已入账加实时」的总数不因入账而变，只交出一部分时也不会先掉再涨。
  四项计数各减各的：先减身份与 UTC 10 分钟都相同的，不够再减身份相同的（从早到晚），还不够减其余的，减到 0 为止。
- 没带 `usage`、或 `usage` 不合格式的，没有入账，手里的也不动。
- **交出一批，紧接着再报一次**：每次 `session/prompt` 有了答复（成功或错误，带不带 `usage` 都算），或发了带 `usage` 的 `_coda/wait`，Agent 随后立刻再发一条：还有没交出的（如还在跑的子 Agent），写此刻准确的总数；没有了，写 `null`。这一条不受下面每秒一条的限制。减法留下的零头由它改正。
- Agent 交出一批时，一并丢掉节流中还没发出的旧数：批量上报之后发出的，不得再含已经交出的部分。
- Agent 进程退出或连接没了，没有可入账的，手里的整份丢掉。

**何时发**：每次模型请求之后发，同一会话每秒至多一条，只发最新的（交出一批之后紧接着的那条除外）。不逐字发。

**Coda 怎么收**：不合格式的 `liveUsage` 整个丢弃，手里的上一份不动，同一条里别的内容照常处理；不报错，不影响会话和轮次。

下面是一轮跨了 UTC 午夜的例子：两条实时用量，后一条整个替换前一条；随后的答复照常报全，Coda 入账，手里的减到没有，Agent 再报一次 `null`。

```json
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"s1","update":{"sessionUpdate":"session_info_update","_meta":{"coda":{"liveUsage":{"breakdown":[{"model":"claude-sonnet-5-5","at":"2026-12-31T23:58:41Z","inputTokens":700,"outputTokens":300,"cachedReadTokens":20000}]}}}}}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"s1","update":{"sessionUpdate":"session_info_update","_meta":{"coda":{"liveUsage":{"breakdown":[{"model":"claude-sonnet-5-5","at":"2026-12-31T23:58:41Z","inputTokens":700,"outputTokens":300,"cachedReadTokens":20000},{"model":"claude-sonnet-5-5","at":"2027-01-01T00:03:05Z","inputTokens":300,"outputTokens":100,"cachedReadTokens":30000}]}}}}}}
{"jsonrpc":"2.0","id":7,"result":{"stopReason":"end_turn","usage":{"breakdown":[{"model":"claude-sonnet-5-5","at":"2026-12-31T23:58:41Z","inputTokens":700,"outputTokens":300,"cachedReadTokens":20000},{"model":"claude-sonnet-5-5","at":"2027-01-01T00:03:05Z","inputTokens":300,"outputTokens":100,"cachedReadTokens":30000}]}}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"s1","update":{"sessionUpdate":"session_info_update","_meta":{"coda":{"liveUsage":null}}}}}
```

## 工具调用的审核

审核的形状与已知风险值见 [review.json](../schemas/agent/review.json)。

Agent 运行一个工具调用之前自己做的检查（如 Codex 的自动审核：按风险决定放不放行），是这个调用的一部分：
在这个调用的 `tool_call` 或 `tool_call_update` 里带 `_meta.coda.review`，不另报一个工具调用。它不是[审批](#acp-部分)：审批由用户回答，审核由 Agent 自己判断。

```json
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"s1","update":{"sessionUpdate":"tool_call_update","toolCallId":"exec-1","_meta":{"coda":{"review":{"state":"denied","reason":"会删除工作树外的文件","risk":"high"}}}}}}
```

| 字段 | 必有 | 含义 |
| --- | --- | --- |
| `state` | 是 | `reviewing`：审核中，调用还没运行；`approved`：放行；`denied`：没放行（拒绝、审核超时或中止），调用不照原样运行 |
| `reason` | 否 | 审核给的理由，给人看，至多 4000 个字符；时刻按[文字里的时刻](#文字里的时刻)写 |
| `risk` | 否 | 审核判断的风险：`low`、`medium`、`high` 或 `critical` |

- 审核在调用报出之前就开始的，先报这个调用（`tool_call`，`status: pending`，带上审核），之后照常更新它。
- Coda 记下每个调用最近一次报的审核；之后不带 `_meta.coda.review` 的更新不改它。读不出的丢弃（`state` 不在上表、`reason` 过长），不认识的 `risk` 不记。
- 两端客户端在调用上写「审核中」或「审核未通过」，放行的不另加标记；点开调用看审核的结果、风险与理由。

## 压缩上下文

参数和答复见 [compact.json](../schemas/agent/compact.json)，声明见 [agent-capabilities.json](../schemas/agent/agent-capabilities.json)。

Coda 可以请 Agent 压缩会话的上下文（同 Claude Code 的 `/compact`），由生命周期流程的 `compact-session`（Coda 的 docs/workflows.md「coda-的动作」） 发起；
什么时候压、值不值得压由流程按[用量里的数据](#用量里的数据)判断，Agent 只执行。

- **声明**：Agent 在 `initialize` 结果的 `agentCapabilities` 里带 `_meta.coda.compact: {}`，Coda 就发下面的请求。
- **没声明、但有 `/compact` 命令的**，由 Coda [代发 `/compact`](#代发-compact)。
- 两样都没有的，这一步不发请求，结果是没压缩。
- **请求** `_coda/session/compact`，Coda → Agent，参数 `{ "sessionId": … }`。它是 Agent 与 Coda 之间的一来一回，不是一轮：Coda 不开轮次、不改会话显示，
  两轮之间也发（与 [`_coda/wait/stop`](#_codawaitstop) 一样，不受「只在一轮里交互」的限制）；压缩期间 Agent 发来的 `session/update`（如 `compaction_update`）照收。
  压缩期间 Coda 发来 `session/prompt` 的，Agent 排在压缩之后处理。
- **回答**：会话没在运行、正在跑一轮，或压缩失败时回 `compacted: false` 和原因；其余情况都压缩，回 `compacted: true`：

  | 字段 | 必有 | 含义 |
  | --- | --- | --- |
  | `compacted` | 是 | 这次压缩了没有 |
  | `reason` | 否 | 没压的原因，给人看；时刻按[文字里的时刻](#文字里的时刻)写 |
  | `before`、`after` | 否 | 压缩前后的上下文 token 数 |

  别的字段 Coda 不收。Coda 最多等 10 分钟；超时、出错、等待期间进程结束，都当作没压缩，原因由 Coda 写。

### 代发 `/compact`

没声明 `compact`、`available_commands_update` 里有 `compact` 命令的 Agent，Coda 在两轮之间发一条内容为 `/compact` 的 `session/prompt`。它不是一轮：Coda 不开轮次、不记用户消息。

- **期间 Agent 发来的**：`usage_update`、`compaction_update` 等照收；文字回复与思考不进会话；审批与提问按两轮之间处理：Coda 不出卡片，审批回 `cancelled`、表单回 `cancel`，
  并在会话里记一条说明。只有 Agent 同时报 `handling` 时例外：Coda 照[规则](#规则)第 3 条开一轮自主轮次，它的输出、审批与提问归那一轮。所以 `/compact` 不应向用户要审批或提问。
- **用户这时发的消息**：等这条提示结束再发出。
- **成败**：只看 Agent 报的 `compaction_update`，`completed` 才算压成，没报的算没压成；报 `failed` 时 Coda 随即取消这条提示。
- **期限**：最多等 10 分钟，到时取消；取消后 10 秒内仍不答复这条提示的，Coda 结束它的进程。
  排队的和之后的输入，照进程平常退出后的办法处理：声明了 `loadSession` 的，在新进程里[恢复会话](#恢复会话)后送出；没声明的，或恢复失败的，这条输入失败并写明原因，不送出，也不另开一个原生会话顶替。
- **不代发的**：借来的 Agent（它的每条提示都属于一轮），要压缩就声明 `compact`；带 `_meta.coda.compactCommand: false` 的 Agent，给有 `/compact` 但不报 `compaction_update` 的用。用户自己发 `/compact` 不受影响，那是普通的一轮。

## 文字里的时刻

Agent 交给 Coda、给人看的文字里，具体的时刻写成 `<t:ISO 8601>`，如 `<t:2026-10-24T18:10:00.000Z>`：日期、时分秒与时区（`Z` 或 `+08:00`）都要有，
JavaScript 的 `toISOString()` 就是这个写法。不要自己写成本地时间：Agent 所在机器的时区与看的人未必相同。
Coda 存的就是这段文字，两端客户端显示时按看的那台设备的时区写出（如 `2026/10/25 02:10`）；文字被拼进交回父会话的结果时标记跟着走，
父会话的 Agent 读到的是 ISO 时间。读不出时间的标记原样显示。

用于失败原因（`error.message`）与[活动报告](#_codawait)的 `title`、`detail`；面板里的文字同样这样写（插件：面板（Coda 的 docs/plugins.md「面板」））。
不确切的时间（「一小时左右」）照常写字，不加标记。

## Agent 活动

`session/prompt` 的回复结束一轮，也就是 Agent 说眼下的信息它处理完了；这一轮结束不代表调用完成，Coda 还要等这次调用树下在等的东西都回来，才结清并只交回一次。
一轮之后 Agent 还可能有东西在进行：放到后台的命令、派出去的子 Agent、到点会叫醒它的定时。ACP 不说这些，Coda 看不见就会把会话
显示成空闲、回收它的进程，也不知道它们之后叫醒 Agent 的那一轮属于哪次调用。Agent 活动报告让 Agent 把这些告诉 Coda，
每一样一项，从开始到结束；默认在等、挡会话静止与调用结清（[规则](#规则)第 2 条），`awaited: false`、反复的定时与观测除外。

### 能力协商

声明形状见 [client-capabilities.json](../schemas/agent/client-capabilities.json) 与 [agent-capabilities.json](../schemas/agent/agent-capabilities.json)。

- Coda 在 `initialize` 的 `clientCapabilities` 里总是带 `_meta.coda.waits: {}`。没看到它的客户端不认识这条扩展，Agent 不应对它发 `_coda/wait`。
- Agent 在 `initialize` 结果的 `agentCapabilities` 里带 `_meta.coda.waits: {}`，表示它会登记。这只是声明：Coda 把它记在托管握手里，
  健康检查（`GET /v1/health` 的会话项 `waits`）报出来；不声明的 Agent 发来的 `_coda/wait` 也照收。
- Agent 还可在 `agentCapabilities` 里带 `_meta.coda.sessionState: {}`，表示能答[会话状态对账](#会话状态对账_codasessionstate)；Coda 没看到它就不发 `_coda/session/state`。
- Coda 还在 `clientCapabilities` 里带 `_meta.coda.unrecognized: {}`，表示收[没适配的东西](#没适配的东西)的上报；没看到它的客户端，Agent 不发 `_coda/unrecognized`。Agent 那边没有对应的声明。
- Coda 还在 `clientCapabilities` 里带 `_meta.coda.liveUsage: {}`，表示收[实时用量](#实时用量)；没看到它的客户端，Agent 不带 `_meta.coda.liveUsage`。Agent 那边也没有对应的声明。

```json
{"jsonrpc":"2.0","id":0,"result":{"protocolVersion":1,"agentCapabilities":{"loadSession":true,"_meta":{"coda":{"waits":{}}}}}}
```

### `_coda/wait`

通知参数及所有字段上限见 [wait.json](../schemas/agent/wait.json)。

Agent 发给 Coda 的通知（没有 `id`，不回复），和 `session/update` 走同一个顺序：说在前面的先处理。

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `sessionId` | 是 | 它属于哪个会话：本会话，或 Coda 已经认得的子会话（之前某项活动的 `childSessionId`）。子 Agent 自己起的活动从子 Agent 的会话报，起因记为那个子 Agent（[规则](#规则)第 1 条）。别的会话的一律丢弃 |
| `waitId` | 是 | Agent 自己取的身份，同一会话内不重复，至多 200 字 |
| `state` | 是 | `waiting`、`handling`、`done`、`failed`、`cancelled`，见下 |
| `kind` | 否 | `task`（默认）、`subagent`、`timer`、`observation`，或别的词（按 `task` 算）；第一次报告时定下，之后可以省略，改了也按第一次的算 |
| `title` | 否 | 给人看的名字，至多 500 字 |
| `detail` | 否 | 说明：任务在做什么，定时按什么计划触发；至多 4000 字。其中的时刻按[文字里的时刻](#文字里的时刻)写 |
| `stoppable` | 否 | Coda 能不能经 [`_coda/wait/stop`](#_codawaitstop) 停它，默认不能 |
| `childSessionId` | `subagent` 知道时带 | 子 Agent 自己的会话。从此这个会话的 `session/update`、审批与提问也收，记为这个子 Agent 的。不带时子 Agent 照样登记，但 Coda 不认得它的会话：那个会话发来的 `session/update`、`_coda/wait` 丢弃，审批与提问拒绝，委派清单里这一项点开没有过程，也不能照[规则](#规则)第 5 条继续同一个子 Agent |
| `model` | 否 | 子 Agent 的实际模型 |
| `outputFile` | 否 | 任务输出所在的文件，任务详情里显示 |
| `toolCallId` | 否 | 启动它的那次工具调用，同一会话里的 `toolCallId`：任务详情据此显示启动命令；它没结束时，那次调用缺结果也不被收束为结果未确认。后台命令的原调用保留 Agent 报的状态，记录 `backgroundTaskId` 关联任务；展示为已转入后台，不再计入前台执行 |
| `at` | `timer` 知道时带 | 下次触发的时刻，ISO 8601。不带时会话底部的定时一行只写 `detail`（没有就是标题），不显示下次时间；定时照样登记，到点仍由 Agent 报 `handling` |
| `recurring` | 否 | 定时是否反复触发 |
| `awaited` | 否 | 是否在等；省略按 `kind`（见下表）。`false` 即「不等它了」：照样登记、显示，但不参与调用完成与会话静止，结束时结果只记下，不叫醒谁 |
| `usage` | 否 | 这次处理用掉的 token，见下 |

缺必填字段、`state` 不在上表、字段过长或 `at` 读不出时间的，整条丢弃，不报错。之后的报告只需带变了的字段，没带的保持原样。

`usage` 由让这一项离开 `handling` 的那条报告（回到 `waiting`，或结束）带上，形状同[每轮的用量](#每轮的用量)，内容是这次处理用掉、没有随任何 `session/prompt` 答复或错误报过的 token。
它只计 Token，不计回合。一次处理同时结束多项时只由其中一条带，Coda 把收到的都加起来，同一批 token 写两遍就会算两遍。
没有这样的报告可带时（进程要退出、来不及说清处理结果，或用量不属于任何一项），不要替正在处理的一项编一个终态：用一个没用过的 `waitId`，第一次就报 `done` 并带上 `usage`。它不登记，只计 Token，正在处理的各项不受影响。
不合格式只丢用量，不影响这条报告；`wait.json` 因此不校验它，要自查用 `agentValueProblem('prompt-usage.json', usage)`。

`awaited` 省略时按 `kind`：`task` 与其他词（`observation` 除外）、`subagent`、一次性 `timer` 在等；反复的 `timer` 与 `observation` 不等。第一次报告或之后任何一次都可以报 `false`；报了 `false` 之后再报 `true` 不算，不等是单向的。Coda 也可能替用户或父会话把一项改成不等，Agent 不会收到通知。

| `state` | 含义 |
| --- | --- |
| `waiting` | 在等，Agent 没在处理它 |
| `handling` | Agent 正在处理它：后台命令结束了、子 Agent 交回了、定时到点了，Agent 据此干活。见[规则](#规则)第 3 条 |
| `done`、`failed`、`cancelled` | 结束了：做完、失败、被停止。终态是最终的，同一个 `waitId` 之后再说什么都不算；第一次报告就是终态的不登记 |

`kind` 决定 Coda 把它当成什么，不只是怎么显示：

| `kind` | Coda 当它是 | 显示 | 会话的事实（Coda 的 docs/session-contracts.md「事件」） | 默认是否在等 |
| --- | --- | --- | --- | --- |
| `task` 与其他词（除 `observation`） | 后台命令 | 发起记录留在原位，任务等待时沉底、结束时留在自己的结束位置；`stoppable` 时有停止按钮；圆环「后台任务运行中」 | `background` | 是 |
| `subagent` | 委派 | 委派清单（Coda 的 docs/subagent-design.md「委派清单」）里的一项（`kind: task`），点开是它的过程视图，子会话的输出都归它；圆环「等待后续结果」，同子会话 | `background` | 是 |
| `timer` | 定时唤醒 | 会话底部的定时一行（计划、是否反复）；不进历史 | `scheduled`，不算 `background` | 一次性是，反复的不等 |
| `observation` | 常驻观测 | 呼吸状态，保持适配器在线 | `observing`，不算 `background` | 否 |

```json
{"jsonrpc":"2.0","method":"_coda/wait","params":{"sessionId":"s1","waitId":"build-1","kind":"task","state":"waiting","title":"构建","detail":"npm run build","stoppable":true,"outputFile":"/tmp/build-1.log"}}
{"jsonrpc":"2.0","method":"_coda/wait","params":{"sessionId":"s1","waitId":"build-1","state":"handling"}}
{"jsonrpc":"2.0","method":"_coda/wait","params":{"sessionId":"s1","waitId":"build-1","state":"done","usage":{"breakdown":[{"model":"claude-sonnet-5-5","at":"2026-10-12T09:41:07Z","inputTokens":350,"outputTokens":120,"cachedReadTokens":18000}]}}}
{"jsonrpc":"2.0","method":"_coda/wait","params":{"sessionId":"s1","waitId":"review","kind":"subagent","state":"waiting","title":"评审改动","childSessionId":"s1/review","stoppable":true}}
{"jsonrpc":"2.0","method":"_coda/wait","params":{"sessionId":"s1","waitId":"hourly","kind":"timer","state":"waiting","title":"每小时看一次 CI","at":"2026-10-12T10:00:00Z","recurring":true}}
{"jsonrpc":"2.0","method":"_coda/wait","params":{"sessionId":"s1","waitId":"watch-1","kind":"task","state":"waiting","title":"看日志","detail":"tail -f build.log","awaited":false}}
```

### `_coda/wait/stop`

请求参数和答复见 [wait-stop.json](../schemas/agent/wait-stop.json)。

Coda 发给 Agent 的请求，参数 `{ "sessionId": …, "waitId": … }`，Agent 回 `{}`。只对声明了 `stoppable` 的活动发：
用户点了任务或子 Agent 的停止、父会话取消这次调用时它树下的项。已释放（`awaited: false`）的普通后台任务退出父会话取消的停止范围，用户仍可在任务卡上单独停它；定时仍按[规则](#规则)第 4 条处理。
回复只表示收到；Coda 不当它已经停了，直到 Agent 随后用 `_coda/wait` 报它结束（通常是 `cancelled`）。

### 会话状态对账（`_coda/session/state`）

参数和答复见 [session-state.json](../schemas/agent/session-state.json)，声明见 [agent-capabilities.json](../schemas/agent/agent-capabilities.json)。

`_coda/wait` 是单向通知：Agent 漏发了终态（例如某条路径提前返回），Coda 账上的 `handling` 与自主轮次就一直不结束，Coda 自己无从核对。
对账请求让 Coda 能向 Agent 问一次原生执行是否已经空闲。它可选、只读、按能力协商。

- **声明**：Agent 在 `initialize` 结果的 `agentCapabilities` 里带 `_meta.coda.sessionState: {}`，Coda 才发；没声明的不发，一切照旧。
  只有 Agent 能读到独立于自己 `_coda/wait` 投影的权威原生执行状态时才应声明。
- **请求** `_coda/session/state`，Coda → Agent。与[压缩上下文](#压缩上下文)一样是一来一回，不是一轮，两轮之间也发。

  | 字段 | 必有 | 含义 |
  | --- | --- | --- |
  | `sessionId` | 是 | 会话 |
  | `handlingWaitIds` | 否 | Coda 账上处于 `handling`、请逐项核对的 `waitId`，至多 200 项，不重复；省略同空数组 |

- **答复**：

  | 字段 | 必有 | 含义 |
  | --- | --- | --- |
  | `execution` | 是 | 会话根执行：`running` 进行中；`requires_action` 等用户审批或交互；`idle` 确认已空闲，可接下一轮；`unknown` 无法确认 |
  | `waits` | 否 | 对 `handlingWaitIds` 的逐项答复，至多 200 项，`waitId` 不重复；省略同空数组 |

  `waits` 每项：

  | 字段 | 必有 | 含义 |
  | --- | --- | --- |
  | `waitId` | 是 | 被核对的项 |
  | `state` | 是 | `handling` 确认仍在前台处理；`waiting` 确认已退出前台处理、回到等待；`done`、`failed`、`cancelled` 已退出且终态明确；`ended_unknown` 已退出前台处理、不再占用会话，但这次处理的成败不明；`unknown` 无法确认是否仍在处理 |
  | `at` | 否 | 回到 `waiting` 的周期定时带下次触发的时刻 |
  | `detail` | 否 | 终态或结果不明的说明，至多 4000 字 |

约束：

1. **只读无副作用**：只查询当前存活宿主内已有的会话，不发 prompt，不启动新进程，不调用模型。
2. **独立权威数据源**：Agent 依据独立于自己 wait 表的原生权威状态作答，不得把可能已失步的内存 wait 表原样回显；无法确认状态或新鲜度时答 `unknown`。
3. **缺省即未知**：请求了某个 `waitId` 而答复的 `waits` 没列出，或整次请求超时、报错、不支持，Coda 都按 `unknown` 处理：保持占用，不放行队列，不把「没列出」当作已完成。答复里 `waitId` 重复的整条答复不合法，同样按未知处理。
4. **确认空闲不是确认成功**：`ended_unknown` 只说不再占用前台。Coda 据此收掉自主轮时按结果未知记账，不伪造 `end_turn` 成功。
5. **前台与后台分离**：`execution: "idle"` 只说前台执行空闲，不能推出仍在后台的 `waiting` 命令、子 Agent 或周期定时已经结束。
6. **只更新被问到的项，按会话匹配**：答复只更新本次请求 `handlingWaitIds` 覆盖的项；`waitId` 只在各自的 `sessionId` 内唯一，答复严格按请求的 `sessionId` 匹配，
   子会话下的活动按它所属的 `sessionId` 归属与核对，不跨会话混配。一次问不完（超过 200 项）就分次问，或对没问到的项保持原状。
7. **收尾条件看账上全部剩余项**：只有确认发起这一轮的会话（父／根会话）自身 `execution` 为 `idle`，且应用答复后这一轮账上已没有任何 `handling` 项，Coda 才收掉自主轮、放行队列。
   「没有」包含单次超过 200 项时这次没问到的项，以及子会话下仍在 `handling` 的项；答复为 `running`、`requires_action`、`unknown`，或还有一项没离开 `handling`，都不收尾。按子会话的 `sessionId` 查到的 `execution: "idle"` 只说那个子会话空闲，不能代替父会话自身的 `idle`。
8. **乱序**：对账期间会话换了宿主、换了轮或有新事件到达，过时的答复丢弃；这不等于对账只能做一次，停止自主轮时的重查见[规则](#规则)第 3 条。

```json
{"jsonrpc":"2.0","id":7,"method":"_coda/session/state","params":{"sessionId":"s1","handlingWaitIds":["build-1","hourly"]}}
{"jsonrpc":"2.0","id":7,"result":{"execution":"idle","waits":[{"waitId":"build-1","state":"ended_unknown","detail":"进程已退出，没有留下结果"},{"waitId":"hourly","state":"waiting","at":"2026-10-12T11:00:00Z"}]}}
```

### 规则

1. **起因**：一项活动的起因是登记它时正在进行的那一轮；从子 Agent 的会话报来的（子 Agent 自己起的后台命令、再派的子 Agent），
   起因是那个子 Agent 的这次运行，不论报来时有没有轮次在进行。没有轮次在进行、又不是子 Agent 起的，起因未知（见起因（Coda 的 docs/session-contracts.md「起因」））：
   Agent 在一轮之外自己开始干活，就要在这一轮里报 `handling` 说明是为哪一项（第 3 条）；说不出来时自造的那一项起因未知。
   它归起因沿链走得到的那次调用：父会话派来的那一轮里登记的，归那次调用；用户直接发的消息那一轮里登记的，不归父会话的调用；
   起因未知的属于所在的会话，不算任何一次调用。
2. **在等**：活动在进行时会话不算静止，所属调用也不结清（会话静止（Coda 的 docs/session-contracts.md「会话静止」））：
   调用要等这些活动结束、并且它们叫醒的那一轮收尾之后才完成，结果只交回一次。报 `awaited: false` 的不等：不参与调用完成与会话静止，父会话取消这次调用时也不再停它（定时见第 4 条）。
   活动在进行时进程不被空闲回收，`!` 命令不执行，会话照实显示。
3. **处理（`handling`）**：Agent 在一轮之外处理活动时，Coda 为它开一轮自主轮次。这一轮的起因是最先进入 `handling` 的那一项，
   所以这一轮属于那一项的调用，它说的话算进这次调用的结果，调用结清时只交回一次。这一轮进行中别的项进入 `handling`，并入这一轮，起因不变。所有项都离开 `handling`
   （回到 `waiting`，或结束）时这一轮结束。这一轮里 Agent 的输出、审批与提问都归它，子会话发来的也一样；用户这时发的消息排队，等这一轮结束再送。
   在 Coda 发起的一轮（`session/prompt`，不含[代发的 `/compact`](#代发-compact)）进行中进入 `handling` 的，算在那一轮里；那一轮结束时还有项在 `handling`，接着开一轮自主轮次。
   用户停止这一轮时，Coda 对本会话发 `session/cancel`：Agent 应停止处理，把这些项改回 `waiting` 或报结束；这一轮随之结束，
   因为分不清停止和做完谁先到，结果记为未知。没有 `session/prompt` 的自主轮收到 `session/cancel` 时，Agent 若依据原生状态确认会话实际已空闲，
   对已有明确去向的项立即经 `_coda/wait` 报出：周期定时回 `waiting`，已有真实终态的报 `done`、`failed` 或 `cancelled`；已退出但成败不明的项，不伪造 `cancelled` 或 `done`
   （`_coda/wait` 没有「结果不明」这个状态，这类项由 Coda 经[会话状态对账](#会话状态对账_codasessionstate)的 `ended_unknown` 得知）。
   对已协商 `sessionState` 能力的 Agent，Coda 停止无 prompt 的自主轮、发出 `session/cancel` 时，立即再发一次只读的 `_coda/session/state`，核对这一轮账上的 `handling` 项（包括子会话的）；
   答复确认发起这一轮的会话（父／根会话）自身 `execution` 为 `idle`（子会话的 `idle` 不能代替）、且应用答复后账上已没有 `handling` 项（含 `ended_unknown`），Coda 立即按结果未知收尾这一轮，不必等满 30 秒。
   在途的答复若因同会话、同一轮的新事件到达而作废（例如 Agent 响应 `session/cancel`，立刻报出另一些项的终态），不限于只发一次：只要还是同一个宿主、同一个正在停止的轮次、账上仍有 `handling` 项，Coda 就在原有的 30 秒停止期限内，针对剩余项重新发起只读的 `_coda/session/state`；重查不重新计时。
   没协商这项能力，或答复仍是 `running`、`requires_action`、`unknown`、还有项在 `handling`，照旧等 `_coda/wait` 或 30 秒超时。30 秒内这一轮还没结束，Coda 关掉托管连接与它的进程组，结果未知，不自动重跑。
4. **定时**：`kind: timer` 带 `recurring`，知道下次触发的时刻就带 `at`。到点时报 `handling`，处理完反复的回到 `waiting`（可以带新的 `at`），
   一次性的报 `done`。`at` 是触发时刻，不是期限：到点没报不算过期。父会话取消这次调用时，它树下 `stoppable` 的定时经 `_coda/wait/stop` 停掉，
   其余的 Coda 不删除，改成不等，并如实告诉父会话留下了哪几个（要删得请 Agent 自己删）；到点它们仍会唤醒 Agent，但不再属于这次调用，结果不再交回。
5. **子会话与继续**：`childSessionId` 让 Coda 认得那个会话。子 Agent 结束后，Agent 以新的 `waitId`、同一个 `childSessionId` 再登记一次，
   就是继续同一个子 Agent：委派清单里还是那一项，多一次运行，这一次的起因是再登记时进行的那一轮。
6. **进程结束**：Agent 进程结束（崩溃、停止超时被关、空闲回收、机器重启），它所有没结束的活动以 `disconnected` 结束，结果未知，
   Coda 不重放；这次调用按结果未知收尾（`failed` 的 `result.code: "unknown"`），只交回一次。后端重启而托管还在时一切照旧：活动、`handling` 的那一轮都接回，
   后端不在期间的 `_coda/wait` 从托管日志续读，各只算一次。
7. **会话加载中**：`session/new`、`session/load`、`session/resume` 期间发来的 `_coda/wait` 先存着，会话身份确定后按原顺序处理，只收本会话与这些登记里公告的子会话。
   所以 Agent 恢复会话时可以把还在等的东西重报一遍：同一个 `waitId` 再报 `waiting` 不会多登记一项。

## 没适配的东西

通知参数及字段上限见 [unrecognized.json](../schemas/agent/unrecognized.json)。

Coda 封装的 Agent 会自己长出新能力：上游 Agent 升级、服务端换了模型能用的工具，入口就会收到没见过的类型、字段取值或工具。
入口不认识时悄悄丢掉，用户就看不到本该看到的东西，Agent 却以为送到了（比如 Codex 以为发了提问卡片，用户什么都没看到）。
`_coda/unrecognized` 让入口把这些报给 Coda：会话里说明丢了什么，遥测按 Agent 版本计数，知道哪里该适配。

- **能力**：Coda 在 `initialize` 的 `clientCapabilities` 里带 `_meta.coda.unrecognized: {}`；没看到它的客户端，Agent 不发。
- **通知**：Agent 发给 Coda（没有 `id`，不回复），和 `session/update`、`_coda/wait` 走同一个顺序。

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `sessionId` | 是 | 本会话，或 Coda 已经认得的子会话，归属规则同 [`_coda/wait`](#_codawait)；别的会话的丢弃。至多 200 字 |
| `kind` | 是 | `output`：上游 Agent 发来、入口没有按登记处理的东西：没登记的 item、消息或内容块类型，没登记的字段取值，没处理的通知或服务端请求，用户可见的文字没送到 Coda。`tool`：模型能用、入口没登记的原生工具 |
| `name` | 是 | 稳定标识，至多 200 字：只含类型名、字段名与取值，不含用户内容。例：`item:agentMessage.delivery=async`、`notification:thread/fooChanged`、`request:item/tool/bar`、`sdk:system/new_subtype`、`tool:functions.request_user_input_async` |
| `lost` | 是 | 用户本该看到的内容没有显示出来。入口已经用后备方式把文字显示了的报 `false`；`tool` 一律 `false` |
| `detail` | 否 | 给人看的说明，至多 2000 字；只用于会话里的说明，不进遥测 |

- **Coda 的处理**：`lost: true` 时在会话里记一条说明，同一会话同一 `name` 只记一次。所有上报按（Agent ID、Agent 版本、`kind`、`name`、`lost`）计数，
  随后端遥测上报（Agent 版本即握手报的 `agentInfo`，见 [ACP 部分](#acp-部分)的「Agent 版本」），不带 `detail`、不带内容。
  缺必填字段、字段过长或 `kind` 不是 `output`、`tool` 的，整条丢弃，不报错。
- **Agent 侧**：同一会话同一 `name` 报一次即可。

```json
{"jsonrpc":"2.0","method":"_coda/unrecognized","params":{"sessionId":"s1","kind":"output","name":"item:agentMessage.delivery=async","lost":true,"detail":"Codex 发来一条异步送达的消息，入口没有转给 Coda"}}
{"jsonrpc":"2.0","method":"_coda/unrecognized","params":{"sessionId":"s1","kind":"output","name":"notification:thread/fooChanged","lost":false}}
{"jsonrpc":"2.0","method":"_coda/unrecognized","params":{"sessionId":"s1","kind":"tool","name":"tool:functions.request_user_input_async","lost":false}}
```

## 账号额度

通知参数及字段上限见 [quota.json](../schemas/agent/quota.json)。

额度属于账号，不属于某一轮：它可能在失败的轮次里更新，也可能在两轮之间更新。[每轮的用量](#每轮的用量)（`usage`）只报新用掉的 token，随一轮的答复、失败或一次处理的报告来；两者互不替代。
`_coda/quota` 让 Agent 入口把上游报来的账号额度交给 Coda，由 Coda 写进它自己会同步的记录（`coda/agent-quota@1`），资源页直接读这条记录；记录的形状由 Coda 定义，不在本协议里。

**通知**：Agent 发给 Coda（没有 `id`，不回复），和 `session/update`、`_coda/wait` 走同一个顺序。没有对应的能力声明。

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `sessionId` | 是 | 发这条通知的会话，至多 200 字 |
| `resourceType` | 是 | 插件明写的、它自己 `coda/resource@1` 资源组的 key（Claude 填 `limits`）；1 到 256 个字符，不含 NUL，与资源组 key 的规矩相同。协议不替插件取默认值 |
| `accountId` | 是 | 插件给的稳定账号标识，1 到 128 个字符，不含 NUL，不含明文（不是邮箱、用户名或令牌）。Coda 靠它跨机器把同一账号的记录合到一起。Claude 用规范化邮箱 SHA-256 的前 32 位十六进制。**它是可关联的标识，不是匿名的**：知道邮箱的人能算出同一个值，同一账号在不同机器上的值相同 |
| `windows` | 是 | 额度窗口，1 到 16 项 |

`windows` 的每一项都是对象，四个字段都必填，不许带别的键：

| 字段 | 说明 |
| --- | --- |
| `id` | 稳定的窗口 ID，如 `five_hour`，1 到 64 个字符，不含 NUL |
| `label` | 给人看的标签，如「5 小时」，1 到 64 个字符，不含 NUL |
| `usedFraction` | 已用的比例，0 到 1 的数（含两端） |
| `resetsAt` | 这个窗口重置的时刻，UTC，须为 `YYYY-MM-DDTHH:MM:SS`，可带 1–9 位小数秒，以 `Z` 结尾，不接受时区偏移 |

四个参数字段都必填，通知不许带别的键。schema 表达不了的约束由宿主校验：

- 一条通知里窗口 `id` 不能重复；
- 一条通知的 JSON 编码不超过 16 KiB；
- `usedFraction` 必须是有限数。

**语义：窗口按局部更新。** 宿主把带来的窗口合并进这个账号已有的读数，按 `id` 逐个覆盖；这次没带的窗口保留原值，不会因为没带就清掉。

**何时发**

- 每收到一条可归属的上游额度事件就发，不必自己去重，由宿主去重。
- 账号身份未知时不发。
- 这次查询走的是替代模型服务时不发：那时的额度不属于这个账号。
- 会话身份建立之前的事件不发。

**宿主怎么认**

- 插件取自这个会话的 Agent 注册来源；通知里没有、也不信任何自报的插件、机器或空间。
- 只认已建立的真实会话。[配置探测](#配置探测)期间和恢复会话（`session/load`、`session/resume`）期间收到的通知略过。
- 不暂存，不补发：略过的通知不会在会话建立后再处理，Agent 也不用重发。
- 校验不过的通知（缺字段、多余的键、取值越界、窗口 `id` 重复、超过 16 KiB 等）丢弃，不报错，不影响会话和轮次。

```json
{"jsonrpc":"2.0","method":"_coda/quota","params":{"sessionId":"s1","resourceType":"limits","accountId":"3f2b9c1e5a7d4f60b8c2e1a9d4c7f305","windows":[{"id":"five_hour","label":"5 小时","usedFraction":0.42,"resetsAt":"2026-11-28T10:00:00Z"}]}}
{"jsonrpc":"2.0","method":"_coda/quota","params":{"sessionId":"s1","resourceType":"limits","accountId":"3f2b9c1e5a7d4f60b8c2e1a9d4c7f305","windows":[{"id":"five_hour","label":"5 小时","usedFraction":0.61,"resetsAt":"2026-11-28T10:00:00Z"},{"id":"seven_day","label":"7 天","usedFraction":0.18,"resetsAt":"2026-12-02T04:00:00Z"}]}}
```

## 远端入口

本节是 Agent 会话的旧入口，随所有机器上的 grok-bot 0.4.0 卸载一起退役。

绑定码与转交请求的形状分别见 [remote-code.json](../schemas/agent/remote-code.json)、[remote.json](../schemas/agent/remote.json)。

有的 Agent 不在这台机器上干活：它是别处的一个 Bot（比如 Grok Bot，在它自己的云电脑上），会话里的适配器只是它的代言。
Bot 需要随时进到自己的会话里来：说话、调 Coda 的工具、开一轮。远端入口给它一条只通往这个会话的路。

- **能力**：Coda 在 `initialize` 的 `clientCapabilities._meta.coda.remote` 里带 `{}`；Agent 在 `agentCapabilities._meta.coda.remote` 里声明 `{}`，
  才会被转交远端请求。
- **绑定码**：Agent 向 Coda 发请求 `_coda/remote/code`（`{ sessionId }`，只能为本会话），Coda 回 `{ code, expiresAt, addresses }`：
  一次性的绑定码，10 分钟内有效；`addresses` 是这台后端在 tailnet 里的入口（`http://<节点地址>:8080`），这台的网络节点不在 tailnet 里时为空。
  怎么把码交给 Bot 是 Agent 的事（比如在会话里给出一段让用户贴给 Bot 的话）。
- **绑定**：Bot 以 `POST /v1/remote-agent/bind`、正文 `{ code }` 换得 `{ token, session }`。不需凭据，每分钟最多 30 次；码用过即失效。
  同一会话再绑定，新令牌取代旧的。令牌与配对设备的凭据存在一起（`devices.sqlite`），只存摘要。
- **调用**：Bot 以 `POST /v1/remote-agent`，头 `Authorization: Bearer <token>`，正文 `{ method, params }`（`params` 是对象，可省略，正文至多 256 KiB）。
  Coda 找到令牌对应的会话，Agent 进程没在运行时先恢复它（`session/load`，不开轮次；与同时到的一轮共用这一次启动），再向它发请求 `_coda/remote`：
  `{ sessionId, method, params }`，`method`、`params` 原样，Coda 不解释。Agent 的回答原样作为 `{ result }` 回给 Bot。
- **拒绝**：令牌不对 401；会话所在的目录已删除、会话还没开始过（`invalid_state`），会话家族已归档（子会话随根会话，`archived`），或 Agent 没声明能力（`remote_unsupported`）409；
  Agent 回 JSON-RPC 错误时 502（`agent_error`，`message` 照 Agent 说的）；Agent 进程在回答前结束 503（`connection_lost`）。Coda 不替 Agent 设回答期限；
  从收到请求（含为它启动 Agent）到 Agent 回答，会话算在忙：进程不因空闲被回收，所在目录也不能删除。
- **令牌只通往这个会话**：它不是设备凭据，进不了别的接口。Bot 在会话里做的事经 Agent 走：说话、开轮次照[Agent 活动](#agent-活动)；
  调 Coda 的工具由 Agent 代它调，给别的会话发消息照常出授权卡片。远端客户端发起独立工作用 `new_session`。
- **入口在哪**：手机入口（手机连接（Coda 的 docs/ios-development.md「手机连接」）），这台的网络节点把 tailnet 里到 8080 的请求转给它。

### 远端客户端新建独立会话

只给 Agent 声明了 `agentCapabilities._meta.coda.remote` 的会话提供 MCP 工具 `new_session`；
会话启动时生成工具列表，其他会话不列出它，直接调用也拒绝。
Bot 是工作的发起者：批准后开的是普通根会话，首条任务的回复权归发起会话；独立会话身份与回复对象分开记录。

参数为 `agent`、`prompt`、`requestId`、`turn`、`project`，以及可选的 `model`、`effort`、`mode`、`options`、`checkout`、`title`。
`agent` 是 Agent 的 ID，或用户给的 Agent 链接 `coda://agents/<UUID>?…`，原样照填：Coda 从链接取 Agent 与它所在的机器，
链接写的 `model`、`effort`、`mode`、`option.*`、`project`、`checkout` 当作调用写的。调用另写同名参数只能写成一样的，不同就拒绝；
链接没写的照常另写。会话开在 Agent 那台：目录要在那台，找不到链接里的 Agent（那台离开空间或卸掉了它）时拒绝。
`project` 按 `spawn` 的规则找：本机用名字或 ID，其他机器用 ID、经状态层定位；链接带了目录时可省。
`checkout` 为 `shared`（默认，目录本身）或 `worktree`（从目录的默认分支新建工作树）。
`turn` 是 `status` 给的轮次票据，新请求要有效；同一 `requestId`、相同内容重试恢复原请求，不重复出卡片或创建，
已存在请求的回放不再校验票据，不同内容报冲突；填链接的重试按受理时的 Agent 比对，不再查它现在是否可用。省略标题用 prompt 的前 80 字，省略配置项用目标 Agent 默认值。

每个请求都在发起会话里出授权卡片，包括在自己的目录里新建：注明机器、目录名与路径、工作位置（新工作树时写起点分支）、
Agent、模型、强度、审批档位、其他配置、标题和任务全文；其他配置逐项写进卡片说明，让两端在批准前都能看到。只有「允许」「拒绝」，没有「都允许」，也不沿用 `spawn` / `send` 的授权。
工具出卡片后立即返回「已请用户批准；结果会作为新消息告诉你。不要轮询或重复调用；没有其他工作就结束本轮。」
不在调用里等用户，卡片的提醒、归档失效沿用会话授权卡片。

允许后在目标目录建根会话（`shared` 用原目录，`worktree` 从卡片写明的默认分支新建工作树），第一条消息就是 `prompt`，审批档位保留卡片批准的参数，不跟随 Bot；标题固定为批准的标题。
没有 parent，但首条任务建立发起会话的一次调用（沿用 `send` 的会话间回复机制）。任务完成或失败后，结果自动送回并唤醒发起会话；
这次任务引发的后续仍算在这次调用里，结清时只交回一次；用户在新会话里另发的消息仍回复用户。PR 事件的 `coda.session` 仍采用新会话自己的 Agent 与配置。
会话数据的 `initiatedBy` 保存 `{threadId, title, reference}`，表示「由哪个会话发起」，不附带旧上下文；回复关系由首条任务的调用保存。
`reference` 是发起会话的 `coda://threads/…`。两端客户端尚未显示这个来源字段。

决定以一条 Coda 通知唤醒发起会话：允许为「已开出：标题（Coda 的 docs/coda://threads/<新会话 ID>）」，拒绝为「用户拒绝了：<标题>」，
允许通知同时说明任务结果会自动送回并唤醒发起会话，不必轮询或等待。已决定请求的工具重试返回这句结果，仍保留应交的通知。
其他机器上的创建走状态层转发的普通首次发送接口；发送前持久化允许决定、提交标识与回复调用，卡片进入 `submitting`。
目标用固定会话标识创建，并在接受首条任务的同一事务里建立回话；发起机器取认证身份，不信任请求正文提供的机器。
结果通过现有跨机投递返回，即使任务在创建回执到达前完成也能交回；重复投递不重复唤醒。
目标暂不可达或应答丢失时，使用原提交标识与允许决定重试恢复同一次创建，不再接受拒绝或其他提交；
工具重试返回「用户已批准，正在确认新会话；结果会作为新消息告诉你。」，收到创建结果后才通知已开出。
目标明确拒绝（例如批准前目录已删除）则结算为失败，通知「未能开出：<标题>（<原因>）」；
原请求重试返回该失败，不再尝试创建，也不把它说成用户拒绝。

## 内置 Agent 的入口进程

Coda 自带的 Agent 都是内置插件（清单见插件：Agent（Coda 的 docs/plugins.md「agent」）），照本协议接入。源码与入口自己的测试在公开仓库
coda-console/coda-plugins 的 `plugins/<插件>/`、`test/plugins/<插件>/`，发布为 npm 包 `@coda-console/<插件>`，Coda 以钉住版本的依赖装在 `backend/node_modules/` 里
（开发与验证：coda-plugins 维护的内置插件（Coda 的 docs/development.md「coda-plugins-维护的内置插件」））。各家要做的特殊处理在它自己的入口进程里（插件的 `agent/`），
入口只用插件目录里的代码、它 `package.json` 声明的 npm 依赖与 Node 自带的模块，不引用 Coda 后端的模块。怎么启动写在清单的 `command` 里：
插件自带的入口由 Coda 的 Node（`CODA_NODE`）从运行时副本里的插件目录运行，其余是运行机上的命令。
从仓库安装（Coda 的 docs/plugins.md「从仓库安装」）的插件，入口从它的版本目录运行，只能用插件目录里的代码、它自己的 npm 依赖（Coda 的 docs/plugins.md「npm-依赖」）与 Node 自带的模块。
直接运行运行机命令的插件（上游 ACP 不接受 `systemPrompt`）也带一个薄入口：转发 ACP，声明会话指令，并在原生会话第一轮把指令放在用户输入前面送入（[会话指令](#会话指令)）。

| Agent | 入口 | 它在协议之外替 Agent 做的 |
| --- | --- | --- |
| Codex（插件 `codex`） | `agent/entry.mjs`：在同一进程里运行锁定版本的 codex-acp，加载 Coda 的源码补丁（适配器一变就启动失败） | 向 codex-acp 声明 JetBrains AIR 的 `nativeSubagentSessions` 与 `asyncTasks`，把 AIR 报的子 Agent 与转入后台的命令翻成 `_coda/wait`：命令带 `toolCallId`，codex-acp 说能停的经 AIR 的停止（发给根会话）停。AIR 报出的后台命令（shell 终端）在 Coda 可见的轮次内保持可等待，父调用取消时仍能停；正常轮末发回复之前，对仍开放的后台命令单向补发 `awaited: false`（异步提问挂起期间的内部轮不算轮末），轮外首次上报的后台命令直接带 `awaited: false`，不再在轮次结束后继续阻塞委派交付；取消或失败的回复不提前释放。会话关闭（`session/close`）成功回复之前对残留的后台命令补 `cancelled`，进程异常退出时在保留上游真实终态的前提下，对残留项幂等补终态。子 Agent 在 codex-acp 说能取消时经取消它的会话停。codex-acp 把继续的子 Agent 叫 `X:generation:N`，对 Coda 一律是 `X`，每次运行一个新的 `waitId`。会话默认以只读模式开始（`INITIAL_AGENT_MODE`，运行机设了就用它的）；Coda 选的账号经账号桥接上。原生 `clock.sleep` 与子 Agent 维持原有生命周期。原生 `clock.sleep` 通过同一会话的 `_coda/wait` 报为 `task`（标题带等待时长），开始报 `waiting`，结束报 `done`；它仍在当前轮内，取消或失败的轮次及子 Agent 会了结尚未结束的 sleep。等待项不能单独停止，立即插话或停止会话沿用原生行为。Codex 没有自主轮次，不报 `handling`。会话指令经 codex-acp 的 `thread/start`、`thread/resume` 作为 `developerInstructions` 交给 Codex，接在运行机配置自己的 `developer_instructions` 后面；声明插话，一轮已经结束时收到的插话回 `promptRequired`（Coda 的补丁，codex-acp 原本会自己另开一轮）。`delivery: "async"` 的消息照常显示；异步提问（`request_user_input_async`）转成这一轮里的表单卡片，字段写法同下面 Claude 的提问，这一轮挂着等答复，答复作为新的用户消息交给 Codex（Codex 那一轮还在就插话，已结束就由入口接着开一轮，都算同一轮）。入口登记上游的每种输出，没登记的、没送到的经 [`_coda/unrecognized`](#没适配的东西) 报；会话开始时把实际给模型的原生工具清单对照已知清单，新工具报 `kind: tool` |
| Claude（插件 `claude`，Agent `claude-sdk`） | `agent/entry.mjs`：Coda 基于 Claude Agent SDK 写的 ACP Agent，一个进程一个 SDK 会话；SDK 是插件依赖的 `@anthropic-ai/claude-agent-sdk` | 会话 ID 由入口生成；模型一律是具体 ID（SDK 列出的 `resolvedModel` 加上下文变体，不接受别名）。后台任务、子 Agent 与 Stop hook 列出的定时唤醒报成 `_coda/wait`（定时的计划不是五段 cron、算不出下次时间时不带 `at`）：子 Agent 的会话是启动它的工具调用 ID，SendMessage 续聊是同一会话的新一次运行；子 Agent 起的后台任务与子 Agent 在它自己的会话里报；没有轮次时结束的任务，等一轮接手或会话空闲才了结。Claude 自己开始的一轮，先看开场消息指名的：到点的定时、结束通知所属的任务、交回报告的子 Agent（它已结束时才算；还在跑的子 Agent 发来进展不算）。指名的已处理过（Claude Code 为子 Agent 的结束通知另开的、不调模型的一轮）或还在跑，这一轮不处理任何一项；开场什么都没指名，才依次找已结束的任务、唯一到点的定时。认定的项在任何输出与请求之前报 `handling`；什么都没认定的，等这一轮第一次说话、调用工具、审批或提问时才报自造的「Claude 自主继续」，什么都不说的一轮不报。审批的选项是仅允许本次、每条建议规则一个 `allow_always`、拒绝；SDK 不再等回答时发 `$/cancel_request`。MCP 服务器的表单原样转来，链接用 `mode: url`。额度写进插件状态目录的 `limits.json`（内置插件：Claude（Coda 的 docs/plugins.md「内置插件claude」）），标题经 `session_info_update` 报。会话指令追加在 `claude_code` 预设的系统提示词后面。入口登记上游的每种输出，没登记的、没送到的经 [`_coda/unrecognized`](#没适配的东西) 报；会话开始时把实际给模型的原生工具清单对照已知清单，新工具报 `kind: tool` |
| Kimi（插件 `kimi`） | `agent/entry.mjs`：把 `kimi acp` 作为子进程，在两者之间逐条转发 | 读 Kimi 的会话文件，把入口启动之后开始的后台命令与子 Agent 报成 `_coda/wait`（子 Agent 的会话是它的 agentId，过程报成那个会话的 `session/update`；按运行先后交付登记、过程与了结，同一子 Agent 的下一次运行等上一次了结才报，从而接着用同一张卡片）；在 Coda 发起的一轮里结束的任务直接了结，因为主 Agent 已在该轮处理结果；轮外结束且结果要交给主 Agent 的才从结束起报 `handling`，主 Agent 在那之后结束一轮时了结。不能停，不带 `toolCallId`。只认 Kimi CLI 2.1.1 的文件布局，见会话行为契约（Coda 的 docs/session-contracts.md「停止恢复与进程回收」）。会话指令放在原生会话第一轮的输入前面 |
| Grok、OpenCode（插件 `grok`、`opencode`） | `agent/entry.mjs`：把运行机上的 `grok agent --no-leader stdio`（先找 `~/.grok/bin/grok`）、`opencode acp` 作为子进程逐条转发 | 只做会话指令：声明它，并放在原生会话第一轮的输入前面；不报告活动 |

Claude 的提问（AskUserQuestion）是这样一张表单：第 i 个问题是必填字段 `q{i}`，`title` 是问题、`description` 是它的标题；单选为
`type: string` 加 `oneOf: [{const, title}]`，多选为 `type: array`、`items.anyOf`、`minItems: 1`。每个问题的选项最后多一个
`{"const": "coda:other", "title": "其他（写在下面）"}`，另有可选字段 `q{i}_other`（`type: string`）写其他的内容：表单说不出「两个字段至少填一个」，
所以用这个选项表示答案在旁边。它的 `_meta.coda.supplement` 是 `{"images": true}`：补充的文字放进最后一题的 `annotations`（`notes`），图片作为用户消息插进同一轮。

```json
{"type":"object","required":["q0"],"properties":{
  "q0":{"type":"string","title":"用哪种方案？","description":"方案","oneOf":[{"const":"小改","title":"小改 — 只动接口"},{"const":"coda:other","title":"其他（写在下面）"}]},
  "q0_other":{"type":"string","title":"其他"}}}
```
