# 好友事实与同步 v1

好友事实使用 Accord 的签名字节。上游 Accord 与本包的 `accord.mjs` 保持原样。

[friend-graph-v1.json](../schemas/accord/friend-graph-v1.json) 使用 JSON Schema 2020-12，只有文件内引用。根接受多种消息，调用方按操作和方向选 `#/$defs/<名称>`，例如扫描时选 `ScanInput`。所有对象闭形。解析原始 JSON 时拒绝错误 UTF-8、重复键、不成对代理和非安全整数。签名及摘要都按 UTF-8 计算，JCS 使用 RFC 8785。签名只去掉待签对象顶层的 `sig`，保留嵌套签名。

## 无序数组的规范化

发送方先按比较键去重，再按键的 ASCII 严格升序排列，之后才能签名、计算摘要或发送。接收方须拒绝重复或乱序的输入，不得去重、重排或改写已签字节。JSON Schema 的 `uniqueItems` 不检查顺序，各接收方按下表校验相邻键。

| 数组 | 比较键 | 校验方与实现 |
| --- | --- | --- |
| 好友声明 `body.endpoints` | `machine` | 好友图谱接收方在验证声明时检查，见 friends 插件的 `plugins/friends/lib/friend-graph.mjs` |
| 事实交接 `begin` 阶段的 `peerKeys` | 对端根公钥 | 交接接收方检查 |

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
| CommitInput、CommitResult | 本机 `coda/accord@1:commit-friend-facts` 交接的 begin、apply、recover 与 blocked、ready。只描述形状，不登记操作 |

同空间四操作兼容省略 `expectedRoot` 的旧请求。提供时必须匹配服务根。原生具名服务和隧道沿用各自的身份核对。

每个 `(author,kind,id)` 以 version 再以 sig 取最大。任一方 close 永久关闭该轮。双方当前非空 claim 同轮、角色互补、均未关闭才 active。剩余 init 先按 version 再按 author 取大，仅为 pending。交接按采纳顺序逐项处理，各批至多 32 项。

[共用向量说明](../vectors/README.md#friend-graph-v1) 给出复算方法。
