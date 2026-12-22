# 客户端与后端的 HTTP 契约

Coda 的客户端（Mac、iPhone 与共用的 Swift 层）只靠这里与后端对话，不读后端源码。这里写的是客户端能观察到的行为：请求怎么发、应答长什么样、出错怎么说、什么条件下能用。后端怎样做到这些，不在这里。

| 文件 | 内容 |
| --- | --- |
| `README.md` | 正文（本文） |
| `http.json` | 操作清单：每个操作的方法、路径、认证、请求与响应的 JSON Schema、错误、版本或能力条件、主库里的实现位置，以及请求/响应样例 |
| `http.schema.json` | `http.json` 本身的形状 |
| `common.schema.json` | 各操作共用的定义：错误体、`readVersion`、`writeVersion`、`requestId`、附件、草稿、列表行、项目条目、写入回执、访客资源消耗回执（待签草稿与签认后的记录） |
| `push-payload.schema.json` | 推送载荷：通知扩展与推送网关共用的字段 |
| `push.json`、`push.schema.json` | 推送载荷的正反样例及其形状 |

所有 schema 都是 JSON Schema draft 2020-12，`$id` 为 `https://coda.pub/client/<文件>`，对应包里的 `client/<文件>`；`http.json` 里的 schema 用这个地址 `$ref` `common.schema.json`。

用法：

- JS：`import http from '@coda-console/protocol/client/http.json' with { type: 'json' };`（导出 `./client/*`）。把四份 `*.schema.json` 加进同一个 Ajv 实例，就能编译 `http.json` 里任一操作的 schema。
- Swift：直接读包里 `client/` 下的 JSON 文件。遇到 `https://coda.pub/client/<文件>#…` 的 `$ref`，读同目录的 `<文件>`。不生成代码。

**共用 schema**　`common.schema.json` 的 `$defs/composerListing` 定义输入框与提交记录的清单。两个区段分别复用 `composerRecords`、`submissionRecords`，单条正本为 `composerRecord`、`submissionRecord`。普通写入回执仍用 `$defs/submission`。客户端可单独分发 `client/`，Swift 只在本目录解析引用。宿主的 work-environment.json 是协议定义，整个文件不能当作 JSON Schema 注册。改协议正本后运行 `node scripts/sync-work-environment.mjs`，从工作环境定义和本机净室绑定同步 `environmentSpec`、`environmentStatus`、`localId`、`agentRef`、`environmentComposer`。同一脚本从 agent-runtime.json 同步 `runtimeChoice` 的 `models`、`defaultModel`、`efforts`。不要手改这些同步字段。`test/work-environment.test.mjs` 对照正本检查一致性。

**来源**：主库 `coda-console/coda` 的提交 `e560ffe52ce8b156f4bc29df88332ac8a23c5add`（当时 `main` 的最新提交）。`http.json` 每个操作的 `source` 列出它在这个提交里的实现与客户端调用点。主库以后改了这里写的行为，先改这里、发版，两端再升依赖。

**自检**：`test/client.test.mjs` 检查每份 schema 本身合法、`http.json` 与 `push.json` 符合各自的 schema；每个操作的 schema 都能编译，每个样例的方法与路径合乎操作，成功样例的查询参数、请求体与应答体符合操作的 schema，失败样例的应答体是共用错误体、且状态码与 `code` 列在该操作的 `errors` 里（操作声明了 `answered` 时，凭那个响应头而不凭状态码判断样例是操作自己的应答还是入口的拒绝），400 以外的失败样例的查询参数与请求体也符合操作的 schema（只有 400 说请求本身不合）；标了 `replays` 的重放样例与原样例请求相同、`operation` 里第一次写入定下的字段相同、整份应答不同；历史页里执行过程摘要的 `data` 正好构成展开它的请求；推送样例符合载荷 schema、编码后不超过 4096 字节，客户端能否认出目标、能否存成回复预览与样例所标相符，反例都不符合。

## 本机无目录工作环境（净室 P2a 1A、1B、2A 与配方一期先行契约）

这是先行约定。上面的来源提交描述原有入口，未实现本节。读端先兼容，再启用生产端。仅当目标后端对当前机主原生客户端声明 `health.workEnvironments: true` 才展示管理和首投入口，换机或重连重新判断。缺省不支持，不靠 Level、路径或空 checkout 猜。首次连接、重新进入选择器、配置成功或提交被拒后刷新列表。

### 管理与选择

`work-environments` 沿用 `POST /v1/calls` 的统一信封，直接发往持有机。记录为 `{kind:"coda/machine@1",id:holder}`，`parent` 是 `{kind:"devices",id:客户端标识}`，`awaited:true`。写入用稳定的 `requestId`，同内容重发去重，换内容冲突。身份来自入口核验，不能只凭 parent 或请求体放行。仅本机机主原生调用，禁止插件、会话、访客、好友和跨机转发。本节操作均不进权限组。

| operation | input | 成功时的 result |
| --- | --- | --- |
| `list-work-environments`（只读） | `{projection?}` | `{environments: environmentRow[]}`，含停用和退役记录。缺省不含成品席位环境，`projection: "use"` 时它们是 `presetEnvironmentRow`，`"manage"` 时是记录真值，见[成品席位使用态](#成品席位使用态) |
| `get-work-environment`（只读） | `{workEnvironment, projection?}` | `environmentRow`；投影同上，缺省单读成品席位环境回 404 |
| `configure-work-environment` | 创建给 `{spec}`，更新给 `{workEnvironment,expectedRevision,spec,status}` | 保存后的 `environmentRow` |

创建由持有机分配新 ID。更新用上次读到的完整 `revision`，不一致回 409 `revision_conflict`，重新读取后由用户决定。更新已退役的环境回 400 `invalid_state`。状态、授权和隔离规则见 [工作环境协议](../docs/protocol.md#codawork-environment1)。

仅在 `health.workEnvironmentPlugins` 为 true 时使用 2A 字段。创建和更新均可附 `secrets` 写入、`clearSecrets` 清除，分别至多 64 项。两组共用唯一地址 `(plugin,key,row,column)`，plugin 必须在本次 spec 中绑定，表格行列同时给出。value 只在写入时传，禁止进入 spec、回包和日志。持有机须按设置定义区分密文与普通 JSON 值。

`environmentRow.pluginConfigurations` 可省略。出现时按回包自身 spec.plugins 的顺序逐项核对 plugin 与完整 source。每项同时提供 properties、required、普通 settings 和 secretFields，密文仅回显 key、可选行列和 set。标准 Schema 的 uniqueItems 只比较完整绑定，收发双方还须按 plugin ID 判重。

可选的 `spec.allowedOperations` 逐项指定本机记录和协议操作，缺省无额外授权。禁授 `coda/*` 和 `remote-exec/machine` 的所有版本。持有机须按 `(protocol, recordId)` 查本机记录（记录实际 `kind` 必须等于 `protocol`）并核对 `operation` 属于该协议已声明的 `operations`，不符则该条授权无效，不得仅凭裸 `recordId` 反查记录绕开禁授协议。

- `workEnvironmentRef` 和 `runtimeRef` 都是 `{kind,holder,id}`。会话首投、会话记录、会话行与推送里的 `workEnvironmentRef` 的 kind 是 `coda/work-environment@1` 或 `@2`，`runtimeRef` 的 kind 固定为 `coda/agent-runtime@1`。除拉取和写入插件环境密文外，本节机器操作的环境引用和 `environmentRow` 只收 `@1`（`workEnvironmentV1Ref`）。两种 ID 和机器 ID 都用小写 UUID。持有机同时持有会话、环境、Agent 和运行时。后端逐一核对，客户端不得在别台机器上按裸 ID 找替代品。
- `environmentRow` 带 `workEnvironment`、记录的 `spec/status/revision`、`workspaceMounted:false`、草稿的 `sideViews` 和 `runtimes`。每项候选给 `agentRef`（实例 URI）、`runtime`（运行时引用）、`title` 和 `available`，不可用时必须有脱敏的 `reason`。只允许选 active 环境中的可用项。候选可分别带 `models`、`defaultModel`、`efforts`，与运行时记录同形，模型可给自己的 efforts。仅当候选可用且 `models` 和 `defaultModel` 均非空时，默认模型必须命中目录中的 id。空串表示没有默认模型，不可用候选可保留与旧目录不匹配的默认值。探测等未就绪状态可给 `models: []` 和 `defaultModel: ""`。候选是当时的投影，提交与恢复时由持有机重验。
- 侧栏以当前环境的 `sideViews`（草稿）或 `views`（会话）为准。条目沿用 `{plugin,id,title,icon?}`，1A 无视图给 `[]`。缺失或不可读不回退全局插件。换环境清掉原选择与视图。

**插件环境锚点**　机主 `health.environmentManager` 报告此持有机的插件环境（`coda/work-environment@2`）开关与本机锚点 `coda/environment-manager@1` 的引用 `{kind, id}`。锚点是本机专有记录，不在 `/v1/resources` 与快照里，只从这里取。客户端按五种状态分流：

| `environmentManager` | 含义 | 客户端 |
| --- | --- | --- |
| 缺省 | 不支持插件环境 | 照旧只用 `@1` |
| `{enabled: false}` | 宿主开关关闭 | 新建空白环境仍走 `configure-work-environment` |
| `{enabled: true}` | 锚点尚未就绪 | 显示「环境暂不可用」 |
| `{enabled: true, record}` | 已就绪 | 对 `record` 调 `list`、`draft`、`save` |
| `{enabled: false, record}` | 开关已关，此前建过环境 | `@2` 只读，只放行 `configure` 停用与 `retire` |

### 插件环境的机器操作

这三个操作由持有机登记。新版宿主与插件都就绪后，原生机主经同一调用信封使用，输入与回包由 `workEnvironmentCallProblem` 核对。

| operation | input | 成功时的 result |
| --- | --- | --- |
| `read-blueprint` | 新导入给 `{source}`（Git 或目录），拉取给 `{workEnvironment,expectedRevision}`（@2） | `{origin,spec,changes}`，只更新本机缓存，不改当前定义。spec 含同一 origin，不含 legacy，交插件 draft，确认后 save，新导入用 disabled |
| `restore-work-environment` | 本人确认后给 `{workEnvironment}`（@1） | 恢复后的 @1 `environmentRow`。仅限生效且未退役的迁移记录，推进来源修订，原 @2 失效 |
| `set-environment-secrets` | `{workEnvironment,plugin,patch}`（@2），只交宿主 | `{}`，不回显。patch 按设置键给非空字符串或 null（清除），表格按行名给 `{".row":行名, 列名:值}`，宿主核对锁定版本与只写字段 |

`changes` 每项带 `change`（added 或 removed），授权带 `grant` 或 `slot` 对象，锁带 `plugin` 和 `source`（换锁先删后增）。解除绑定只用 removed，给字符串 `slot` 或 `presetId`。

### 配方、同步与绑定

仅当持有机声明 `health.workEnvironmentBlueprints: true` 时使用本节操作及记录字段 `role`、`selectionMode`、`origin`、`slots`、`presets`、`defaultPresetId`、`status.sync`，缺省不支持。记录与配方清单的正本见[工作环境协议](../docs/protocol.md#codawork-environment1)和[配方清单](../docs/protocol.md#工作环境配方清单)。

**管理态与使用态**　本节四个操作的回包，以及 list、get 带 `projection: "manage"` 的回包，都是管理态：只给持有机机主原生入口，回包是记录真值，含席位执行绑定 `spec.presets[].binding`（agentRef、model、effort、options）、槽位绑定、来源与同步状态，密文只回 `set`。使用态见下一节[成品席位使用态](#成品席位使用态)，不复用管理态回包。客户端不得把管理态的席位绑定展示给会话使用者，也不得凭 `runtimes` 对 `selectionMode: "preset"` 的环境自由选型首投。`preset` 环境管理行的 `runtimes` 只是绑定席位时可选的本机候选。

| operation | input | 成功时的 result |
| --- | --- | --- |
| `import-work-environment` | `{source}`，`source` 为 `{kind:"git",repo,path,ref}` 或 `{kind:"directory",path}` | 新环境的 `environmentRow`，初态 `disabled` |
| `refresh-work-environment` | `{workEnvironment,expectedRevision}` | 刷新后的 `environmentRow` |
| `approve-work-environment` | `{workEnvironment,expectedRevision,commit}` | 采用候选后的 `environmentRow` |
| `bind-work-environment` | `{workEnvironment,expectedRevision}` 加 `slots`、`presets`、`secrets`、`clearSecrets` 至少一项 | 物化后的 `environmentRow` |

- **导入**　Git 来源读 `repo` 在分支 `ref` 上 `path` 目录下的 `.coda/work-environment.json`，按配方清单校验，解析插件来源锁与角色文件后，再按各插件的设置定义校验（`workEnvironmentBlueprintSettingsProblem`）：配方写死的 settings 与槽位所指字段逐项对照定义，连同列表、表格与列里的字段一起看。凡含 `coda-record`、`coda-model-provider`、`coda-model-url`、`coda-directory`、`coda-agent` 的本机引用字段都不能写死，含 `writeOnly` 的密文字段只能声明为密文槽位，不认值长什么样，写死了一律拒绝导入；定义里没有的键也拒绝。首版设置槽位只能指向 `type: "string"` 且格式为 `coda-record`、`coda-model-provider`、`coda-model-url` 或 `coda-directory`（本机路径）的设置，绑定值是一段文本；指向列表、表格或对象（含 `coda-agent`）设置的槽位一律拒绝，后续再扩。整份配方全部绑定后须放得进一条记录（记录槽位的操作合计至多 32，每个插件固定设置与设置槽位合计至多 64），`workEnvironmentBlueprintProblem` 已检查。校验通过后物化：`origin` 写 `{kind:"git",repo,path,ref}`，`status.sync.commit` 为采用的提交，`approved` 等于这份快照的全部权限需求，即导入视为机主批准首份快照。`directory` 的 `path` 是持有机上的配方根目录绝对路径，只在导入时读一次，物化为 `origin:{kind:"local"}` 的快照，不记路径、不跟踪、不带 `status.sync`。初态都是 `disabled`，机主核对并绑定后用 `configure` 启用。配方无效回 400 `invalid_input`，配方仓不可达回 503 `service_unavailable`。
- **刷新与批准**　refresh 带上次读到的 `expectedRevision`，在有界超时内拉取分支最新提交，提交结果时按这个修订原子比对：修订已变则丢弃结果、不覆盖，回 409 `revision_conflict`。新会话起前的自动拉取同样按读取时的修订比对，过期结果丢弃，会话用当时已采用的快照。权限需求按插件 `(plugin,protocol,operation)` 与记录槽位 `(slot,protocol,operation)` 逐项比对 `status.sync.approved`。不超出就直接采用并重算物化。超出时不采用，写 `candidate:{reason:"needs-approval",commit,checkedAt,requested}`。配方或锁无效写 `invalid`，不可达写 `unreachable`（没有 commit），都回 200。写候选的刷新保留已采用的提交与 spec。浮动更新不得自动扩权，未批准前新会话继续用已采用的快照。权限差异是 `candidate.requested` 减去 `approved`，客户端逐项展示后由机主 approve。approve 只认当前 `needs-approval` 候选的 `commit`，采用后 `approved` 整份替换为候选 `requested`，不与旧上限取并集，候选清除。批准上限只在两处变：导入时等于首份需求，批准时等于所批候选的需求；刷新、绑定、configure 等其余写入一律保留原上限，刷新拉到的需求是上限的子集时直接采用。上限总是一份配方的需求，所以不会超出配方容量能放下的范围。只有 Git 来源可以 refresh 和 approve。新配方按环境统一换代，不保留多代。
- **绑定**　`slots` 每项 `{slot,record}` 绑定记录槽位，record 为 `{recordId,holder?}`，或 `{slot,value}` 给设置槽位填本机记录地址、模型服务或本机路径，null 解绑。holder 是记录的持有机，缺省为本机。首版只接受本机持有的记录，holder 与持有机不同一律拒绝，跨机绑定留待 P2b。`presets` 每项 `{presetId,binding}`，binding 为 `{agentRef,model?,effort?,options?}`，null 解绑。密文槽位与记录槽位是两类，不共用结构：密文槽位不能出现在 `slots` 里，只经 `secrets`、`clearSecrets` 写入，规则同 configure，只回 `set`。持有机物化：记录槽位按其 `operations` 逐项写进 `allowedOperations`，形状仍是 `{protocol,operation,recordId}`，设置槽位写进对应插件 `settings` 的同名键。私有插件授权只在 `plugins[].grants`，不转入 `allowedOperations`。bind 只改被点名的绑定，只重算记录槽位派生的授权：本机手写的 `allowedOperations`、未点名的槽位与席位绑定、`status`（含启停与同步状态）一律保留，只写密文时 spec 与 status 都不变。绑定记录槽位时，派生出的 `{protocol,operation,recordId}` 若已作为手写项存在于当前 `allowedOperations`，拒绝该绑定（400 `invalid_state`），派生项与手写项因此不会重合，解绑只删派生项。本机来源环境经 configure 新增或改绑记录槽位时同一规则：新派生的授权与当前记录的手写项相同也拒绝；要改由槽位管理，先用一次 configure 删掉手写项。Git 与本机来源都可用。
- **Git 来源只读**　`configure-work-environment` 更新 Git 来源环境时 `spec` 必须与当前记录完全相同，只能改 `status.state` 与密文。改配方派生字段，包括经 configure 改槽位或席位绑定，回 400 `invalid_state`。`origin.kind: "git"` 只能由导入产生，configure 创建或改成 Git 来源都拒绝。`origin` 缺省或为 `local` 的环境照旧整份可改，仍须满足槽位物化一致。`status.sync` 由持有机写，configure 请求不收。
- **修订**　configure 更新、refresh、approve、bind 带 `expectedRevision`，不一致回 409 `revision_conflict`。import 由持有机分配 ID。所有调用按 `requestId` 去重。

### 成品席位使用态

仅当持有机向当前机主原生客户端声明 `health.workEnvironmentPresets: true`（本机开关已开）时使用本节，缺省不支持。**不变量**：成品席位（`selectionMode: "preset"`）环境及其会话（含子会话），在下表任何出口、任何客户端版本下，都不出现底层厂商名、`agent`、`agentRef`、`agentImpl`、`agentTarget`、运行时引用（kind 为 `coda/agent-runtime@1` 的对象）、`runtime`、`runtimes`、`nextRuntime`、真实 `model`、`effort`、`mode`、`options`、`settings` 与席位 `binding`（全表 `common.schema.json#/$defs/presetSealedKeys`，任意深度），错误文案也不回显请求值或锁定值。机主看真值只走上一节的管理态。会话一旦按成品席位投影（所属环境为 preset，或曾以席位投递）就不再回到自由选型投影。

**能力协商**

| 读面 | 客户端怎样声明 | 未声明时 |
| --- | --- | --- |
| `list-work-environments`、`get-work-environment` | `input.projection: "use"`；机主管理界面用 `"manage"`（需 `health.workEnvironmentBlueprints`） | list 不含成品席位环境行，自由选型行照现行契约完整返回；get 成品席位环境回 404 `not_found`、`effects: "none"` |
| `snapshot`、`changes` | `listing=3`：第 2 版加成品席位会话的脱敏投影，应答带 `listing: 3` | 第 1、2 版对成品席位会话一律不提：不在 threads、order、removedThreads、unlistedThreads、details、items、removedItems、sections、sectionEntries、records 里；会话转为成品席位时第 1、2 版以 removedThreads 报出 |
| 按会话 ID、输入框或提交身份寻址的其余读取：`thread-detail`、`thread-history`、`thread-history-process`、`thread-item`、`thread-draft-read`、`submission-read`，以及 `/v1/composers/…` 的读取 | 查询参数 `listing=3` | 目标是成品席位会话、它的输入框或提交时回 404 `not_found` |
| 分页：`thread-children`、`thread-archives` | 查询参数 `listing=3`，应答回显 `listing: 3`；客户端核对回显与请求相同（`threadPageProblem`） | 页里不列成品席位会话，应答不带 listing |
| 会话写入口 | 见下文[写入口](#成品席位会话的写入口) | 目标是成品席位会话时回 404 `not_found`，什么也不做 |
| 推送 | `POST /v1/push` 的注册体加 `listing: 3`。注册整份替换，重新注册不带即撤销 | 成品席位会话的通知不发给该设备 |
| `POST /v1/submissions` | 请求本身是席位形态 | 旧形态（带 agent、runtime、nextRuntime 等）一律硬拒，见下文 |

`listing=3` 不由 `health.listing` 宣告，只凭 `health.workEnvironmentPresets`；没有它请求 3 回 400 `invalid_input`。列表版本的其余规则不变：手里列表带 `listing: 3` 时变化轮询与按会话读取都带 `listing=3`，应答的 listing 与手里不同就整份重读，reset 后按第 3 版重读快照。换机、重连或开关关闭后 health 不再声明时，回到第 2 版整份重读。

**旧客户端为何「不出现」而不是中性形态**　① 旧 `environmentRow` 必填 `runtimes`，客户端逐行校验、一行不合格整表拒收；给成品席位环境造一份 runtimes 即泄漏或伪造执行对象，省略则整表同步失败并连累同机自由选型环境。剔除后旧端收到的列表与没有成品席位环境的持有机同形。② 旧 `submissionRecord` 必填 `spec.agent`，旧推送载荷必填 `reply.agent`，成品席位会话没有可放进去的非真值，伪造值还会被旧端当作续投依据。所以会话读面同样剔除。③ 第 1 版「列表里没有就是删了」：旧端从未见过这些会话，剔除不会误删；会话转为成品席位时按删除报给旧端，符合它此后看不到的事实。单读 404 与列表一致，不触发重试。

**使用态行**　`list`、`get` 带 `projection: "use"` 时，自由选型环境照旧给 `environmentRow`，成品席位环境给闭合的 `presetEnvironmentRow`：`workEnvironment`、`revision`、`name`、`status: {state}`、`sideViews`、`selectionMode: "preset"`、`presets[]`、`defaultPresetId`，没有 spec、绑定、插件配置、runtimes 与同步状态。每个席位 `{presetId, title, icon?, summary?, available, reason?}`，不可用时 `reason` 只取两类：`setup-incomplete`（环境尚未完成本机配置：必填槽位或席位未绑定）、`unavailable`（助手当前暂不可用：环境未启用、所绑运行时未就绪或不满足 requires）。环境非 active 时全部席位不可用。具体缺项只在管理态展示。

**提交**　`presetSubmissionRequest`，都不带 `agent`：

- 首投：`composer` 为 `new-work:<holder>:<id>`，`defaultTarget: {kind:"thread", workEnvironment, presetId?, open?}`。环境只有一个席位时可省略 presetId，多席位须显式给出，否则 400。持有机冻结时补出解析到的 presetId 和 open（`frozenPresetEnvironmentTarget`）。
- 续投：`defaultTarget: {kind:"message", thread}`，由会话当前席位解析执行对象。同会话切换显式带 `presetId`，与本条消息原子生效，拒绝不切换，重放不重复切换；不用 `nextRuntime`。
- 记录：`spec.preset: {presetId, title}`（受理时解析的席位与标题）替代 `spec.agent`，`spec.defaultTarget` 与 `status.results[].target` 回显冻结目标，整份没有执行字段。POST 应答、同 requestId 重放与 `GET /v1/submissions/<requestId>?listing=3` 都只返回这个形状。

**硬拒的位置与顺序**　持有机按下面顺序处理 `POST /v1/submissions`：

1. 请求体是不超过 1 MiB 的 JSON 对象（否则照旧 400）。
2. 解析寻址：`composer` 是 `new-work:` 键时取该环境，否则按会话 ID 取会话；`defaultTarget.workEnvironment`、`defaultTarget.thread` 若有也解析。任一指向成品席位环境或会话即进入成品分支。这一步只判断分支，不报错、不回显。
3. 成品分支先按[扫描范围](#执行字段的扫描范围)扫描请求体：正文 `text`、附件 `attachments`、引用 `quotes` 之外，任意深度出现 presetSealedKeys 的键（`agent` 为空对象、`null`、带 `?model=` 查询串的 URI 都算），或运行时引用，即回 400，`error: {code:"invalid_input", reason:"preset_sealed", effects:"none", message:"该助手不接受运行配置参数"}`。不记提交、不查也不占用 requestId、不清草稿、不投递。它早于顶层形状检查和 requestId 冲突检查：同一 requestId 不论此前是否受理过，夹带执行字段都只得到这一个应答，不会变成 409 或重放，也不会经形状错误文案带出字段名或值。
4. 之后照现行第 1 至 4 步：顶层形状、requestId 去重（同内容重放回此刻读出的席位形态记录，换内容回 409 `idempotency_conflict`，文案固定不回显内容）、成品分支的整份形状与语义（席位存在、多席位首投须选席位、续投只发给原会话、环境 active），再受理冻结与投递。成品分支的所有拒绝文案都不含请求值与锁定值。
5. 受理时持有机把席位当时的私密执行绑定冻结在本机私有状态里，不进记录。投递与冷恢复（受理后、投递前重启，或重启后恢复会话执行）都按冻结绑定重验现行准入，且冻结绑定须仍等于席位当前绑定。不满足时该目标 `refused`、`code: "invalid_state"`，message 只用「环境尚未完成本机配置」或「助手当前暂不可用」，不降级为普通启动、不退回自由选型、不改用其他席位、不静默换绑。重放与查回仍是同一条席位形态记录，不新建第二个会话。

### 成品席位会话的写入口

黑盒只保证执行配置不暴露、不被覆盖，不禁止会话控制：用户照样能停下跑偏的助手、回答它弹出的审批卡片。以成品席位会话为目标的写入口分两类：会话控制与管理**允许**，但不收执行字段；发消息的旧路与能改执行配置的入口**拒绝**。

`POST /v1/submissions` 不按 listing 协商，也不收 `listing` 参数：持有机按[硬拒的位置与顺序](#成品席位使用态)解析出目标（输入框、环境或会话）是成品席位后，只看请求体是不是席位形态。请求体在[扫描范围](#执行字段的扫描范围)内夹带执行字段一律硬拒（400 `invalid_input`、`presetRefusal`），这一步早于顶层形状与 requestId 身份检查；席位形态的首投、续投与切换照常受理（见 `http.json` 的「成品席位续投」「成品席位同会话切换席位」样例，都不带 listing）。

下表其余入口在解析出目标会话之后、读请求体与身份（requestId、commandId、fingerprint）之前按 `listing=3` 判断：没带一律 404 `not_found`，什么也不做。带了按类别。`http.json` 里的这些入口在 `operation.preset` 写出按已解析的会话与请求选用的 schema：`refusal`（拒绝入口的一切应答、允许入口夹带执行字段时的应答，复用 `presetStateRefusal`、`presetInputRefusal`）与 `response`（允许入口的成功应答，在路由 schema 之外再合它，复用 `presetSealed`、`presetDraftSaved`）；自由会话与普通参数错误照路由原有的 `response` 与 `errors`。

| 类别 | 入口 | 带 `listing=3` |
| --- | --- | --- |
| 允许 | `thread-draft-save` | 请求体在[扫描范围](#执行字段的扫描范围)内（正文与附件之外）出现执行字段先硬拒：400 `invalid_input`、`presetRefusal`、文案「该助手不接受运行配置参数」，不改草稿；否则照常保存，应答必须是 `presetDraftSaved`（带 `preset`、无执行字段）。两种应答的约束都按已解析的会话与请求选，不看应答自己的 `preset` 或 `reason`（`threadDraftSaveProblem`） |
| 允许 | `thread-stop`、`thread-cancel-preview`、`thread-cancel`、`thread-retry`、`read-marks` | 照常可用。请求体在[扫描范围](#执行字段的扫描范围)内出现执行字段（`agent` 的各种形态与带查询串的 URI、`settings`、`runtime`、`nextRuntime`、`model`、`effort`、`mode`、`options` 等 presetSealedKeys，以及运行时引用）先于形状与身份检查硬拒，应答同上一行（`invalid_input`、`effects: "none"`、固定文案）。成功应答与其他错误任何深度都没有执行字段，带会话的应答以 `preset` 标出席位，`thread-stop` 的成功应答必带 `thread.id` 与 `thread.preset`（`threadWriteProblem`）。`thread-retry` 按会话当前席位重新解析执行对象，并像投递一样重验私密绑定与现行准入，不退回自由选型、不改用其他席位、不静默换绑。`thread-cancel-preview` 是 GET，没有请求体。`read-marks` 一次回执多个会话，按整批判断：批次里有成品席位会话而没带 `listing=3` 时整批 404，夹带执行字段时整批硬拒，都什么也不推进（旧客户端看不到这些会话，合法情况下不会出现前一种） |
| 允许 | 未写进 `http.json` 的：卡片的读、答与忽略（`requests/<requestId>[/dismiss]`），待发送消息的改写、撤回（`messages/<itemId>/edit\|withdraw`），等待项释放（`waits/<id>/release`），循环停止（`loops/<id>/stop`），后台任务停止（`tasks/<id>/stop`），停止目标（`stop-target`），交互草图状态（`messages/<itemId>/visualization/state`），输入框的进出标记（`/v1/composers/<id>/enter\|exit`），回答卡片的推送回复（`push-reply`），以及纯会话管理：置顶、隐藏、折叠、归档、改名、已打开（`pin\|hide\|fold\|archive\|title\|opened`） | 同上一行：[扫描范围](#执行字段的扫描范围)内夹带执行字段即 400 `invalid_input` 硬拒（卡片答复、改写的新正文、草图状态等用户负载不扫），成功应答与其他错误同样不含执行字段 |
| 拒绝 | `thread-message`（旧式发消息） | 400 `invalid_state`，应答为 `presetRefusal`：`reason: "preset_sealed"`、`effects: "none"`、文案固定为「成品席位会话只接受输入框提交」 |
| 拒绝 | 未写进 `http.json` 的：会话 `settings` 中改运行配置的写入，唤醒（`wake`），立即插话（`messages/<itemId>/interject`），`/v1/composers/<id>/values`（写运行模式），发新消息的推送回复（`push-reply`，成品席位会话只经输入框提交），以及其余能改执行配置或另起执行的入口（转发 `forward`、流程 `workflows`、`workflow-runs` 的启动） | 与上一行相同 |

拒绝与硬拒都不读不记请求体，不占用身份，不清草稿，什么也不做，不回显请求值或锁定值。

**出口与脱敏形状**

| 出口 | 成品席位形状 | 防泄漏检查 | 共用反例 |
| --- | --- | --- | --- |
| list、get（use） | `presetEnvironmentRow`，整行（含 sideViews 条目）`presetSealed` | schema 闭合、`workEnvironmentCallProblem` | `presets.leaks.list`、`useGet`、`legacyList` |
| `POST /v1/submissions` 应答、重放 | `spec.preset` 替代 `spec.agent`，目标为 `frozenPresetEnvironmentTarget` 或 `presetMessageTarget`，整份 `presetSealed`；refused 结果的 message 只取 `presetResultMessage` 两条文案 | schema、`submissionRecordProblem` | `leaks.post`、`refused` |
| `submission-read`（listing=3） | 同上 | 同上 | `leaks.get` |
| `snapshot`（含 reset 后重读） | 会话行带 `preset: {presetId, title}`，无 runtime，整行 `presetSealed`；只在 `listing: 3` 的应答里出现，第 1、2 版的 threads 与提交区段不含成品席位行与记录 | schema、`threadRowProblem` | `leaks.snapshot`、`legacySnapshot` |
| `changes`（含子会话） | threads 同上，同样只在 `listing: 3`；items 与 sectionEntries 的条目（会话输入框、提交，按 `spec.thread`；会话输入框的记录键 id 须等于 spec.thread）按所属会话（已知的或本次带 preset 的行）检查，无执行字段 | schema、`threadChangesProblem` | `leaks.changes`、`legacyChanges` |
| `thread-children`、`thread-archives` | 行同上，只在回显 `listing: 3` 的页里 | schema、`threadPageProblem` | `leaks.children`、`archives`、`legacyChildren`、`legacyArchives` |
| `thread-detail` | thread 同上；thread 带 preset 时整份（requests、loops、workflow）无执行字段，由 HTTP schema 直接约束 | schema、`threadDetailProblem` | `leaks.detail` |
| composer 读面 | 环境草稿按环境引用、会话输入框按会话 ID 归属，`modes: []`，无执行字段 | `composerListingProblem`（带 presets 与 threadId） | `leaks.composer`、`invalidComposers` |
| 历史分页、过程展开、单条记录 | 应答带 `preset`，整份（items、data、turns）无执行字段（`presetThreadRead`） | schema、`threadHistoryProblem` | `leaks.history`、`process`、`item` |
| 会话写入口的应答 | `operation.preset`：存草稿为 `presetDraftSaved`，停止、取消、取消预览、重试、已读回执另合 `presetSealed`，停止必带带席位的会话；硬拒与拒绝为 `presetInputRefusal`、`presetStateRefusal`。整份无执行字段 | `threadWriteProblem`（存草稿 `threadDraftSaveProblem`） | `leaks.draft`、`refusal`、`refusalInput`、`invalidDraftSaves`、`invalidWrites` |
| 推送 | `reply.preset` 替代 `reply.agent`，必带 workEnvironment，标题用会话或席位标题，整份 `presetSealed` | schema、`pushPayloadProblem` | `push.json` invalid、`leaks.push` |

### 执行字段的扫描范围

成品分支与允许入口的硬拒（400 `invalid_input`、`presetRefusal`）只看请求里能表达执行配置的位置，不看用户自己写的或选的负载：卡片答复的 `answer.options` 记的是用户勾了哪些选项，正文、附件、草图状态里出现 `model`、`mode` 这样的键也只是内容，扫进去会误拒正常的卡片作答。扫描范围按入口定义为一张**排除路径表**：

- 扫描从请求体根开始，任意深度查 presetSealedKeys 的键与运行时引用（`kind` 为 `coda/agent-runtime@1` 的对象）。只看键名与 `kind`，不看字符串内容；键在即算，`agent` 为空对象、`null`、带 `?model=` 查询串的 URI 都算。
- 碰到该入口所列的 JSON Pointer（相对请求体根）就跳过它的整棵子树。`/*` 表示跳过每个顶层成员的子树，即只看顶层键名（卡片入口用它）。所列之外一律照扫，包括顶层其余键与任何未列出的子树。表里没有的入口没有用户负载，整份照扫。
- 扫描只决定是否硬拒，没命中就照路由原有的顺序往下检查，扫描范围外的负载不会因为同名键得到 `presetRefusal`。只有实际进入形状校验并失败时才回普通 400 `invalid_input`；在那之前的检查照旧先报，例如 `/v1/submissions` 先按 requestId 查身份，同一 requestId 换了内容先回 409 `idempotency_conflict`。
- 表的正本是 `@coda-console/protocol/validate` 导出的 `presetUserPayload`，`presetExecutionFieldsProblem(route, body)` 按它扫描，后端的硬拒与客户端的核对都照它实现。表键是 `http.json` 的 operation id；没写进 `http.json` 的入口，表键是 `/v1/threads/<id>/` 之后去掉 ID 的路径段，输入框入口为 `composer/<动作>`。

| 入口（表键） | 不扫（用户负载） | 照扫 |
| --- | --- | --- |
| `POST /v1/submissions` 成品分支（`submissions`） | `/text`、`/attachments`、`/quotes`（`presetSubmissionRequest` 里只有这三项是用户内容） | 顶层其余键：`requestId`、`composer`、`draftRevision`，以及夹带的 `agent`（含 `agent.settings`）、`runtime`、`model` 等；整个 `defaultTarget`（`workEnvironment`、`presetId`，以及夹带的 `nextRuntime`、`runtime`、`agent`、`model`） |
| `thread-draft-save` | `/text`、`/attachments` | 顶层其余键：`revision`，以及夹带的 `agent`、`settings`、`model` 等 |
| 卡片作答 `POST …/requests/<requestId>`（`requests`） | `/*`：顶层每个成员的子树都不扫，包括卡片答复 `answer` 整棵（卡片 schema 定义的 `content`、`choice`、`options`、`inputs`、`values`、`note` 等）与 `attachments` | 只看顶层键名：`submissionId`、`answer`、`attachments` 之外夹带的 `agent`、`options`、`model` 等即硬拒 |
| 卡片忽略 `POST …/requests/<requestId>/dismiss`（`requests/dismiss`） | `/*` | 只看顶层键名 |
| 推送里回答卡片（`push-reply`） | `/*`，同卡片作答 | 只看顶层键名 |
| 待发送消息改写 `messages/<itemId>/edit`（`messages/edit`） | `/text`（新正文）。改写只收 `text`：请求体只有 `requestId`、`text`、`queueRevision`，不收附件，所以没有附件排除项 | 顶层其余键：`requestId`、`queueRevision` |
| 交互草图状态 `messages/<itemId>/visualization/state`（`messages/visualization/state`） | `/state`（草图状态负载） | 顶层其余键：`path` |
| 卡片读（GET，无请求体），撤回（`messages/withdraw`），等待项释放（`waits/release`），循环停止（`loops/stop`），后台任务停止（`tasks/stop`），停止目标（`stop-target`），`thread-stop`，`thread-cancel`（`fingerprint`），`thread-cancel-preview`（GET），`thread-retry`（`requestId`、`commandId`），`read-marks`（`marks[]` 的 `threadId`、`settledAt`），置顶、隐藏、折叠、归档、改名（`title` 是字符串）、已打开 | 无 | 整份 |
| 输入框进出标记 `/v1/composers/<id>/enter\|exit`（`composer/enter`、`composer/exit`） | 无 | 整份。请求体只有 `mode`，它本身是执行配置位置（输入框模式）；成品席位会话的输入框没有模式（`modes: []`），带 `mode` 的进出标记一律硬拒 |

共用向量见 [`presets.scan`](../vectors/README.md#work-environment)：每个排除路径一条负载里带同名键仍放行的正例（含卡片答复带 `answer.options`），每个表中入口至少一条执行配置位置的反例。

### 首投、续投与读取

1. 首投只走 `submissions`。输入框键为 `new-work:<holder>:<id>`，对应 `coda/composer@1.spec.workEnvironment`，与 `project`、`thread` 互斥。请求的 `agent.agent` 用所选 `coda://agents/<UUID>`，设置仍在 `agent.settings`。默认目标为 `{kind:"thread",workEnvironment,runtime,open?}`，仅请求可省略 open。持有机在冻结并持久化前将缺省值补为 true，保留显式 false。不得带 checkout（含 null）、members、handoffSource、封装、派生或目标级 Agent 覆盖字段，不带 trigger 和 draftRevision。旧 `new:<projectId>` 和 `thread-create` 保持目录语义。
2. 持有机核对草稿键、环境引用、运行时和 Agent 的一致性，禁止命令执行、插件模式、改道及追加目标。身份去重包含环境与所选运行时。没有项目、checkout 或工作树，不创建占位物。续投沿用会话 ID 与 `{kind:"message",thread}`，只发给当前会话，沿用已绑定实例和运行时。拒绝隐式切换。
   - 仅当持有机向机主声明 `health.workEnvironmentSwitching: true` 时，才可在下一条消息的 `defaultTarget` 加 `nextRuntime: runtimeRef`。缺省不支持。用所选本机候选的 `agentRef` 填 `agent.agent`，模型与推理强度放在 `agent.settings`。跨厂商切换和沿用同一运行时换设置都用此形式。持有机核对候选、实例和设置，切换与该消息原子生效，拒绝不切换，重放不重复切换。目录会话和首投禁用 nextRuntime。
   - 目录会话的通用消息目标仍可携带 `run`。请求里的会话 ID 无法表明归属。持有机按既有去重顺序处理新请求，解析输入框与目标会话后，在受理和命令解析前，净室续投只接受 `environmentMessageTarget`。只要显式带 `run`（含 false），返回 HTTP 400、`error.code: "invalid_input"`、`error.effects: "none"`，不记提交、不清草稿、不执行命令。客户端须省略该键。净室续投的 `spec.defaultTarget` 和 `status.results[].target` 同样只含 kind、thread 和请求显式给出的 nextRuntime。
3. POST 应答及 `GET /v1/submissions/<requestId>` 同形。GET 时非机主普通配对设备读取净室提交回 404 `not_found`，受限访客读取他人或不存在的请求 ID 均回 403 `forbidden`。`spec.projectId` 与 `spec.workEnvironment` 恰一，首投 `spec.thread:null`，续投为会话 ID。环境的 `status.results` 至多一项，target 回显冻结目标，每项带同一 `workEnvironment` 和 `workspaceMounted:false`。只有 done 才认 `thread` 和 `views`，用 `(workEnvironment.holder,thread)` 接续，首投成功时严格读取 `status.results[0].target.open`，true 打开，false 不打开。缺失、非布尔或与冻结值不同时拒绝该记录并重读，不能用布尔访问器的缺省值决定是否打开。refused 读 code/message，空结果表示尚未投递完成。重放不得新建第二个会话。首投或续投受理后、投递前环境停用，或切换目标失效（如目标运行时不再就绪），均回 HTTP 200，`status.results[0]` 为 `state:"refused"`、`code:"invalid_state"`、`message`、`inputId:null`，不带结果 thread。
4. 快照、变化的 `threads[]`、归档、子会话分页、详情和普通写入回执的 `thread` 共用 `threadRow`。环境行必须带 `workEnvironment`、`workspaceMounted:false`、`views`，省略 projectId。可选的 `runtime` 表示当前已生效的本机运行时，holder 必须与 workEnvironment 一致。目录行禁带 runtime。详情和普通写入回执顶层 `checkout:null`。目录行可显式给 true。旧行缺信号沿用原目录加载逻辑，缺详情、路径或 checkout 都不能说明无工作区。无目录隐藏目录、文件、Git、工作树与依赖目录的操作。引用与信号矛盾时拒绝按目录处理并重读。
5. 推送回复和卡片的 `reply.projectId` 与 `reply.workEnvironment` 恰一。环境通知须有 `machineID` 且等于 holder，与转发方 serviceID 区分。通知扩展沿用原预览条件，持有机不符不缓存。其他推送不变。支持本节的通知扩展同时跑 `push.json` 的 `valid` 和 `workEnvironments` 两组正例。声明了 `listing: 3` 推送注册的设备另跑 `presets` 组：成品席位会话的回复与卡片带 `reply.preset`、不带 `reply.agent`，回复预览以席位标题代替 Agent。

### 工作环境的语义校验

JS 从 `@coda-console/protocol/validate` 导入下列函数，传 JSON 请求体或成功响应体。通过返回 `null`，失败返回首个问题的文字。Swift 实现同一规则，用[共用反例](../vectors/README.md#work-environment)核对。

**先从原请求、持有机记录或已保存的会话确定归属，再选校验上下文。** 后端返回前、客户端缓存和接续前都要检查。不要根据待验报文是否含 `workEnvironment` 决定是否校验。同一持有机可同时有目录和净室会话，单给 holder 无法识别整组归属被替换。

除本机执行校验和显式切换请求外，省略可信上下文时只做形状检查（含报文内部一致性及已提供字段的对照）。通过不能证明归属。首次发现的行或通知若没有可信归属，先向持有机确认，不能据此把已知净室改为目录或直接接续。显式传入 `workEnvironment` 就要求完整匹配，传 null、undefined 或残缺引用均报错。

**提交与查回**

- `submissionRequestProblem(request, context)` 在身份去重和归属解析后使用。首投传选定的 `{holder, workEnvironment, threadId: null, agentRef, runtime}`，runtime 为运行时引用。普通续投传会话保存的 `{holder, workEnvironment, threadId, agentRef}`。显式切换请求缺可信 workEnvironment 时拒绝。切换时还应传选定候选的 `nextRuntime` 和 `nextAgentRef`。给出 nextRuntime 就核对完整引用，目标缺失该字段也拒绝。目标带 nextRuntime 时用 nextAgentRef 核对新实例，忽略旧 agentRef。消息请求本身不带环境，不能单独用来核准执行。
- `submissionRecordProblem(record, context)` 在 POST 应答传上述同一上下文加 `request`，GET 查回传上述上下文加 `requestId`，保留了原请求时一并传 `request`。按请求身份保存最初的选择或会话绑定，续投两种入口都必须传原会话的 `workEnvironment`。只传 `{request, holder}` 或 `{requestId, holder}` 不足以验证续投归属。即使 results 为空或已拒绝也执行相同检查。缺可信归属时先恢复上下文，校验失败时不接续，向原持有机重读。
- 首投在 `status.results` 为空时尚无会话 ID。轮询或读取未完成首投时不传 `threadId`。按会话读取历史时，带 `threadId` 只接受已成功且 `status.results[0]?.thread === threadId` 的首投。
- 切换 A → B 后，历史 GET 按受理时冻结的 `spec.agent` 和 `spec.defaultTarget` 校验。传 `{holder, workEnvironment, threadId, requestId}`，可附原 `request` 精确比对设置与目标。若指定 `agentRef`，只用于首投和未切换的续投，应取该次受理的实例。切换回执可指定该次的 `nextRuntime`、`nextAgentRef`。不要传当前会话绑定的 `agentRef` 或 `runtime`。同一会话的混合历史清单只传 `{holder, workEnvironment, threadId}`。
- 首投草稿键和冻结目标应与同一环境、本机运行时匹配。续投的 composer、spec.thread、消息目标和成功会话 ID 相同。结果 requestId 等于记录 ID，workEnvironment 与 spec 一致，target 完整回显 defaultTarget。done 不带 code、message，refused 不带 thread、views。
- `composerListingProblem(listing, context)` 接收从清单取出的 `{"coda/composer@1":[…],"coda/submission@1":[…]}`。两键必有，数组可各自为空。未首投时提交数组为空，只有历史提交时输入框数组为空，初始两者皆空也合法。对单一环境清单传 `{holder, workEnvironment}`，同时限定草稿和提交记录。混合清单只传 holder 做整体形状检查，再按各自可信归属分组检查草稿，逐条按上述 POST 或 GET 约定验证提交。不能以当前草稿替代历史会话的归属。

**请求省略值**

| 请求 | 持久化与回显 |
| --- | --- |
| 首投 defaultTarget.open 缺省 true | spec.defaultTarget 和每条结果 target 均用 `frozenEnvironmentTarget`，显式写布尔值。进行中也要先冻结。续投消息不带 open |
| attachments、quotes 可省略 | spec 中分别写出数组，缺省为 `[]`，保留原顺序。给出原请求时一并核对正文、附件、引用与 Agent |
| 续投 draftRevision 可省略 | 属于清草稿条件，不原样回显。status.clearedDraftRevision 必填。未指定、未清除或首投均为 null，成功清除为原版本加一 |
| 创建环境只给 spec | status.state 初始为 active，回包必须显式给当前状态。更新必须给完整 status 和 expectedRevision |

净室禁用 trigger、run、插件模式与追加目标。tell、targets、divert 属于可选的服务端贡献字段，客户端不提交，净室若回显只能为空数组、空数组、false。

**管理、读取与执行**

| 函数 | 可信上下文与核对内容 |
| --- | --- |
| `workEnvironmentCallProblem(request, response, context)` | 列表、创建和导入传 `{holder}`，单读和更新可再传所选 workEnvironment。核对原调用、回包类型、候选持有机和运行时 ID 唯一性，每行另按 `workEnvironmentRecordProblem` 检查。仅在候选可用、模型目录非空且默认模型非空时校验默认模型归属。只验请求可省略 response。首次保存传 fresh:true，重放可能读到后续修订。停用、退役候选不可用且需 reason。configure 更新、bind、refresh、approve 应再传 `current`，即持有机读到或客户端正在编辑的当前行，据此判 Git 来源只读、绑定目标与类型、可批准的候选。fresh 时还核对：批准上限按操作变化（导入等于首份需求，批准等于候选需求，其余保留），写候选的刷新保留已采用的提交与 spec，绑定回包恰为 current 改点名绑定并重算槽位派生授权、status 不变。bind 与 configure 请求带 current 时，还用同一检查拒绝新派生授权与 current 手写授权重合的记录槽位绑定 |
| `workEnvironmentBlueprintProblem(blueprint)` | 配方清单的形状与跨字段规则：插件、槽位、席位 ID 唯一，默认席位存在，free 不带席位、preset 至少一个，席位工具子集只引用已声明的插件与记录槽位，槽位引用的插件存在，同一设置只被一个槽位引用，设置槽位与密文槽位的键不在 settings 写值，settings 不含 UUID、Coda 地址、本机路径或回环地址，全部绑定后记录槽位操作合计不超过 32、每个插件设置键合计不超过 64 |
| `workEnvironmentBlueprintSettingsProblem(blueprint, definitions)` | 先做上一行的检查，再按 definitions（插件 ID → 设置声明，同 `pluginConfigurations[].properties`）核对：写死的键须有定义，且所指字段及其列表、表格、列都不含本机引用格式或 writeOnly；设置槽位须指向本机引用格式的文本设置（列表、表格、对象不行），密文槽位须指向密文字段 |
| `workEnvironmentRecordProblem({spec, status, workEnvironment?}, context)` | 物化记录：与配方共用的声明规则，已绑定记录槽位都物化进 allowedOperations。持有机取 `context.holder`，缺省取行的 `workEnvironment.holder`，已知时拒绝 `record.holder` 与之不同的绑定，两者都没有时不查 holder。Git 来源另要求 allowedOperations 只来自槽位、插件授权不带 recordId、有 status.sync、已采用需求在批准上限内、候选与采用提交不同、needs-approval 确实超出上限。非 Git 来源不能有 status.sync。status 可省略 |
| `threadRowProblem(row, context)`、`threadDetailProblem(detail, context)` | 已知净室必须传 `{holder, workEnvironment, threadId}`。核对行内归属与挂载信号。净室行若有 runtime，须满足 `runtime.holder === workEnvironment.holder`。目录行禁带 runtime，旧目录行仍可缺挂载信号 |
| `pushPayloadProblem(payload, context)` | 已知净室必须传实际目标会话的 `{holder, workEnvironment, threadId}`。核对 machineID 和目标会话（targetThreadID 为空时取 threadID），不使用转发方 serviceID。卡片内保留的 ID、会话和轮次也须一致 |
| 成品席位（以上各函数） | 已知成品席位环境或会话时在上下文加 `presets`（使用态行的全部席位 ID），首投可加选定的 `presetId`。有 `presets` 时：请求先按扫描范围（`presetExecutionFieldsProblem('submissions', …)`）查执行字段，命中即返回固定文案「该助手不接受运行配置参数」，再按席位形态核对（多席位首投须选席位、切换的席位须存在）；提交记录须是 `spec.preset` 形态且席位在其中，`presetId` 只用于首投和未切换的续投；会话行、详情、推送须带 `preset`；清单内任何执行字段都拒绝。上下文带 `agentRef` 的已知自由选型会话遇到席位形态同样拒绝。list、get 按请求的 `projection` 核对回包里成品席位环境的形态 |
| `presetProjectionProblem(value)` | 任意深度出现 presetSealedKeys 的键或运行时引用即返回问题。用于没有行内标记的使用态值，只要已知归属是成品席位会话就检查 |
| `presetUserPayload`、`presetExecutionFieldsProblem(route, body)` | 前者是[执行字段的扫描范围](#执行字段的扫描范围)的排除路径表（表键 → JSON Pointer 数组，表与每个数组都冻结，`presetExecutionFieldsProblem` 直接读这一份）；后者按它扫描请求体，命中返回固定文案「该助手不接受运行配置参数」，否则 null。表里没有的 route 整份扫描 |
| `threadChangesProblem(changes, context)` | 变化应答：形状（含第 1、2 版不得有成品席位行），再按条目归属检查（items 按 threadId，sectionEntries 条目按 spec.thread，会话输入框的 id 与 spec.thread 不同即拒绝）。`context.presetThreads` 是已知成品席位会话 ID，本次带 preset 的行一并计入；已知成品席位会话的行缺 preset、或其条目含执行字段都拒绝 |
| `threadDraftSaveProblem(request, {status, body}, context)` | 存草稿应答。上下文带 `presets`（已解析为成品席位会话）时：请求体在扫描范围内含执行字段，应答必须是 400 `presetRefusal`（invalid_input）；否则 200 必须是 `presetDraftSaved` 且席位在其中、草稿属于 `threadId`，其他错误不得含执行字段。没有 presets 时按原路由 schema |
| `threadWriteProblem(id, request, {status, body}, context)` | `http.json` 里带 `operation.preset` 的写入口（`thread-message`、`thread-draft-save`、`thread-retry`、`thread-cancel-preview`、`thread-cancel`、`thread-stop`、`read-marks`）的应答，request 为所发的 `{query, body}`。上下文带 `presets`（已解析为成品席位会话，或批次里有成品席位会话）时：先看 listing 门禁，没带 `query.listing: "3"` 只能是 404 `not_found`；带了，拒绝入口或请求体在扫描范围内含执行字段时应答必须合 `preset.refusal`，否则 200 须同时合路由 schema 与 `preset.response`，带会话时席位须在环境席位中、会话属于 `threadId`，其他错误不得含执行字段。应答体为 null 等不合形状时返回问题，不抛异常。没有 presets 时按原路由 schema。`threadDraftSaveProblem(request, 应答, context)` 保留 6.60 的写法，等于已带 `listing=3` 的存草稿 |
| `threadPageProblem(id, page, query)` | `thread-children`、`thread-archives` 的一页：形状，且应答的 listing 回显与请求的 `query.listing` 相同 |
| `threadHistoryProblem(id, response, context)` | `thread-history`、`thread-history-process`、`thread-item` 共用：形状（带 preset 时整份无执行字段），已知成品席位会话（上下文带 presets）时必须带 preset |
| `composerListingProblem` 的会话输入框 | 带 `spec.thread` 的会话输入框在上下文给出 `threadId` 时按它核对（`spec.thread` 与 ID 都须等于 threadId），不再按环境引用；首投草稿照旧按环境引用与 `new-work:` 键核对 |
| `workEnvironmentRequirementsProblem(spec, capabilities)` | 对已通过结构校验的环境和运行时能力判定隔离、MCP 重载、系统提示词和两种图片模态，不替代就绪检查 |
| `localSealedExecutionProblem(binding, context)` | 必须传本机读取的 `{holder, environment, runtime, agent}`，缺项报错。环境行带 workEnvironment，原始环境记录带 kind、id。可另传会话保存的 workEnvironment 交叉核对。宿主还须验证来源、实际托管、实例身份和工具裁剪。历史与目录上报按原 schema 读取 |

## 访客授权清单与未迁移行

访客授权并入持有机的资源授权账时单向迁移，迁不过去的行不再放行，由机主在原生客户端查看和处理。

- `access-grants`：回包多一个可选的 `unmigrated`，每行给 `id`（原授权 ID）、`subject`、`projectId`、`agentRef`、`packaged`、`name`、`label`（认出是哪条）、`reason`（为什么没迁）与 `repairable`（能不能修）。没有这个字段就不显示，旧宿主即如此。
- `reason` 只有四种：`id_too_long`、`id_conflict`、`subject_invalid`、`conditions_invalid`。后两种永远只报告；前两种是否可修仍看 `repairable`。
- `access-grant-repair`：`repairable` 的行由本人确认后调 `repair-access-grant`，带 `sourceId` 与读到的 `revision`。确认框写明：好友入口重置为关，已撤销的授权不能修复。成功后重读清单。`revision_conflict` 时重读，由用户再确认。`conflict` 表示访客在同一目标上已有有效授权，不需要修复，不要引导用户撤销。回包丢失时原样重发，即使清单里已没有这一行。

## 连接与认证

客户端手里是一个基地址：本机后端是回环端口 `http://127.0.0.1:<端口>`，经空间节点或状态层转发时可以带路径前缀。产品接口都在 `<基地址>/v1/<路径>`，门房在 `<基地址>/porter/v1/<路径>`，同一个前缀。

- **认证**：每个请求带 `Authorization: Bearer <令牌>`。认不出时怎么回按入口分，每个操作的 `auth` 与 `errors` 写明：
  - `/v1` 的产品接口（`auth: "bearer"`）：缺了或不对回 `401`、`unauthorized`。
  - 门房的状况（`porter-status`，`bearer-optional`）：不带或认不出也答，只给公开部分，从不回 401。
  - 门房的重启（`porter-restart`，`porter-caller`）：认不出调用方（没带令牌、令牌不对、带了 `Origin`）与认出了但不让重启一样回 `403`、`forbidden`，从不回 401。
- **回环入口**：`Host` 必须是 `127.0.0.1:<端口>`，不能带 `Origin`，否则回 `403`、`forbidden`。不启用 CORS。
- **请求头**：`X-Coda-Client` 说这是哪个客户端（Mac 写 `macos:<UUID>`），后端只用它归类网络采样。写请求带 `X-Coda-Request`，值与请求体里的 `requestId` 相同（没有时客户端另生成一个）。带 `Accept-Encoding: gzip` 时，1024 字节以上的 JSON 应答会压缩（`Content-Encoding: gzip`、`Vary: accept-encoding`）。
- **应答头**：JSON 应答是 `Content-Type: application/json`、`Cache-Control: no-store`。每个应答带 `Server-Timing: app;dur=<毫秒>`，是后端自己的处理时间，客户端可以用它把后端慢和路上慢分开。
- **请求体**：JSON 请求体必须是对象，编码后至多 1 MiB，超了或不是合法 JSON 回 `400`、`invalid_input`。请求体在 120 秒内没有新字节就停止接收，回 `409` 并断开连接。不是 JSON 的请求只有上传附件、上传预览图、上传 Blob 内容与记录的流（见下文）。
- **超时**：客户端对变化轮询用 30 秒（后端 20 秒内必答），对其他请求用 75 秒。门房的状况用 3 秒，请求重启用 10 秒。

## 错误

非 2xx 的应答体都是同一种（`common.schema.json#/$defs/errorBody`）：

```json
{ "error": { "code": "not_found", "message": "会话不存在" } }
```

- `code` 是稳定的机器可读代码，客户端按它分支；`message` 给人看，至多 4096 个字符，不要按它分支。
- `effects`（可选）：要做的事做了多少。`none` 什么也没做，可以放心重发；`some` 做了一部分；`unknown` 不知道。没有这个字段时不作承诺。
- `retryAfterMs`（可选）：建议至少等多少毫秒再问。

状态码由 `code` 决定：

| 状态码 | 什么时候 |
| --- | --- |
| 400 | `code` 以 `invalid` 开头：`invalid_input`、`invalid_state`、`invalid_directory` 等 |
| 401 | `unauthorized`：`/v1` 的令牌缺了或不对（门房从不回 401） |
| 403 | `forbidden`：只在入口直接拒绝时（回环入口的 Host 或 Origin 不对、用插件的令牌访问别的插件、门房认不出或不让这个调用方重启） |
| 404 | `not_found`：路由不存在，或要的对象不存在 |
| 405 | `method_not_allowed`：带 `Allow` 响应头 |
| 413 | `payload_too_large` |
| 429 | `resource_busy`：读文件的并发名额已满（旧的整份读文件接口）；门房的 `rate_limited` |
| 503 | `service_unavailable`：后端暂时不能答。后端不在时门房代答的 503 带响应头 `X-Coda-Porter` 与 `error.reason` |
| 409 | 其余所有 `code`：`idempotency_conflict`、`history_changed`、`plan_changed`、`operation_busy`，以及业务里说的 `forbidden` 等 |
| 500 | `internal_error`：没有预料到的失败 |

注意：业务判断里的「不允许」（如插件按它的 `uses` 不能开某条流）以 `code: "forbidden"` 回，状态码却是 409；只看状态码 403 来判断「凭据被拒」，不要看 `code`。

## 三种版本

| 版本 | 在哪里 | 什么时候变 | 客户端怎么判断 |
| --- | --- | --- | --- |
| 插件 API Level | 快照的 `apiLevel`（整数，这个提交里是 61） | 后端给插件、页面或客户端加了按 Level 区分的能力时加一 | 读快照的 `apiLevel`；没有这个字段的后端低于任何有它的后端。例：会话 `file` 流的 `item` 参数要 Level ≥ 45 |
| HTTP `/v1` | 路径前缀；门房另有 `porter.protocol`（现在是 1） | 不随功能变：`/v1` 之内只加路由、加可选参数和应答字段，不改已有的含义 | 新能力看 `health` 的字段（`immediateChanges`、`listing`、`ephemeralCompositions`、`workEnvironments`、`workEnvironmentPlugins`、`workEnvironmentSwitching`、`workEnvironmentBlueprints`、`workEnvironmentPresets`、`environmentManager`）或快照的 `apiLevel`；旧后端没有的路由回 404 `not_found`，客户端把它当作「不支持」，不当作断线 |
| 列表版本 | `health.listing`；快照与变化应答的 `listing` | 列表的形状改了才加（第 2 版去掉厚字段、只列首屏的行；第 3 版另加成品席位会话的脱敏投影） | `health.listing >= 2` 才请求 `listing=2`；`health.workEnvironmentPresets` 为 true 才请求 `listing=3`；手里列表带 `listing: 2` 或 `3` 时变化轮询也带同一版本；应答的 `listing` 与手里的不同就整份重读 |

三者各自独立：API Level 变了列表版本不一定变，列表版本只在 `/v1` 里协商。

## 列表：epoch、revision、条目游标

- `epoch`：后端这一次运行的标识。后端重启就换一个。只做相等比较。
- `revision`：列表的版本号，同一 `epoch` 内只增不减；第 1 版和第 2 版用同一个数。
- `itemCursor`：会话记录写入日志的游标，同一 `epoch` 内只增不减；变化流从它之后补发各会话新写的记录。

**列表版本协商**（`snapshot`）：不带参数是第 1 版，列出所有还在的会话，「列表里没有」就是删了。带 `listing=2` 是第 2 版：行的顺序同第 1 版，但只列首屏要的行（未归档的会话；进行中或待用户处理的流程步骤会话；活动时间在最近 24 小时内的归档组；以及这些行一路向上的上级会话），每行去掉只在打开会话时才用的厚字段，可能多 `childCount`；列表旁的区段去掉声明为不进列表的 kind（如 `coda/composer@1`、`coda/submission@1`）。带 `listing=3` 是第 3 版：第 2 版加上成品席位会话的脱敏投影（见[成品席位使用态](#成品席位使用态)），第 1、2 版不提成品席位会话。`listing` 不是 1、2、3，或没有 `health.workEnvironmentPresets` 却请求 3，回 400。

第 2 版里「列表里没有」不等于删了。删除只认两种信号：变化应答的 `removedThreads`，或按 ID 读详情（`thread-detail`）得到 404、`not_found`。

第 1 版快照中的 `coda/composer@1` 和 `coda/submission@1` 区段是完整记录数组。增量的 `sectionEntries` 只含发生变化的区段，先按 id 合并 entries 和 order。未返回的区段保持原值。第 2 版 `records` 只给变动 ID，不能直接当作记录数组校验。

**整份重读的条件**：冷启动（手里没有列表）；`epoch` 变了；变化应答带 `reset`；变化应答的 `listing` 与手里列表的不同；增量套不上手里的列表；后端不支持变化流（应答里没有任何增量字段，而 `revision` 变了）。整份重读之后：`epoch` 没变时保留手里的条目游标（同一次运行里，变化流还会补发游标之后的记录）；`epoch` 变了或还没有游标时改用快照的 `itemCursor`。

**归档与子会话**：第 2 版只保留近期的归档。更早的归档按页读 `thread-archives`；一个会话下面收起来的子会话按页读 `thread-children`。两者的 `cursor` 都是后端给的不透明字符串，原样带回；`limit=0` 是计数。

## 变化流（`changes`）

`GET /v1/changes?stream=1&epoch=<epoch>&after=<revision>&items=<itemCursor>[&listing=2][&draftThread=<会话>&draftAfter=<草稿版本>]` 是带增量结果的长轮询。客户端的请求参数跟着手里的列表走：`epoch`、`revision` 取自列表，`items` 是客户端自己持有的条目游标（还没有时写 `-1`），列表带 `listing: 2` 才带 `listing=2`。

**什么时候回答**：

- 立即回答：`wait=0`；`epoch` 与后端当前的不同；带 `stream=1` 时已经有客户端能拿到的变化（不带时 `after` 已不等于当前 `revision`）；草稿版本已经不等于 `draftAfter`。
- 否则最多等 20 秒，期间有客户端能拿到的变化、或订阅的草稿变了就提前回答。只推进版本、客户端什么也拿不到的变化不叫醒它；等满 20 秒时以当时的版本回答，这时的应答可能只有 `revision` 与 `itemCursor` 前进、各列表都空。
- 客户端 30 秒拿不到回答就当作连接坏了。

**应答**（`http.json` 里 `changes` 的 schema）：总有 `epoch`、`revision`；第 2 版带 `listing: 2`；订阅草稿时带 `draftRevision`。带 `stream=1` 时：

- `epoch` 不同，或 `after` 不在这次运行的范围里：`reset: true`，整份重读快照。
- 否则是增量：`threads`（`after` 之后变过的行，整行）、`removedThreads`（已删除）、`unlistedThreads`（只在第 2 版：退出列表、会话还在）、`order`（顺序变了时的完整 ID 顺序）、`sections`（变过的区段，整份）、`sectionEntries`（逐条比较的区段，`entries` 是变过的条目，列出哪些或顺序变了时 `order` 给完整的键顺序。流程运行按 `runId`，协议记录按 `id`）。第 2 版另有 `records`（不进列表的 kind 里变过的记录 ID）与 `runDetails`（列表条目没变、运行本身变了的运行 ID）。`details` 是详情可能变了、行却没变的会话 ID。
- 记录：`items`（游标之后各会话写过的对话记录，工具调用只带卡片字段，`detailOmitted: true`，全文用 `thread-item` 读）、`removedItems`、`itemCursor`。一次最多 2000 条写入记录，还有剩余时带 `itemsMore: true`，客户端接着再问。游标早于后端还保留的写入记录时带 `itemsReset: true` 与新的 `itemCursor`：打开着的会话重读历史，游标改用这个值。

没有的列表字段当作空。不带 `stream=1` 的旧用法只回 `epoch` 与 `revision`（及 `listing`、`draftRevision`），客户端自己重读。

**客户端怎么处理一次应答**（Swift 共用实现是 `ChangeStream.poll`）：

1. 应答没有 `epoch`、`epoch` 与手里列表的不同、带 `reset`，或 `listing` 与手里列表的不同：整份重读。
2. 应答里没有任何增量字段（旧后端只通知）：`revision` 与手里的相同就什么也不做，否则整份重读。
3. 应答的 `revision` 比手里列表的旧（整份重读已在轮询期间落地）：什么也不做，下一次轮询从新列表接着问。
4. `revision` 没变、条目游标也没动：什么也不做。
5. 其余：把增量套到手里的列表上，套不上就整份重读。套上后列表的 `revision`、`itemCursor` 换成应答的；客户端持有的条目游标只在它仍是发出这次轮询时的那个值时才前进。

然后立即发下一次轮询。

**断线重连**：只有变化轮询与连接过程本身的失败才算断线；其他读取、写入失败各自重试，不触发重连。重连时先问 `health`：手里有列表与 `revision`、`health.epoch` 与列表的相同、`health.listing` 与列表的版本相同、`serviceID` 已核对、且 `health.immediateChanges` 为 true 时，只发一次带 `wait=0` 的追赶请求（其余参数同长轮询），结果按上面同样处理：有变化就套上，没有变化列表已是最新，要求整份重读才读快照；随后回到长轮询。否则读整份快照。后端不带 `immediateChanges` 时不要靠超时去猜它是否支持。

**epoch 变了**：后端重启过。手里的 `revision`、条目游标、选项的修订号都作废：整份读快照、改用快照的 `itemCursor`，打开着的会话重读详情与历史，选项按 `GET /v1/options` 不带 `since` 读整份。

**草稿订阅**：带 `draftThread` 与 `draftAfter` 时，这个会话的草稿版本不等于 `draftAfter` 也会叫醒轮询，应答带 `draftRevision`。草稿变化不推进全局 `revision`。

## 会话详情与历史

- **详情**（`thread-detail`）：`GET /v1/threads/<id>`。第 2 版列表不列的会话照样读得到；404 `not_found` 是会话已删除。`thread.settledAt` 是已读回执用的版本，`thread.historyVersion` 是当前的历史版本。
- **读版本**：详情与历史页（`thread-history`）都带 `readVersion { epoch, revision, itemCursor }`，是读出时列表的位置。`epoch` 与客户端跟随的不同的读取不接纳。
- **会话视图**：`history?view=conversation`。`before`、`after`、`around` 三选一：`before` 往更早翻，游标是条目的起始 `seq`；`after` 往更新翻，游标是条目覆盖的最后 `seq`（摘要取 `data.lastSeq`）；`around` 读目标 `seq` 所在条目及前后各约半页，同时给 `nextBefore` 与 `nextAfter`。读到最新一条的页没有 `nextAfter`（为 null 或不带）。页边界只落在条目之间，不切开摘要。`limit` 为 1–200，默认 50。
- **历史版本**：会话视图的应答带 `historyVersion`。续页时带上第一页的 `historyVersion`，历史被改写过就回 409 `history_changed`，从最新页重读。
- **执行过程摘要**：会话视图里一段连续的工具调用折成一条 `kind: "process_summary"`（`id` 为 `process:<第一条的 ID>`，`data` 里有 `startItemId`、`firstSeq`、`lastSeq`、`itemCount` 等计数、`historyVersion` 与 `revision`；`revision` 是覆盖的记录的 SHA-256，64 位小写十六进制）。点开时读 `thread-history-process`：路径带 `startItemId`，查询带 `historyVersion`、`lastSeq`、`revision`，都原样取自这条摘要；摘要变了回 409 `history_changed`。
- **原始历史**：不带 `view` 时按 `seq` 只能往更早翻（只收 `before`、`limit`）。带 `task=<任务记录 ID>` 只读这个原生子 Agent 的过程。
- **一条记录的全文**：`thread-item`。

## 写操作：身份、重放与回执

- **身份**：会产生效果的写入（新建会话、发消息等）带客户端生成的 `requestId`（至多 100 个字符）。同一身份、同一内容再发一次，不再做一遍；同一身份换了内容，回 409 `idempotency_conflict`。所以结果不明（超时、断线）时用原来的身份原样重发。`POST /v1/threads` 先按形状校验、再查身份：形状不合的请求回 400，不论身份用没用过；`POST /v1/submissions`（`submissions`）的顺序不同：顶层不合（多出不认识的字段、`requestId` 不对）回 400，然后先查身份：同一身份换了内容回 409，此时 `defaultTarget` 不看，`kind` 改成不认识的值也先回 409，同一内容回此刻读出的记录；身份没用过才检查整份提交的形状（400）并受理，受理后逐个目标投递，目标自己的不合（如 `worktree` 缺 `baseRef`）是 200 应答里那一条 `refused` 的结果，不是 400。
- **回执**：发消息、新建会话、重试准备都回写入回执（`common.schema.json#/$defs/submission`）：`operation`（`requestId`、`threadId`、`inputId`、`stage`、`clearedDraftRevision`）、`thread`、`input`、`checkout`，发消息时另有 `draft`。每次应答（包括重放）都按应答时的状态重新读出：重放回的不是第一次的整份回执，`stage` 可能已推进，`draft` 是此刻的草稿（另一台设备之后存的新草稿也在里面）。第一次写入定下、重放不变的只有 `operation` 的 `requestId`、`threadId`、`inputId` 与 `clearedDraftRevision`。客户端不要缓存回执，也不要断言两次应答整份相等。
- **输入框提交与匿名临时组合**（`submissions`）：`POST /v1/submissions` 的请求体与 `POST /v1/threads` 不同（身份是 `requestId`，输入框是 `composer`：`new:<projectId>`、工作环境草稿或会话 ID，Agent 在 `agent`，发往哪里在 `defaultTarget`），应答是 `coda/submission@1` 记录，不是上面的写入回执：受理后每个目标的成败在 `status.results` 里，某个目标被拒时整份仍是 200、那一条 `state` 为 `refused`；记录里每个目标（`spec.defaultTarget`、`spec.targets[]`、`status.results[].target`）都带可选布尔 `open`，客户端读 `results[].target.open` 决定是否打开建出的新会话。受限访客（有项目授权）提交时，受理前先受 403 限制：不能带 `trigger`、非空 `attachments`，不能写 `defaultTarget.run`（`false` 也不行），目标只能是被授权项目的新会话或自己会话的消息。新建会话的默认目标（`kind` 为 `thread`）可以带 `members`：至少 2 个互异的、本机已登记的项目 ID，后端现场合成一个匿名临时组合，新会话落在其中；成员没有主次，顺序不影响语义，同一 `requestId` 下成员集合相同、顺序不同视为同一内容，集合不同回 409 `idempotency_conflict`；`checkout` 与 `handoffSource` 在带 `members` 时不接受（后端固定以受管本地入口走新工作副本），声明 `ephemeralCompositions: true` 的后端也不接受受限访客带 `members`（403）。不带 `members` 时 `checkout` 受理只按形状收，各 `kind` 的要求（`worktree` 要 `baseRef` 等）到投递才查。只有 `health.ephemeralCompositions` 为 `true` 的后端才认 `members`，旧后端没有它：客户端不展示多选组合入口。合成出的项目在快照与变化的 `projects` 条目里带 `ephemeral: true`（普通项目省略或为 `false`，旧数据缺省按 `false`），条目的其余字段与普通项目一样。
- **发消息清草稿**：带 `draftRevision` 发消息时，以下都满足才在同一事务里清掉草稿：服务端草稿的当前版本正好等于 `draftRevision`；草稿文字与消息文字去掉首尾空白后相同；草稿附件的 ID 与消息的 `attachments` 相同、顺序一致。清掉时 `clearedDraftRevision` 是清除后的版本（`draftRevision + 1`）。不满足时消息照样发送成功，草稿不动，`clearedDraftRevision` 为 null：比如另一台设备把草稿改掉又改回同样的内容，版本已经前进，用旧版本发出的消息不清草稿。
- **写版本**：路径以 `/v1/threads`、`/v1/projects`、`/v1/plugins`、`/v1/machine` 开头的 POST，只要应答是对象，就带 `writeVersion { epoch, revision }`：本机列表到达这个版本时已含这次写入的效果，客户端的本地预期由列表接替，不必整份重读。没带的（旧后端）由确认之后发出的读取接替。
- **草稿**（`thread-draft-read`、`thread-draft-save`）：存草稿带基于的 `revision`。内容与服务端相同算成功；版本不对且内容不同时不覆盖，仍回 200，带当前草稿与 `conflict: true`。
- **重试**：准备失败、确认还没投递给 Agent 的写入，用 `thread-retry` 重试。请求里两个身份各管一件事：`requestId` 选中那次失败的写入（原来的 `requestId`），不是这次重试的身份；`commandId` 是这一次重试的身份，客户端在用户决定重试时生成一次并存下，这次重试的每一次投递都带同一个 `commandId` 原样重发。同一 `commandId` 再到达时不再重试，回此刻的回执；同一 `commandId` 用在别的会话或别的 `requestId` 上回 409 `idempotency_conflict`。用户再决定重试一次时生成新的 `commandId`。不带 `commandId` 时每次到达都是新的重试：第一次已执行而回执丢了，只带 `requestId` 重发可能回 409 `unsafe_retry`，准备又失败了还会再重试一遍，所以客户端总要带它。
- **取消**：先读 `thread-cancel-preview` 拿到计划与 `fingerprint`，再 `thread-cancel` 带上它；计划变了回 409 `plan_changed`，什么也不做；相同就在后台执行、立即回答。**停止**（`thread-stop`）停整个会话，用户排着、随之取消的消息回到草稿。

## 附件与文件

- **上传**（`upload`）：`POST /v1/uploads?name=<文件名>[&mime=&width=&height=&duration=&thumb=]`，请求体就是文件字节（`application/octet-stream`），上限 100 MB，空文件拒绝。查询值只有字母和数字保持原样，其余都百分号编码（解析器把 `+` 当空格）。回执 `{ id, name, size, … }` 的 `id` 用在草稿、消息与新建会话的 `attachments` 里，一条消息至多 20 个。图片与视频随后可以补一张 JPEG 预览（`upload-preview`）。
- **读回附件**（`upload-read`、`upload-preview-read`）：`GET /v1/uploads/<id>` 与 `GET /v1/uploads/<id>/preview`，只收 GET，支持单段 `Range`（200、206，超出末尾 416），同一 ID 下不变，可长期缓存。附件的 `Content-Type` 是上传时给的 `mime`（没给为 `application/octet-stream`），预览图是 `image/jpeg`。
- **记录的流**（`record-stream`）：`/v1/records/<kind…>/<id>/streams/<name>[/<路径>][?<参数>]`，任何方法都进这个入口，一次交换一条流。`kind` 以主版本结尾（如 `coda/thread@1`），其中的 `/` 可以原样写成几段，也可以编码在一段里；`id`、`name` 各一段，按 URL 编码；路径里不能有 `.` 或 `..` 段。请求体只随 POST 送。流名后面可以接 `/<路径>`，原样交给流（如 `friends/session-share@1` 的 `read/status`）。流自己的应答可以是任何状态码，都带 `X-Coda-Stream: answered`，`Content-Type` 是流给的（没给为 `application/octet-stream`）；凭这个头、不凭状态码把流自己回的状态和入口的拒绝分开。入口在开始写字节之前的拒绝不带这个头，应答是普通的 JSON 错误体；开始之后出错，连接断开。
  - 会话机器上的文件：`/v1/records/coda/thread@1/<会话>/streams/file?path=<路径>[&item=<条目>]`，相对路径按会话工作目录补全；`item` 是提到这个文件的回复、步骤或任务，需要 API Level ≥ 45。
  - 机器上的文件：`/v1/records/coda/machine@1/<机器 ID>/streams/file?path=<绝对路径>`。
  - 两种 `file` 流都支持单段 `Range`（200、206，超出末尾 416），不设大小上限；不是普通文件回 400，不存在或读不了回 404。
- **Blob 指针**（`blob-read`）：`/v1/blobs/<owner>/<path>`，可经空间里任何一台的连接读；`path` 的种类由本包的 `parseBlobPath`（`@coda-console/protocol/blob`）判定。只收 GET 与 HEAD（HEAD 只回头），`Content-Type` 是内容自己的媒体类型；插件服务的那种由服务自己回答。
- **上传 Blob 内容**（`blob-upload`）：`POST /v1/blobs/content`，请求体就是内容的字节（不是 JSON，可带 `Content-Length` 整份发，也可分块发；客户端整份发），`Content-Type` 是内容的媒体类型，不带查询串。可选的 `X-Coda-Content-SHA256`（64 位小写十六进制）是内容必须有的摘要，不符回 400、不保存。单份至多 5 MiB：声明的长度超了在读请求体之前就回 413，没声明的读到超出时回 413 并断开连接。回 `{ owner, path: "content/<sha256>", size, mime, sha256 }`，即指向这份内容的 Blob 指针，之后经 `blob-read` 读；同一份内容只存一次，再传回第一次存的 `mime`。这台后端不收内容时回 404。
- **旧的整份读文件**（`thread-file-legacy`，以及同形的 `POST /v1/files`）：base64 整份返回、上限 20 MiB、两个并发名额（满了回 429）。将退役，由上面的 `file` 流取代，新代码不要再用。

## 上报本机协议（`client-protocols`）

客户端在这台设备上提供一组本机协议（如 `coda/view-host@1`、`coda/space-admin@1`），由它们的提供方在设备上执行。每端把自己真正登记了提供方的操作经 `POST /v1/client-protocols` 告诉它连着的每台后端，供控制面列出。

- **身份**：`clientId` 是这个客户端在后端那里的身份，跨启动不变（iPhone 是 `ios:<UUID>`，Mac 是 `macos:<UUID>`）；`platform` 是 `Mac` 或 `iPhone`；`name` 是设备名（可选，按码点至多 128 个字符）。
- **声明内容**：`protocols` 至多 32 个，每个 `{ kind, title?, description?, operations }`；操作至多 64 个，每个 `{ name, description?, sensitivity, input, result?, platforms? }`。`sensitivity` 为 `presence` 的要本人在场确认。`input` 必须是对象的 JSON Schema，有文字返回值时 `result` 是 `{ type: "object", properties: { output: { type: "string" } }, required: ["output"] }`。后端注册过的协议不能由客户端上报。
- **更新语义**：一次上报整份替换这个 `clientId` 之前说的；内容没变时后端什么也不改。回 `{ ok: true, protocols: <个数> }`。被拒时 `effects: "none"`，之前说的保留。客户端按后端记下报过的内容，没变的不重报；失败（旧后端回 404、网断了）等下一次提供方变化或重连再报。

## 门房（`porter-status`、`porter-restart`）

门房在后端前面拿着入口，后端重启、没起来或卡住时也答话。它自己回答的只有 `/porter/v1/` 下的两个接口，从不转给后端；它的每个回答都带响应头 `X-Coda-Porter: 1`。

- **有没有门房**凭响应头，不凭状态码：带头就是有。没有门房的旧后端对 `/porter/v1/status` 回 404 且不带头；节点或状态层自己的 404、502、503 也不带头。所以只有连接本身连着、回了不带头的 404，才能记作「没有门房」。超时和断开什么也不说明。
- **状况**：认出调用方时回 `porter`、`backend`、`machine`、`recent`、`caller`；认不出时只回 `porter` 与 `backend` 的 `state`、`since`。`backend.state` 取 `ready`、`busy`、`starting`、`restarting`、`absent`，不认识的值按正常处理。`waitingMs` 是后端多久没回答了。
- **后端不在时转发的请求**：门房代答 `503`、`code: "service_unavailable"`，带 `X-Coda-Porter` 与 `error.reason`（`backend_starting`、`backend_restarting`、`backend_unavailable`、`forwards_full`）。客户端按断线重连处理，不当作凭据被拒。
- **请求重启**：`POST /porter/v1/restart`，只有状况里带 `caller`（`local`、`device`、`space`）的调用方能请求。`202 { accepted: true }` 是接受；`403` 是认不出调用方（没带令牌、令牌不对、带了 `Origin`）或不让它重启，从不回 401，客户端不要当作凭据被拒；`429` 刚请求过；`409` 管理进程拒绝（`code`、`message` 照它说的）；`503` 管理进程没有回答。接受之后读到 `backend.state` 为 `ready` 且 `pid` 变了，才算重启完成。

## 访客资源消耗签认回执（`usage-receipt-submit`）

提供机按访客与托管资源的消耗，每天一份、每个访客一条 `coda/resource-usage` 回执（`id` 为 `<providerSourceId>/<YYYY-MM-DD>`，正文按 UTC 日、应用、模型分 30 分钟槽记 token）。这份回执要由访客本人签认，客户端的流程是：

- **读草稿**：受限访客在提供机有待签草稿时，`snapshot` 与 `changes` 的应答带可选的 `pendingUsageReceipts`（草稿数组，未签名，不带 `sig` 与 `cert`）。没有待签草稿或旧后端时省略这个字段，旧客户端忽略它。
- **静默根签**：客户端用访客的根私钥对草稿签名（Accord 记录，只有 `sig`，不带 `cert`、不接受代签），不需要用户操作。
- **交回**：`POST /v1/usage/receipts`，请求体 `{ record }`。提供机按顺序检查：认证（401、403：人证主体须等于 `record.author`）→ 形状与 Ed25519 根签（400，禁带 `cert`，`id` 与 `body.provider`、`body.day` 相符）→ 先查是否已收过同一 `(author, id, version)`：收过且正文与签名一致回 `200 duplicate`（幂等，不再落一遍，即使待签草稿已推进到更高版本），收过同一键但正文或签名不同的另一份有效签认回 `409 receipt_stale` → 没收过的首次提交才核对当前待签草稿，过期或 `id`、`version`、`body` 不一致回 `409 receipt_stale`；都过了回 `accepted`。`id` 的格式是 `<providerSourceId>/<YYYY-MM-DD>`（provider 不含 `/` 与 NUL），长度上限是 UTF-8 至多 256 字节：schema 的 `maxLength` 数的是字符，只是粗筛，后端与客户端都要另按字节数执行。
- **10 分钟节拍**：同一 `(author, kind, id)` 随提供机约 10 分钟一次的节拍递增 `version` 覆盖，当天内客户端每次读到更高的 `version` 就重新签认。草稿过期或正文变了回 409 `receipt_stale`：重新读 `snapshot` 或 `changes` 拿最新草稿再签。
- **双落点公布**：签认后的回执由客户端先后落到两处：先经 `POST /v1/usage/receipts` 交回提供机（验签入库，返回 `accepted` 或 `duplicate`）；提供机确认后，客户端再把同一份已签记录经 Accord 记录发布接口（`POST /v1/accord/records`）公布到访客本人节点。提供机不能越权写入访客节点，也不代发；离线时由客户端补发。
- **兼容**：全部为可选内容。旧后端不带 `pendingUsageReceipts`，旧客户端忽略它，不改变任何已有操作的读法。

## 推送载荷

后端直连 APNs 与经推送网关发出的是同一种载荷（`push-payload.schema.json`）。顶层是身份字段，`reply` 是回复或卡片的元数据（不含正文），正文只在 `aps.alert.body` 里。整个载荷编码后至多 4096 字节，放不下时截短正文与卡片内容，并置 `reply.truncated: true`。

| 字段 | 含义 |
| --- | --- |
| `serviceID` | 发出这条通知的后端 |
| `machineID` | 会话（或运行、机器、外部会话）所属的机器，可以与转发它的后端不同。没有它的旧载荷与网关的验证通知不能当作会话打开 |
| `threadID` | 通知归在哪里：会话通知是根会话 ID（已读回执记在它上面）；运行提醒是 `runId`；机器状况是 `machine-<类型>`；外部会话是 `session-<序号>`（只作分组用，不要解析）。只含字母、数字、`_`、`-`，至多 128 个字符 |
| `settledAt` | 这条通知对应的落定版本，正整数（毫秒） |
| `reply` | `null`；一轮结束的最后一条回复（没有 `kind`，`seq` ≥ 1、`turnId` 非空）；等用户处理的卡片（`kind: "request"`，`request.id` 等于 `id`）；运行提醒（`kind: "run"`）；外部会话的新消息（`kind: "session"`，`sessionID`）；机器状况（`kind: "machine"`，`condition`）。回复与卡片另带 `targetThreadID`（消息或卡片实际所在的会话，可能是子会话），没有或为空时就是 `threadID` |
| `aps.alert.title`、`aps.alert.body` | 通知标题与正文；正文也是回复预览的正文 |
| `aps["mutable-content"]` | 为 1，通知扩展会被唤起 |
| `aps["thread-id"]` | 系统通知分组键，`<machineID 或 serviceID>:<threadID>` |

通知扩展不发网络请求：它只在载荷能存成回复预览时（`serviceID` 非空、`settledAt` 为正、`reply` 是回复或卡片、正文非空且 UTF-8 至多 4096 字节）把它存进本机缓存，然后照原样显示通知。预览只补页面历史里还没有的内容，截短的预览不替页面结束那一轮。

## 操作索引

| ID | 方法与路径 | 用途 |
| --- | --- | --- |
| `health` | GET `/v1/health` | 健康检查与能力声明 |
| `snapshot` | GET `/v1/snapshot` | 整份读列表（`listing=2` 第 2 版） |
| `changes` | GET `/v1/changes` | 变化长轮询（带增量） |
| `options` | GET `/v1/options` | 选项目录，整份或按修订号增量 |
| `thread-detail` | GET `/v1/threads/<id>` | 会话详情 |
| `thread-history` | GET `/v1/threads/<id>/history` | 会话历史分页 |
| `thread-history-process` | GET `/v1/threads/<id>/history/process/<startItemId>` | 展开执行过程摘要 |
| `thread-item` | GET `/v1/threads/<id>/items/<itemId>` | 一条记录的全文 |
| `thread-children` | GET `/v1/threads/<id>/children` | 子会话的「更多」 |
| `thread-archives` | GET `/v1/threads/archives` | 更早的归档 |
| `thread-create` | POST `/v1/threads` | 新建会话 |
| `submission-read` | GET `/v1/submissions/{requestId}` | 按请求身份查回提交记录 |
| `submissions` | POST `/v1/submissions` | 输入框提交：新建会话、发消息；新建时可带 `members` 现场合成匿名临时组合 |
| `thread-message` | POST `/v1/threads/<id>/messages` | 发消息 |
| `thread-draft-read` | GET `/v1/threads/<id>/draft` | 读草稿 |
| `thread-draft-save` | POST `/v1/threads/<id>/draft` | 存草稿 |
| `thread-retry` | POST `/v1/threads/<id>/retry` | 重试失败的准备 |
| `thread-cancel-preview` | GET `/v1/threads/<id>/cancel` | 取消的预览 |
| `thread-cancel` | POST `/v1/threads/<id>/cancel` | 取消 |
| `thread-stop` | POST `/v1/threads/<id>/stop` | 停止 |
| `upload` | POST `/v1/uploads` | 上传附件 |
| `upload-preview` | POST `/v1/uploads/<id>/preview` | 上传附件的预览图 |
| `upload-read` | GET `/v1/uploads/<id>` | 读回附件 |
| `upload-preview-read` | GET `/v1/uploads/<id>/preview` | 读回附件的预览图 |
| `record-stream` | 任意 `/v1/records/<kind…>/<id>/streams/<name>[/<路径>]` | 记录的流 |
| `blob-read` | GET、HEAD `/v1/blobs/<owner>/<path>` | Blob 指针的内容 |
| `blob-upload` | POST `/v1/blobs/content` | 上传内容寻址的 Blob |
| `thread-file-legacy` | POST `/v1/threads/<id>/file` | 整份读会话文件（将退役） |
| `client-protocols` | POST `/v1/client-protocols` | 上报本机协议 |
| `read-marks` | POST `/v1/read-marks` | 已读回执 |
| `usage-receipt-submit` | POST `/v1/usage/receipts` | 交回访客签认的资源消耗回执 |
| `access-grants` | GET `/v1/access/grants` | 机主读访客授权、邀请与未迁移行 |
| `access-grant-repair` | POST `/v1/calls` | 修复一条未迁移的访客授权 |
| `porter-status` | GET `/porter/v1/status` | 门房：状况 |
| `porter-restart` | POST `/porter/v1/restart` | 门房：请求重启后端 |

## 还没写进来的调用点

客户端还用到下面这些接口，这一版没有逐个写 schema 与样例；它们同样遵守上面的认证、错误、写版本与身份规则：

- 会话的其他读写：卡片的读、答与忽略（`/v1/threads/<id>/requests/<requestId>[/dismiss]`），待发送消息的改写、撤回、立即插话（`/v1/threads/<id>/messages/<itemId>/edit|withdraw|interject`），交互草图（`…/messages/<itemId>/visualization[/state]`），设置、置顶、隐藏、折叠、归档、改名、已打开、转发、唤醒、停止目标（`/v1/threads/<id>/settings|pin|hide|fold|archive|title|opened|forward|wake|stop-target`），等待项与循环（`…/waits/<id>/release`、`…/loops/<id>/stop`），后台任务（`…/tasks/<id>[/output|/stop]`、`…/items/<id>/output`），会话的改动（`…/changes`），流程（`…/workflows…`、`…/workflow-runs`、`/v1/workflow-runs/<id>…`），网页预览（`…/web-preview`），推送回复（`…/push-reply`），会话检索（`/v1/threads/search`）。
- 外部会话：`/v1/sessions/<id>/messages|read|pin|hide|fold|archive`、`/v1/sessions/<id>/posts/<run>/cancel|dismiss`。
- 输入框与发送：`/v1/composers/<id>[/enter|exit|values]`。
- 目录与插件：`/v1/projects…`、`/v1/plugins…`（含页面实例与插件服务）、`/v1/repositories`、`/v1/catalog`、`/v1/options/refresh`、`/v1/directories`、`/v1/resources…`、`POST /v1/files`。
- 机器与空间：`/v1/machine/name`、`/v1/desktop-presence`、`/v1/system-dialogs/answer`、`/v1/backend/update`、`/v1/network/peers[/probe]`、`/v1/accord/cert|invites|network-friends|records`、`/v1/mobile-pairing…`、`/v1/devices…`、空间服务的 `/v1/services/space/…`。
- 诊断：`/v1/network-diagnostics`、`/v1/client-performance`。
- 手机入口自己回答的 `POST /pair`、`GET /v1/ping`、`GET|POST /v1/push`，以及推送网关的 `/v1/bind`、`/v1/confirm`、`/v1/revoke`。
