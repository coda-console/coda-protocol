# 目录封装助手好友接入 v1

对应 coda-env#162。仅冻结内部子协议 `friend-packaged-access/1`，默认关闭，尚未接通。发现沿用 `discovery/2`。旧发现档 `discovery/1` 及其提示层已退役，一律拒绝，不降档、不并行。完整档 `root-lock-revoke-receipt-view/1` 仅用于使用流，见[协商、撤权和重试](#协商撤权和重试)。包版本以本次交付提交中 `@coda-console/protocol` 的 `package.json` 为准。发布后，各消费仓须核对安装产物并精确锁定该版本。以下文件以 `@coda-console/protocol/` 为前缀，Swift 可直接读取 JSON。

- [records-v1.json](../schemas/friend-packaged-access/records-v1.json) 给出独立的 host、gateway 定义和唯一允许的 friendStreams 声明。没有注册进 CORE_PROTOCOLS。
- [wire-v1.json](../schemas/friend-packaged-access/wire-v1.json) 按方向选 `#/$defs/名称`。JSON Schema 2020-12，先按 $id 在本地注册 [friend-graph-v1.json](../schemas/accord/friend-graph-v1.json)，不联网解引用。顶层联合只用来识别消息。
- Node 24 导入 `@coda-console/protocol/friend-packaged-access-v1`。校验失败抛异常，调用方必须拒绝。跨语言复算用[固定向量](../vectors/friend-packaged-access-v1.json)。
- 先让所有接收方识别版本并能拒绝，再交付兼容读账、保留新条件但不开入口的宿主，再交付网关、Mac、核验过的提供方。只有能安全回退后才允许首次写新账。回退先关入口、断流，不能让旧程序直读或恢复旧快照。下文的接入阻断未消除前不得宣告支持。

## 记录与流

R 是使用人根，P 是提供人根。小写 d/c/b 和 a 或 audience 均为机器公钥。D 是 R 的本机宿主与原生端，C 是 R 空间网关，B 是 P 空间网关，A 是授权与会话持有机。host 由访问编排提供，每机一条，记录 ID 为该机 serviceID（UUID）。gateway 由 friends 提供，每机一条，取认证定位到的该机实际记录 UUID。所有者 ID 与钥匙须从当前成员和绑定独立核对。寻址只认宿主核出的地址。签名内的记录号仅用于比对。记录 spec/status 均为空。

沿用 `/v1/records/<kind>/<id>/streams/<name>`。仅 POST，`application/json`，无内容编码，suffix 为空，除 accept 两流外 search 为空。每流一个完整请求和一个完整应答，200 为下表应答，非 2xx 可携带 Failure。只传正文，逐跳新建必要传输头，不转发凭据、任意头或上游地址。流形状 http 允许双向有界字节，方法、原始后缀与查询须由接收端额外核对。宿主定位、互认与管理回读分别用专用解码器。其余处理器先限流读取再调 `decodeStream({kind,name,method,suffix,search,profile}, bytes)`，其后核签和核权。答复调 `decode(type, bytes)`。单用 `checkShape(type, value)` 仅查解析后形状与规范长度。

| 收件记录与流 | 请求 → 成功答复 | 唯一来历 |
| --- | --- | --- |
| A host / manage（只读） | ManageRead → ManageStatus | A 机主本机产品人证 |
| A host / manage | Manage → Managed | A 机主本机产品人证 |
| C 或 A gateway / select（宿主只读定位） | GatewayQuery → GatewayProof | 已验机主的 D 本人入口，或 B 为转送当次封套问候选 A，限同空间定向核同根 |
| D host / route | Route → Selected | D 机主本机产品人证 |
| C gateway / select | Select → Selected | D 机主来历机器证明 |
| D host / start-discovery | Request → Gathered（locate）或 Reply（discover） | D 机主本机产品人证 |
| C gateway / forward-discovery | Forward → Gathered 或 Reply | D 机主来历机器证明 |
| B gateway / incoming-discovery（宿主只读） | MutualQuery → GatewayProof（role=mutual） | B 已接纳的认证好友 C 宿主 |
| B gateway / incoming-discovery | Forward → Gathered（locate）、Reply（discover）或 Failure | 认证好友 C。B 不终结、不签答：locate 原样转给候选 A 并汇集正向答复，discover 原样转给它指名的 A，B=A 时转给本机 accept-discovery |
| A host / accept-discovery | Forward → Located（locate）、Reply（discover）或 Failure | A 独立核实的同空间、同 P 网关 B，须持有 P 当前认可的机钥证书，B=A 同样要求 |
| D host / start-use | Request → Reply | D 机主本机产品人证 |
| C gateway / forward-use | Forward → Reply | D 机主来历机器证明 |
| B gateway / incoming-use | Forward → Reply | 认证好友 C，只转给请求点名的 A |
| A host / accept-use | Forward → Reply | A 独立核实的同空间、同 P 网关 B，B=A 同样核验 |

### 发现封套（discovery/2）

incoming-discovery 和 accept-discovery 按顶层 owner 是否存在一次选定 Forward 或原 Request，失败不回落。B 与 A 只收封套，解出裸 Request 即拒。发现封套只用于 `discovery/2`。调用 `decodeStream` 时须显式指定该档。`checkArrival` 与 `checkRelay` 在发现分支固定只收该档，忽略调用方传入的 profile。`discovery/1` 不再是合法 profile，解码即拒 invalid。完整档的 Request 与 Owner 即使签名都有效，也拒 unsupported。scope 和 accept 的唯一查询串 `?requestHash=` 加 H(完整已签 Request) 均按内层请求计算。选路仍互认。转送封套时 C 宿主在本空间核 checkForward 后直接开好友流，不需要 mutual 条目。各跳不经插件交接，不改字节、不重签。

locate 与 discover 都由持有机 A 裁决，只有 A 签名。B 不终结、不签答、不保存，宿主与隔离处理器用同一条规则，B=A 不另设分支。

- **B 先核：** B 调 `checkArrival(forward,{stream,friend,p,roundId,b,now})`。stream 为实际流名，friend 为认证好友 C 的六项通道事实，p、roundId 取当前绑定与轮次，b 取本机机钥。它做 checkIncoming 的全部核对，再以 checkOwner 核 D 的 Owner、dCert 与 R 直签请求逐项一致。受众由 checkRequest 统一规定：locate 必须签给提供方根 P，其他动作必须签给一台机器，P 不能作 discover 或 use 的受众。
- **locate：** B 按下文候选条件选出本空间至多 16 台 A，把同一份原始封套经 `acceptAddress` 原样定向交给每一台，B 自己也是候选时交本机 accept-discovery。B 只汇集通过 `checkLocated` 的答复，原样放进 Gathered 回 C。B 不保存答复，不代签，不生成替代声明。未答、拒绝、超时的机器不出现在结果里，也不回候选总数、在线数或失败数。
- **discover：** B 按 request.audience 在本空间目录找到那台机器，经 `acceptAddress` 原样定向交给它，B=A 时交本机 accept-discovery。A 签的 Reply 原样回 C。其他结果（A 拒绝、离线、目录里没有这把钥匙）一律回 Failure `unconfirmed`，effects=none，不区分原因。

D 用 `checkGathered` 验 locate 的汇集，用 checkReply 验 discover 的答复。

**候选 A。** B 只问同时满足以下条件的本空间机器：在线；有唯一的 `coda/packaged-access@1` 宿主记录；有 friends 网关记录（本版 A 必须装 friends）；按下段口径是 P 认证的成员。候选只是询问对象，不证明授权：有宿主记录不代表该机对 R 开放了任何助手。不按显示名、地址、D 提供的清单或任意 ID 选机。

**成员核验口径。** B 按自己看得到的目录事实转发：机器记录归属当前空间且版本、封禁状态无疑义，P 签发的成员证书在有效期内，并已在同根互认中验过（见下文 B→A）。缺任一项就不交给该机，B=A 时核本机成员记录与本机钥的同一证书。A 是最终裁决方：A 按下段独立核 B，自己不合格（未认证、已撤证、换锚）就拒绝。B 不必持续绑定远端成员代次，也不必证明 A 的远端撤证在交付和等答期间被及时观察到。理由是 A、B 都是机主自己的机器，请求不离开机主空间：B 晚一步看见 A 撤证，最多把封套交给一台会自己拒绝的本机主机器，不越过机主边界。B 仍沿用 guarded 合并上游与流的取消信号，本机可见的依据变化即取消。跨根一跳（C↔B）不放宽。

A 必须先从真实连接独立核实 B 是 P 当前认可的同空间网关。按认证发件机身份核对当前成员记录和唯一机钥，验证证书由本机管理根 P 签发、仍有效且未撤销，证书公钥与该连接对应的机钥一致。仅有同空间连接或请求中的 b 均不足为凭。B=A 时仅允许从当次已认证的好友入站本机交接，仍须核本机成员记录、管理根 P 和本机钥的有效未撤证书。持续复核至答复写完，失效立即中止。

通过上述核验后，A 才能把已核实的同 P 成员机钥作为 sender 传给 `checkRelay(forward,{audience,p,roundId,sender,now})`，audience、p、roundId 取本机机钥、锚定根与当前轮次。locate 的受众须为 p，discover 的受众须为本机。核 R 直签及时效、b=sender、R 签发给 d 的有效 dCert、D 签 Owner 及时效、profile 固定为 `discovery/2`、r/p/roundId/d/c、请求摘要及 Owner.exp 不晚于证书和请求截止。A 独立核禁用名单，持久消费证明，按本机原账投影。

- **locate：** 本机原账确有对 R 当前启用、同 P/A 同轮、能核锁的行，A 才签 Located：requestHash=H(该 locate)，a 为本机机钥，aCert 为 P 签发的本机当前证书，iat 不早于请求 iat 减 S 且不早于证书 from，exp 不晚于请求 exp 与证书 until。没有就不签，只回 B 一份 Failure。
- **discover：** 只在有可投影的行时签 Reply，items 至少一项。未获授权、无行或任何失败，均回 Failure，不签空页，也不签 Result.error。

没给 R 授权的 A 不向好友暴露任何身份信息：机钥、证书、名字、失败详情都不出 B。

### 使用封套（root-lock-revoke-receipt-view/1）

D 直接点名发现答复里的 A，为使用动作另签 Request。每跳按实际流名解码。D 在 start-use 收 Request，签 Owner 后交给 C。C 在 forward-use 收 Forward，按下文 `checkForward` 核验。B 和 A 在 incoming-use 和 accept-use 只解 Forward，裸 Request、混档、缺档一律拒绝。accept-use 的查询串仍取内层已签 Request 的摘要。

1. B 调 `checkArrival(forward,{stream,profile,friend,p,roundId,b,now})`，stream 为 incoming-use。与发现一样，B 从真实 C 连接核 R、C 和通道，核本机 B、P、轮次、请求签名和 Owner。按上述成员条件只转给 audience 对应的 A。
2. A 按上述成员核验口径确认 B，调 `checkRelay(forward,{stream,profile,audience,p,roundId,sender,now})`。stream 为 accept-use，audience 是本机钥，sender 是实际 B 机钥，p、roundId 来自本机当前好友关系。A 核 R 直签、请求受众与轮次，独立复核 Owner、dCert、摘要与期限。B 和 A 都用本机时钟。
3. A 在 `checkRelay` 通过后调用 `checkUseTarget(request,{subject,p,roundId,audience,grantId,generation})`。它只核完整档使用请求与本机原账同一行，要求 subject 等于 R，提供方根 P、轮次、持有机钥 A、授权 ID 和代次逐项相同。即使当前关系有效，旧轮次或其他持有机的行也不能使用。它不验签，不读取原账行的 profile。调用方提供期望值，禁止从请求回填。A 无需 C↔B 通道事实。宿主仍须消费证明并逐次核权，答复由 A 签，D 用 `checkReply` 验。

本版没有只传 Request 的转送路径。互认挑战只为 Route 选路和 B 与候选 A 的首次互认发起，D 的本人请求一律以封套经 C、B 到达 A。

本人业务的 discovery 只收 locate 和 discover。C 把 Forward 封套原样经本机 `coda/accord@1` 的 friend 流交到 B。通道、范围、B 记录、固定流名均由认证状态和动作选出。仅 B 的两个 incoming 流声明 friendStreams。friends 出站只需既有 friend-streams 权限及专用 accept-discovery、accept-use 各自独立试行组，组本身不授访问权。其他流不开放插件组，不声明 friendCapabilities，不给页面、普通 backend、friend-client、代理或工作流直调。禁止复用会话只读、图谱同步、模型入口、通用借用、资源授权并集或新增业务 HTTP 和页面桥。

### 首次定向与只读签答

同根宿主在原 select 上独立往返。[定位向量](../vectors/friend-packaged-location-v1.json) 与下表使用同一组角色。跨根另走原 incoming-discovery。即使 D=C、A=B 也不能跳过互认。

| 跳 | 第一个可认证的地址 | 谁能应答 |
| --- | --- | --- |
| D→C，receiver | D 在本机 route 验完机主人证、原生来历、当前根 R 和 Route，按选定 c 定位候选，核同 R | C 宿主只签本机网关证明。随后原 Select 仍单独验 Owner、Route、轮次和通道 |
| B→A，provider | B 只为当次已过 checkArrival 的封套发起，按候选条件定位 A 的成员钥匙，核同 P。尚无该 A 的已验证书时才需要 | A 宿主只签本机网关证明，A 须有 friends 网关记录。成功前禁止写出封套。挑战只在本空间往返，结果不回 C |
| C→B | C 在本机按 P、已生效同轮和已绑定 node/link 取得对端机器、证书、scope、两端节点及实时拨号目标 | B 宿主先验实际入站，再签当次反向接纳和本机服务证明 |

**挑战准入与同根确认分开。** 完整档不参与首次互认。仅显式固定 `discovery/2` 的跨机定位可用本次 GatewayQuery.senderCert 与 GatewayProof.cert 取证。允许发一次无业务挑战只说明目标可定向，双方各自验完才确认同根。缺下述准入、隐私或持续失效保障时，发包前即拒绝。D=C、A=B 仍在同一来历内直接核本机唯一实记录，双向验签且两端证书已知，不伪造远端请求。sender=receiver 当且仅当双方机器钥匙相同。

1. D 先由 `takePackagedSource`、`packagedOwner` 核原生机主来历、本机 host 和上表限定的 Route 及修订，B 只为上表限定的当次封套发起。双方按 `here`、`anchored` 独立取本机 serviceID、friendScope、adminRoot、delegationKey、certInfo 的完整证书，核当前机主、根直签、机钥、有效期与自有机器行。任一不明、被封禁或冲突均拒绝。机器目录仅给 delegationKey，Accord 插件投影省略 sig。宿主不得冒领原生 GET、让页面给地址或向 Route/Manage 添证。
2. 按 `member`、`remoteCandidate` 的目录条件核选定钥匙唯一归属。当前自有机器行 owner=id=author，远端节点等于 owner，delegationKey 双向唯一。只查本地空间目录 gateway 复数种类、该作者，至多取两行判唯一。核节点、作者、friends 提供方、空 spec/status 和全目录无歧义的实际记录 UUID，得到候选 recordId。双方须在 crossing.listBackends 各唯一在线，并核真实认证同空间连接。不得按显示名、页面或任意机钥试探、枚举或广播。已知错根、错机、撤回、封禁或身份、成员、记录有疑义时不得发包。不要求 D 安装 friends。A 须有 friends 网关记录才能应答 B 的挑战。
3. 只沿该连接用 `crossing.openStream({owner}, {kind,id:recordId}, 'select', …)`。挑战在目标验根之前即向该定向宿主暴露本方根公钥、机钥与完整公开直签（含期限、sig）的关联，以及空间、两端标识、角色与目标记录。签名不加密，不能据事后拒绝推定未披露。须已允许该可见范围且能限定至该认证路径与目标宿主，否则停用。禁带人证、另一根、好友、授权、路径或业务内容，禁止转发给页面、插件、日志或缓存。每次独立随机 nonce，截止取上游、本机证书、已知对端证书和发起后 30 秒的最早值。

**入站与签答。** C/A 在宿主截获的 select 上先核 `packagedSelectionHeaders`、原节点签头 `nodeCaller` 的 backend 与本机空间，排除 friend、friend-client、插件、委托、派生、票据和代理头。由认证 backend 反查唯一在线成员和机钥，不能先按包中证书选人。按上述本机来源独立核锚与证书。用 `localGateway` 核本机目录归属、唯一实记录、当前 friends 实现、精确五流、仅两条 incoming 对好友开放及 runningStreams 正在运行。核实际路径、唯一内容类型与原始字节，按封闭形状调 `decodeGatewayQuery({kind,id,name,method,suffix,search},bytes)`。原 Select 仍走原解码器，失败不回落、不唤醒冷服务。

两端 expected 的 profile、role 均取本机许可分支，root、space 取本机锚与空间。sender/machine 和 receiver/audience 分别为发起机与应答机的 serviceID/机钥，取本机身份和已核对端归属。recordId 在发起端取唯一候选，在应答端取本机实记录，不能从 serviceID 推算。current 仅在持续核验成立时为 true。不得从待验包抄入 expected。已有独立证书必须先核有效，传入并按规范字节比对，已有可信版本或部分投影须由宿主同时核对其绑定、期限、状态及版本，不能因冲突或读取失败改作首次取证。

- 应答方 C 或 A 调 `checkGatewayQuery(query,expected,now)`，record 为本机实记录，cert 必传本机证书，已有独立发送机证书则传 senderCert。以本机根和认证成员机钥验完整 senderCert、挑战签名、时限与受众。按 (root,machine,audience,role,nonce) 原子占用至 exp，等待后重核并再次验包才签 GatewayProof。禁止透传自填签名原文。只签 H(完整含签名 GatewayQuery)、角色、受众发送机钥匙、当前本机证书、serviceID、实际 recordId、kind、subprotocol、v、本次 profile 和时限。答复不超请求与证书期限，且至多到自身 iat 后 30 秒。
- 发起方 D 或 B 发包前保留原签名挑战及摘要 pending。答复先 `decode('GatewayProof',bytes)`，采用前重核并调 `checkGatewayProof(proof,query,expected,now)`。发现档跨机必传当前本机 senderCert，仅首次无独立目标证书时可省略 cert（不能传 null 或 undefined）。用本机根与候选机钥核完整 cert、答复签名、原挑战摘要、角色、受众、记录与时限。失败或取消也销毁等待。原子消费 pending 后才可在本次有效上下文内使用已验证书。每端在期最多 1024 个，满拒，重启按下文启动时刻边界拒旧请求，时钟不可信即拒绝。
- 仅双方验证后才能递送 Owner/Select、封套或其他业务。业务另核实时服务、证书、来历、轮次和权限。证明只用于本次定向，不授予权限。缺新校验器、混装、旧端只回 Selected 或缺运行证据一律停用。

**运行时拒绝用例。** 静态向量见[发现向量](../vectors/friend-packaged-discovery-v1.json)的 sameRoot.receiver、sameRoot.provider，分别以 d/c、b/a 验挑战与答复。两端各只预置自己的证书。静态验签不能产生 current、证明目录唯一或消费 nonce。以下两条路径均须由宿主联验。

| 变化 | 必须观察到的结果 |
| --- | --- |
| 同名异人、成员换钥、重复 delegationKey、重复候选 | 发前拒绝，入站不签 |
| 撤证再恢复、同钥换证、成员离开再加入、网关重登记 | 旧代次永久取消，即使最终快照相同也丢弃晚答 |
| 断连再连、上游封套取消、切根、超时或并发重放 | 取消在途、删除 pending，不重新采用或派发，重试用新挑战 |

拨号前、开流前、签发及采用前重读上述依据和版本，均指本机可见的依据。沿 `guarded` 合并上游与流的取消信号，用本机 watchPackaged、管理行 onChange、目录 moving（机器和网关）、服务 live.watch/current 和入站 current 监视变化。任一依赖变化即取消，不能靠超时、缓存或两次在线快照保活。

**同空间不追远端代次。** 上表在同空间两跳只以发起方本机可见的变化为准。B 发起的挑战拦得住挑战之前已撤证的 A。挑战与交付之间、交付与等答之间 A 的远端撤证，B 未必及时看见，本版不为此加原语或订阅：按上文成员核验口径，A 自己拒绝，请求不离开机主空间。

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

目录版本不表明新鲜度。离线、撤销绑定、证书失效或服务换号后旧签名可能仍有效，重新接纳还可能见到原版本。即使重拉快照也不能证明远端 UUID 当前存在。实际持有机须在本次请求中独立核对路径、唯一记录、提供方和运行中的五流。缺证明不得用候选建立 mutual、证明在线或授予访问。

### 跨根只读互认

1. C 宿主只为已验 D 来历、Owner 和匹配的 Route 发起。先从有效好友事实和已接纳通道选对端，在 `withPackagedBinding` 内核本侧出站、定向地址与本机唯一实记录。只准宿主用原 crossing 向该 B 的实记录候选发一次 incoming-discovery 挑战。此时不能打开本人业务流。B 读首字节前从本连接原认证签头用 nodeCaller 核 friend，拒 friend-client、backend、代理、插件、派生及委托。按实际路径核唯一持有记录，核已接纳的来机、当前绑定与 C 的定向地址。不得从包内字段选择来机、通道或记录。
2. 双方均须核 localGateway 的 friends 归属、目录、空 spec/status、五流与两条 friendStreams、当前 profile 和 runningStreams。用 boundFriend(runtime=true) 与 packagedEndpoint 重取两端实际节点，核本机锚、双方有效机证、未封禁、无冲突、已同步且各自 foldPair(R,P) 生效。未接纳、待绑定、裸机、缺证或离线即拒。node 绑定对端节点，link 核本侧 linkId 和已绑定 peerNode，两端可不同模式、不同本地标识，范围取实际绑定的同一 scope。两端各调 `checkLocalBinding(snapshot,expected,now)`。expected 含 direction、endpoint、本机 root/key/serviceID/recordId、profile 和 peer 的 machine/rootAuthor/channel/scope/endpoint。current 只由宿主持续核验给出。此快照不出机。
3. B 宿主在原流内限量读规范字节，按顶层 role 的存在选择 `decodeMutualQuery({kind,id,name,method,suffix,search},bytes)`，否则只按封套验证，裸 Request 即拒。只选一次，混装或失败不回落。挑战固定 role=mutual。C 宿主按 GatewayQuery 原域签 root=R、provider=P、roundId、sender=本机 serviceID、senderCert、senderRecordId=C 实记录、audience=b、recordId=B 候选、senderEndpoint/receiverEndpoint=C/B 实际节点、scope、独立 nonce、时限、v、profile 和 requestHash=H(本次 Route)。不送本地通道名、空间成员清单、Owner、业务正文或凭据。
4. B 调 `checkMutualQuery(query,snapshot,expected,now)`。在本地绑定参数外，expected.round 取当前折叠结果，peerRecordId 取已核 C 候选。验 C 直签、证书原件一致、两端反向匹配、B 实记录等于路径与目标。按同根签答相同的限额、时钟、重启和 nonce 规则原子占用，重核后仅 B 宿主签原 GatewayProof，role=mutual、audience=c、cert=B 当前机证、serviceID 与 recordId 取 B 本机、requestHash=H(完整已签 MutualQuery)。有效期不超挑战，挑战不超两证及上游截止，最长 30 秒。双方的 serviceID 由持有机在签名内证明，候选目录不提供该值。不能按 serviceID 派发。
5. C 先 decode('GatewayProof',bytes)，再调 `checkMutualProof(proof,query,snapshot,expected,now)`。expected 取出站本侧参数、round、peerRecordId=B 候选、requestHash=原操作摘要和 pending=在等的挑战摘要。仅在原连接往返内验 B 直签及确切绑定证书，成功后原子消费 pending，失败或取消也销毁等待。双方只为本次操作保留受监视的在途状态。拨号、发包、签答、采用、交付及回包前重核来历、绑定、证书、实际端点、轮次、地址版本、实记录修订及运行实例。换根换钥、关轮、重登记、撤回、失联或代次变化即取消清除，切回也不复活。GET、续交换、候选、单侧快照或自报 mutual 均不能补证。

互认不要求有助手授权，不读授权，不签 Selected，不委托或派发。仅在证明成功后，C 才能为原 Route 另签 Selected。不得复用选路证明转送本人请求。B 的签答不代替本人证明、防重放账本或 A 核权。

signSelected 只准对当次已验 Owner 的 Route 与宿主核出的 B、证书和时限签 Selected，须由宿主独立重建待签对象，按原域签，复核 signal。

### 机主单行回读

A 在原 manage 内先按变更同样的 answerPackaged、packagedOwner、takePackagedSource 核本机原生来历、当前锚定机主、原管理权限、实记录及签给 A 的请求原字节。拒好友、远端、插件、代理、派生及委托。顶层有 action 只走 `decodeManageRead({kind,name,method,suffix,search},bytes)`，固定 status、单个 grantId 和独立 nonce。其余只走原 Manage。不得以缺 enabled 当关闭，失败不尝试另一分支。

在同一可信快照内取唯一有效封装行、原账 revision、实际目标和实时派生锁。ManageStatus 只含 v、profile、requestHash=H(ManageRead)、grantHash=H({holder,grant})、revision、非空 locks 展示文本及 entry。holder 为 {owner:P,service:A 的 serviceID,key:a,space:认证空间 scope}。grant 是旧管理列表同一行的原始 JSON（id、subject、projectId、agentRef、packaged、model、effort、options、name、label、createdAt 毫秒，保留 null）。不序列化 Swift Date，不添加 packagedLocked 或 friendAccess。entry 必填，关闭为 null，开启为账上 {roundId,generation}。这是保存状态，已关轮仍可关。锁须真实核过封装、实例、模型、推理强度、选项和审批档，缺依据、行已撤销或账损坏即拒，不能推断关闭。

Mac 仅在同一本机认证请求内取答复，调 `checkManageStatus(status,read,{profile,current,holder,grant,revision})` 或等价核验。核实 holder、原始行和修订相同后才在该行的 Evidence 中认定 packagedLocked=true，不能从旧列表推断。回读后重查本机身份、连接和代次，旧修订、退役代次、晚答均弃。摘要只关联请求与行，不能认证来源。读取不写账、不升修订、不生成代次、不触发定位或启用。变更后重新读，未知结果下同修订回读不能证明变更未执行。旧列表、旧码与离线关闭语义不变。

### 准入与发现

1. A 的机主先核对原人、目录、实例、封装与锁。以签给 A 的现有产品人证绑定本次方法、路径、请求号及完整原始正文。只收已锚定当前机主和原管理权。用 `checkManage(value,{profile,r,p,grantId,revision})` 比对指定行与原账 revision。开时双方 LiveClaim 直签、互指、同轮、角色互补，按[好友事实](friend-graph.md)另查当前生效且未关闭。原子写该行条件 (P,A 钥匙,roundId,随机 generation)，关时清空，无需好友在线或声明。变更递增 revision 并通知，回新 revision 及代次或 null。重复同状态拒 conflict。旧行、认领、新行默认关闭，重开换代，撤权删原行。账损坏禁用。
2. 好友页不缓存定位。进入或手动刷新时，原生端固定 R、P、轮次与当前空间，优先上次成功的在线同 R 的 C。D 在任何目录探测或转送前核当前本机机主人证（同管理入口，签给 D）、发起设备、非受限原生来历与请求 R。拒绝派生、来历丢失、插件、受限视角。对 Route 和每个 Request 一次一签 Owner。只向 C 发 {request,owner}，不传产品人证。C 核当前同空间成员、真实发送机 D 与本机 C、双方 R 证书、当前锚及生效轮次，调 `checkForward(packet,stream,{profile,r,p,roundId,d,c,space,b},now,host)`（select 不需 b）。space 为认证的完整空间 scope。D=C 也走同一来历门禁。
3. C 只在本地有效认证绑定中按 P 选 B，Selected 回显 Route 的一次随机 nonce，带双方证书并由 C 签。D 宿主调 `checkSelected(selected,route,now,host)` 核对 Route 绑定、C 的签名、双方证书与 Selected 自身时效，再按[签发时间与跨机时差](#签发时间与跨机时差)另核本次选路 Owner 的时间边界。两项都通过后才将 Selected 交给原生端。C、B 在拨号、入站、派发与等待期间各自重核 node/link 互认、端点、范围、根、证书时限、冲突、封禁与当前同轮事实。未同步、裸机器或已关轮均拒。B 对发现和使用封套都调 `checkArrival`。认证 friend.machine=C，author=bindingAuthor=rootAuthor=R。D 的 Owner 与 dCert 随封套原样到达 A。
4. R 直签 locate 给 P，并签入选定的 b。D 签 Owner，经 C 原样到 B。B 以 checkArrival 核过后，把同一封套原样交给候选 A。每台 A 以 checkRelay 核、消费证明、查原账，确对 R 开放了助手才签 Located。B 只把有效答复汇集为 Gathered 回 C，空集仅表示暂不能确认。D 用 checkGathered 验答复与每份 A 证书，再逐个签 discover 给答复中的 A。B 按 audience 定向，A 以 checkRelay 核原账。按 (R,P,A,grantId) 去重，不按名称合并。发现候选不授使用权，点开从 list 重验。禁按缓存放行或扫描全空间授权。
5. 上限只有三条：单次 locate 至多问 16 台 A；同一 R 在 B 上同时至多 1 个 locate 在途，多出的回 Failure `limit`；总截止不晚于原请求 exp。只在进入助手区或手动刷新时发起，不定时轮询、不后台预热、不逐台自动换路。

## 固定动作

locate 与 discover 走发现流，其余动作走使用流。Command 所有字段必填，读操作也带 `body: {}`。下表使用 G 表示 grantId、generation，T 表示 G 加 threadId，V 表示 T 加 viewId，I 表示 V 加 instanceId。所有使用动作均在 A 对指定 G 单行核原 subject=R、P、A、轮次与代次。再从同一行派生本机有效目录、裸实例引用、非空封装、在用插件和执行锁。禁止拼权、按名回退、临时组合、无目录席位。缺任何能力即拒绝。

| action | 参数 | Result 的 data |
| --- | --- | --- |
| locate | 无 | 无 Reply：各 A 签 Located，B 汇集为 Gathered |
| discover | cursor | items 至少一项，每项仅 G、name、supported，下一 cursor |
| list | G、cursor | threads 每项仅 threadId、title，下一 cursor |
| open | T | threadId、按时间顺序排列的最近至多 64 条本人可读对话消息、最多 8 个 views、cursor |
| refresh | T、cursor、waitMs | 同 open，仅返回游标之后的增量（至多 64 条）及当前 views，waitMs 至多 10000 ms |
| create | G、body.text | 明确新建一次，回 Receipt |
| send | T、body.text | 只续发本会话，回 Receipt |
| receipt | G、originalId、fingerprint | 原写入的本人 Receipt |
| view-open | V | 新 instanceId 和资产清单，每项仅 assetId、mime |
| view-close | I | 空对象 |
| asset | I、assetId | bytes 为无填充规范 base64url，解码后 SHA-256 等于 assetId |
| messages | I、cursor | 下一 cursor 及至多 32 条 objectId、version、text、allowed |
| apply | I、operation、objectId、version、body.text | 本机事务 Receipt |

- 游标首取 null，discover/list 每页至多 32 项，返回 null 表示结束，discover 只在还有下一项时给非空游标。`open` 取本次打开时最近至多 64 条可读对话消息，按时间顺序返回。非空页的游标指向返回的最后一条。空页也须返回绑定本次打开位置的有效游标，`refresh` 用它续取第一条新增消息。`refresh` 只返回该游标之后的增量，`waitMs` 是等待上限，A 可立即返回。messages 从初始化到增量。游标不透明，绑定 R、P、A、G（发现绑定轮次）、动作序列及适用会话、实例。游标失效重开，不接受外部偏移、路径或搜索。原 ID 会话每条过 allowsThread 且 person、目录、裸实例与封装全等，关联数据同过滤，打开不创建。
- 原生写仅单目标 submissions，作者 R，纯文字 1–16384 个 Unicode 标量，拒绝 ECMAScript trim 后为空。保留原文，禁附件、命令展开、流程、交接、触发器、工作树及覆盖执行参数。锁定模型、推理、选项、审批档位和工具权限交集。禁止离机、代批准与借机主服务。Receipt 只含 pending、unknown，或原生 accepted 加 threadId，或插件 committed 加严格递增的新 version。
- 只从会话投影按 guestView 开独立实例，绑定 D、R、G、会话和视图，每次 guestBound 复验。只发该插件已发布的清单内资产，单个至多 256 KiB，至多 32 项。按内容地址在原沙箱加载，禁止外连。`messages` 本身只读，不产生提交；宿主在本次调用的 `scope.operations` 给出操作上限，可为空，每项 `allowed` 都是这个上限的子集。读消息仅投影获准对象与本人内容。`allowed` 是该对象逐项准许的 draft、submit，分别保存本人草稿或提交本人文字结果。只映射到该视图已准的本机实例 call，逐项校验参数、对象归属、可写状态、版本和当前可见实例的用户提交。无通用签名、query、流或服务代理，页面拿不到签名材料。需额外本人确认的动作禁用。重连重开实例。
- A 只构造本地单行受限访客主体，owner=false，不接受外来 principal。派生会话、工具、子任务、回调、事件与队列均继承来历，在任何非本机定位、调用、开流前拒绝。不能证明进程与插件不绕行、数据隔离、条件写和查回能力时不得开放。

### 视图事务回调与线上错误

插件只可在本次调用尚未发生任何写入时从 `transact` 返回 `{ error }`。先识别动作，未识别的动作必须返回 `{ error: 'unsupported' }`，不得写入。回调使用宿主接受的错误码，常见值有 `unsupported`、`forbidden`、`conflict` 和 `unavailable`。宿主负责将回调错误映射到线上 `Result.error`，两者不保证同名。

- API Level 91 只把有效的 `committed` 结果视为确定结果。即使插件返回 `{ error: 'conflict' }`，宿主也按结果不明处理，报 `interrupted`，`effects` 为 `unknown`。
- API Level 92 起，宿主将有效的 `{ error }` 视为确定拒绝，零写入。未识别动作返回的 `{ error: 'unsupported' }` 也按此处理。

## 字节、签名与目标绑定

专项记录流上的每个 JSON 实体须恰为 UTF-8 RFC 8785 JCS，无 BOM、尾换行、重复键、不成对代理或 Unicode 归一化。键按 UTF-16 单元排序，数字限非负安全整数。先限原始字节再解析，重新规范化后逐字节相等。H(x) 为 SHA-256(JCS(x) 的 UTF-8 字节) 的 64 位小写 hex。Ed25519 原始公钥写成 ed25519: 加 64 位小写 hex，签名为 128 位小写 hex。按表取对象，仅去顶层 sig，保留嵌套签名。待签字节为域的 ASCII、单个 LF、变换后对象的 JCS UTF-8，不预哈希。

| 类型 | 域 | 签者与变换 |
| --- | --- | --- |
| Cert | accord:cert:1 | 当前 R 对 D/C 或 P 对 B/A 签 {key,from,until} |
| Claim | accord:record:1 | 个人根签 LiveClaim |
| GatewayAddress | accord:record:1 | 机器直签定向地址或撤回，仅用于目录 |
| GatewayQuery | coda:packaged-gateway-query:1 | D 或 B 宿主机器签同根挑战，C 宿主以同域签 MutualQuery |
| GatewayProof | coda:packaged-gateway-proof:1 | C 或 A 宿主机器签同根答复，B 以同域签 mutual 答复 |
| Owner | coda:packaged-owner:1 | D 签，requestHash=H(Route 或完整已签 Request) |
| Selected | coda:packaged-selected:1 | C 签 |
| Located | coda:packaged-located:1 | 持有机 A 签，B=A 时即 B 的机钥 |
| Request | coda:packaged-request:1 | R 逐次直签，将 command.body 替换为同层 bodyHash=H(body) |
| Reply | coda:packaged-reply:1 | 最终受众 A 签，将 result 替换为 resultHash=H(result) |

Gathered 不签名，只是至多 16 份 Located 的容器，没有其他字段。

Request 签入 v、profile、r、p、roundId、d、c、b、audience、requestId、proofId、iat、exp 和整个变换后的 command。不接受代签或 HTTP 人证改作专项证明。locate 的 audience=p，即提供方根，签入的 b 仍绑定选定的 B。其他动作的 audience 是一台持有机的机钥 a，不能是 p（B=A 时 a 与 b 可同，流与动作仍分开）。`signingBytes(type,value)` 返回待签字节，`digest(value)` 即 H。requestId 为随机 UUID，proofId、nonce、generation、instanceId 为独立随机 128 位小写 hex。时间是 Unix 毫秒。证书须 from ≤ now < until，原有帧对证书的起止约束及证书策略均须满足。任何依赖失效立即停用。

### 签发时间与跨机时差

专项容差 `S = PACKAGED_CLOCK_SKEW_MS = 5000` 毫秒。每帧必须满足 `0 < exp - iat ≤ 30000` 和 `now < exp`。同钟要求 `iat ≤ now`，仅跨钟允许 `iat - now ≤ S`。一台验证机上首次可接纳的区间最长 35 秒。签发取本机实际时间，exp 取原有各项截止与本次 iat + 30000 的最小值，已到截止就不签。严禁移动 now、推迟截止或逐跳累加容差。

- 验 GatewayProof 对原 GatewayQuery 或 MutualQuery、Located 或 Reply 对原 Request 时，子帧 iat 不得早于父帧 iat，跨钟可早至父帧 iat − S。子帧 exp 不能晚于父帧 exp。证书边界不减 S。Gathered 逐份验 Located。
- **选路由 D 宿主另核。** Route 不带时间，`checkSelected` 不接收 Owner，单独调用无法核对父子帧时间。D 宿主须保留自己为本次 Route 签发的 Owner，在采纳远端 C 的 Selected 前另核 `issuedInTime(owner.iat, selected.iat, true)`（即 `selected.iat ≥ owner.iat − S`）和 `selected.exp ≤ owner.exp`，任一不满足即拒绝。D=C 时两次签发共用不回退的本机时钟，须满足 `selected.iat ≥ owner.iat`，截止约束相同。原生端只持有 Route 和返回的 Selected，不代替 D 宿主核验 Owner。
- 宿主调用 `checkSelected`、`checkRequest`、`checkForward`、`checkOwner`、`checkIncoming`、`checkLocated`、`checkGathered`、`checkReply` 时在 now 后传本机机钥 host，省略时严格。只从可信本机上下文传入，不能从待验帧读取。checkArrival、checkRelay 及挑战验证从各自的认证上下文区分双方。自验和发起方复验自己保留的挑战严格。D=C、B=A 本机交接的机器帧严格。
- R 直签的原生端和宿主是独立时钟，即使使用回环连接。原生端复验自己保存的 Request 仍严格。原生端采用通过校验的 Selected、Located 时，本地路径起点取该帧 iat 与验收时刻的较早值，再与证书和父路径起点取较晚值。保留原始签发时间验签及比较，终点不变。
- 远端 Query（含 mutual）及 Owner 在内存预占前须满足 `iat - 本进程启动时刻 > S`，防止重启丢失预占后再次接纳先前的快钟帧。双方时钟一致时，启动后约 5 秒内签发的远端包可能被拒。远端慢 S 时约为 10 秒（2S）。本机直接交接仍要求 iat 不早于启动时刻。时钟回退或不可信时按原规则拒绝。
- A 持久消费时在写锁内以相同规则复核 Request，至原 exp 才清理。旧端仍可能拒绝需要容差的帧。写入可能已交付时只查回，不自动重发。侧栏查回结果仍不确定时，只有查回 Request.iat 至少达到原写 exp + S 才能允许放弃并刷新，确保 A 接纳查回时已过原截止。

B 转送发现与使用请求时都调用 `acceptAddress(request, holderId)`，取 record、name、method、suffix、search 给 openStream，附原始正文与 signal。holderId 是 B 自己定位到的 A 的 serviceID：locate 为每台候选 A，discover 和使用动作为 audience 对应的那台。唯一原始查询串是 `?requestHash=` 加 H(包含 sig 的完整 Request)，禁止重复、编码变体或多余参数，同一 locate 对每台候选 A 用同一查询串。机器签名均不授予 R 的意图。

`checkRequest(request,now,host)` 只验专项签名及静态限制。持有机接收使用封套按上文依次解码、验转送、核原行，单独调用 `checkUseTarget` 不能验签或授予权限。

D 调 `checkGathered(gathered,request,now,host)` 验 locate：先核原请求本身，R 签名与时效有效、动作为 locate、档为 `discovery/2`，空结果也不例外，否则动作不对或迟到的空答复会被当成本次定位的合法结果。再逐份核 A 签名、requestHash=H(该 locate)、P 签发给 a 的有效 aCert、按上述签发时间规则核请求上下界及严格的证书上下界（B 对单份答复调 `checkLocated`，同样先核原请求），同一 a 重复即拒，任一份不合格整份拒绝。D 调 `checkReply(reply,request,now,host)` 验 discover 等其他动作：最终受众签名、原请求全摘要、r、适用代次（非使用为 null）、动作和结果。答复 iat 至多比跨钟请求早 S，exp 不超过请求截止，使用发送时保存的请求比对。原生端还需核本地访问代次、当前根、通道和实例仍有效，晚答丢弃。网关原样返回，不落正文、签名、凭据、重试队列，不回调。

## 协商、撤权和重试

每跳只接受 v=1。管理、互认、选路、定位与发现沿用 `discovery/2`，Located 和 Gathered 只答该档的 locate。使用请求单独采用 `root-lock-revoke-receipt-view/1`。同一请求从发起到答复的 profile 必须一致。宿主从已核实现和本次可信上下文取档，禁止从来包选档或自动降档。`discovery/1`、B 签的定位答复、Hint 与 HintAck 已退役，解码即拒。

宿主调用 `decodeStream`、`checkForward`、`checkIncoming` 等需要指定档位的校验器时，一律显式传入 `profile`，省略即拒 `unsupported`。四条使用流以及 `checkArrival`、`checkRelay` 的使用分支都须显式指定完整档。发现流的 `checkArrival`、`checkRelay` 固定按 `discovery/2` 校验，忽略调用方的 profile。`checkRelay` 省略 stream 时仍按 accept-discovery 处理。

各端须已核安装本次契约及宿主实现，档名和 Selected 本身不能证明已互认。核对所有应答（含 Managed、Located、Gathered 与 Failure）。缺版本、缺安全能力、旧端、混装或多字段均拒绝，隐藏或提示升级。

仅支持发现的宿主仍须有管理、定位、互认、选路及本人发现所需全部核验、锁定、撤权、取消和防重放能力。网关五流仍须在运行，use 入口一律拒绝。只准 locate 和 discover。A 只返回已核 R 对应且当前启用、同 P/A 同轮、未撤销并能核锁的行，回包前复核。

`discovery/2` 的发现答复中，每项 `supported` 恒为 `false`，接收方仍须严格校验为 `false`。该字段不作使用门禁，能否使用以完整档 `list` 的实际结果为准。持有机无使用能力时可签回 `Result.error: unsupported`。旧端可能只返回未签名的失败，客户端按「不可确认」处理。

Reply 至多 524288 字节，其余实体各至多 65536 字节，含包装，按每跳较小可用预算构造；超限拒绝或分页，禁止截断。总截止取本次证明截止与发起后 30 秒较早者，不因换跳延长。

- 验签、核禁用与来源后，持有机 A 按 (本机机钥 a,r,proofId) 原子持久消费至 exp，locate 与 discover 记在同一本账。locate 的签名受众虽是 P，消费键仍取本机机钥，各台 A 各记各的，互不判重。B 不消费证明，也不记「已转送」，B=A 时只有持有机这一次消费，不会自己和自己撞键。以后 B 若需单独记录，键须带用途 gateway，与持有机区分，签名受众仍是 P。重启不清，时钟回退须拒绝不可靠窗口。每根最多 1024 条未过期证明，每机最多 65536 条，满拒 limit，不逐出有效项。D→C 的 Owner 按 D、请求摘要在有效期内去重。证明重放拒 replay，重试必须新证明。
- 写入按 (R,grantId,generation,requestId) 唯一，指纹为 H({r,p,audience,command})，仅去掉 command.instanceId。保留动作、目标、对象版本、正文和封装代次，排除路径与证明。相同 ID 异指纹 conflict。重签同内容也重核权，只回本人已有结果。receipt 用新请求号、原 originalId 与指纹，不重做。未知保持 unknown，失权不回旧结果。实例重开和两机并发仍须校验业务版本。无持久去重或无法在进程中断后查回的写禁用。
- 接纳、派发、恢复、工具、事务提交和回包前重读同一行。A 按授权串行化撤权和插件提交，插件事务原子保存结果及指纹。提交前失权不写，提交后不回滚。原账变更唤醒等待，按行取消在途及排队工作、销毁实例，不按全账 revision 误杀。新授权默认关，重开后重新发现，旧证明、实例、回执和队列不复活。锚、钥匙或轮次变化须重开，已知关轮立即拒绝，跨机同步延迟时在 A 撤权。
- 每跳把上游断开、超时、撤销和通道变化合并进 signal，下游开流和读写均接收它。断线或切根立即停签、遮蔽、禁写，按空间、R、P、A、G 隔离并销毁页面与缓存，切回也不收旧答复。在线用有界刷新，失去新鲜答复即停用。取消不能追回已送达的请求。
- 完整档的最终受众可签 Result.error，错误集见 schema。`discovery/2` 的 A 只签正向结果：Located，以及至少一项的 discover Reply，其余一律回不签名的 Failure，只到 B。B 回 C 时 locate 只回 Gathered，discover 只回 A 的 Reply 或 Failure unconfirmed。对外关于 A 的非肯定结果只有 unconfirmed 这一类：好友分不出目录里没有这台机器、A 离线还是 A 拒绝，D 也只显示「不可确认」，即使手上有该 A 的 Located。`discovery/2` 不用 holder_offline，schema 拒之。其余 Failure 只说本人请求或通道：无网关 gateway_unreachable，同一 R 已有 locate 在途 limit，封套不合格 invalid，空 Gathered 即暂不能确认。中途 Failure 只作失败提示，不证明业务结果。超时 timeout，取消 cancelled。仅确证未交付且无效果才能报 effects=none 并换路重签，拒绝、冲突、缺能力不得换路试权。写入一旦可能送达而无可信定论（含坏签名、断流、无答复）一律 unknown，只重签查回。禁自动重做或离线展示正文。

## 互验与运行时边界

[发现向量](../vectors/friend-packaged-discovery-v1.json) 沿用[原向量](../vectors/friend-packaged-access-v1.json)的 now、keys、seeds、target 和[定位向量](../vectors/friend-packaged-location-v1.json)的 channel、addresses 与两端 serviceID。sameRoot.provider 是 B 发起、A 应答的同根挑战，A 的网关记录为新的 recordId。selection 绑定 route。queryBytesHash/proofBytesHash 是待签字节的 SHA-256。read/off 和 reread/on 分属变更前后。

- **locate**：{owner:locateOwner,request:locate} 的受众是 p。gathered 里是 a 与 b 两台持有机对它的 Located，b 即 B=A。两台都以 sender=b 的 checkRelay 接受同一封套，relay.locateSearch 是它的 accept 查询串。
- **discover**：relay.hash 为 {owner:discoverOwner,request:discover} 的摘要，relay.search 是它的 accept 查询串。sender 为认证机钥，换成 wrongSender 或将设备证书替换为 wrongCert 均须拒绝。arrival.discover 与 arrival.discoverOwner 是受众为 b 的 B=A discover，B 以 checkArrival 放行，本机 accept-discovery 以 audience=sender=b 的 checkRelay 接受。
- **反例**：relay.reject 与 arrival.reject 都以 locate 封套为起点，分别断言 A 的 checkRelay 与 B 的 checkArrival。at 为 packet、request、owner 或上下文 context，按 path 替换 value，有 signer 时以该种子重签被改对象（r 签 Request，d 签 Owner）。arrival.reject 的 packet 项也须在 decodeStream 拒绝。reject 按 at 选对象、按点分 path 替换 value：query/proof 使用 selection，incoming/outgoing 为 B/C 的 expected，clock.now 为验答时刻。变更 query、proof、discover、discovered 后分别以 c、b、r、a 重签。gathered 项改的是其中第 N 份 Located，有 signer 时以该种子重签那一份，断言 checkGathered 的 error。
- **退役样本**：retired 原样保存 6.78.0 的 `discovery/1` locate 封套、B 签的定位答复和其中的 Hint，各处都须拒绝。

[使用向量](../vectors/friend-packaged-use-v1.json) 的 apply 和 open 分别给出四跳共用的请求、设备证明和签答。复用原向量的 now、keys、seeds，按[向量说明](../vectors/README.md#friend-packaged-access-v1)核对反例。

Node 24 在本仓运行 `npm ci --ignore-scripts`、`node --test 'test/friend-packaged-*.test.mjs'`。Swift 从同版包取四份 JSON，按签名表和上述步骤重算。

静态向量验证规范字节、签名、用途和给定上下文，不证明成员、连接、轮次或授权的当前状态。协议包不启用生产入口。

下游须用真实认证签头、两种 node/link 方向、实际记录与运行服务联验无授权互认及有授权发现，验证读前拒绝、无派发、原子消费与并发重放、重启、撤回及在途失效。A 验回读前后原账和通知不变、离线关闭及重开换代，Mac 验换根弃答和仅展示。缺任一步均停用。宿主只在已有专项入口处理，不扩展传输、绑定、记录、流、HTTP 路由、凭据或通用签名能力。

原有交付门禁仍适用。Mac 必须专项直签、验答、取消、禁正文日志，不能照搬会话 GET 的重试或 local 别名。普通跨机来历不能证明机主，普通 friendOpening 也不能替代 runtime 严验。缺端点证据或本机等价核验即拒绝。宿主记录仍须专项受理门禁、兼容读账与撤销互斥，不能以权限组绕过或开通用白名单。待访客账正式迁移且语义等价后只替换 A 查询与通知来源。

宿主 API Level 和快照由 backend 在获批范围内更新，本包不注册核心协议。原扫码、会话只读和模型路径不变。实际封装提供方仍须独立验证访客隔离、资产、逐项操作、事务、取消和不离机。
