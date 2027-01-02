# 共用测试向量

后端和各客户端各自拿同一版本的向量核对自己的实现，不再互相读对方的源码。除下文单独说明的向量外，每个向量是一份 JSON 正本 `<名字>.json`，配一份 JSON Schema `<名字>.schema.json`（draft 2020-12）。schema 写明文件的形状和怎么用，正本必须符合它。`test/vectors.test.mjs` 检查每份 schema 本身合法、正本符合 schema，再按下面各节的规则自检。

用法：

- JS：`import kinds from '@coda-console/protocol/vectors/timeline-kinds.json' with { type: 'json' };`（导出 `./vectors/*`）。
- Swift：直接读包里 `vectors/` 下的 JSON 文件。不生成代码。

向量是包的一部分，按 README 的「版本」一节升版本：加向量或加样例升次版本。改动已有向量的含义也升次版本，并在 CHANGELOG 里写明。

下面每节分三部分：

- **用途**：这份向量判定什么。
- **来源**：整理时依据的 Coda 主库（`coda-console/coda`）文件和提交。
- **接入**：客户端由哪个检查读它、断言什么；后端由哪个测试读它、断言什么。

主库以后改了来源里的约定，先在这里更新向量、发版，两端再升依赖。

`accord.json`（Accord 身份怎样显示）早于这套约定，由 `test/accord.test.mjs` 对照 `accord.mjs` 检查。

## timeline-kinds

**用途**：一个会话的历史里可能出现的所有 `kind`。

- `stored`：后端存储的条目种类，后端只接受这些。
- `derived`：后端历史分页另外插入的种类，不在存储里：`process_summary` 把一段调用折叠成一条，`place` 标出一条记录的位置。

**来源**：主库提交 `e560ffe52ce8b156f4bc29df88332ac8a23c5add`，取以下文件：

- `backend/src/storage/schema.sql`
- `backend/src/components/history/conversation-history.mjs`
- `Sources/CodaCore/ConversationHistoryProjection.swift`
- `Tests/CodaCoreTests/TimelineKindsChecks.swift`

**接入**：

- 客户端：`TimelineKindsChecks.swift` 读这份向量，断言 `stored` 与 `derived` 的每个种类都在 `TimelineKinds.written` 里：客户端认得、放得下、显示得出。
- 后端：存储层的测试读这份向量，断言 `items.kind` 的约束正好是 `stored`，历史分页只插入 `derived` 里的种类。

## jcs

**用途**：RFC 8785（JCS）规范化。`json` 是 JSON 文本，按文本给出，这样键的顺序、转义和数字的写法能原样传到实现。

- `canonicalize`：把 `json` 解析后规范化，结果的 UTF-8 必须正好等于 `jcs`。覆盖：
  - 键按 UTF-16 码元排序。
  - 字符串只转义 `"`、`\` 和控制字符（`\b \t \n \f \r`，其余写成小写的 `\u00xx`）；`/`、DEL 和非 ASCII 字符原样写。
  - 数字按 ECMAScript 的最短往返写法（`-0` 写成 `0`，`1e21` 写成 `1e+21`，`1e-7` 写成 `1e-7`）。
- `reject`：没有规范形式的值（落单的 UTF-16 代理项），必须拒绝。解析器拒绝或规范化时拒绝都算。

**来源**：主库提交 `e560ffe52ce8b156f4bc29df88332ac8a23c5add`，取以下文件：

- `backend/src/domain/jcs.mjs`
- `backend/test/accord-crypto.test.mjs`
- `Sources/CodaCore/AccordJCS.swift`
- `Tests/CodaCoreTests/AccordChecks.swift`

**接入**：

- 客户端：`AccordChecks.swift` 的规范化部分读这份向量，断言 `AccordJCS.canonicalize` 对每条 `canonicalize` 都得到 `jcs`，对每条 `reject` 都拒绝。
- 后端：`backend/test/accord-crypto.test.mjs` 读这份向量，断言 `jcs()` 对每条 `canonicalize` 都得到 `jcs`，对每条 `reject` 都抛错。

## friend-invite-seal

**用途**：好友邀请的封装（EnvelopeV1）：`{ header, ciphertext, tag }`，二进制字段都写成无填充的规范 base64url。

1. 用临时私钥和 `header.recipientPublicKey` 做 X25519，得到 `sharedSecret`，全零时拒绝。
2. 以 `header.salt` 为盐、`info`（`coda/seal-friend-invite/v1`）为 info，做 HKDF-SHA256，得到 32 字节的 `key`。
3. 用 AES-256-GCM、`header.nonce`，以 header 的 JCS（`aad`）作附加认证数据，封装邀请对象的 JCS（`plaintextJcs`）。

header 恰好是 11 个字段。

- `seal`：用给定的私钥、盐和 nonce 封装 `plaintext`，结果与 `envelope` 逐字节相同；用 `recipientPrivateKey` 打开 `envelope`，得到 `plaintext`。中间值（`sharedSecret`、`key`、`aad`、`plaintextJcs`）用来定位哪一步不一致。第一例的密钥取自 RFC 7748 §6.1，盐和 nonce 全零。
- `refuse`：header、密文或 tag 改动过的封装，必须打不开。
- `weakRecipientKeys`：不足 32 字节，或协商结果全零（小阶点）的收件公钥，不能为它们封装。
- `base64url`：只接受无填充的规范形式。`reject` 里有带填充的、含其他字符的、最后一个字符有多余位的，以及长度不可能的。

**这里的私钥、盐和 nonce 全部是固定的测试值，只用于测试**，不能用来封装真实的邀请。

**来源**：主库提交 `e560ffe52ce8b156f4bc29df88332ac8a23c5add`，取以下文件：

- `Sources/CodaCore/FriendInviteSeal.swift`
- `Tests/CodaCoreTests/FriendInviteSealChecks.swift`
- `backend/src/domain/jcs.mjs`

**接入**：

- 客户端：`FriendInviteSealChecks.swift` 读这份向量，不再启动 Node 比对，断言：
  - 用 `seal[]` 给的临时私钥、盐和 nonce，`FriendInviteSeal.seal` 的结果与 `envelope` 逐字节相同。
  - `refuse[]` 的封装都打不开。
  - `weakRecipientKeys` 的公钥都不能封装。
  - `Base64URL.decode` 接受 `base64url.accept`，拒绝 `base64url.reject`。
- 后端：这份向量的 `aad` 与 `plaintextJcs` 由 `backend/test/accord-crypto.test.mjs` 读，断言 `jcs()` 对 `envelope.header` 和 `plaintext` 分别得到它们。

## composer-protocol

**用途**：协议记录按种类列出的清单样例：后端怎样序列化，两个客户端就怎样解码。

- 包含一条 `coda/composer@1`（输入框里启用的模式及其状态）和一条 `coda/submission@1`（发出了什么、送到了哪里）。
- `revision` 写成 `<实例>:<计数>`：同一实例内按数值比较计数，新实例从自己的计数重新开始。

这份文件是唯一正本，从主库原样迁来，两端不再各留一份。

校验 `composer-protocol.schema.json` 时先将同版本 `client/common.schema.json` 按其 `$id` 注册到同一个 Ajv。样例引用客户端契约 `$defs/composerListing`，额外要求两个数组各至少一条，以覆盖两类记录的解码。实际清单允许任一或两个数组为空，使用 `composerListingProblem` 校验。原始清单供后端整份比对，保持单项目样例不变。`test/vectors.test.mjs` 另用 `client/http.json` 中 submissions 的「首投停用」「续投停用」等 HTTP 200 回执校验向量，确认未投递时允许 `inputId: null` 且没有结果 thread。

**来源**：主库提交 `e560ffe52ce8b156f4bc29df88332ac8a23c5add`，取以下文件：

- `Tests/Fixtures/composer-protocol.json`
- `backend/test/composer-modes.test.mjs`
- `Tests/CodaCoreTests/ComposerModeChecks.swift`

**接入**：

- 客户端：`ComposerModeChecks.swift` 读这份向量，断言：
  - composer 记录解出启用的模式和 `revision`，计数跨位数按数值比较，新实例从自己的计数开始。
  - submission 记录判为送达，并打开它创建的会话。
- 后端：`backend/test/composer-modes.test.mjs` 读这份向量，断言 `coda/composer@1` 与 `coda/submission@1` 写入后再按种类列出，去掉宿主私有字段，与这份文件整份相等。

## telemetry-gap

**用途**：客户端上报的遥测事件 `gap`：会话正文静止时视口里出现的空白。`event` 是这个事件在上报请求 `events[]` 里的样子（已经入队，带 `id`、`at`，构建知道自己的提交时带 `commit`）的 JSON Schema，它的 `properties` 列出客户端发送的每个字段，以及字段的类型和取值：

- `reason`：空白从哪里来。
- `held`：这一行的最小高度为什么被保留。
- `trail[]`：此前的步骤，只含固定代码和计数。
- `commit`：发出它的构建的提交号（`Telemetry` 入队时补上），`[a-f0-9]{1,40}`，可带 `-dirty`。

客户端不发 `event` 里没有的字段。`valid` 的每个样例都符合 `event`，服务端会存下；`invalid` 的样例都不符合，服务端一个也不存。

**接收时刻**：`receivedAt` 是服务端收到每个样例的时刻（毫秒，`2026-10-16T08:00:00Z`）。服务端只信 `at` 在接收时刻之前 7 天到之后 1 天之间的事件，每个样例的 `at` 都在这个范围里（接收时刻前一分钟），所以正例按时间不会被丢、反例只因它说的那个字段被拒。接入时把服务端的时钟固定在 `receivedAt`，不要改样例的 `at`。每个样例的 `id` 各不相同，正反例可以送进同一个库，按 `id` 查存没存。

**来源**：主库提交 `e560ffe52ce8b156f4bc29df88332ac8a23c5add`，取以下文件：

- `telemetry/server.mjs`
- `telemetry/test/telemetry.test.mjs`
- `Sources/CodaCore/BlankTrail.swift`
- `Sources/CodaCore/RowGaps.swift`

**接入**：

- 客户端：遥测检查读这份向量，断言：
  - `RowGaps.Kind` 的取值等于 `event.properties.reason.enum`，`RowGaps.Retention` 的取值等于 `event.properties.held.enum`。
  - `BlankTrail.gap` 的事件经 `Telemetry.summary` 入队后（补上 `id`、`at` 与 `commit`，也就是上报请求 `events[]` 里的那一项）符合 `event`，键都在 `event.properties` 里。`BlankTrail.gap` 自己的输出还没有 `id` 与 `at`，不在那一步断言。
- 后端：`telemetry/test/telemetry.test.mjs` 读这份向量，不再读客户端源码，服务端的时钟取 `receivedAt`（与那里 `fixture` 的时钟 `Date.parse('2026-10-16T08:00:00Z')` 相同），断言：
  - `valid` 的样例都存下，`invalid` 的样例都不存。
  - 服务端接受的 `gap` 取值与 `reason.enum`、`held.enum` 相等。

## view-bridge

**用途**：插件页面里 `window.coda` 的成员，按引入它的 API Level 分组列出。

- Level N 的宿主提供 N 及以下各级的全部成员；`apiLevel` 是这份清单截至的 Level。
- 这里只列成员名。对第三方承诺了什么（事件、字段、目标）写在 [`stable/view.json`](../stable/view.json)，那里列出的每个 `window.coda.*` 成员都必须在这里出现。

**来源**：主库提交 `e560ffe52ce8b156f4bc29df88332ac8a23c5add`，取以下文件：

- `scripts/skeleton.mjs`
- `backend/src/resources/api-surface.txt`
- `backend/src/components/plugins/plugin-extensions.mjs`
- `Sources/CodaCore/PluginViewDocument.swift`

**接入**：

- 客户端：页面桥的检查读这份向量，断言 `PluginViewDocument` 里 `window.coda` 的成员集合等于各级 `members` 的并集。
- 后端：`scripts/skeleton.mjs` 的页面桥与 API Level 检查读这份向量，断言 `api-surface.txt` 的 `bridge` 行（成员与 Level）与这份文件一致，`apiLevel` 等于后端的 API Level。主库加桥成员，要先在这里更新向量。

## resource-calls

- **用途**　原生资源能力的声明和原写的只读查回。`definitions.valid` 是 observe 两个种类的最小示例，省略业务约束。`invalid` 不合形状，`semanticInvalid` 形状合法但定义应在 `at` 拒绝。`requests` 区分正常调用和只收空对象的查回。`responses` 给出四种查回结局。
- **来源**　[协议定义与调用](../docs/protocol.md#原生调用的资源能力)、[查回约定](../docs/protocol.md#原生写调用的只读查回)。
- **接入**　`test/vectors.test.mjs` 检查清单和定义、请求与回答外壳。后端可据此核对声明及查回分流，客户端可核对请求编码和四种结局的解码。

## friend-resource-grant

**用途**：持有机凭什么放行一位经委托而来的好友，分四部分：

- `delegatedFriend`：宿主注入的委托好友身份 `DelegatedFriend`（`plugin.d.mts`）。`schema` 是它的 JSON Schema，字段与 `plugin.d.mts` 逐一对应。宿主按绑定核验公钥（主库 `backend/src/domain/friend-delegation.mjs` 的 `receiveDelegation`）：`author` 恒等于 `bindingAuthor`；个人绑定带 `rootAuthor`，且 `rootAuthor`、`author`、`bindingAuthor` 是同一个键，`machine` 是好友这次发起请求的设备，可以不同；裸机器绑定没有 `rootAuthor`，且 `author`、`bindingAuthor`、`machine` 是同一个键。`valid` 都符合 schema 也都满足这条绑定关系，其中 `grantSubject` 为真的（带个人根身份 `rootAuthor`）才能是资源授权的 `subject`，裸机器绑定没有 `rootAuthor`，任何授权都放不进来；`invalid` 都不符合 schema（`rootAuthor` 写成 `null`、键不是 `ed25519:` 小写十六进制、缺字段、通道不是 `link:`/`node:`、多出二次转授的 `delegatedFriend` 或本机的调用人身份 `principal`）；`semanticInvalid` 是语义反例：字段齐全、格式都合法、符合 schema，但破坏绑定关系（有 `rootAuthor` 而它不等于 `author`、有 `rootAuthor` 而 `author` 不等于 `bindingAuthor`、裸机器绑定而 `author` 不等于 `machine` 或 `bindingAuthor`），宿主必须拒绝、不注入。
- `friendCapabilities`：好友共享能力默认关闭，`closed` 列出本包里没写 `friendCapabilities` 的定义；`admit` 的每一例，当且仅当 `kind` 的定义声明了 `capability`、且这项能力列了那个 `operation` 或 `stream` 时放行（`admitted`），权限组名不是能力名，权限组里的操作也不因此放行；`declare` 把 `valid`、`invalid` 里的 `friendCapabilities` 放进 `definition`，前者 `definitionProblem` 通过，后者被拒、报错落在 `at` 或它下面（未知的操作与流、缺 `operations` 与 `streams`、`conditions` 的外部 `$ref`、元 schema、异步）。
- `testProtocols`：仅供测试的协议定义，各自通过 `definitionProblem`。`remote-browser/browser@1` 是带 `give` 的完整样例；`demo/exec@1` 的好友共享能力 `restricted-exec` 声明了 `conditions`（`{ dirs: string[] }`），带条件的授权样例都挂在它上面；`coda/session@1` 的 `session-read` 没有声明 `conditions`。
- `resourceGrant`：`coda/resource-grant@1` 六个操作的 `input`、`result` 各自的 `valid` 与 `invalid`，判的是通用报文 schema。`valid` 里资源种类是版本化协议名的授出请求与结果里的每份授权（`update-scope` 的输入按 `grantId` 对上同一份授权，同一个 `grantId` 全文件是同一份授权）还都满足目标协议的能力约束：`capability` 是那个协议（本包的定义或 `testProtocols`）在 `friendCapabilities` 里声明的一项；这项没声明 `conditions` 就不写 `conditions`；声明了的，授出请求与授权都必须写、且合它的 schema，`update-scope` 的输入可以不写（原条件不变，如只改 `grant-3` 的 `expiresAt`），写了也须合它。每个操作还有资源种类为原生模型接口名（`openai-completions`、`openai-responses`、`anthropic-messages`、`openai-speech`，`resource.id` 是小写 UUID）的样例：`grant-4`、`grant-5` 是模型服务授权：原生模型接口的能力由宿主模型服务组件声明（`model-use` 只是举例），不在 `friendCapabilities` 里，所以不参与上面的能力约束核对，反例有非 UUID 或大写的 `id`、`gemini-generate` 等既不是协议名也不是这几个接口名的种类。部分操作另有 `semanticInvalid`：符合通用报文 schema，却违反上面的能力约束（`session-read` 带 `dirs` 条件、`coda/session@1` 没声明的能力、不合 `restricted-exec` 条件 schema 的 `conditions`、`restricted-exec` 的授出请求与授权省略 `conditions`），持有机核验时必须拒绝。写操作不带自己的 `requestId`；撤销成功（`revoke` 的结果，以及 `lookup-request` 查回 `found`、`operation: "revoke"` 的 `outcome.result`）的 `state` 恒为 `revoked`，`active`、`expired` 都被拒，撤销失败的 `{ error }` 照收；`lookup-request` 的 `found` 与 `not-found` 两支都有正反例。

这份文件是这几条约定唯一的样例正本，后端与客户端不另留一份。

**来源**：本包 `plugin.d.mts`（`DelegatedFriend`；绑定关系依主库 `backend/src/domain/friend-delegation.mjs` 的 `receiveDelegation`）、`schemas/protocol/v1/definition.json`（`friendCapabilities`）、`schemas/protocol/v1/session.json`（`session-read`）与 `schemas/protocol/v1/resource-grant.json`；设计依据 coda-env 提交 `397b01e7bab447fd9e2ef48f3d5d72c5f107f0bd`（#62）的 `docs/proposals/unified-friend-space-and-resource-grants.md`。

**接入**：

- 本包：`test/vectors.test.mjs` 断言 `delegatedFriend.schema` 的字段与必填项正是 `plugin.d.mts` 里 `DelegatedFriend` 的，正反样例各如其分，`valid` 都满足绑定关系、`semanticInvalid` 都符合 schema 而不满足，`grantSubject` 恰在带 `rootAuthor` 时为真；`testProtocols` 都通过 `definitionProblem`；`resourceGrant` 的 `valid` 都过通用报文 schema 且满足能力约束（原生模型接口名的种类不核能力；授权的 `subject` 是某个 `valid` 好友的 `rootAuthor`，或一个群），`semanticInvalid` 都过通用报文 schema 而不满足能力约束；`test/protocol.test.mjs` 断言 `closed` 正是本包没写 `friendCapabilities` 的定义，`admit` 按本包的定义判得出 `admitted`，`declare` 经 `definitionProblem` 与 `ownedProtocolsProblem` 判得出，`resourceGrant` 的每个值经 `RESOURCE_GRANT_PROTOCOL` 对应的 schema 判得出。
- 后端：登记 `coda/resource-grant@1`、注入 `delegatedFriend` 与接管 `friend-read` 时，测试读这份向量，断言注入的身份符合 `delegatedFriend.schema`、`semanticInvalid` 的好友不被注入、裸机器绑定不被任何授权放行，`resourceGrant` 的 `semanticInvalid` 被持有机拒绝，准入只放行 `admit` 里 `admitted` 的组合，各操作的输入与结果按 `resourceGrant` 收拒，撤销与查回撤销从不答 `active`、`expired`。
- 客户端：解码资源授权的检查读 `resourceGrant` 的结果样例，断言 `valid` 都解得出、撤销成功只认 `revoked`，查回分得清 `found` 的 `result`、`error` 与 `not-found`。

## friend-share

**用途**：好友对话里的引用片段，和收到分享的一方怎样答。

- `session.exchange`：同一条消息读两次，`accepted` 带 `accept: ["reference"]`，得到 `reference` 片段；`plain` 没带，只得到文字。
- `session.read.input`：`coda/session@1` 的 `read` 输入收（`valid`）与拒（`invalid`）的值。
- `session.part`：片段的正反例，放进 `read` 结果的消息里、放进 `post` 的输入里，收拒一致。
- `shareReceiver`：`coda/share-receiver@1` 的 status 与两个操作的输入、结果各自收与拒的值。

**来源**：`schemas/protocol/v1/session.json`、`schemas/protocol/v1/share-receiver.json`。

**接入**：本包 `test/vectors.test.mjs` 逐例核对，并断言 `plain` 的结果合加 `reference` 之前的 schema、`accepted` 的不合。后端用 `exchange` 核对没要就只给文字，用 `shareReceiver` 核对应答；客户端用 `session.part` 与 `shareReceiver` 核对解码，不认识的键忽略。

## session-attachments

**用途**：读外部会话时，怎样问出这个对话的 `post` 收哪些附件。

- `exchange`：同一页读三次，`attachments` 只要 `"attachments"`，`both` 连 `"reference"` 一起要，`plain` 都没要，结果里两样都没有。
- `input`、`result`：`coda/session@1` 的 `read` 输入与结果各自收（`valid`）与拒（`invalid`）的值。

**来源**：`schemas/protocol/v1/session.json`。

**接入**：本包 `test/vectors.test.mjs` 逐例核对，并断言 `plain` 的结果合加 `attachments` 之前的 schema、另两个的不合。后端用 `exchange` 核对没要就不带 `attachments`，用 `result` 核对 Provider 的应答；客户端用 `result` 核对解码，没有 `attachments` 就不显示附件入口。

## session-interactions

**用途**：引用回复、@、撤回与表情回应在 `coda/session@1` 里的形状。

- `exchange`：同一页读两次，`interactions` 要了 `"interactions"`，`plain` 没要：结果里没有 `interactions`，消息上没有 `quote`、`recalled`、`reactions`，`about` 里没有 `reactions`；撤回了的消息照样只有兜底文字。
- `input`、`result`：`read` 的输入与结果各自收（`valid`）与拒（`invalid`）的值。`result.valid` 每一例都带着加 `interactions` 之前的 schema 不收的键。
- `post`：`post` 的输入收与拒的值，含带 `about` 的三种形状和不能同带的组合。

**来源**：`schemas/protocol/v1/session.json`。

**接入**：本包 `test/vectors.test.mjs` 逐例核对，并断言只有 `plain` 的结果、不带 `about` 的 `post` 输入合旧版 schema。后端用 `exchange` 核对没要就不带这些键，用 `post` 核对转发前的结构检查；客户端用 `result` 核对解码，没有 `interactions` 就不显示这几样入口。

## agent-runtime

**用途**　对每个 case，取 `RUNTIME_CATALOG_FIELDS[field]` 单独校验 value，结果应为 valid。覆盖两种隔离、三种重载、就绪与未就绪、非法状态与额外字段。valid 只表示字段合法。

**来源**　后端 `ed6157ed170ae5cbe4c1f72d868360176c444489` 的 `backend/src/domain/agent-runtime-catalog.mjs` 和 `backend/src/application/agent-runtime-protocols.mjs`，插件仓 `6599e6e20e8f1b748ce45b65df8cda7defc1a206` 的 `plugins/friends/lib/runtime-metadata.mjs`。

**接入**　协议包 `test/vectors.test.mjs` 已校验。后端目录和 friends v2 元数据筛选应对照同一组 cases，分别验证接收和剔除。原 composer-protocol 保留单项目样例，工作环境的首投与续投样例在 `client/http.json` 的 submissions，客户端同时检查环境引用、回执和无工作区信号。

## work-environment

覆盖同一运行时换设置和跨厂商切换。切换后用原环境和会话 ID 校验含首投、普通续投和切换记录的清单，原请求仍应匹配各自回执。

**用途**　检查环境引用、持有机和投递状态。每个 `invalid` 分组以正例为起点。对每个 JSON Pointer 独立添加或替换一个字段，其他值及可信上下文保持不变。每次必须拒绝。正例本身必须通过。

`invalidEdits` 每条从原始 base 重新开始，依次删除 remove 列出的全部路径，再写入 set 的全部值。仅删除的反例应由 schema 拒绝。带 set 的反例整组替换为合法目录形状，须传修改前的可信环境检查，不能根据变体挑选上下文。首投请求省略 open 时仍须拒绝冻结目标、结果回显任一或两处缺少 open。续投的 POST 与 GET 均使用会话保存的 workEnvironment。

**来源**　净室 P2a 契约。沿用同版 `client/http.json`、`client/push.json` 的样例及本文件配套的 `work-environment.json`，不修改后端逐项对照的旧 composer 清单。

| 分组 | 起点 |
| --- | --- |
| composer | 本向量的 composer，放入 composer-protocol 清单，提交为工作环境首投记录 |
| requirements | 从 `{state: "active", minimumIsolation: "app-sealed"}` 起，按项写入 requires 和给出的 minimumIsolation。将 capabilities 浅合并到本向量 runtime.spec.capabilities，能力判定和执行结果均应符合 ok。catalog 改为 probing 后均不得执行 |
| allowedOperations | `coda/work-environment@3` 的 `spec.config.execution.capabilities.allowedOperations`，应通过 |
| invalidOperations | 每组独立作同一字段，均须拒绝 |
| probing | 合并到带模型目录的 Agent 候选（`runtimeChoice`），得到探测态。`available: false` 须带 `reason` |
| switches | 每项从「工作环境续投」起步，换独立请求 ID，同步替换请求和 spec 的 agent，将 nextRuntime 写入两处 defaultTarget 和结果 target |
| first、next | submissions 的工作环境首投、工作环境续投请求体。可信选择取首投请求自己的环境、运行时与 Agent，续投沿用详情会话 |
| done、continued、refused、pending | 上述两条成功响应体、首投停用和续投停用两条拒绝响应体、submission-read 的进行中响应体。对 POST、GET、清单分别验同一记录 |
| row、detail | thread-detail 的「明确无工作区」中 thread 和完整响应体，以原会话与环境为准 |
| message、card | push 的 workEnvironments 两条 payload |
| binding、runtime、agent | 本向量三个本机样例，配 `{state: "active", minimumIsolation: "app-sealed"}` 的环境执行。运行时探测中、缺凭据等可以上报，但不能执行 |
| seatAgents | `coda/work-environment@3` 的 `get(manage)` 结果里 `seatAgents` 的取值：`accepted` 放进管理态须通过 `get` 的结果 schema，`rejected` 按名字逐条须拒绝；同一取值放进使用态一律拒绝 |
| environmentKinds | 首投请求（自由选型与成品席位）、done、continued、pending、composer、row、detail、message、card 各自起点。把样例与可信上下文里每处 `coda/work-environment@3` 整体换成同一个 kind：`accepted`（`@1`、`@2`、`@3`）带可信上下文和不带上下文都须通过，`rejected`（如 `coda/environment@1`）都须拒绝。`@1`、`@2` 只作旧引用；`coda/machine@1` 的环境操作只收 `@3` |
| environmentReferences | `legacy` 是 `{旧编号: 现 ID}`。`sameWorkEnvironment` 对 `same` 每对须为真、`different` 每对须为假，两个方向都查 |
| environmentRows | 快照与变化的 `environments` 每行：`accepted` 合起来是一台机器的整棵树，须通过 `environmentRow`，`rejected` 按名字逐条须拒绝 |
| environmentPlugins | `get(manage)` 的 `plugins[]` 每项：`accepted` 放进管理态须通过，`rejected` 逐条须拒绝 |
| pluginDetails | `get(manage)` 带 `plugin` 时的 `plugin`：同上，反例含 own 写值、来源不是环境引用 |
| setPluginInputs | `set-plugin` 的输入：`accepted` 须合操作的 input schema，`rejected` 逐条须拒绝 |

**成品席位（`presets`）**　依据[成品席位使用态](../client/README.md#成品席位使用态)。`context` 是可信上下文：多席位环境 `88888888-…`（席位 reviewer、editor、labeler）及其会话 `t-preset`，`single` 是单席位环境 `cdcdcdcd-…`。`refusal` 是硬拒应答（400、`invalid_input`、`reason: "preset_sealed"`、`effects: "none"` 与固定文案），`submissionRequestProblem` 命中时返回同一文案。

| 分组 | 起点与检查 |
| --- | --- |
| requests | submissions 的四个正例：多席位首投、单席位省略 presetId、续投、同会话切换。首投传 `{holder, workEnvironment, presets, threadId: null}`，续投与切换另传 `threadId` |
| injections | 每条独立写进每个 requests 请求体（`agent` 为完整对象、空对象、`null`、带 `?model=` 的 URI、只有 settings，以及 runtime、nextRuntime、model、effort、mode、options、settings、目标内的 agent；附件、正文等用户负载里的同名键不扫，见 scan）。必须返回 refusal 的文案，且不含注入值 |
| invalidRequests | 同上起点，按 JSON Pointer 逐条替换，必须拒绝：不存在的席位、草稿键与环境不符、多席位环境冒充单席位、续投发往别的会话、显式 run |
| leaks.post、leaks.get | submissions「成品席位首投：多席位显式选择」应答、submission-read「成品席位提交查回」应答；响应 schema 或 `submissionRecordProblem`（POST 带原请求，GET 带 requestId）须拒绝 |
| leaks.refused | submissions「成品席位续投受理后助手不可用」应答，message 换成含模型名的文字；响应 schema 与 `submissionRecordProblem` 的 POST（重放同请求）、GET 两种上下文都须拒绝 |
| leaks.snapshot | snapshot「第 3 版列表：成品席位会话」；响应 schema 或 `threadRowProblem`（传 context 与会话 ID）须拒绝，含把 listing 改成 2 |
| leaks.changes | changes「第 3 版：成品席位会话切换席位」；`threadChangesProblem(value, {presetThreads: ["t-preset"]})` 须拒绝，含条目、sectionEntries 里该会话输入框（spec.thread）与子会话行的执行字段、listing 改成 2。changesKey：记录键 id 为 t-preset、spec.thread 为别的会话且带模型的输入框条目，同样须拒绝 |
| legacySnapshot、legacyChanges | snapshot「第 2 版列表」、changes「第 2 版：一行变了，带回两条新记录」，塞进成品席位子会话行；响应 schema 须拒绝 |
| children、archives、legacyChildren、legacyArchives | thread-children「第 3 版：成品席位会话的子会话」、thread-archives「第 3 版：成品席位归档组」及两者不带 listing 的旧样例；`threadPageProblem(id, page, 请求的 query)` 须拒绝。旧页塞进成品席位行也拒绝 |
| leaks.detail | thread-detail「成品席位会话详情」，响应 schema 本身与 `threadDetailProblem` 都须拒绝 |
| leaks.composer | 本组 `composer`（环境草稿）配 requests 首投、续投、切换的三条记录，`composerListingProblem`（带 presets 与 threadId） |
| sessionComposer、invalidComposers | 会话输入框 `t-preset` 与环境草稿同在一份清单，上下文 `{holder, workEnvironment, presets, threadId: "t-preset"}` 须通过；invalidComposers.session 逐条改会话输入框、draft 逐条改环境草稿，须拒绝 |
| leaks.history、process、item | thread-history「成品席位会话视图」、thread-history-process「展开成品席位会话的一条摘要」、thread-item「读成品席位会话的一条工具调用」；各自响应 schema 与 `threadHistoryProblem(id, value, context)` 都须拒绝 |
| leaks.draft、refusalInput、invalidDraftSaves | thread-draft-save「保存成品席位会话的草稿」的成功应答与「成品席位会话的草稿夹带执行字段：硬拒」的应答；`threadDraftSaveProblem(样例请求, {status, body}, 成品席位上下文)` 须拒绝。invalidDraftSaves 两条整份应答（成功回包省略 preset 并带模型、硬拒回包省略 reason）只凭路由 schema 会通过，按上下文选约束后须拒绝 |
| leaks.refusal、refusalInput | thread-message「成品席位会话：此入口不收」与 thread-draft-save「成品席位会话的草稿夹带执行字段：硬拒」的应答体：错误码与文案错配、顶层或 error 外附加字段，`presetRefusal`（及存草稿 400 的 schema）须拒绝 |
| writeRoutes | client/http.json 里带 `operation.preset` 的写入口，每项 `hidden` 是未声明 listing=3 的 404 样例，`threadWriteProblem(入口, 样例请求, {status, body}, 成品席位上下文)` 须通过；把带 listing=3 的样例请求去掉 query 再配它的应答须拒绝（只接受 404）。`refused`（thread-message）的 `refusal` 为 `presetStateRefusal`。`allowed` 每项给正例 `example` 与（有请求体的）夹带执行字段硬拒样例 `refusal`（`presetInputRefusal`）：两者都须通过 `threadWriteProblem`，也都合 `operation.preset` 按请求选出的 schema；injections 每条能写进正例请求体的，配正例成功应答须拒绝、配硬拒应答须通过 |
| scan | [执行字段的扫描范围](../client/README.md#执行字段的扫描范围)：`presetExecutionFieldsProblem(route, body)` 在 `refused` 时须返回固定文案，否则须为 null。正例的同名键（`options`、`mode`、`model` 等）都在 `presetUserPayload` 所列的用户负载子树里，整份扫描会命中，按入口排除后放行，含卡片答复带 `answer.options`；反例在顶层或其余子树（`defaultTarget.nextRuntime`、`agent.settings` 等）。卡片入口（`requests`、`requests/dismiss`、`push-reply`）的排除路径是 `/*`，只看顶层键名，其余子树里的同名键也放行。每个排除路径至少一条正例（`/*` 为任一顶层成员的子树），表中每个入口至少一条反例；`stop-target` 与 `composer/enter` 示范表外入口整份照扫。只判是否硬拒，形状另按路由校验 |
| invalidWrites | 写入口的整份应答反例，取 `route` 的 `example` 样例请求（含 query）配 `response`，`threadWriteProblem` 带成品席位上下文须拒绝且不抛异常：会话缺席位或带 agent、停止只省略 thread、成功回包为 null、席位不在环境中、其他错误、取消预览等待项或已读回执带模型、夹带执行字段却成功或回成 invalid_state、旧式发消息被受理或回成 invalid_input。`bySchema` 的只凭 `operation.preset` 按请求选出的 schema 也须拒绝 |
| leaks.push | `push.json` presets 组的回复，载荷 schema 或 `pushPayloadProblem` |
| acceptance | 后端验收：首投受理、同 requestId 重放（不新建第二个会话）、换内容 409、已受理身份夹带执行字段仍是硬拒、首投、续投、切换与旧形态各自硬拒（不记提交、不清草稿）、受理后助手不可用的 refused、冷恢复按冻结绑定接着投递、冷恢复时席位解绑或改绑的 refused。example 指向 submissions 样例，expect 写状态、错误码、reason、effects、文案、是否有记录、是否清草稿、新建会话数 |

旧客户端的兼容由正例本身说明：原有首投与续投样例原样通过；未带 listing=3 读成品席位会话或提交的样例回 404。

**接入**　后端与客户端按[语义校验](../client/README.md#工作环境的语义校验)核对各自读写的分组。协议包的 `test/work-environment-vectors.test.mjs` 演示如何组装正例和替换字段，成品席位分组见 `test/work-environment-presets.test.mjs`。

## work-environment-v4

**用途**　`coda/work-environment@4` 与它在 HTTP 里的各处：后端与两端客户端照同一份样例对接。

| 段 | 内容 |
| --- | --- |
| list、contents、act、write、remove、reset、write-secrets、sources | 每个操作的情景。`request` 是 input，`success` 是 result，`refusals` 是 `error` 对象 |
| visitor | `snapshot` 是访客的快照，其余的 `request` 是 `POST /v1/calls` 的整个请求体，`success` 须合 `env4VisitorContents` |
| access | 授权清单、发码、认领、取消、撤销 |
| submissions、sessions、session-actions | 开场的请求与记录、会话行与详情、归档与重试 |
| changes | 环境变了时的变化应答 |
| invalid | 该判不合法的。每条把 `at` 指的样例在 `path` 处改成 `value`，或 `remove` 为 true 时删去，改完必须被拒 |

`sources` 的 `list`、`lookup`、`noBranches` 是不带 `kinds` 的旧问法，`branches`、`unregistered` 是 `{id}` 的分支查询，`mountable`、`noneOfKind` 是按类别问的。`write` 的 `mount` 一次挂上插件和两个定时，两个定时指向同名、不同来源的流程；`unmount` 从这之后的一层移除「测潮台 2」，被拒绝：本层的 `requires` 列着它，仍留在提交的 `spec.instances` 里的定时在用它。`unmountTogether` 把它和那个定时一起移除，不再列为必需，就成功。`legacySource` 是旧客户端把不带 `kinds` 的行里的草稿原样写回：`source` 不是对象，照收照存。

`reset` 的 `plain` 清掉一个自建层；`directory` 是已登记目录对应的层，重置后只剩原目录挂载；`blocked` 是下层把要清掉的实例列为必需；`root` 是机器根。

情景各自独立，不是一串先后的请求。密钥都是占位文字。

**来源**　coda-client `1aad73045` 的 `Tests/CodaCoreTests/Fixtures/environment-samples`，补齐了通用契约必有而它省略的字段。没有收进来的：`protocols`（属于 `coda/control@1`，不在本包）、`access.peopleView`（客户端算出来的）、`sources.registered`（现有的项目分支读取）。

**接入**　后端按段核对自己的回包，访客的回包只按 `env4VisitorContents`；客户端按段解码，并确认不发出 `invalid` 里的请求。见 `test/work-environment-v4.test.mjs`。

## timer-target

**用途**　环境里的定时（内置类型 `timer`）两项设置的写法：`flow` 指哪个流程，`time` 多久一次。

- `targets`：`instanceId` 加 `workflow` 写出来正好是 `text`（逐字节），`text` 读回来是这两项。写法是紧凑的 JSON 数组，字符串的转义同 [JCS](#jcs)：不转义 `/`、非 ASCII 和 U+2028，控制字符用小写的 `\u001f`。
- `refusedTargets`：不是目标，包括同一目标的另一种写法。
- `cycles`、`refusedCycles`：是与不是周期。与 `timeCycle` 字面量同一条规则：无限重复的 ISO 8601 间隔，不写结束时间，至少 5 分钟；不收 `=vars...` 表达式。只有一种写法：以 `R/` 开头，不留空白，`R-1/PT6H` 不收。

**接入**　后端在列候选、`write` 和到点时用 `@coda-console/protocol/timer`，不另写一份。客户端把候选的 `id` 当不透明文字原样写回；要自己编解码的（如测试夹具）照本向量核对。见 `test/timer.test.mjs`。

## environment-changes-v2

**用途**　动作 `session-environment-changes` 给出的环境改动清单第 2 版。结构是 `workflow/environment-changes-v2.json`，结构说不出的规则由 `environmentChangesV2Problem` 查。

- `valid`：每份都合法，覆盖四种交付状态、每种挡住的原因、三种看不到的工作树、没登记项目的仓、没有远端的仓、各种写法的仓库身份、同一个仓挂两份。
- `invalid`：每条从 `from` 指的那份起，先删 `remove` 的全部 JSON Pointer，再写 `set` 的全部值，必须拒绝。

交付资格由 Git 事实唯一决定，两端照此核对：

| 事实 | `reasons` 里有 |
| --- | --- |
| `worktree` 是 `absent`、`foreign`、`unreadable` | 只有 `TREE_ABSENT`、`FOREIGN_TREE`、`READ_FAILED` 中对应的一个 |
| `dirty` | `DIRTY` |
| `branch` 是 null；不是 null 但不等于 `expectedBranch` | `DETACHED`；`WRONG_BRANCH` |
| `descendsFromFrozen` 是 false | `DIVERGED` |
| `treeChanged` 且 `projectId` 是 null | `NO_PROJECT` |
| `treeChanged` 且 `repo` 是 null | `NO_REMOTE` |

有原因就是 `blocked`；没有原因时，`treeChanged` 是 `ready`，否则 `head` 等于 `frozenCommit` 是 `unchanged`，不等是 `no-net-change`。`NO_PROJECT` 与 `NO_REMOTE` 只看有没有净改动：没改动的仓没有项目或远端，不挡住；两样都没有就两个原因都写。

`repo` 是规范的仓库身份，与后端 `originIdentity()` 给的相同：主机（非默认端口带 `:端口`）加完整路径，不带 `.git`，如 `github.com/owner/repo`、`gitlab.com/group/sub/repo`、`code.example:8443/team/app`。没有 `origin`，或它是本地路径、认不出的地址，是 null，不泄露宿主路径，也不写 `local-project:`。带协议头或凭据的地址、宿主路径（含 Windows 盘符与 UNC）、「.」「..」、反斜杠、空白和控制字符都拒绝。

`mount` 是规范的相对路径，不以 Windows 盘符开头，不重复，也不互相嵌套（按「/」分段比，`repos/app` 与 `repos/app-docs` 不算嵌套）。重复与嵌套都不分大小写，按 Unicode 的规范无大小写匹配比（先 NFD，逐字符做 CaseFolding 的 C 加 F，再规范化）：`a` 与 `A`、`a` 与 `A/b`、`Σ` 与 `ς`、`ß` 与 `ss` 都拒绝，`e` 与 `é`、`i` 与 `ı` 不同。只转小写不够。这是保守的共同规则，持有机仍须按真实的目标卷复核。

**接入**　后端发出清单前、流程脚本读到清单后各自核对。第 1 版的清单不合这份向量，只用 `environmentChangesProblem` 读历史。见 `test/environment-changes.test.mjs`。

## workflow-v2

**用途**　`coda/workflow@2`、`coda/workflow-run@2` 的记录与操作。

| 段 | 内容 |
| --- | --- |
| workflows | 流程记录：仓里的、同名不同来源的、同一个仓在另一个环境里的、带建议周期的、读不出来的 |
| runs | 运行记录：仓内的、同名不同来源的、机器根上没有仓的定时运行、另一个仓的子运行、没有 `environment` 的历史只读运行 |
| calls | 一次操作的 `input` 与 `result`。`saveForSession` 刚存下的项，来源都是 `session` |
| invalid | 该判不合法的。每条把 `at` 指的样例在 `path` 处改成 `value`，或 `remove` 为 true 时删去，改完必须被拒：`project` 是空串、`save-settings` 的 `scope` 是 `project`、流程自己排期等 |

**接入**　后端核对自己给出的记录与回包，客户端按记录解码。见 `test/workflow-protocols.test.mjs`。

## work-environment-blueprint

**用途**　判定工作环境配方清单。`blueprint` 是 preset 配方正例，`free` 是 free 配方正例。`invalid` 的每组以同名正例为起点，对每个 JSON Pointer 独立添加或替换一个字段，必须拒绝；配方禁止项（记录 UUID、机器 ID、绝对路径、密文值、agentRef、运行时、model、effort、options、模型路由地址）与每条跨字段规则各有反例。`invalidEdits` 每条从原正例起，先删 remove 的全部路径，再写 set 的全部值，必须拒绝。

| 分组 | 起点与检查 |
| --- | --- |
| blueprint、free | 对应正例，`workEnvironmentBlueprintProblem`。invalidEdits 另有两条容量边界：记录槽位操作合计 33、固定设置 64 键加一个设置槽位 |
| settings | blueprint 正例，`workEnvironmentBlueprintSettingsProblem(value, settingDefinitions)`。反例的键都合法，值看不出类型，只能凭定义拒绝，含表格、列表与一列行；另有设置槽位指向列表与 coda-agent 对象的反例 |

**来源**　配方一期先行契约，依据 `self/docs/proposals/portable-work-environment-and-sealed-presets.md` 第一至三节。

**接入**　后端读配方时用同组正反例核对校验结果。协议包的 `test/work-environment-blueprint.test.mjs` 演示组装与替换。

## address、address-failures

**用途**：对象地址 `coda://<发布者.模块>/<类型>/<ID>[?参数]` 与旧引用怎样读写，规则见[对象地址](../docs/protocol.md#对象地址)。两端给出的字段与错误码须逐项相同，字符串按 UTF-8 字节比较。

`address.json`：

| 段 | 每条的字段与断言 | 谁跑 |
| --- | --- | --- |
| `types`、`unaddressable` | 与 `BUILTIN_TYPES`、`UNADDRESSABLE` 逐项相等 | 两端 |
| `holders`、`registered` | 下面引用用到的已知机器，与其中一台（`holder`）的登记和插件复数名（`plurals`：复数名 → 协议名）。`plurals` 只对 `holder` 与没写机器的引用给出 | 两端 |
| `addresses` | `text` 解析得 `address`，格式化回 `text` | 两端 |
| `refused` | 解析给出 `code`。超长的用 `repeat`（前缀、单元、次数、后缀）代替 `text` | 两端 |
| `references`、`refusedReferences` | 用上面的机器与登记读 `text`，得 `reference` 或 `code` | 两端 |
| `appends` | 在 `from` 后追加 `add` 得 `to`，`null` 是拒绝 | 两端 |
| `relations` | `same` 是同一对象，`extends` 是父的参数为子的前缀 | 两端 |
| `records` | `address` 在 `protocol` 下的记录，`null` 是没有。内置类型的 ID 不是小写 UUID 也没有 | 两端 |
| `scopes` | 票据范围串的部分审计解析，`null` 是不认得，不说明票无效 | 仅 JS |

`address-failures.json` 是看着像对、必须拒绝或分开的情形：

| 段 | 每条的字段与断言 | 谁跑 |
| --- | --- | --- |
| `registrations` | 核对 `holder` 的登记 `entries` 得 `code`，`null` 是合法。合法的只答 `holder` 与没写机器的引用，问别的机器查不到 | 两端 |
| `holders` | 只认 `known` 里的机器时读 `text`，得 `code` | 两端 |
| `parameters` | 旧引用的 `parameters` 与 `values` | 两端 |
| `files` | 机器文件的旧链接：`path` 是既有入口打开的文件（首个合法绝对路径，保留字面 `+`，`null` 是没有），`values` 是 `decodeReference` 的读法。两者不同，打开文件用前者 | 两端 |
| `replays` | 入口 `entry` 按 `protocol` 收到 `text`，应算出范围串 `resource`（`null` 是没有这条记录），票里签的是 `signed`，`passes` 是放不放行 | JS |

孤立代理项会让 Swift 的 `JSONDecoder` 拒收整份文件，不放进这里，由 `test/address.test.mjs` 单独查。

**来源**：对象地址的规格。旧引用的写法取自主库 `backend/src/base/domain/resource-reference.mjs`、`backend/src/shared/contracts/thread-reference.mjs`，机器文件的既有入口取自客户端 `Sources/CodaCore/CodaReference.swift` 的 `filePath`。期望值照规格的表手写，不由实现生成。

**接入**：

- 本包：`test/address.test.mjs` 拿 `address.mjs` 对照全部各段，`replays` 用 `recordOf` 模拟入口，`files` 的 `path` 用测试里照既有入口写的读法。
- 客户端：尚未接入。接入时除 `scopes`、`replays` 外每段都跑，`files` 的 `path` 对照 `CodaReference.Address.filePath`。
- 后端：尚未接入。接入时 `replays` 用真实入口与验票代码跑。

## capabilities

**用途**：协议定义的能力声明，旧三键（`permissions`、`resourceCapabilities`、`friendCapabilities`）、`capabilities` 加 `audiences`、`capabilities` 加 `carriers` 三种写法怎样归一成同一种行，发给旧机器时写成什么，哪些写法要拒绝。规则见[统一的能力声明](../docs/protocol.md#统一的能力声明)。只供 JS 用，客户端不读协议定义的能力，不用接入。

| 段 | 每条的字段与断言 |
| --- | --- |
| `same` | 同一份定义的旧键写法 `older` 与 `audiences` 写法 `unified`，都合法，归一都得 `rows` |
| `older` | 只有旧键写得出的同名异义定义 `definition`，归一得 `rows`，各受众一行、互不覆盖 |
| `carried` | 用 `carriers` 写的定义 `definition`，归一得 `rows`，`olderDefinition` 得 `older`。旧键会多开放给别的载体、或会让旧机器多授出的能力，`older` 里没有；`older` 里也从不带 `sessions: true` |
| `limits` | 按 `plugin`、`owner`、`friend` 的项数造一份 `capabilities`，每项只给一个受众，`definitionProblem` 得 `problem`，`null` 是合法 |
| `refused` | `definitionProblem(definition)` 的报错以 `problem` 开头 |
| `conditions` | 好友能力的条件 `conditions` 归一后不变，编译后收 `accepts`、拒 `refuses` 里的每个值。`false` 不等于没写 |

**来源**：能力合一的规格。`rows` 与 `problem` 照规格手写，不由实现生成。

**接入**：

- 本包：`test/capabilities.test.mjs` 跑全部各段。合法的定义还要经 `olderDefinition` 改写成旧键，由 npm 上的 6.104.0（开发依赖 `@coda-console/protocol-baseline`）校验；`same`、`older` 再归一与原来相等，用 `carriers` 写的另穷举各种载体组合，按旧机器读旧键的规则（用例里另写一份，不用本版的归一）核对它不多开放、不多授出、不给会话多出工具。
- 后端：尚未接入。接入时装载入口对 `same`、`older`、`carried` 得同样的 `rows`，对 `refused` 拒绝。

## friend-graph-v1

**用途**为核对好友记录的原始签名、折叠、配额和分区合并。此文件保留两端现有 fixture 的全部字节，包括负例。SHA-256 为 `7bc7511a51650b4b6111d11eb608969ff832defa49a474d2512e362f08f16625`。不要重新排版。

**来源**为 coda-plugins 的 friends 0.35.1（`8e634cb5`）下 `test/plugins/friends/fixtures/friend-graph-v1.json` 和 coda-client 的 `Tests/CodaCoreTests/Fixtures/friend-graph-v1.json`。

**接入**时依照[好友事实与同步](../docs/friend-graph.md)，按 `seeds` 与 `authors` 复算 [Record](../schemas/accord/friend-graph-v1.json) 的个人根签名。`hSigningBytesSha256` 覆盖记录 h 含域的签名字节。按 `cases` 查表展开记录、作者与轮次。steps 和 extra 的四列依次为记录、来源、逐项结果、已用槽数。见 `test/friend-graph.test.mjs`。

## friend-packaged-access-v1

[固定样本](friend-packaged-access-v1.json) 由 Python 按[字节约定](../docs/friend-packaged-access-v1.md) 序列化、OpenSSL Ed25519 签名，测试不重新生成文件。seeds 仅为合成测试私钥种子。此文件的已签样本全部为完整档。只有使用流采用完整档。给 `checkIncoming` 的 target 和管理、定位等校验上下文须显式补上样本的完整档。固定时钟 now，keys 是对应公钥。按 manage、route 与 selectionOwner、selected、locate 与 gathered、discover 与 discovered、request 与 owner、reply 的顺序核对。target 是测试注入的可信上下文。expected.signingText 逐项取 UTF-8（含域与 LF），located 对应 gathered 的唯一一份 Located，cert 对应其中的 aCert。6.79.0 起 locate 改签给 p，它与 gathered 由 Node 24 按同一字节约定重新生成（方法见下文发现向量），其余样本未变。gathered 与其他样本一样是完整档，只冻结字节与签名，`checkGathered` 与 `checkLocated` 只收 `discovery/2` 的 locate，对它拒 unsupported。复核 requestJCS、摘要、acceptAddress 的查询串和业务指纹。examples 补齐其余动作与应答形状。

clockSkew.acceptedMs 给出跨钟时可接受的签发超前量及子帧相对父帧的提前量（毫秒），refusedMs 为第一个拒绝值。保持证书、签名和寿命合法，变更字段后用测试种子重签。同钟的 clock 反例仍须拒绝。

reject 每项独立复制 at 指定的对象（clock 初始为 {now}），按点分 path 替换，数组用数字下标。value 为 {repeat,count} 时将 repeat 重复 count 次。error 是预期校验失败原因，不能直接回传内部诊断。stateful 按顺序在同一模拟账本运行，第一次接纳后即使重启也应拒绝旧证明，retry 换路径与实例、conflict 换正文、lookup 只查结果。receipt 为查询的签名答复。真实持久化、连接、撤销和提交互斥由宿主联验。

[同根定位向量](friend-packaged-location-v1.json) 复用上述 now、keys 和 seeds。receiver 用 D/C 签，provider 由 B 发起、A 应答，用 B/A 签（6.79.0 起由 Node 24 重新生成）。queryBytesHash、proofBytesHash 是含域和 LF 的待签字节 SHA-256。reject 逐条替换 provider 验答上下文的 field。channel 和 steps 仅模拟 C、B 分别核本机通道，unbound 拒绝，local-only 无法证明对端。见 `test/friend-packaged-location.test.mjs` 的同机、重签替换、旧端和断线测试。

[跨根互认、管理回读和仅发现向量](friend-packaged-discovery-v1.json) 复用前两份样本的测试身份和通道，档为 `discovery/2`。按[互验说明](../docs/friend-packaged-access-v1.md#互验与运行时边界)逐次核挑战、签答、请求、定位答复与回读。reject 中已签对象改值后须重签。gathered 是 a 与 b（B=A）两台持有机对同一 locate 的 Located，gathered 反例改其中第 N 份，有 signer 时以该种子重签那一份。relay.reject 断言持有机的 checkRelay，arrival.reject 断言网关的 checkArrival，均从 locate 封套起，覆盖提供方根、发送网关、轮次、受众、Owner 与 Request 不一致、篡改 Request、Owner 与 dCert、旧档与完整档、裸封套和混入字段。arrival.discover 与 arrival.discoverOwner 是受众为 b 的 B=A discover。retired 原样保存 6.78.0 的 `discovery/1` locate 封套、B 签的定位答复与 Hint，须一律拒绝。本文件全部由 Node 24 生成：签名原文取本包 `signingBytes`，摘要取 `digest`，Ed25519 签名用 `test/signed-vectors.mjs` 的 `signature` 与 seeds。字节约定与上文相同，生成脚本不随包保留。6.79.0 新签的样本（含上文 locate、gathered 与 provider）已另用 Python 规范化与 OpenSSL Ed25519 逐一复核签名与摘要。见 `test/friend-packaged-discovery.test.mjs`。

[使用向量](friend-packaged-use-v1.json) 复用原样本的 now、keys、seeds。apply 沿用原签名，open 由 Node 24 按上述方法签名，两组均经 Python 规范化与 OpenSSL Ed25519 复核。start-use 取 request，其余三跳取 {request,owner}，accept-use 用 expected.search，D 验 reply。各跳传顶层 profile，C 沿用发现 route 的机器和轮次、原样本的 owner.space 与 keys.b。B、A、原行分别取 arrival、relay、target。reject 从 apply 起按 at 和点分 path 改值，有 signer 时重签 Owner，request 和 owner 反例在 B、A 都须拒绝。四跳都拒绝省略 profile 的调用，后两跳也拒绝裸 request 和发现封套。target 原样传入，不补 profile。target 反例须先通过当前关系的转送校验，再因原行不匹配被拒。原样本 retry 与 apply 的 expected.fingerprint 相同，conflict 同号异指纹。见 `test/friend-packaged-use.test.mjs`。

## live-usage

**用途**　[实时用量](../docs/agent-protocol.md#实时用量)（`session_info_update` 的 `_meta.coda.liveUsage`）收哪些、入账时怎么减、什么时候丢。

- `values`：`liveUsage` 这个键的各种取值，`valid` 说收不收。
- `held`：每一例从手里没有实时数开始，按顺序过 `steps`。打开的会话是 `s1`，`s1-child` 是它的子会话。一步或是 Agent 发来的一条 JSON-RPC 消息（`receive`，其中没有 `method` 的是 `s1` 的 `session/prompt` 的答复），或是进程退出、连接没了（`exit`）；`held` 是这一步之后手里应有的实时数。

**来源**　本包 `docs/agent-protocol.md` 的「实时用量」。协议先行，整理时 Coda 主库还没有实现。

**接入**　本包 `test/vectors.test.mjs` 已校验。后端用 `held` 核对覆盖、入账时的减法与丢弃；报实时用量的 Agent 入口用 `values` 核对发出的值。
