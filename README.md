# Coda 协议

Coda 与插件之间的约定，Coda 和插件都引用它，独立演进：

- **插件清单的类型**（`schemas/plugin/`）：插件目录 `package.json` 里 `contributes` 的每个键是一种类型，各有一份 JSON Schema（draft 2020-12，`$id` 为 `https://coda.pub/schemas/plugin/v2/<文件>`）。`plugin.json` 是整份清单，只列通用键（`configuration`、`services`、`setup`、`environment`、`path`、`views`、`fileActions`、`protocols`、`protocolImplementations`、`optionalProtocolImplementations`、`reservedAccordKinds`、`records`）；`fileActions`（[file-actions.json](schemas/plugin/file-actions.json)，至多 10 项）在文件菜单里增加由本插件 `views` 处理的单次动作，按文件名后缀匹配；`setting.json` 是一项设置的声明。其余键由 Coda 的贡献点登记表声明：Coda 自己的（`agents`、`composerModes`、`modelProviders` 等）的 schema 仍放在这里作公开数据（如 `agents.json`、`composer-modes.json`、`friend-streams.json`、`friend-tunnels.json`），由登记它的 provider 引用；`contributes` 里只有 Coda 认得的键。
- **通用校验器**（`validate.mjs`）：用 Ajv 对清单做 schema 校验。JSON Schema 说不了的只用五个通用关键字（`x-unique-by`、`x-max-contains`、`x-ref`、`x-placeholders`、`x-file`，照 Kubernetes 的 `x-kubernetes-*`），每个在哪里写都是同一个意思，写法见文件开头。校验器不随功能变长：类型加字段就是改 schema。例外是清单级的两条跨字段约束：`manifestProblem` 在 schema 通过后还会检查，同一协议不能既是必需实现（`protocolImplementations`）又是可选实现（`optionalProtocolImplementations`），保留种类（`reservedAccordKinds`）的命名空间须等于插件 ID；只拿 `plugin.json` 校验，只查形状，这两条不在内。`manifestProblem` 不调 `definitionProblem`：`contributes.protocols` 里定义的语义（命名空间须是插件 ID、`friendCapabilities` 列的操作与流在不在、`conditions` 能否同步编译、只做本地引用）由随后调用的 `ownedProtocolsProblem` 查，先 `manifestProblem` 再 `ownedProtocolsProblem`，两步都要调。
- **协议定义与调用**（`schemas/protocol/`、`protocol.mjs`、`docs/protocol.md`）：协议是 `命名空间/名字@大版本` + spec/status 的 JSON Schema + 操作；插件在 `contributes.protocols` 里定义自己命名空间下的协议，在 `contributes.protocolImplementations` 里声明实现哪些协议；定义可写 `streams` 声明记录流（读、写、原样 HTTP 三种形状，字节或帧），可写 `events` 声明事件（载荷格式与 `starts`、`ends`；只有事件的协议可以不写 `spec`、`status`、`operations`，`protocolHasRecords` 判断一份定义有没有记录），可写 `permissions` 把操作、流、事件与记录的读取分成权限组，插件在清单根的 `uses`（必需）或 `optionalUses`（可选）里按组申请；可写 `friendCapabilities` 显式声明哪些操作与流可经资源授权共享给好友（默认没有，与权限组互不相干）。调用是 `{ record, operation, input, requestId, parent, awaited }`，回答是 `{ result }` 或 `{ run }`；`coda/run@1`、`coda/agent@1`、`coda/session@1`、`coda/environment@1`、`coda/card@1`、`coda/resource@1` 是现行的六个核心协议；`CORE_PROTOCOLS` 里另有一个 `coda/agent-gateway@1`，已退役：Coda 自插件 API Level 58（coda#3265）起不再承认它，替代者是 Coda 宿主自己登记的 `coda/agent-runtime-gateway@1`（不在本包里）；本包仍带它的 schema 与 `CORE_PROTOCOLS` 条目，暂留待清理。资源授权 `coda/resource-grant@1`（`RESOURCE_GRANT_PROTOCOL`）随包提供定义，但不在 `CORE_PROTOCOLS` 里，由宿主实现后自己登记。
- **流程方言**（`workflow/`）：项目和插件的流程（`.coda/workflows/*.bpmn`，BPMN 2.0）在 Coda 的命名空间 `https://coda.pub/schema/bpmn/1.0` 里能写什么。`moddle.json` 是 `coda:` 属性与元素（bpmn-moddle 的描述格式），`values.json` 是每个值能写什么（每个 `coda:` 类型的属性组成的对象的 JSON Schema，一个元素里同种 `coda:` 元素成组的 schema），`actions.json` 是 `coda:action` 的各个动作和它们接受的参数，`dialect.json` 是 Coda 自己发的事件、步骤失败的错误码、表达式能读的运行变量和运行的输入能是哪些类型。`workflow.mjs` 用它们读一份流程：方言里没有的、值不合 schema 的都拒绝，说法是「位置：schema 对那里的说明」。值的 schema 用清单的那几个关键字，另加三个：`x-feel`（是 FEEL：「=」开头是表达式，否则文字里的 `{{ … }}` 是，按这份流程里的名字读得通）、`x-duration`（ISO 8601 时长，不为负）、`x-number`（文字换算成数字是个有限的数）。`structure.json` 声明流程结构规则，`structure.mjs` 负责跨节点检查。
- **[Coda 自带协议](docs/coda-protocols.md)**：插件能用的会话、目录、输入框、机器、插件、macOS、用量、Agent 额度这 8 个协议，每个操作传什么、返回什么、要哪个权限、从哪个 API Level 起，附 `tell`、`wake` 的完整例子。都在试行，以后可能改。
- **Agent 接入扩展**（`schemas/agent/`、`agent.mjs`、`docs/agent-protocol.md`）：Coda 怎样用 ACP 接 Agent，以及 Coda 加的扩展（会话指令、插话、`_coda/wait`、`_coda/quota` 账号额度、实时用量（`session_info_update` 的 `_meta.coda.liveUsage`）、`_coda/session/state` 会话状态对账、执行失败、工具调用的审核、配置探测）。
- [目录封装助手好友接入 v1](docs/friend-packaged-access-v1.md) 随包提供独立定义、校验器和固定向量，尚未上线。
- **共用测试向量**（`vectors/`）：后端与各客户端各自对照同一版本核对自己的实现：会话历史的 kind 清单、JCS 规范化、好友邀请封装、composer 协议样例、遥测 `gap` 事件、插件页面桥 `window.coda` 按 API Level 的成员、好友委托身份与资源授权（`friend-resource-grant`）、对象地址与旧引用（`address`、`address-failures`）、环境里定时的写法（`timer-target`）、环境工作区的改动清单（`environment-changes-v2`）、环境里的流程与运行（`workflow-v2`）、实时用量的收与丢（`live-usage`）。每个向量有一份 JSON 正本，[好友事实](docs/friend-graph.md) `friend-graph-v1` 没有单独的向量文件 schema，说明见 [`vectors/README.md`](vectors/README.md)；JS 用 `@coda-console/protocol/vectors/<名字>.json` 导入，Swift 直接读文件。
- **客户端与后端的 HTTP 契约**（`client/`）：客户端只靠它与后端对话、不读后端源码。按客户端实际调用点整理的操作清单（方法、路径、认证、请求与响应的 JSON Schema、错误、版本或能力条件、样例）、共用定义与推送载荷，正文写明变化流、列表版本协商、历史分页、写操作身份与三种版本各自的含义，说明见 [`client/README.md`](client/README.md)；JS 用 `@coda-console/protocol/client/<文件>` 导入，Swift 直接读文件。

流程方言的 **结构规则**从 1.8.0 起也由 `readWorkflow` / `workflowProblem` 检查。`workflow/structure.json` 声明支持的顶层元素与不支持的流程元素、各位置的事件定义、`coda:` 属性的位置限制、任务与多实例的局部写法、脚本数量、定时间隔和生命周期等待类型。`rules` 使用 JSON Schema 检查节点的无环投影（原始标量属性与父级、事件种类等固定事实），复用 `newAjv()` 和已有关键字；`moddle.json` 的 `extends` 仍声明属性可附着的基础类型。`CODA_STRUCTURE` 导出同一份表。新增局部规则改数据，不增加校验器分支。

`structure.mjs` 的固定检查处理数据表无法单独表达的关系：事件子流程与顺序流、连接事件按作用域配对、事件网关的出口、补偿关联、经过子流程与边界事件的可达性、事件启动以及生命周期的「聋状态」。Coda 的事件名通过 `dialect.json` 的 `eventRoles` 读取；等待动作与节点类型也来自数据表。ISO 8601 重复间隔用 `@0dep/piso` 解析，脚本变量边界用固定的词法扫描检查，条件和 documentation 用同一份 FEEL 检查。图和嵌套树使用显式栈与 Map/Set，不递归、不把大数组展开成函数参数。报错尽量保留 Coda 的原位置与原话。

读取定义时原有的 Coda 结构规则已全部纳入协议。Coda 接入 1.8.0 后，`parseBpmn` 只需调用 `readWorkflow`，再把 `root` 编译成引擎、任务、调度和图所需的结构；运行时才能知道的表达式结果、动态字段引用、调度设置实际值及能力是否存在，仍由宿主在运行时检查。

流程方言的 **挂点**是流程之间互相找到的方式：被调用的流程在自己的 extensionElements 里写 `<coda:join hook name? detail? default? order?/>` 加入一个挂点（`hook` 是小写字母开头的名字，一个流程每个挂点只加入一次），`name`、`detail` 是它作为勾选项时的名字与说明，`default` 是否默认勾上（只写 true 或 false：挂点的列表在任何运行之外读出），`order` 是整数，小的在前；`inputs` 是它要从卡片拿的自己的文字参数（`coda:input`，type 为 string，逗号或空格分隔，最多 4 个，读流程时检查），`joinInputNames(join)` 读出这些名字。宿主用动作 `hook-joiners` 列出一个挂点的加入者（勾选项形状，带上各自的 `inputs`，可直接给 `coda:optionList`），用 `run-workflows` 的 `hook`（必写）调用它们，`only` 只调用勾中的几个。挂点名是普通字符串，传哪些参数、怎么选由声明它的宿主写在自己的说明里。流程属性 `coda:mergedOnly` 说它是否只运行已合并进默认分支的提交，不写为 false（任何提交都能跑）。`callActivity` 另有三个可选属性指明被调用的流程在哪里找：`coda:project` 是目标项目名或项目 ID（非空；不写则沿用父运行所在的项目），`coda:commit` 是目标提交（7–40 位小写十六进制 SHA；不写时，写了 `coda:instance` 的取当前工作区里那个仓冻结的提交，不问远端，没有 `origin` 的本地仓也能用；用 `coda:project` 指到别的仓的取目标仓远端默认分支；都没写的，同一个仓沿用既有的查找规则）；`coda:instance` 是目标仓在运行所在环境里的仓实例 ID，与 `coda:project` 只能写一个，不看项目登记。三者都可写静态值，或「=」开头的 FEEL 表达式（如 `=inputs.project`、`=prepare.client_sha`），文字里不收 `{{ … }}`；可只写 `coda:commit` 而不写 `coda:project`，也可与 `calledElement`、`coda:param` 并用；仍须有合法的 `calledElement`，仍不能在 `callActivity` 上写 `coda:output`，三者写在 `callActivity` 之外的节点或 process 上算无法识别。方言只检查写法与 FEEL 语法：项目与提交能否解析、提交是否在目标仓里、以及被调用流程声明了 `coda:mergedOnly` 时它是否已合并进默认分支，都由宿主在调用时按目标项目核对。`coda:project`、`coda:commit` 是 6.48.0 新增的，`coda:instance` 是 6.110.0 新增的，旧宿主读到会当作无法识别的内容，要运行写了它们的流程，宿主须已实现这一语义。

加入挂点时可以写 **触发条件**：触发方只说发生了什么，要不要跑由流程自己用一行 FEEL 判断。**目前宿主只检查和读出，不按它决定跑不跑；没写就是要跑；更早的 Coda 会忽略它。** 触发方用 `hook-joiners`、`run-workflows` 的 `before`、`commit`、`pr` 说清这次改动，条件只在写了 `before` 时求值，宿主接上以后才有。 条件写在独立的命名空间里，根元素上声明 `xmlns:trigger="https://coda.pub/schema/trigger/1.0"`（前缀可以换，认的是 URI）：

```xml
<coda:join hook="check" trigger:when="=event.repo = source.repo" />
```

条件能读的只有下面这些，由 `workflow/trigger.json` 定义（`CODA_TRIGGER_FACTS`）。字段都必填，不收多余的：

| 名字 | 是什么 |
| --- | --- |
| `event.hook` | 挂点名 |
| `event.repo` | 发生改动的仓的目录 ID |
| `event.from`、`event.to` | 改动前后的完整提交，40 位小写十六进制 |
| `event.files` | 改动文件的仓根相对路径，不重复，每一段都不能是空的、`.` 或 `..`；改名时新旧两个路径都在，删除的保留旧路径；空数组表示确实没有文件改动 |
| `event.defaultBranch` | 默认分支名 |
| `event.pr` | `{ number, url, base, head }`，`base` 是目标分支名，`head` 是提交；确实没有 PR 时为 `null` |
| `source.repo` | 这条流程所在仓的目录 ID |

宿主不知道的事实不能拿 `null` 或空数组顶替：那会被当成「没有 PR」「没有改动」。查不出来就不要求值，按出错处理。

常用的三种条件（写在 XML 属性里，双引号要写成 `&quot;`，或像下面这样外层用单引号）：

```xml
<!-- 改动里有我的仓 -->
<coda:join hook="check" trigger:when="=event.repo = source.repo" />
<!-- 我的仓里改了 backend/ 或 package.json -->
<coda:join hook="check" trigger:when='=event.repo = source.repo and (list contains(event.files, "package.json") or (some f in event.files satisfies starts with(f, "backend/")))' />
<!-- 有 PR，且目标是默认分支 -->
<coda:join hook="check" trigger:when="=event.pr != null and event.pr.base = event.defaultBranch" />
```

事实只能按字段读：

- `event`、`source` 后面要紧接「.字段」；`event.pr` 要接着读字段，或直接和 `null` 比较（`=`、`!=`）。把这三样整个当值用都报错，如传给函数、放进列表或上下文、绑成循环变量、`return` 出去。
- 「.字段」只能从 `event`、`source` 开始，接在别的东西后面（`f.base`、`{a: 1}.a`）都报错。
- 读出来的值照常用：`some`／`every`／`for`、内置函数、`if`、列表过滤都行。过滤里的 `item` 要写在比较里，如 `event.files[starts with(item, "backend/") = true]`；直接写 `[starts with(item, "backend/")]`，现用的 feelin 读不到 `item`，会报错。

读流程时就检查条件，以下都报错：不以「=」开头、是空的或语法不对（不收 `{{ … }}` 文字）；写在 `coda:join` 以外的元素上（`incoming`、`outgoing`、`script` 这类只含文字的子元素除外，解析器不读它们的属性），或 `trigger:` 下写了 `when` 以外的属性；读了 `event`、`source` 和表达式自己绑定的名字（`some f in …`、`for …`）以外的名字、它们没有的字段，或没按上面的规则读，没走到的分支里也算；用了 `now()`、`today()`、`random number()`；内置函数收到不对的参数、算不出结果（参数都不是 `null`，它却答 `null`）；拿样例事实试算（有没有 PR、同仓异仓、有没有改动文件的全部组合），有一种的结果不是 true 或 false，或算的时候有警告。没有 PR 时读 `event.pr.base` 得 `null`，不算错。

`joinCondition(join)` 从读出来的 `coda:join` 取条件原文，没写是 `undefined`；`TRIGGER_NAMESPACE` 是命名空间 URI。`triggerOutcome(condition, { event, source })` 求值，不抛错，只答三种：`{ outcome: 'run' }` 要跑，`{ outcome: 'skip' }` 不跑，`{ outcome: 'error', problem }` 出错和原因。没写条件（`undefined`）是要跑，事实仍要合 schema；事实不合 schema、条件过不了上面的检查、求值抛错或有警告（读 `null` 的字段除外）、结果不是 true 或 false，都是出错，调用方不要当成不跑。

流程方言的 **拦下提问**由流程属性 `coda:questionDenial` 声明（字符串）：写了它，这个运行进行期间，持有这个运行或它的子运行里没结束的 agent 任务的会话，向用户提问时，宿主当场拒绝，把这段文字回给 Agent（表单回 `decline`，文字放在 `_meta.coda.reason`，见 [Agent 接入协议](docs/agent-protocol.md)）；不写就不拦。父子运行都声明时：从会话所持任务所在的运行开始往上找，用离它最近的一段；子运行没声明，就沿用祖先的声明。它自己的要求：非空白，1–2000 个字符（以 `workflow/values.json` 里的定义为准），空串或全空白读流程时报错，不想拦就别写。权限审批、链接表单、密钥卡、请用户操作桌面、指给用户的流程任务（`coda:assignee="user"`），都不拦。

流程方言的 **勾选项**写在答复（外层的 `coda:choice`）里：`coda:option` 是一项，`coda:optionList` 的 `value` 是一个表达式，任务打开时读出一组勾选项（列表或它的 JSON），在它写的位置展开，两者按写的顺序排。`<coda:options>` 不是它的写法（那个名字是答复自己的勾选项集合）。定义里每个 `coda:optionList` 算一项；打开后的整组由 `workflow/options.json` 定义：每项是 `{ id, name, detail?, default?, inputs? }`（`default` 为布尔值，没有 `shown`），最多 12 项，id 不重复；`inputs` 是勾上这一项时卡片上出现的文字输入，每个 `{ id, label }`，一项最多 4 个、id 不重复，几项带同一个 id 时卡上只出一个。`optionsProblem(options, where)` 检查一个答复打开后的整组（静态项已求值、各组已展开），合法时返回 `null`，否则返回「位置：说明」；表达式求值与展开仍由 Coda 完成。

流程方言的 **题目**由人工任务里的 `coda:questions` 声明：`value` 是一个表达式，任务打开时读出一组题目（列表或它的 JSON），卡片逐题给出选项、「自己填写」，以及整张卡共用的补充说明和附件。一个任务最多一个，不和 `coda:field`、`coda:fields` 写在一起，任务须 `coda:assignee="user"`。打开后的整组由 `workflow/questions.json` 定义：最多 12 题，每题 `{ question?, options?, multiple? }`（`question` 一行、1–500 个字，只有一道题时可省，用任务名；`multiple` 为 true 是多选，要有 `options`；没有 `options` 的题填文字）。`options` 是 1–32 项，每项是文字，或 `{ label, detail?, recommended?, image? }`（`label` 一行、1–200 个字，同一题里不重复；`detail` 不超过 500 个字；`recommended` 只做标记，不预先选上；`image` 是提问的会话所在机器上图片的绝对路径）。读出空列表时，这张卡就是任务名这一个问题，答文字和附件。`fields=""` 的答复不带各题答案（如「不答」）。流程读 `=<任务>.answers`：按题目顺序的列表，每项 `{ question, selected?, text? }`，`selected` 是选中项的文字；补充说明在 `.note`，附件在 `.attachments`。`questionsProblem(questions, where)` 检查打开后的整组，合法时返回 `null`，否则返回「位置：说明」；求值、去空白和用户答复的处理由 Coda 完成。

流程方言的 **卡片字段**由 `workflow/fields.json` 定义：九种字段各能写哪些属性、必填项、文字长度与单行限制、路径与网址、视图参数、输入框与密钥选项、多选的选项表、一组客户端操作；`values.json` 的 `Field` 引用它，`Fields` 声明读出 JSON 字段列表的表达式，`UserTask.children` 限定最多 12 个静态字段、id 不重复，以及全部字段已知时答复的 `fields` 只能引用输入字段（含按住出现的答复）。

输入字段有 `text`、`secret` 与多选 `choices`。`choices` 的 `options` 是选项表，每项 `{ id, label, detail?, disabled? }`（`id` 一行、1–64 个字、前后不带空白、表中不重复，`label` 一行、1–80 个字、前后不带空白，`detail` 一行不超过 200 字，`disabled` 为 true 的列出但不能勾），1–32 项，至少一项能勾；`default` 是初始勾上的选项 id，每个须是 options 里能勾的一项，不写就是都不勾；两者都可写表达式在任务打开时读，读出（或直接写下）的是 JSON 数组或它的文字。`required`（默认 true）要求至少勾一项。答复是勾中项的 id 组成的数组，按 options 的顺序，在答复的 `values.<id>` 里（其余输入是文字，它是数组），流程读 `=<任务>.values.<id>`，是 FEEL 列表；它不认识机器或别的什么，选项的意思由给出它的步骤定（如 `check-setting` 的 `machines`）。

显示字段（`markdown`、`code`、`image`、`link`、`view`、`operations`）不进答复，不能写 `required`、`default` 之类输入属性。`operations` 是一组客户端操作：卡片上点一下，客户端按顺序在本机执行。`steps` 必写，是 1–20 项的 JSON 数组（或它的文字，可写表达式在任务打开时读），每项 `{ op, args?, into? }`，不许别的键：`op` 是小写点分名字（至少两段，每段小写字母开头，只含小写字母、数字，第二段起可含「-」，如 `space.create`），最长 64 个字符；`args` 是 JSON 对象，值只能是字符串、数字或布尔，不能嵌套对象、数组或 null；`into` 是同一张卡上另一个字段的 id。`steps` 不超过 32768 字节；`label` 可选，是这组操作的标题。操作有哪些、怎么执行由客户端决定，协议只定形状。`into` 须指向同一张卡上已声明的 `text` 或 `secret` 字段，这个字段自己是 `operations`，所以也不会指到自己：用 `x-ref` 在整卡的校验（`values.json` 的 `UserTask.children`）里查，`steps` 是数组或 JSON 文字都一样。读定义时查静态字段（卡上有 `coda:fields` 时不查，那时整张卡还不知道）；`fieldsProblem` 查展开后的整张卡，与 `workflowProblem` 说法相同。单独的 `fieldProblem` 只看一个字段，只查 `into` 是字段 id 的写法。

脚本步骤的 **工作副本** 由 `coda:source` 声明：这一步在哪个工作副本目录里跑，写本机上的绝对路径，可以写 FEEL 表达式。它只用于 `coda:checkout="false"` 的步骤：在那个目录里就地跑，不检出提交。

定义和运行时共用这一份 schema。`x-deferred` 包住一个 schema：读定义时，文字先检查 FEEL，表达式或含 `{{ … }}` 的模板留到打开任务后查；运行时只按包住的 schema 严格检查，不再把结果当表达式。只有内容属性使用它，`type`、`id`、布尔值、枚举和 `maxLength` 不放宽。另有 `x-length`（沿用 Coda 的 UTF-16 长度，可用 `{ "property": "maxLength" }` 读取同一对象的上限）、`x-json`（解析 JSON 文字或检查 JSON 值，按序列化后的 UTF-8 字节数限制大小）、`x-among`（`{ property, key, match? }`：数组的每一项是同一对象里 `property`（数组或它的 JSON 文字）某一项的 `key`，且那一项合乎 `match`；`property` 还是定义里的表达式时不查）；`absolute-path`、`https-url`、`link-url` 三个 format 按本机路径与 URL 解析器检查；`link-url` 接受 https 网址或 `action=download-manifest` 且 `url` 解码后为 https 网址的 `itms-services:` 安装链接。已有的 `x-ref` 增加 `key`（按数组元素的属性引用）和 `split`（逐个检查分隔后的名字）。这些操作都不改写输入。

`fieldProblem(field, where)` 检查一个已求值的字段；`fieldsProblem(fields, where)` 检查展开并应用 `host`/`dir` 后的数组，复用同一份字段 schema、数量和唯一性规则。两者合法时返回 `null`，否则返回「位置：说明」；`where` 是调用方给出的完整位置。schema 的 `default` 仅作标注：默认值填充、去空白、域名转小写、`args` 解析后的保留、表达式求值、动态字段展开和用户答复的处理仍由 Coda 完成。`coda:fields` 的 `host`/`dir` 是可能被覆盖或忽略的备用值，定义时只检查 FEEL，合并后才检查实际字段。动态字段展开后，答复的输入引用仍须由 Coda 检查。

## 用法

```sh
npm install @coda-console/protocol
```

```js
import { contributionProblem, manifestProblem, pointProblem, valueProblem, TYPES, SCHEMAS } from '@coda-console/protocol/validate';

// 整份清单的外壳与通用键；给出插件目录时，连同它点名的文件一起查（x-file）。合乎类型返回 null，否则是一句说明：哪里、schema 怎么说。
const manifest = JSON.parse(readFileSync('plugin/package.json', 'utf8'));
const problem = manifestProblem(manifest, 'plugin');
// 不是通用键的一个键，按声明它的一方给的 schema，放在整份清单里查：指针从清单的根算（modelProviders 的 ${config:…} 指向本插件的设置）。
contributionProblem(SCHEMAS['agents.json'], manifest, 'agents', 'plugin');
// 某个类型里的一部分，如输入框模式声明的参数。
valueProblem('composer-modes.json#/$defs/parameters', parameters, '插件给出的参数');
// 一个独立的值，按给定的 schema（已读出的对象）校验；给出插件目录时连同值里点名的文件一起查。
pointProblem(valueSchema, value, 'contributes.panels', 'plugin');
```

```js
import {
  RUN_PROTOCOL, AGENT_PROTOCOL, AGENT_GATEWAY_PROTOCOL, SESSION_PROTOCOL, ENVIRONMENT_PROTOCOL, CARD_PROTOCOL, RESOURCE_PROTOCOL, CORE_PROTOCOLS,
  RESOURCE_GRANT_PROTOCOL, SHARE_RECEIVER_PROTOCOL, WORK_ENVIRONMENT_PROTOCOL, WORK_ENVIRONMENT_V4_PROTOCOL, WORKFLOW_V2_PROTOCOL, WORKFLOW_RUN_V2_PROTOCOL, WORK_ENVIRONMENT_BLUEPRINT, AGENT_RUNTIME_PROTOCOL, RUNTIME_CATALOG_FIELDS, LOCAL_SEALED_BINDING,
  definitionProblem, ownedProtocolsProblem, runStatusProblem,
  invocationRequestProblem, invocationResponseProblem,
  parseProtocolName, formatProtocolName, protocolShortName,
} from '@coda-console/protocol/protocol';

parseProtocolName('coda/run@1'); // { namespace: 'coda', name: 'run', major: 1 }
protocolShortName('coda/run@1'); // 'coda-1run-21'
definitionProblem(RUN_PROTOCOL); // null，或说明
ownedProtocolsProblem(manifest); // manifestProblem 通过后再调：逐份 definitionProblem，命名空间须是自己的，friendCapabilities 列的操作与流须存在、conditions 须能编译
runStatusProblem({ state: 'completed', result: null }, { state: 'working' }); // 终态不能再变
invocationRequestProblem({ record: { kind: 'coda/session@1', id: 'chat-1' }, operation: 'post', input: { text: 'hi' },
  requestId: 'r1', parent: { kind: 'coda/run@1', id: 'caller-run' }, awaited: true });
invocationResponseProblem({ run: { kind: 'coda/run@1', id: 'run-1' } });
```

```js
import { resourceRecordsProblem } from '@coda-console/protocol/validate';

// 插件写 coda/resource@1 记录时，命令输出（已解析的 JSON）按 Coda 收的标准查：合乎返回 null，否则是第一处问题，按记录在数组里的位置说。
// 数组里每条 { key, spec, status?, labels? }：序列化后至多 64 KiB，key 为 1–256 个字符、不含 NUL 且不重复，不写 id，spec、status 合协议的 schema，
// spec.type 与 key 相同，按钮的 args 序列化后至多 4096 字节。纯函数，不读文件、不跑命令。
const problem = resourceRecordsProblem(JSON.parse(output));
```

```js
import { readFrames, writeFrames } from '@coda-console/protocol/frames';

// 帧流（定义里写了 frames: true 的流）的读写：一行一个 JSON 对象，空行是心跳；只用 Web 标准的流，浏览器里也能跑。
for await (const frame of readFrames(request.body)) handle(frame);
const body = writeFrames(frames, { heartbeatMs: 15000 });
```

```js
import { parseBlobPath } from '@coda-console/protocol/blob';

// 指针的 path 是哪一类、各部分是什么；不认得给 null。不依赖 Node，浏览器里也能跑。
parseBlobPath('plugins/wechat/services/media/a.jpg'); // { kind: 'service', plugin: 'wechat', service: 'media', path: 'a.jpg' }
parseBlobPath('content/' + 'f'.repeat(64)); // { kind: 'content', sha256: 'ffff…' }，内容寻址：64 位小写十六进制 SHA-256
```

```js
import { identityTitles, nicknameOf, tailOf, accordIdentity, identiconPattern } from '@coda-console/protocol/accord';

// Accord 公钥（author，`ed25519:<64 位小写十六进制>`）怎样给人看：昵称、78 位十进制尾号、撞号消歧后的标题、5×5 头像网格。
// 零依赖，只用标准 JS（Uint8Array、BigInt），不 import 任何 node: 模块、不用 Buffer，Node 与浏览器原生 ESM 都能直接跑。
// 跨语言共用测试向量在 `@coda-console/protocol/vectors/accord.json`，Swift 与各插件拿它对齐。
accordIdentity(author); // { author, key, short, name, tail, tag }，author 不合法给 null
identityTitles(authors); // Map<author, 'sakura #8283'>：同昵称撞了末 4 位就向左加位（'xs #14084'）；解不出昵称的给 8 位十六进制
identiconPattern(author); // 5×5 水平轴对称的布尔网格，亮格 8 到 18 个；也收 32 字节公钥
```

```js
import { parseAddress, formatAddress, appendParameters, decodeReference, recordOf, BUILTIN_TYPES } from '@coda-console/protocol/address';

// 对象地址 `coda://<发布者.模块>/<类型>/<ID>[?参数]`：只有一种写法，不合法给 null；参数只追加。零依赖，浏览器里也能跑。
// 规则、旧引用的读法与内置类型见 docs/protocol.md「对象地址」；跨语言向量是 vectors/address.json 与 vectors/address-failures.json。
const agent = parseAddress('coda://coda.agent/instance/0f1e2d3c-4b5a-4978-8a6b-5c4d3e2f1a0b');
formatAddress(appendParameters(agent, [['model', 'a b']])); // '…/0f1e2d3c-4b5a-4978-8a6b-5c4d3e2f1a0b?model=a%20b'
recordOf(agent, 'coda/agent@1'); // { kind: 'coda/agent@1', id: '0f1e2d3c-…' }；ID 不是 UUID 或协议不对给 null
decodeReference('coda://threads/0f1e2d3c-4b5a-4978-8a6b-5c4d3e2f1a0b'); // { ok: true, value: { form: 'legacy', address, … } }，新旧引用都收
```

```js
import { formatTimerTarget, parseTimerTarget, timerTargetProblem, timerCycleProblem } from '@coda-console/protocol/timer';

// 环境里的定时（内置类型 `timer`）的两项设置。目标是「哪个实例的哪个流程」，只有一种写法；跨语言向量是 vectors/timer-target.json。
formatTimerTarget('inst-1', 'clean-uploads'); // '["inst-1","clean-uploads"]'，不能作目标时给 null
parseTimerTarget('["inst-1","clean-uploads"]'); // { instanceId: 'inst-1', workflow: 'clean-uploads' }，不合法给 null
timerTargetProblem('clean-uploads'); // 一句说明，合法给 null
timerCycleProblem('R/PT6H'); // null；须是无限重复的 ISO 8601 间隔，以 R/ 开头，至少 5 分钟，与 timeCycle 字面量同一条规则（不收 =vars... 表达式）
```

```js
import { CODA_ENVIRONMENT_CHANGES_V2, environmentChangesV2Problem } from '@coda-console/protocol/workflow';

// 动作 session-environment-changes 给出的清单：环境工作区里每个仓的改动，和能不能交付。合法给 null。
// repo 是规范的仓库身份（如 github.com/owner/repo），没有可用的远端 origin 是 null：有改动时因 NO_REMOTE 挡住。
environmentChangesV2Problem(JSON.parse(snapshot));
// 第 1 版（CODA_ENVIRONMENT_CHANGES、environmentChangesProblem）原样保留，只用来读历史运行的清单。
```

```js
import { workflowProblem, readWorkflow, fieldProblem, fieldsProblem, optionsProblem, questionsProblem, joinInputNames, CODA_FIELDS, CODA_OPTIONS, CODA_QUESTIONS } from '@coda-console/protocol/workflow';

// 一份流程（名字不带 .bpmn，用在说明里）：方言里都有就返回 null，否则是一句说明。
const problem = await workflowProblem(readFileSync('.coda/workflows/deploy.bpmn', 'utf8'), 'deploy');
// 要接着读它的：{ root } 是解析好的 definitions，或 { problem }。
const { root } = await readWorkflow(source, 'deploy');
// 任务打开、接受答复时检查已求值的字段，不填默认值，不执行表达式。
fieldProblem({ type: 'text', id: 'name', label: '名称' }, 'ask 的字段 name');
fieldsProblem(JSON.parse(fieldsJSON), 'ask');
// 一个答复打开后的整组勾选项（静态项已求值、coda:optionList 已展开）。
optionsProblem([{ id: 'release', name: '发布正式版', default: false, inputs: [{ id: 'notes', label: '发布说明' }] }], 'approve 的答复 merge');
// 一个任务打开后的整组题目（coda:questions 读出来的）。
questionsProblem([{ question: '导出用哪种外观？', options: ['跟随系统', { label: '保留当前外观', recommended: true }] }], 'ask');
// CODA_FIELDS 是同一份 fields.json，也可从 @coda-console/protocol/workflow/fields.json 导入。
```

给 `pointProblem` 的 schema 和这里的并列：可以 `$ref` 协议的 schema（`common.json#/$defs/line40`），可以用五个关键字；它自己写的 `$id` 不算数，指针只指它校验的那份值里的位置。

`TYPES` 是清单 schema 自己校验的通用键（4.0.0 起不含 `agents` 等 Coda 业务键），`SCHEMAS` 是 `schemas/plugin/` 里的全部 schema（按文件名），包括业务键的。协议定义的 schema 在 `schemas/protocol/v1/`，由 `@coda-console/protocol/protocol` 导出。

## 引用本插件视图的三个贡献点

从 6.103.0 起，协议包提供这三个既有贡献点的 schema。和 `composerModes` 一样，提供方在登记表里按文件名引用 `@coda-console/protocol/validate` 导出的 `SCHEMAS`，用 `contributionProblem` 在整份清单中核对 `contributes.views` 里的视图 ID。三个键都不在通用清单 `plugin.json` 和 `TYPES` 里，`manifestProblem` 不查它们的值。

| 清单键 | Schema | 用途与写法 |
| --- | --- | --- |
| `contributes.fileViewers` | [file-viewers.json](schemas/plugin/file-viewers.json) | 文件预览。每项写 `view` 和 `extensions`，同一视图只写一次。不同视图可以共用扩展名，只匹配最后一段后缀。 |
| `contributes.directoryViews` | [directory-views.json](schemas/plugin/directory-views.json) | 共享目录的聚合视图。列出不重复的视图 ID，每个视图的 `in` 都须包含 `page`。 |
| `contributes.settingsFloat` | [settings-float.json](schemas/plugin/settings-float.json) | 设置页的浮窗。用 `{ view }` 指定一个视图，该视图可以省略 `in`。 |

## 插件的类型

`@coda-console/protocol/types`（`plugin.d.mts`）是插件模块的公开 TypeScript 类型：调用与处理（`Context`、`Handler`、`Caller`、`CallerOrigin`、`CallerPrincipal`；`principal` 是只读的调用人身份，只由宿主填写：来自人证验签，或本机会话的归属（由宿主判定，会话调插件工具与发布事件时用）；不接受自报、不跨机转述，原生客户端与页面的入口按请求自带的人证另验；缺省不代表访客有写权限；`DelegatedFriend` 是宿主在单跳委托验签或本机绑定复核后注入的只读委托好友身份，挂在 `Caller` 与 `StreamCaller` 非好友分支的 `delegatedFriend` 上，调用方自填无效、不随普通跨机调用转述、不可二次转授，与 `CallerPrincipal` 分开，自身不授予任何资源访问权）、记录（`Ref`、`KeyRef`、`RecordValue`、`RecordFilter`、`RecordChange`）、记录的流（`StreamCaller`、`FriendCaller`、`OpenStreamOptions`）、好友隧道（`TunnelNode`、`TunnelEndpoint`、`TunnelError`、`OpenTunnelOptions`、`TunnelRelayOpening`、`TunnelRelayDecision`、`TunnelPeer`、`TunnelEndpointHandler`、`ServeTunnelHandlers`，由 `coda.openTunnel`、`coda.serveTunnel` 用）、设置（`Settings`、`SettingsGetOptions`；`get` 与 `spawn` 的 `project` 可选，省略即机器级）、进程（`SpawnOptions`、`Process`、`NamedProcesses`、`NamedProcess`；可选的 `coda.processes` 从 API Level 105 起提供，插件用 `typeof coda.processes?.get === 'function'` 检测，`get(name)` 只读地接回本插件清单 `contributes.processes` 里还在跑的具名进程、没在跑返回 `null`，句柄的 `stop()` 只停这一个实例的整个进程组，`spawn` 随 `name` 带的 `tag` 由 `get` 交还）、模型服务（`ModelServiceApi`、`PhysicalModelService`、`LocalModelServiceHandle`）、页面（`ViewInstance`）和模块里的 `coda` 对象（`Coda`）等。它们属于内部面，随 Coda 的版本可能变。TypeScript 与 `// @ts-check` 的 JSDoc 都能解析（`moduleResolution` 为 `node16`、`nodenext` 或 `bundler`）：

```js
// @ts-check
/** @param {import('@coda-console/protocol/types').Context} ctx */
export async function handle(ctx) {}
```

`./types` 引用了 `node:http` 与 `node:stream` 的类型，用 TypeScript 或 `@ts-check` 做类型检查时，使用方须自己安装 `@types/node`；本包不把它列入 `dependencies`。

## 插件的后端通道

插件清单可以声明 `"coda": { "channels": ["preview"] }`，限定只在预览版后端安装和更新。允许的通道是 `stable`（正式版）和 `preview`（预览版）；数组非空、不重复。不写 `channels` 的插件不限制通道。

清单根上的 `engines.coda` 是插件要的最低 Coda API Level，正整数；不写视为不限。`engines` 里的其余键（如 `node`）照旧不管。这个键在稳定面里，本包只管形状，数字对应哪一版 Coda 由 Coda 定。

宿主按每台目标后端自己的安装记录判断，不按 Mac / iPhone 客户端版本判断；没有通道记录的后端不满足显式限制。商店和直接从 npm、Git 安装执行同一限制。这是 Coda 的安装约束，不改变 npm 包的公开性，也不能约束不认识该字段的旧宿主。

## 隔离出借运行时

Core API Level 60 起，Agent 插件可在 `contributes.agents[]` 的一项声明 `isolated: { command: "…" }`。对象只接受必填的 `command`，字符串长度为 1–4096。Core 在隔离会话目录中以 `sh` 启动该命令，适配器通过标准输入输出使用 ACP。清单校验只检查写法。依赖此字段的插件应声明 `engines.coda` 至少为 60。

## 封装 Agent

API Level 48 起，清单 `contributes.packagedAgents`（[packaged-agents.json](schemas/plugin/packaged-agents.json)）声明封装 Agent：把一个 Agent 包成只做一件事的成品，默认什么都不能调，只能调 `grants` 里显式授予的。每项的 `id`、`displayName`、`description`、`agents`、`grants` 必填，`instructions`、`skills` 可省；`grants: []` 就是只能对话。授予写成 `tool:`、`group:`、`operation:`、`capability:`、`control:` 打头的字符串。

Agent 插件在 `contributes.agents[]` 的一项里写 `"packaged": true`（[agents.json](schemas/plugin/agents.json)），承诺进程在启动环境带 `CODA_AGENT_POLICY=packaged` 时关掉自带工具与外部配置；只能写 `true`。

- 清单校验只查写法与**固定禁授**：`tool:spawn`、`tool:send` 这类 Coda 自带工具，`coda/` 开头协议与 `remote-exec/machine@1` 的 `group:`、`operation:`，`approve-command/approve-command`、`host/run-held` 等能力，写了就拒。固定禁授的完整名单见 Coda 仓库 `docs/plugins.md` 的「封装 Agent」一节。
- 写流（`write` 形状的流）不在清单层拒绝：有效的 `group:` 或 `operation:` 指向写流，清单照常接受。它在授予展开时被忽略，实际调用再被拒；这是 Coda 后端的行为，协议包不另造一套展开机制。
- 本包只核对清单形状，不能验证 Agent 进程实际关没关工具，也不验证 `tool:` 名字是否真是 Coda 自带的工具（那份名单在 Coda 里）。封装不是系统级隔离。

## 输入框模式

从 2.0.0 起，`contributes.composerModes` 可写 `once: true`：这个模式里发出的一条被收下后，它从输入框退出。`once` 是可选布尔值。模式不再接受 `agent`，工具栏始终使用输入框自己的执行者；旧清单须删除模式级的 `agent` 字段。

模式的对象数组参数（`type: array` 且 `items.type: object`）可写 `"presets": { "from": "composer.templates", "by": "template" }`。`from` 是表格设置 ID，`by` 是分组列，两者都是必填字符串，不接受其他字段。此字段只用于模式参数，不用于普通设置。Coda 按输入框所在目录读取设置，以分组列首次出现的顺序显示预设；选中时一次性填入该组的行，只取项中声明的列，之后可普通编辑。进入模式时填入第一组，设置为空则不填。

插件 schema 的 `$id` 命名空间随此不兼容变更升为 `https://coda.pub/schemas/plugin/v2/`；直接写绝对 `$ref` 的调用方须同步更新。Agent 接入和流程方言的 schema 命名空间不变。

## Agent 接入扩展

从 1.9.0 起，[Agent 协议正文](docs/agent-protocol.md#可执行的形状定义)引用 `schemas/agent/` 的可执行定义：
活动报告与停止、实时用量、上下文压缩、远端入口、双方能力声明、配置探测标记、插话的 Coda 约定、执行失败、工具审核、用量数据和默认选项标记。
`messages.json` 是方向与参数／答复 schema 的索引；ACP 本身仍由 ACP SDK 校验。

```js
import {
  agentMessageProblem, agentResultProblem,
  agentCapabilitiesProblem, agentValueProblem,
  AGENT_METHODS, AGENT_SCHEMAS,
} from '@coda-console/protocol/agent';

agentMessageProblem('_coda/wait', {
  sessionId: 's1', waitId: 'build', state: 'waiting',
}); // null, or "location: schema description"
agentResultProblem('_coda/session/compact', { compacted: true });
agentCapabilitiesProblem({ coda: { waits: {}, compact: {} } }, 'agent');
agentValueProblem('review.json', review, '工具的审核');
```

校验不修改输入。未知扩展键保留；活动文本长度沿用 UTF-16，日期沿用 `Date.parse`（`_coda/quota` 的 `resetsAt` 例外，须是严格的 UTC `date-time`），用量数据按 JSON 的 UTF-8 字节数限制。
深层／大型 JSON 用显式栈检查，非有限数字与循环引用不会通过。会话归属、活动状态迁移、调用起因、协商、超时、重试和授权仍由宿主判断；
丢弃未知风险值、压缩答复的裁剪与兜底等整理也留在 Coda。详见正文的兼容性与接入说明。

## 协议定义与核心协议

从 3.0.0 起，协议是 `命名空间/名字@大版本` + 记录格式（spec、status 的 JSON Schema）+ 操作，见[协议正文](docs/protocol.md)。
插件用 `contributes.protocols` 定义自己命名空间下的协议，用 `contributes.protocolImplementations` 声明实现哪些协议，用根上的 `uses` 申请别的协议的权限组（必需），用 `optionalUses` 声明可选用到的权限组（对应协议或提供方缺席时不阻止插件运行，可用性判定与鉴权由 Coda 宿主负责）；`contributes.optionalProtocolImplementations` 列可选实现的协议（本机没有这个协议时插件照常运行、这一项不生效），`contributes.reservedAccordKinds` 声明只归本插件的 Accord 签名记录种类（命名空间须是插件 ID）；`contributes.friendStreams` 声明本插件持有的记录里哪个种类的哪几条流也对绑定着的好友开放（它的 schema 是 `friend-streams.json`，不在通用清单里，由 Coda 的贡献点登记引用，同 `agents` 等；`manifestProblem` 不查它，`contributionProblem` 查，只校验形状）；`contributes.friendTunnels` 声明本插件在多跳好友隧道里的角色（`relay` 中继放行策略所有者、`endpoints` 对外开放的端点名，至少声明一项；schema 是 `friend-tunnels.json`，同样不在通用清单里；模块的 `coda.openTunnel`、`coda.serveTunnel` 见 `./types`）；前两个键协议包只校验形状与两条跨键规则（可选实现不与 `protocolImplementations` 重复、保留种类的命名空间等于插件 ID），协议在不在、谁被拒绝由 Coda 宿主判定；
命名空间 `coda` 保留给核心协议。

- **`coda/run@1`**：被调用方自己的运行记录。spec 记录调用的记录、操作、输入、请求 ID、父引用和是否被等待；status 是 `working`、`input-required`、`completed`、`failed`、`canceled`，后三个是终态。`completed`/`failed` 必带 `result`，`failed` 的 `result` 约定为 `{ code, message }`（`code: "unknown"` 表示结局不明），`canceled` 可带取消前的话和留下的东西；另有可选的 `progress` 和等输入时的 `awaiting`。操作是 `cancel`。
- **`coda/agent@1`**：Agent 资源，复数名 `agents`；spec 照 Coda 的 Agent 资源（`agent`、`title`、`plugin?`、`defaultModel`、`models`、`modes`、可选的 `tiers` 等），`plugin` 是提供 Agent 程序的插件、不是记录的 provider；status 为空对象；操作 `spawn`（`run: true`）开一个子会话；两条流 `acp-out`（`read`，帧）与 `acp-in`（`write`，帧）把持有这条记录的机器上的 Agent 的 ACP 接给别台的会话；`project-in`（`write`）、`project-out`（`read`）在一轮开始和结束时传 git bundle，`project-out` 带持有方不记得的轮次号（接续轮次）时取回 Agent 不经 prompt 改了副本之后的累计结果，按副本此刻的状态重新固定；持有方只记每个参与者的最近一轮，仍记得的那一轮再取是同一份；`attachment-in`（`write`）传借用方的附件文件，`file-out`（`read`）取回 Agent 那边的文件；这六条流各有可选的 `grant`，只在权限组 `lend` 里（连同操作 `forget`，清掉一份授权在本机的借出状态），给受信的本机桥插件。
- **`coda/agent-gateway@1`**（已退役：Coda 自插件 API Level 58（coda#3265）起不再承认它，替代者是 Coda 宿主自己登记的 `coda/agent-runtime-gateway@1`（不在本包里）；本包仍带它的 schema 与 `CORE_PROTOCOLS` 条目，暂留待清理；以下是它原来的契约）：复数名 `agent-gateways`；本机一个「可借 Agent 的来源」，由提供方插件实现；spec 为空，status 是 `catalogRevision`；查询操作 `catalog` 列此刻可借的目标 `{ id, location, spec }`；六条流同 `coda/agent@1` 的同名流、各多一个必填的 `target`（网关一侧没有 `grant`）；不在任何权限组里：除 Coda 自己的组件外，只有提供方插件（定义或实现这个种类的）能调。
- **`coda/session@1`**：插件提供的外部会话。spec 是标题、容器和可选的环境引用；status 是 `head` 游标、参与者（可带头像 `avatar`）与 `post` 收不收语音（`accepts`），收哪些图片、视频、文件由 `read` 按 `accept` 答（`attachments`），收不收引用回复、@、撤回、表情回应也一样（`interactions`）；媒体与头像用指针 `{ owner, path, … }` 说内容在哪台后端的哪个地址，读的一方找 Coda 取，旧的 `service`、`path` 写法照收、将退役；操作 `read`（`safe`）与 `draft`（`idempotent`，将退役）是立即结果，`post` 开运行；流 `draft` 是输入框的击键流；流 `friend-read`（`http`，子协议 `friend-session-read/1`）是好友只读共享，由持有机宿主统一接管、provider 不用实现，只经好友共享能力 `session-read` 开放，不在任何权限组里；撤回、编辑、表情是用 `about` 指向旧消息的新消息，撤回与回应由 `post` 带 `about` 发起。
- **`coda/environment@1`**：插件提供的只读外部环境。spec 带 `actions`；操作 `list` 列目录、`read` 读文件（一次至多 1 MiB）。
- **`coda/resource@1`**：插件持有的一种资源类型在一台机器上的现状，复数名 `resource-types`；一条记录是一台机器上一个插件的一个资源类型，`key` 是类型 ID。spec 是 `{ type, title, resources, signIn? }`；status 是 `{}`；操作 `act`、`sign-in`、`install`。
- **[本机 Agent 沙箱](docs/protocol.md#codaagent-sandbox1)**（宿主登记，不进 `CORE_PROTOCOLS`）：`coda/agent-sandbox@1`（`AGENT_SANDBOX_PROTOCOL`）由出借机本机持有，宿主内置 MCP 和外部插件可同时提供实现。`coda/agent-runtime@1` 保留 `app-sealed`，将 `process-sandbox` 和 `vm` 统一展示为 `os-sandbox`。`init` 仅限持有机本人原生入口。
- **[本机运行时](docs/protocol.md#codaagent-runtime1)**（宿主登记，不进 `CORE_PROTOCOLS`）：[工作环境配方清单](docs/protocol.md#工作环境配方清单)（`schemas/protocol/v1/work-environment-blueprint.json`）、`coda/agent-runtime@1`、本机净室绑定、共用运行时目录字段和 [测试向量](vectors/README.md#agent-runtime)。客户端接入见 [HTTP 契约](client/README.md)。
- **[工作环境](docs/protocol.md#codawork-environment3)**（宿主登记，不进 `CORE_PROTOCOLS`）：`coda/work-environment@3`，机器、分组、目录、无目录环境都是这同一种记录，由宿主持有。下面可以挂别的环境或目录，插件配置往下继承，生效结果由宿主算好给出。
- **[环境](docs/protocol.md#codawork-environment4)**（宿主登记，不进 `CORE_PROTOCOLS`）：`coda/work-environment@4`（`WORK_ENVIRONMENT_V4_PROTOCOL`），新环境界面用的记录：一棵树，每层有自己的实例、开关、参数和说明，会话在它的工作区里开。与 `@3` 各是各的记录，`@3` 不变。类型在 `@coda-console/protocol/types/work-environment-v4`。
- **[流程与流程运行](docs/protocol.md#codaworkflow2-与-codaworkflow-run2)**（宿主登记，不进 `CORE_PROTOCOLS`）：`coda/workflow@2`（`WORKFLOW_V2_PROTOCOL`）、`coda/workflow-run@2`（`WORKFLOW_RUN_V2_PROTOCOL`），按环境说流程和它的运行。按目录说的 `@1` 由宿主自己定义，不在本包里。
- **`coda/resource-grant@1`**（不是核心协议，不在 `CORE_PROTOCOLS` 里，由宿主实现后自己登记）：资源授权（Resource Grant），把一份资源的一项好友共享能力授给经个人证书认证的根身份 `rootAuthor`，正本只在持有机。写操作 `issue`、`update-scope`、`revoke` 不标 `safe`、`idempotent`，按信封的 `requestId` 在持有机的幂等保留窗口内去重：自动重发只限调用方能确认仍在窗口内的短时连接重试；无法确认仍在窗口内（进程重启、离线恢复、跨会话恢复或超窗）时不得自动重发，须先用 `lookup-request` 查回，命中就采用它的 `result` 或 `error`，明确 `not-found` 就进入「结果无法确认」、由用户核对目标实际状态后再决定是否以新的 `requestId` 重新发起，持有机不可达就保持待确认、稍后再查；只读操作 `get`、`list`、`lookup-request`（`safe`）归权限组 `inspect`，`lookup-request` 凭原写请求的 `requestId` 查回结局，不受窗口限制。写操作不进任何权限组。受让方的格式另收群 `group`，目前只保证读得进、留得住，不表示可以放行。
- **[收到的分享](docs/protocol.md#codashare-receiver1)**（宿主登记，不进 `CORE_PROTOCOLS`）：`coda/share-receiver@1`，每台机器一条，列出好友分享来的东西，并按签发人与目标答有效、已停止或从没见过。

统一调用是 `{ record: {kind,id}, operation, input, requestId, parent: {kind,id}, awaited }`，回答恰为 `{ result }` 或 `{ run: {kind,id} }` 之一。同一 `requestId` 重发只做一次（协议可以给写操作声明例外：只在持有机幂等保留窗口内去重，重发边界以那份协议的规范为准，如 `coda/resource-grant@1`）；慢操作返回运行引用，调用方 watch 运行记录取结果，没有推送或回写。

旧 `executor`、`execution` 对象协议与 `@coda-console/protocol/executor` 在 3.0.0 删除；`contributes.executors` 在 5.16.0 删除。
协议大版本、npm 包版本与插件清单 v2 独立演进；不提供旧格式兼容代码。

## 谁在用

- **Coda**：读插件时用它校验清单，再整理成自己的结构；只另看插件身份（ID、设置名在 ID 之下），以及装到一台机器上才知道的（来源、已装插件的冲突）。读流程时用 `readWorkflow` 同时校验方言、值与结构，再编译成引擎需要的数据。
- **coda-plugins 的契约检查包**（`@coda-console/plugin-check`）：在写插件的地方用同一个校验器判清单。

## 版本

Coda 与检查包都钉一个确切版本。对第三方的兼容承诺只覆盖**稳定面**：第三方实际在用的清单键和页面接口，定义在随 npm 包发布的 [`stable/manifest.json`](stable/manifest.json) 与 [`stable/view.json`](stable/view.json)。稳定面只增不减；要改变或删除承诺，先标弃用，保留过渡时间，不能直接移除定义或破坏现有用法。

其余都是**内部面**，不承诺兼容，删改升次版本。包括未列入稳定面的清单键、模块的 `coda` 对象、`CODA_*` 环境变量、Agent 接入协议、协议定义与流程方言，以及 `coda-view://service/…`。新增可选字段、新类型、放宽限制升次版本。主版本只留给稳定面的不兼容改动；按稳定面只增不减的规矩，这不该发生，真要发生须先标弃用、留过渡时间。协议名里的版本（如 `coda/run@1`）与 npm 包版本、schema 的 `$id` 独立。

两份数据各有从 1 起的整数 `revision`。每项清单以 `path` 标识；`.` 分隔固定键，`[]` 表示数组项，`*` 表示插件自行命名的键。例如 `contributes.configuration.properties.*.additionalProperties.properties.*.format`。`values` 是承诺接受的取值，而非完整枚举。页面文件的成员、事件、根类名、CSS 变量分别列出；`open.targets` 只承诺 `{ view, args }`，`toolbar.fields/kinds` 只承诺列出的字段和种类。

三道检查分别守住：

- `scripts/stable-grows.mjs <基线>`：两份数据的旧条目及其取值必须全部保留，有新增时对应文件的 revision 必须增大，不能倒退。基线可为 git 提交、解包目录或 `npm:latest`。PR 和目标分支比较，发布前下载并解包 npm latest 比较；基线还没有 stable 文件时通过。
- `test/stable.test.mjs`：55 条路径仍在 schema 中可达，承诺的取值仍被接受。使用固定样本选择条件分支，支持 `$ref`、`allOf`、`anyOf`、`if/then/else`、`not`、`properties`、`items`、`additionalProperties` 及布尔 schema；未知写法失败，不推测其含义。`agents`、`commands`、`skills` 从各自的业务 schema 起步。
- `test/third-party.test.mjs`：两版 pi、一版 resource-manager 原文与 company 合成样本，分别跑整份清单和每个贡献键的校验，防止样本用到的约束被收紧。不检查磁盘文件与页面桥行为。这个仓库只守页面接口清单只增不减；页面接口的实现在 Coda 的客户端里，这里不核对。

增加稳定面一项时，先补 schema 或页面实现，再把路径、取值或页面条目加进对应 JSON；每加一项，该文件 revision 加一。补充能覆盖新路径和条件分支的测试样本，运行三道检查，并更新次版本与 CHANGELOG。

协议自己的大版本写在协议名里（`coda/run@1`）；同一大版本只加可选字段和新操作，改含义或删东西升大版本，新旧可并存。

3.0.0 删除了 `executor` 与 `execution`；这是不兼容变更，旧代码须改用 `@coda-console/protocol/protocol` 与 `coda/run@1`。

改协议就在这里开 PR，说明写清动了哪个类型、旧插件受不受影响；发布后 Coda 与检查包各自升依赖。

## 发布

`main` 上版本号变了，`publish.yml` 经 npm 可信发布（OIDC）发出去，不存令牌。第一次发布前，维护者要先占名并配置可信发布：

```sh
npm login
node scripts/publish-npm.mjs --bootstrap
gh workflow run publish.yml --repo coda-console/coda-protocol --ref main
```
