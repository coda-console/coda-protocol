# 目录封装助手好友接入 v1

对应 coda-env#162。仅冻结内部子协议 `friend-packaged-access/1`，默认关闭，尚未接通。包版本以本次交付提交中 `@coda-console/protocol` 的 `package.json` 为准。发布后，各消费仓须核对安装产物并精确锁定该版本。以下文件以 `@coda-console/protocol/` 为前缀，Swift 可直接读取 JSON。

- [records-v1.json](../schemas/friend-packaged-access/records-v1.json) 给出独立的 host、gateway 定义和唯一允许的 friendStreams 声明。没有注册进 CORE_PROTOCOLS。
- [wire-v1.json](../schemas/friend-packaged-access/wire-v1.json) 按方向选 `#/$defs/名称`。JSON Schema 2020-12，先按 $id 在本地注册 [friend-graph-v1.json](../schemas/accord/friend-graph-v1.json)，不联网解引用。顶层联合只用来识别消息。
- Node 24 导入 `@coda-console/protocol/friend-packaged-access-v1`。校验失败抛异常，调用方必须拒绝。跨语言复算用[固定向量](../vectors/friend-packaged-access-v1.json)。
- 先让所有接收方识别版本并能拒绝，再交付兼容读账、保留新条件但不开入口的宿主，再交付网关、Mac、核验过的提供方。只有能安全回退后才允许首次写新账。回退先关入口、断流、清提示，不能让旧程序直读或恢复旧快照。下文的接入阻断未消除前不得宣告支持。

## 记录与流

R 是使用人根，P 是提供人根。小写 d/c/b 和 a 或 audience 均为机器公钥。D 是 R 的本机宿主与原生端，C 是 R 空间网关，B 是 P 空间网关，A 是授权与会话持有机。host 由访问编排提供，每机一条，记录 ID 为该机 serviceID（UUID）。gateway 由 friends 提供，每机一条，取认证定位到的该机实际记录 UUID。所有者 ID 与钥匙须从当前成员和绑定独立核对。寻址只认宿主核出的地址。签名内的记录号仅用于比对。记录 spec/status 均为空。

沿用 `/v1/records/<kind>/<id>/streams/<name>`。仅 POST，`application/json`，无内容编码，suffix 为空，除 accept 两流外 search 为空。每流一个完整请求和一个完整应答，200 为下表应答，非 2xx 可携带 Failure。只传正文，逐跳新建必要传输头，不转发凭据、任意头或上游地址。流形状 http 允许双向有界字节，方法、原始后缀与查询须由接收端额外核对。宿主只读定位用下节专用解码器。其余处理器先限流读取再调 `decodeStream({kind,name,method,suffix,search}, bytes)`，其后核签和核权。答复调 `decode(type, bytes)`。单用 `checkShape(type, value)` 仅查解析后形状与规范长度。

| 收件记录与流 | 请求 → 成功答复 | 唯一来历 |
| --- | --- | --- |
| A host / manage | Manage → Managed | A 机主本机产品人证 |
| C 或 B gateway / select（宿主只读定位） | GatewayQuery → GatewayProof | 同空间同根的 D 本人入口或 A 管理侧 |
| B gateway / hint | Hint → HintAck | A 管理侧同空间定向送达 |
| D host / route | Route → Selected | D 机主本机产品人证 |
| C gateway / select | Select → Selected | D 机主来历机器证明 |
| D host / start-discovery、start-use | Request → Reply | D 机主本机产品人证 |
| C gateway / forward-discovery、forward-use | Forward → Reply | D 机主来历机器证明 |
| B gateway / incoming-discovery、incoming-use | Request → Reply | 经认证的好友 C |
| A host / accept-discovery、accept-use | Request → Reply | B 在当次入站内的单跳委托 |

discovery 只收 locate 和 discover，locate 止于 B。use 只收下表其余动作。C 从 Forward 取原 Request，经本机 `coda/accord@1` 的 friend 流到 B。通道、范围、B 记录、固定流名均由认证状态和动作选出。仅 B 的两个 incoming 流声明 friendStreams。friends 出站只需既有 friend-streams 权限及专用 accept-discovery、accept-use 各自独立试行组，组本身不授访问权。其他流不开放插件组，不声明 friendCapabilities，不给页面、普通 backend、friend-client、代理或工作流直调。禁止复用会话只读、图谱同步、模型入口、通用借用、资源授权并集或新增业务 HTTP 和页面桥。

### 首次定向与只读签答

只读定位仅增加同根宿主在原 select 上的独立往返。[定位向量](../vectors/friend-packaged-location-v1.json) 与下表使用同一组角色。**跨根首次定位仍阻断**。下面的业务流程是必要条件，当前不能完成；即使 D=C、A=B 也不能跳过互认。

| 跳 | 第一个可认证的地址 | 谁能应答 |
| --- | --- | --- |
| D→C，receiver | D 在本机 route 验完机主人证、原生来历、当前根 R 和 Route，按选定 c 定位同 R 成员 | C 宿主只签本机网关证明。随后原 Select 仍单独验 Owner、Route、轮次和通道 |
| A→B，provider | A 只在本机已验管理上下文或该行启用后的管理任务内，按同 P 成员钥匙定位 B | B 宿主只签本机网关证明。成功前禁止发送 hint。访客、好友及派生操作不能触发管理定位 |
| C→B | C 在本机按 P、已生效同轮和已绑定 node/link 取得对端机器、证书、scope、两端节点及实时拨号目标 | 可取得定向候选 UUID，仍缺当次反向接纳和双方运行证明，禁止开流或签 Selected |

**同根取址。** 本机先核当前机主锚、机器钥匙和完整有效证书。目标钥匙只作筛选，须有同根直签机器证书并验签。机主原生端可从该机已有产品身份入口 `GET /v1/accord/cert` 核取，宿主不得冒充客户端。机器行只给 delegationKey，Accord 插件投影省略 sig。后端联验的 selector.cert 是注入值，若宿主尚无经核对的证书来源，拒绝。不得让页面送地址、凭普通空间身份视为同根或把证书加进 Route/Manage。

按 `remoteCandidate` 的条件取当前唯一自有机器行（owner=id=author，节点、delegationKey 相符），用该 owner 定向查本地空间目录的 gateway 复数种类、该作者，至多取两行判唯一。核节点、作者、friends 提供方、空 spec/status 和 UUID 无歧义。此处才得到候选 recordId。重核 crossing.listBackends 中该 owner 唯一在线，用 crossing.openStream({owner}, {kind,id:recordId}, 'select', …) 定向发送。不遍历好友目录或探测授权，不要求 A、D 安装 friends。D=C、A=B 由宿主在同一来历内直接核本机唯一实记录并执行同一签验，不伪造远端请求。sender=receiver 当且仅当双方机器钥匙相同。

**入站与签答。** 同根跨机只接受原节点签头核出的当前 backend 和空间，按 sender 反查唯一在线成员及机器钥匙。排除 friend、friend-client、插件、委托、派生、票据和代理头。严格比对本机实际路径，按 `packagedSelectionHeaders` 核唯一内容类型与原始字节。只在宿主截获的 select 内按封闭形状区分新旧请求，定位调 `decodeGatewayQuery({kind,id,name,method,suffix,search},bytes)`，原 Select 仍走原解码器。两种请求不能互换，失败不回落插件、不唤醒冷服务。

- `checkGatewayQuery(query,expected,now)` 核签并比对角色、space、root、sender 与 receiver（两端 serviceID）、发送机器 machine 与 senderCert、受众机器 audience、本机 cert 和 recordId。角色只在本机许可的专项分支取值。expected.current 须来自本次持续有效的宿主检查。record 取 `localGateway` 当下唯一实记录，owner=本机 serviceID，id=实际记录 UUID，machine=本机钥匙。不得用 serviceID 推算 id。宿主须核本地目录归属、当前 friends 实现、精确六流定义、仅两条 incoming 对好友开放、runningStreams 仍在运行，缺一拒绝。签名只证明签发时的本机服务。
- 仅宿主在该次已核调用内构造 GatewayProof。签入 H(完整含签名 GatewayQuery)、角色、受众发送机钥匙、当前证书、本机 serviceID、真实 recordId、kind、subprotocol、v、完整 profile 和时限。禁止透传自填签名原文。请求 nonce 每次独立随机。双方均不披露另一根、好友清单、授权、提示、路径或业务内容。只回本次请求，不缓存或记录原文。
- 发送机用保存的 query 与当前可信上下文调用 `checkGatewayProof(proof,query,expected,now)`，cert 为已核对的目标证书，pending 为仍在等待的请求摘要。原始答复须先 decode('GatewayProof',bytes)。签发与采用各在宿主原子去重，收方按 (root,machine,audience,role,nonce) 保留至 exp，发方仅可消费一次 pending。静态校验不替宿主更新状态。最多 1024 个在期定位请求，满拒，重启不接受旧在途请求。寿命至多 30 秒，答复不超请求和证书，时钟不可信即拒绝。
- 拨号前、开流前、签发及采用前重读成员、锚、证书、封禁、连接、当前目录与记录版本，各端监视本机适用的服务、来历及代次。变化、撤回、超时或断开即取消并废弃，业务入站另核本机实时服务。证明只供本次定向，不作为授权、本人签名、好友轮次或委托，不转发给页面。缺新校验器、旧端只回 Selected/HintAck、缺运行证据或证书一律停用，不能以原 profile 相同放行。

### 跨根候选地址（仅 Accord 目录）

C、B 各自从已认证 node/link 取得对端机器钥匙。双方分别发布自己的地址。只允许 friends 通过本机 `coda/accord@1.publish` 直接发布和撤回。正式启用前必须在 `contributes.reservedAccordKinds` 独占 `friends/packaged-address`，同时隔离通用读写、代发、撤回、`gateway.records`、social 队列和旧 outbox 重放。实验种类不得混用。缺独占、宿主核权或任一端缺新校验器时停用，不能凭相同 profile 推定支持。

[GatewayAddress](../schemas/friend-packaged-access/wire-v1.json#/$defs/GatewayAddress) 是 AIP-01 原记录，只按该定义校验，排除在流消息联合之外。[定位向量](../vectors/friend-packaged-location-v1.json) 的 `addresses` 覆盖两向、重登记、撤回和错误上下文。

| 字段 | 要求 |
| --- | --- |
| kind、author、id | 固定 `friends/packaged-address`、本机机器公钥、唯一目标机器公钥。两钥不同，每个目标单独一条 |
| audience、body | 发布为 `[id]` 和 `{"id":"本机 gateway 真实记录 UUID"}`。撤回同一行用 `[]` 和 `{}`。禁止省略受众、公开、整根分享或带其他字段 |
| version、sig | 按同一 (kind,author,id) 严格递增，机器直签全部未签名字段。发布参数 signer=machine，expectAuthor=本机机器钥匙，不带 cert |

发布端宿主从本机唯一实记录取 UUID，核 friends 归属及当前实现。禁止用 serviceID、local 别名、猜号或页面输入。重登记换号发高版本，失效时停用并尽力撤回。目录不载人证、业务、挑战或答复，不能用作请求总线。

接收端宿主核实原记录和来源通道，调用 `checkGatewayAddress(record,{author,audience,version,current})`。author 取当前绑定的对端机钥，audience 取本机机钥，version 取该行当前目录版本，current 只由宿主重核来源、绑定和目录状态后给出。不得从待验记录自填期望值。插件 records 投影缺原签名及来源，不能代验。成功只返回候选 UUID，验过的撤回返回 null。空快照、gone、撤回或来源失效即丢弃候选，禁止回退旧版本或沿用在途结果。撤回可能仅表现为记录消失。

目录版本不表明新鲜度。离线、撤销绑定、证书失效或服务换号后旧签名可能仍有效，重新接纳还可能见到原版本。即使重拉快照也不能证明远端 UUID 当前存在。实际持有机须在本次请求中独立核对路径、唯一记录、提供方和运行中的六流。缺证明不得用候选建立 mutual、证明在线或授予访问。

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

专项记录流上的每个 JSON 实体须恰为 UTF-8 RFC 8785 JCS，无 BOM、尾换行、重复键、不成对代理或 Unicode 归一化。键按 UTF-16 单元排序，数字限非负安全整数。先限原始字节再解析，重新规范化后逐字节相等。H(x) 为 SHA-256(JCS(x) 的 UTF-8 字节) 的 64 位小写 hex。Ed25519 原始公钥写成 ed25519: 加 64 位小写 hex，签名为 128 位小写 hex。按表取对象，仅去顶层 sig，保留嵌套签名。待签字节为域的 ASCII、单个 LF、变换后对象的 JCS UTF-8，不预哈希。

| 类型 | 域 | 签者与变换 |
| --- | --- | --- |
| Cert | accord:cert:1 | 当前 R 对 D/C 或 P 对 B/A 签 {key,from,until} |
| Claim | accord:record:1 | 个人根签 LiveClaim |
| GatewayAddress | accord:record:1 | 机器直签定向地址或撤回，仅用于目录 |
| GatewayQuery | coda:packaged-gateway-query:1 | D 或 A 宿主机器签定向只读挑战 |
| GatewayProof | coda:packaged-gateway-proof:1 | C 或 B 宿主机器签同根答复 |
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

专项记录流每跳只接受 v=1 与完整 profile `root-lock-revoke-receipt-view/1`。它承诺上述所有签名、锁定、撤权互斥、查回及侧栏能力。核本机实现和实际记录流版本，选路与提示确认对端，发现回 supported，使用重验。缺流、缺能力、混装、缺签名或多字段均拒绝，隐藏或提示升级，禁止自动降级。Reply 至多 524288 字节，其余实体各至多 65536 字节，含包装，按每跳较小可用预算构造；超限拒绝或分页，禁止截断。总截止取本次证明截止与发起后 30 秒较早者，不因换跳延长。

- 验签、核禁用与来源后，B 对 locate、A 对其余请求按 (audience,r,proofId) 原子持久消费至 exp，重启不清，时钟回退须拒绝不可靠窗口。每根最多 1024 条未过期证明，每机最多 65536 条，满拒 limit，不逐出有效项。D→C 的 Owner 按 D、请求摘要在有效期内去重。证明重放拒 replay，重试必须新证明。
- 写入按 (R,grantId,generation,requestId) 唯一，指纹为 H({r,p,audience,command})，仅去掉 command.instanceId。保留动作、目标、对象版本、正文和封装代次，排除路径与证明。相同 ID 异指纹 conflict。重签同内容也重核权，只回本人已有结果。receipt 用新请求号、原 originalId 与指纹，不重做。未知保持 unknown，失权不回旧结果。实例重开和两机并发仍须校验业务版本。无持久去重或无法在进程中断后查回的写禁用。
- 接纳、派发、恢复、工具、事务提交和回包前重读同一行。A 按授权串行化撤权和插件提交，插件事务原子保存结果及指纹。提交前失权不写，提交后不回滚。原账变更唤醒等待，按行取消在途及排队工作、销毁实例，不按全账 revision 误杀。新授权默认关，重开后重新发现，旧证明、实例、回执和队列不复活。锚、钥匙或轮次变化须重开，已知关轮立即拒绝，跨机同步延迟时在 A 撤权。
- 每跳把上游断开、超时、撤销和通道变化合并进 signal，下游开流和读写均接收它。断线或切根立即停签、遮蔽、禁写，按空间、R、P、A、G 隔离并销毁页面与缓存，切回也不收旧答复。在线用有界刷新，失去新鲜答复即停用。取消不能追回已送达的请求。
- 最终受众可签 Result.error，错误集见 schema。中途 Failure 只作失败提示，不证明业务结果。无网关 gateway_unreachable，已定位 A 但不可达 holder_offline，缺近期定位 unconfirmed。超时 timeout，取消 cancelled。仅确证未交付且无效果才能报 effects=none 并换路重签，拒绝、冲突、缺能力不得换路试权。写入一旦可能送达而无可信定论（含坏签名、断流、无答复）一律 unknown，只重签查回。禁自动重做或离线展示正文。

## 对现有入口的核查与阻断

核对 backend 2730f14a、plugins f0f5861e（含 096d7e91 的隔离实验）。以下限制优先于业务流程。

- `transport/record-streams.mjs` 已有 answerPackaged 本机验源入口。兼容构建不安装处理器。跨机 select 仅能把有界 POST 交给宿主，当前成功分支仍抛 unsupported。四机测试证明未装 friends 的 D 可定向到 C，`withPackagedSelection` 可核 D，但没有实测新签答。backend 还需在原入口识别定位、返回限定答复、保持取消和去重。无新增记录、流、路由或通用签名能力。
- `withPackagedBinding` 出站从本机已绑定通道查实时节点，入站重读 nodeCaller 原认证头，拒绝未接纳、待绑定、冲突、拉黑、过期、裸机器。双方都要 boundFriend(runtime=true)、packagedEndpoint 以及当前轮次。仅在各自宿主内调 `checkLocalBinding(snapshot,expected,now)` 比对实时 direction、endpoint、本机 root/key/serviceID/recordId 和 peer 的 machine/rootAuthor/channel/scope/endpoint。current 由宿主复核，不能自报。node 对应对端节点；link 用本侧 linkId 和已绑定 peerNode，不能假定两侧 linkId 相同。此快照不在线上传递，不能合成 mutual。

**首字节前的证据与开流顺序**

1. **本地绑定及入站准入。** C 在发出前可核本侧接纳、当前好友轮次、端点、证书、本机服务及 B 的候选地址。B 独立维护自己对 C 的接纳，只能在收到该连接的认证头后、读取正文前从 nodeCaller 核实际来机，再按本侧绑定核机钥和 R，不能从正文或目录选择来机。各自须另核同一生效轮次，withPackagedBinding 本身不折叠好友事实。binding GET 在反向接纳前后相同，AIP-02 只绑定范围和端点。PUT 续交换可能写状态。两者均不证明此次接纳或服务，保持原样。
2. **双方当前服务证明（阻断）。** C 的 receiverPaths 在 select 和 forward 均先要求 matchesPeer 的 mutual、在线、对端实记录及流版本和受本次认证约束的 peer.openStream。于是用 incoming-discovery 求 mutual 先要有 mutual 才能发出第一字节。Friends.openStream 的本侧绑定、拨号与 stands 检查不能替代这道门。B 的 answerStream 对整个 gateway 在 friendOpening 前截获，仅允许 backend 的 select 进入处理，好友在读正文前即拒绝。即使有 friendStreams 声明，普通 friendOpening 也只核本侧绑定、持有记录与开放流。提供方插件在读完 Request 后才由 incoming 调 matchesPeer，它既不能给宿主提供读前准入，也没有只读签答分支。不得绕过截获、提前派发、开放同根 select 或用普通插件开流试权。
3. **本人业务。** 两条 incoming 仍只解对应范围的 Request。locate 已须选定 B，不能拿来取证。互验前禁止签 Selected、交付本人请求、查授权或触发委托。signSelected 只准对当次已验 Owner 的 Route 与宿主核出的 B、证书和时限签 Selected。signLocated 只准对已消费的当次本人 locate 签原 Reply，逐条复核同 R/P、轮次、租期、A 签名与撤回。两者都须由宿主独立重建待签对象，按原域签，复核 signal。原 checkSelected、checkReply 和 Located 结果不变，均不能补证。B→A 最终仍须核本机或跨机委托、原行及撤权串行化。

**联验边界。** plugins 的 `test/plugins/friends/packaged-cross-root.mjs` 在模拟状态节点、两种 node/link 方向下验证了测试保留种类的定向同步、非受众不可见、换号残留和撤回。入站检查借用新 GET 的签头，两端 runningStreams 均为空，业务开流和派发均为零。matchesPeer 形状拒绝不算运行中反向接纳测试。协议向量只验形状、签名和给定上下文。真实轮次、原始来源、实时撤销、双端服务及开流前后持续核验仍须宿主联验。

**待另批的最小缺口。** 需要 backend 专项网关层在业务前独立取得双方当次接纳与服务证明的能力。即使复用原路径，也需要为首个只读往返另定出站和入站准入，涉及两端宿主门禁、一组限定请求与答复及接口版本审查。须解决未互认时泄露服务状态、重放旧答复和误派发业务的风险，双端绑定挑战、受众、有效轮次、根与机证、实际端点及范围、真实记录与运行服务，限时一次消费，变化或撤回即失效。本次不定义该原语或跨根报文，新增流、路由、通用签名、授权及通道绑定改动均为零。

原有交付门禁仍适用。Mac 必须专项直签、验答、取消、禁正文日志，不能照搬会话 GET 的重试或 local 别名。普通跨机来历不能证明机主，普通 friendOpening 也不能替代 runtime 严验。delegateFriend 只带六项 friend，跨机不签正文，本机 source.local() 不签 subject。缺端点证据或本机等价核验即拒绝。宿主记录仍须专项受理门禁、兼容读账与撤销互斥，不能以权限组绕过或开通用白名单。待访客账正式迁移且语义等价后只替换 A 查询与通知来源。

宿主 API Level 和快照由 backend 在获批范围内更新，本包不注册核心协议。原扫码、会话只读和模型路径不变。实际封装提供方仍须独立验证访客隔离、资产、逐项操作、事务、取消和不离机。
