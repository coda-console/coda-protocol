# 纯客户端直连持有机的好友同步与认证 v1

这里定义 Coda 的项目扩展。好友事实使用 Accord 的签名字节，上游 Accord 与本包的 `accord.mjs` 保持原样。持有机 A 的服务 ID 是 UUID，机主根为 a，机器钥为 M。纯客户端持有个人根 b，直接连 A 的好友入口。节点名、机器钥、个人根和服务 ID 分别校验。

两份 schema 均为 JSON Schema 2020-12，只有文件内引用。根接受多种消息。调用方按操作和方向选 `#/$defs/<名称>`，例如扫描时选 `HostedScanInput`。仅验证根无法区分同空间与纯端的授权范围。所有对象闭形。解析原始 JSON 时拒绝错误 UTF-8、重复键、不成对代理和非安全整数。签名及摘要都按 UTF-8 计算，JCS 使用 RFC 8785。签名只去掉待签对象顶层的 `sig`，保留嵌套签名。时间为 Unix 毫秒，有效期左闭右开。

## 无序数组的规范化

发送方先按比较键去重，再按键的 ASCII 严格升序排列，之后才能签名、计算摘要或发送。接收方须拒绝重复或乱序的输入，不得去重、重排或改写已签字节。JSON Schema 的 `uniqueItems` 不检查顺序，各接收方按下表校验相邻键。

| 数组 | 比较键 | 校验方与实现 |
| --- | --- | --- |
| 授权条件 `conditions.presetIds` | 席位 ID | 持有机调用本包的 `hostedInputProblem(operation, input)`，由 [`hostedProblem`](../client/work-environment.mjs) 检查顺序 |
| 好友声明 `body.endpoints` | `machine` | 好友图谱接收方在验证声明时检查，见 friends 插件的 `plugins/friends/lib/friend-graph.mjs` |
| 事实交接 `begin` 阶段的 `peerKeys` | 对端根公钥 | 持有机内核在 `commit-friend-facts` 中检查，重复或乱序返回 `invalid_input`，见 coda 仓的 `backend/src/application/hosted-facts.mjs` |

## 好友事实与同步

[friend-graph-v1.json](../schemas/accord/friend-graph-v1.json) 对应 friends 0.35.1。个人根用 Ed25519 直签 `"accord:record:1\n" + JCS(unsigned)`。整条记录的 JCS 最多 4096 字节，拒绝 cert、自指、关闭轮次与 id 不一致、端点 root 与作者不同。端点与交接对端列表遵循[无序数组的规范化](#无序数组的规范化)。

| 定义 | 含义 |
| --- | --- |
| Record | Claim（LiveClaim 或 Clear）与 Close |
| Head、Item | 三层摘要与原文。claim 的键为对端根，reserve、close 的键为对端根加 `/` 和轮次 |
| Reserve | 携带原始非空 claim，原文 id 仍是对端根。只预留关闭槽，不参与关系折叠 |
| ScanInput、ScanResult | 按 `(lane,author,id)` 的 ASCII 顺序分页，拒循环游标、非末空页、越界、乱序和跨 epoch 拼接 |
| FetchInput、FetchResult | 按位置核 Head、范围和签名。缺项为 null，重扫后再对齐 |
| PushInput、PushResult | 回执与输入逐项等长，只有 stored、known 算送达 |
| LegacyCandidatesInput、LegacyCandidatesResult | 同空间只读旧链接候选，peer 固定为 null |
| HostedScanInput、HostedFetchInput、HostedPushInput | 纯端限定一对根，push 只收 AuthorItem |
| CommitInput、CommitResult | 本机 `coda/accord@1:commit-friend-facts` 交接的 begin、apply、recover 与 blocked、ready。只描述形状，不登记操作 |

同空间四操作兼容省略 `expectedRoot` 的旧请求。提供时必须匹配服务根。原生具名服务和隧道沿用各自的身份核对。纯端仅可对握手返回的 graphId 调用 scan、fetch、push，必须有 `expectedRoot=a`、`peer=b`。A 逐次核当前根、绑定、对端和轮次。push 只收 b 直签给 a 的本轮 claim、撤回或 close。只允许已指定 b 且本机已签本轮 init 或已 active 的关系进入配对。关轮后只保留送达和核对关闭所需的同轮同步。

每个 `(author,kind,id)` 以 version 再以 sig 取最大。任一方 close 永久关闭该轮。双方当前非空 claim 同轮、角色互补、均未关闭才 active。剩余 init 先按 version 再按 author 取大，仅为 pending。交接按采纳顺序逐项处理，各批至多 32 项。同步确认和通道认证均不产生工作台授权。

## 寄宿工作台授权

持有机处理 `use` 授权的 `issue` 或 `update-scope` 时，若输入带 `conditions`，先用 `compileFriendConditions` 生成的校验器检查条件。再将操作名和完整输入传给 `@coda-console/protocol/validate` 的 `hostedInputProblem(operation, input)`。`conditions.presetIds` 不符合[无序数组的规范化](#无序数组的规范化)时返回 `invalid_input`。只有输入校验返回 `null` 才能存储授权和计算 `windowId`。

## 扫码与证明

[hosted-auth.schema.json](../client/hosted-auth.schema.json) 的入口如下。码和 HTTP 头使用无填充 base64url 编码 JCS，解码后还要验证对应对象和规范字节。

| 定义 | 校验 |
| --- | --- |
| PersonCode、InviteCode、QR、Invite | 先核 b 与机主指纹，再核 HTTPS origin、空间、A、M、节点、轮次、时效和签名。a 签 `coda:hosted-invite:1\n` 域。keyHash 是 authKey 的 SHA-256 小写 hex。有效期不超过入网钥期限及 300 秒 |
| Binding | 同一 inviteId 原子绑定 b 和节点，最长 24 小时。首答丢失仅同节点同人可在邀请有效期内用新人证找回 |
| Headers、HostedHeader | 三个头各一份。X-Coda-Hosted 解码为 Open、Resume 或 Request，X-Coda-Person-Proof 解码为 PersonProof，各至多 4096 字节。X-Coda-Request 与人证 requestId 一致 |
| PersonProof | b 签 `coda:person-proof:1\n` 域，受众为 M。id 为 `h1.` 加 `"coda:hosted-bind:1\n" + JCS(HostedHeader)` 的 SHA-256 小写 hex |
| Certificate、Hello | a 以 `accord:cert:1\n` 域给 M 颁证，M 以 `coda:hosted-hello:1\n` 域签回证。proofHash 对整个已签人证 JCS 取 SHA-256 |
| ProofReplay、ChannelReplay | 分别表示持久人证去重键和通道内 nonce 去重键。只用于本地校验，不能从请求接受去重状态 |

一次性 authKey 只交本机网络层，禁止放入 HTTP、日志或同步数据。握手固定空体 `GET /v1/guest/handshake`，续握使用 bindingId。核对受信网络来历、实际节点（名称各 1–128 UTF-8 字节）、身份、轮次、证书、clientNonce 与请求摘要后，才可用新通道。通道截止取签发后 300 秒、证书和绑定截止的最早值。重启丢弃通道。A 须在后续签名请求中核对 channelId 和 serverNonce。

人证满足 `0 < exp - iat ≤ 30000`、`iat - 5000 ≤ now < exp`。核对实际方法、原始路径含原序查询、请求号及原始体 SHA-256，空体也计算。拒绝重复参数、歧义编码、代理改写和超过 1 MiB 的业务体。配对与发现的业务上下文全为 null。其他请求逐项核对环境、窗口、目标、草稿版本和侧栏来源。每次重试换 nonce 并重签，逻辑写沿用 requestId。验完后在调度或缓存命中前原子消费人证，并在通道内拒绝重复 nonce，容量不足拒绝服务。以上跨字段、字节、时间和状态条件由接收方执行。

[共用向量说明](../vectors/README.md#friend-graph-v1) 给出复算方法。
