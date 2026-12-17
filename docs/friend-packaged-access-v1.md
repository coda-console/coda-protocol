# 目录封装助手好友接入 v1

对应 coda-env#162。仅冻结内部子协议 `friend-packaged-access/1`，默认关闭，尚未接通。包版本 6.69.0，发布后各仓精确锁定并核对安装产物。以下文件以 `@coda-console/protocol/` 为前缀，Swift 可直接读取 JSON。

- [records-v1.json](../schemas/friend-packaged-access/records-v1.json) 给出独立的 host、gateway 定义和唯一允许的 friendStreams 声明。没有注册进 CORE_PROTOCOLS。
- [wire-v1.json](../schemas/friend-packaged-access/wire-v1.json) 按方向选 `#/$defs/名称`。JSON Schema 2020-12，先按 $id 在本地注册 [friend-graph-v1.json](../schemas/accord/friend-graph-v1.json)，不联网解引用。顶层联合只用来识别消息。
- Node 24 导入 `@coda-console/protocol/friend-packaged-access-v1`。校验失败抛异常，调用方必须拒绝。跨语言复算用[固定向量](../vectors/friend-packaged-access-v1.json)。
- 先让所有接收方识别版本并能拒绝，再交付兼容读账、保留新条件但不开入口的宿主，再交付网关、Mac、核验过的提供方。只有能安全回退后才允许首次写新账。回退先关入口、断流、清提示，不能让旧程序直读或恢复旧快照。下文的接入阻断未消除前不得宣告支持。

## 记录与流

R 是使用人根，P 是提供人根。小写 d/c/b 和 a 或 audience 均为机器公钥。D 是 R 的本机宿主与原生端，C 是 R 空间网关，B 是 P 空间网关，A 是授权与会话持有机。host 由访问编排提供，每机一条，记录 ID 为该机 serviceID（UUID）。gateway 由 friends 提供，每机一条，取认证定位到的该机实际记录 UUID。所有者 ID 与钥匙须从当前成员和绑定独立核对。禁止接受请求指定的记录地址。记录 spec/status 均为空。

沿用 `/v1/records/<kind>/<id>/streams/<name>`。仅 POST，`application/json`，无内容编码，suffix 为空，除 accept 两流外 search 为空。每流一个完整请求和一个完整应答，200 为下表应答，非 2xx 可携带 Failure。只传正文，逐跳新建必要传输头，不转发凭据、任意头或上游地址。流形状 http 允许双向有界字节，方法、原始后缀与查询须由接收端额外核对。处理器先限流读取再调 `decodeStream({kind,name,method,suffix,search}, bytes)`，其后核签和核权。答复调 `decode(type, bytes)`。单用 `checkShape(type, value)` 仅查解析后形状与规范长度。

| 收件记录与流 | 请求 → 成功答复 | 唯一来历 |
| --- | --- | --- |
| A host / manage | Manage → Managed | A 机主本机产品人证 |
| B gateway / hint | Hint → HintAck | A 管理侧同空间定向送达 |
| D host / route | Route → Selected | D 机主本机产品人证 |
| C gateway / select | Select → Selected | D 机主来历机器证明 |
| D host / start-discovery、start-use | Request → Reply | D 机主本机产品人证 |
| C gateway / forward-discovery、forward-use | Forward → Reply | D 机主来历机器证明 |
| B gateway / incoming-discovery、incoming-use | Request → Reply | 经认证的好友 C |
| A host / accept-discovery、accept-use | Request → Reply | B 在当次入站内的单跳委托 |

discovery 只收 locate 和 discover，locate 止于 B。use 只收下表其余动作。C 从 Forward 取原 Request，经本机 `coda/accord@1` 的 friend 流到 B。通道、范围、B 记录、固定流名均由认证状态和动作选出。仅 B 的两个 incoming 流声明 friendStreams。friends 出站只需既有 friend-streams 权限及专用 accept-discovery、accept-use 各自独立试行组，组本身不授访问权。其他流不开放插件组，不声明 friendCapabilities，不给页面、普通 backend、friend-client、代理或工作流直调。禁止复用会话只读、图谱同步、模型入口、通用借用、资源授权并集或新增业务 HTTP 和页面桥。

### 准入与发现

1. A 的机主先核对原人、目录、实例、封装与锁。以签给 A 的现有产品人证绑定本次方法、路径、请求号及完整原始正文。只收已锚定当前机主和原管理权。用 `checkManage(value,{r,p,grantId,revision})` 比对指定行与原账 revision。开时双方 LiveClaim 直签、互指、同轮、角色互补，按[好友事实](friend-graph.md)另查当前生效且未关闭。原子写该行条件 (P,A 钥匙,roundId,随机 generation)，关时清空，无需好友在线或声明。变更递增 revision 并通知，回新 revision 及代次或 null。重复同状态拒 conflict。旧行、认领、新行默认关闭，重开换代，撤权删原行。账损坏禁用。
2. A 对每个 R、轮次和合格 B 聚合登记 offer，30 秒续租，最后一行关闭发 withdraw。B 核 A 当前同空间同 P 成员、认证源钥匙等于 a、本机为 b，验 `checkHint(hint,{r,p,roundId,b},now)`、A 证书和有效轮次。按 (r,p,roundId,b,a) 只记内存最新 iat 与有效提示，旧时间或同时间异内容拒绝，撤回保留水位至旧租期结束。HintAck.hintHash 为 H(Hint)。过期即清，重启靠 A 重报。无账、目录、会话副本，访客不触发登记。
3. 好友页只看本地提示。进入或手动刷新时，原生端固定 R、P、轮次与当前空间，优先上次成功的在线同 R 的 C。D 在任何目录探测或转送前核当前本机机主人证（同管理入口，签给 D）、发起设备、非受限原生来历与请求 R。拒绝派生、来历丢失、插件、受限视角。对 Route 和每个 Request 一次一签 Owner。只向 C 发 {request,owner}，不传产品人证。C 核当前同空间成员、真实发送机 D 与本机 C、双方 R 证书、当前锚及生效轮次，调 `checkForward(packet,stream,{r,p,roundId,d,c,space,b},now)`（select 不需 b）。space 为认证的完整空间 scope。D=C 也走同一来历门禁。
4. C 只在本地有效认证绑定中按 P 选 B，Selected 回显 Route 的一次随机 nonce，带双方证书并由 C 签。D 调 `checkSelected(selected,route,now)`，确认 C 和 P 对 B 的认证。C、B 在拨号、入站、派发与等待期间各自重核 node/link 互认、端点、范围、根、证书时限、冲突、封禁与当前同轮事实。未同步、裸机器或已关轮均拒。B 调 `checkIncoming(request,stream,expected,now)`。认证 friend.machine=C，author=bindingAuthor=rootAuthor=R。D 的来历证明止于 C。
5. R 直签 locate 给 B，B 核最终受众并消费证明后只回该 R 的有效 offer，最多 16 个，超出报 limit。空集仅表示暂不能确认。D 验 B 答复、每份 A 证书与提示，再逐个签 discover 给提示中的 A。B 只向提示命中的 A 委托，A 再核原账。按 (R,P,A,grantId) 去重，不按名称合并。发现候选不授使用权，点开从 list 重验。禁按缓存放行或扫描全空间授权。

## 固定动作

Command 所有字段必填，读操作也带 `body: {}`。下表使用 G 表示 grantId、generation，T 表示 G 加 threadId，V 表示 T 加 viewId，I 表示 V 加 instanceId。所有使用动作均在 A 对指定 G 单行核原 subject=R、P、A、轮次与代次。再从同一行派生本机有效目录、裸实例引用、非空封装、在用插件和执行锁。禁止拼权、按名回退、临时组合、无目录席位。缺任何能力即拒绝。

| action | 参数 | Result 的 data |
| --- | --- | --- |
| locate | 无 | hints |
| discover | cursor | items 每项仅 G、name、supported，下一 cursor |
| list | G、cursor | threads 每项仅 threadId、title，下一 cursor |
| open | T | threadId、最多 64 条本人对话消息、最多 8 个 views、cursor |
| refresh | T、cursor、waitMs | 同 open，仅返回增量和当前 views，等待至多 10000 ms |
| create | G、body.text | 明确新建一次，回 Receipt |
| send | T、body.text | 只续发本会话，回 Receipt |
| receipt | G、originalId、fingerprint | 原写入的本人 Receipt |
| view-open | V | 新 instanceId 和资产清单，每项仅 assetId、mime |
| view-close | I | 空对象 |
| asset | I、assetId | bytes 为无填充规范 base64url，解码后 SHA-256 等于 assetId |
| messages | I、cursor | 下一 cursor 及至多 32 条 objectId、version、text、allowed |
| apply | I、operation、objectId、version、body.text | 本机事务 Receipt |

- 游标首取 null，discover/list 每页至多 32 项，返回 null 表示结束。open 从当前可读对话起点开始，refresh 续取。messages 从初始化到增量。游标不透明，绑定 R、P、A、G（发现绑定轮次）、动作序列及适用会话、实例。游标失效重开，不接受外部偏移、路径或搜索。原 ID 会话每条过 allowsThread 且 person、目录、裸实例与封装全等，关联数据同过滤，打开不创建。
- 原生写仅单目标 submissions，作者 R，纯文字 1–16384 个 Unicode 标量，拒绝 ECMAScript trim 后为空。保留原文，禁附件、命令展开、流程、交接、触发器、工作树及覆盖执行参数。锁定模型、推理、选项、审批档位和工具权限交集。禁止离机、代批准与借机主服务。Receipt 只含 pending、unknown，或原生 accepted 加 threadId，或插件 committed 加严格递增的新 version。
- 只从会话投影按 guestView 开独立实例，绑定 D、R、G、会话和视图，每次 guestBound 复验。只发该插件已发布的清单内资产，单个至多 256 KiB，至多 32 项。按内容地址在原沙箱加载，禁止外连。读消息仅投影获准对象与本人内容。allowed 是该对象逐项准许的 draft、submit 子集，分别保存本人草稿或提交本人文字结果。只映射到该视图已准的本机实例 call，逐项校验参数、对象归属、可写状态、版本和当前可见实例的用户提交。无通用签名、query、流或服务代理，页面拿不到签名材料。需额外本人确认的动作禁用。重连重开实例。
- A 只构造本地单行受限访客主体，owner=false，不接受外来 principal。派生会话、工具、子任务、回调、事件与队列均继承来历，在任何非本机定位、调用、开流前拒绝。不能证明进程与插件不绕行、数据隔离、条件写和查回能力时不得开放。

## 字节、签名与目标绑定

线上的每个 JSON 实体须恰为 UTF-8 RFC 8785 JCS，无 BOM、尾换行、重复键、不成对代理或 Unicode 归一化。键按 UTF-16 单元排序，数字限非负安全整数。先限原始字节再解析，重新规范化后逐字节相等。H(x) 为 SHA-256(JCS(x) 的 UTF-8 字节) 的 64 位小写 hex。Ed25519 原始公钥写成 ed25519: 加 64 位小写 hex，签名为 128 位小写 hex。按表取对象，仅去顶层 sig，保留嵌套签名。待签字节为域的 ASCII、单个 LF、变换后对象的 JCS UTF-8，不预哈希。

| 类型 | 域 | 签者与变换 |
| --- | --- | --- |
| Cert | accord:cert:1 | 当前 R 对 D/C 或 P 对 B/A 签 {key,from,until} |
| Claim | accord:record:1 | 个人根签 LiveClaim |
| Owner | coda:packaged-owner:1 | D 签，requestHash=H(Route 或完整已签 Request) |
| Selected | coda:packaged-selected:1 | C 签 |
| Hint | coda:packaged-hint:1 | A 签 |
| Request | coda:packaged-request:1 | R 逐次直签，将 command.body 替换为同层 bodyHash=H(body) |
| Reply | coda:packaged-reply:1 | 最终受众 B 或 A 签，将 result 替换为 resultHash=H(result) |

Request 签入 v、profile、r、p、roundId、d、c、b、audience、requestId、proofId、iat、exp 和整个变换后的 command。不接受代签或 HTTP 人证改作专项证明。locate 的 audience=b，其他动作 audience=a（B=A 时钥匙可同，流与动作仍分开）。`signingBytes(type,value)` 返回待签字节，`digest(value)` 即 H。requestId 为随机 UUID，proofId、nonce、generation、instanceId 为独立随机 128 位小写 hex。时间是 Unix 毫秒，无宽限，iat ≤ now < exp，寿命最多 30000 ms，Hint 最多 60000 ms。证书须 from ≤ now < until，现有证书策略仍须满足。任何依赖失效立即停用。

B 在入站处理期间调用 `delegationTarget(request, holderId)`，只取 record、name、method、suffix、search 给 openStream，附原始正文、signal 和 delegateFriend=holderId。holderId 来自认证定位，必须等于 A 的 serviceID。唯一原始查询串是 `?requestHash=` 加 H(包含 sig 的完整 Request)，禁止重复、编码变体或多余参数。现有委托域为 `coda:friend-delegation:1` 加 LF，B 签去顶层 signature 的 JCS，字段 space、sender、receiver、friend、subject、expires。subject 严格等于：

```js
['stream', 'coda/packaged-access@1', holderId, name, 'POST', H(['', search]), 'friends']
```

A 必须先验当前同 P 成员 B、证书、公钥与真实连接、sender/receiver、空间、时限、插件、记录和流，调用宿主 receiveDelegation。再从原字节重算 search 和 subject。只接收当次通道证据，核 viaMachine、channel、scope、端点与本机禁用名单，不准再委托。B=A 同样要求宿主当前好友上下文和原目标摘要校验，不能拿普通本机调用替代。机器签名均不授予 R 的意图。

`checkRequest(request,now)` 只验专项签名及静态限制。最终调 `checkTarget(request,expected,now)`。expected 必须来自可信状态，含 r、p、roundId、c、b、audience、实际 stream 和 search、认证 friend，使用再带原行 subject、grantId、generation。跨机 `checkDelegation(claim,request,expected,now)` 还需 space、sender、receiver 和委托中的六项 friend 与认证上下文比对，见向量 target。不能从待验 Request 自填 expected。静态校验无法证明证书当前有效性以外的成员关系、认证连接、关轮、来历或权限。

D 调 `checkReply(reply,request,now)` 验最终受众签名、原请求全摘要、r、适用代次（非使用为 null）、动作和结果。答复有效期包含在请求期内，使用发送时保存的请求比对。原生端还需核本地访问代次、当前根、通道和实例仍有效，晚答丢弃。网关原样返回，不落正文、签名、凭据、重试队列，不回调。

## 协商、撤权和重试

每跳只接受 v=1 与完整 profile `root-lock-revoke-receipt-view/1`。它承诺上述所有签名、锁定、撤权互斥、查回及侧栏能力。核本机实现和实际记录流版本，选路与提示确认对端，发现回 supported，使用重验。缺流、缺能力、混装、缺签名或多字段均拒绝，隐藏或提示升级，禁止自动降级。Reply 至多 524288 字节，其余实体各至多 65536 字节，含包装，按每跳较小可用预算构造；超限拒绝或分页，禁止截断。总截止取本次证明截止与发起后 30 秒较早者，不因换跳延长。

- 验签、核禁用与来源后，B 对 locate、A 对其余请求按 (audience,r,proofId) 原子持久消费至 exp，重启不清，时钟回退须拒绝不可靠窗口。每根最多 1024 条未过期证明，每机最多 65536 条，满拒 limit，不逐出有效项。D→C 的 Owner 按 D、请求摘要在有效期内去重。证明重放拒 replay，重试必须新证明。
- 写入按 (R,grantId,generation,requestId) 唯一，指纹为 H({r,p,audience,command})，仅去掉 command.instanceId。保留动作、目标、对象版本、正文和封装代次，排除路径与证明。相同 ID 异指纹 conflict。重签同内容也重核权，只回本人已有结果。receipt 用新请求号、原 originalId 与指纹，不重做。未知保持 unknown，失权不回旧结果。实例重开和两机并发仍须校验业务版本。无持久去重或无法在进程中断后查回的写禁用。
- 接纳、派发、恢复、工具、事务提交和回包前重读同一行。A 按授权串行化撤权和插件提交，插件事务原子保存结果及指纹。提交前失权不写，提交后不回滚。原账变更唤醒等待，按行取消在途及排队工作、销毁实例，不按全账 revision 误杀。新授权默认关，重开后重新发现，旧证明、实例、回执和队列不复活。锚、钥匙或轮次变化须重开，已知关轮立即拒绝，跨机同步延迟时在 A 撤权。
- 每跳把上游断开、超时、撤销和通道变化合并进 signal，下游开流和读写均接收它。断线或切根立即停签、遮蔽、禁写，按空间、R、P、A、G 隔离并销毁页面与缓存，切回也不收旧答复。在线用有界刷新，失去新鲜答复即停用。取消不能追回已送达的请求。
- 最终受众可签 Result.error，错误集见 schema。中途 Failure 只作失败提示，不证明业务结果。无网关 gateway_unreachable，已定位 A 但不可达 holder_offline，缺近期定位 unconfirmed。超时 timeout，取消 cancelled。仅确证未交付且无效果才能报 effects=none 并换路重签，拒绝、冲突、缺能力不得换路试权。写入一旦可能送达而无可信定论（含坏签名、断流、无答复）一律 unknown，只重签查回。禁自动重做或离线展示正文。

## 对现有入口的核查与阻断

只读核对 coda 3f9ee067c 的 backend/src、coda-plugins 68788a0d 的 plugins/friends、coda-client f0b307e1c 的 Sources/CodaCore。以下是接收仓待决条件，本包不改变其权限。

| 现有依据 | 可承载部分与缺口 |
| --- | --- |
| FriendSessionGateway.swift、FriendSessionShare.swift、ProductAPI.swift | 可按同根筛选、要求产品人证、取消请求。旧 read 是 GET，不能复用其重试与 local 别名。Mac 仍需专项直签、签名验回、禁降级和禁正文日志。 |
| transport/http.mjs 的 streamGate、domain/action-ticket.mjs | **阻断**。带人证的 POST 记录流在读体前被拒。D 发起和 A 管理需要获准的本机限长读完整体验人证入口。不能去掉人证、改走 URL 或裸 loopback。 |
| transport/record-streams.mjs、components/protocols/calls.mjs、adapters/plugin-modules.mjs、crossing/index.mjs | POST 字节、原始 search、signal 能逐跳传递，close 可中断。principal 只在本机可用，跨机 toldOrigin 只有 plugin/parent。D 的机主判断须在定位前完成。ProtocolCalls.open 与 components/protocols/mirror.mjs 要求本机认识目标种类。不能假定未装 friends 的 D 或 A 已能解析 gateway，须先解决定义可见性与定向定位，不要求第二台安装插件。friends 新记录无 session-share 的 local 特例，C 必须取得 B 经认证的真实记录 ID，当前绑定不能直接提供。 |
| kernel/accord-protocol.mjs、components/network/friends.mjs、domain/accord.mjs | **阻断**。现有 cert 可验，插件投影无完整证书签名，sign 只签 Accord 记录。C/B 插件不能直接签 Selected/Reply 或取得所需同根证明。普通 friendOpening 不走 runtime 严验，boundFriend 不给 rootAuthor，普通出站也只要求机器绑定。需获准的宿主专项验源和签答，禁开放通用签名。 |
| lib/session-read.mjs、components/plugins/plugin-host.mjs、domain/friend-delegation.mjs | delegateFriend 绑定当次上下文，跨机签目标不签正文，可借 search 补绑。friend 载荷只有 machine、bindingAuthor、author、rootAuthor、channel、scope，无完整端点证书。B=A 的 source.local() 不签 subject。不能独立核实所需端点或本机等价校验时拒绝。 |
| application/assembly.mjs 的 delegatedRecord、components/access/grants.mjs | **阻断**。宿主记录现要求 friendCapabilities 和资源授权。专用组不能越过它，原访客账也没有启用条件。需要专项受理门禁、兼容账本与撤销互斥，禁止加通用白名单、双账或套用模型路径。 |

宿主登记上述 host 定义会涉及协议依赖、API Level 和 api-surface 快照。新增身份原语、封闭面或预算变化须先报维护者。本包未核准此类变化。待访客账正式迁移且语义等价后只替换 A 查询与通知来源。实际封装提供方仍需独立验证访客隔离、资产、逐项操作、事务、取消和不离机。
