# 协议定义、调用与核心协议 v1

从 3.0.0 起，协议不再只是插件清单里的一组类型：一份协议有名字、记录格式和操作，插件可以定义自己的协议，也可以声明实现别人的协议。调用一条记录的操作只交给这条记录的 provider；被调用方在自己的 `coda/run@1` 记录里报告运行，调用方 watch 它，不再由调用方或被点名的一方写别人的 status。

本包定义：

- 协议定义文档的 JSON Schema 与校验：`schemas/protocol/v1/definition.json`、`@coda-console/protocol/protocol`；
- 统一调用信封：`schemas/protocol/v1/request.json`、`response.json`；
- 六个现行核心协议：`coda/run@1`、`coda/agent@1`、`coda/session@1`、`coda/environment@1`、`coda/card@1`、`coda/resource@1`；`CORE_PROTOCOLS` 里另有已退役的 `coda/agent-gateway@1`（见下文同名一节），schema 暂留待清理；
- 资源授权 `coda/resource-grant@1`（`schemas/protocol/v1/resource-grant.json`、`RESOURCE_GRANT_PROTOCOL`）：随包提供定义，但不在 `CORE_PROTOCOLS` 里，由宿主实现后自己登记（见下文同名一节）；
- 收到的分享 `coda/share-receiver@1`（`schemas/protocol/v1/share-receiver.json`、`SHARE_RECEIVER_PROTOCOL`）：同样只提供定义，不在 `CORE_PROTOCOLS` 里；
- 插件清单里的 `contributes.protocols`、`contributes.protocolImplementations` 与 `contributes.records`。

`executor` 与 `execution` 两个旧对象协议和 `@coda-console/protocol/executor` 在 3.0.0 删除。

## 名字

协议名是 `命名空间/名字@大版本`：

- 命名空间与名字只用小写字母、数字和「-」。命名空间以小写字母开头，长度 1–40；名字以小写字母或数字开头，长度 1–40。
- 大版本是正整数，写在 `@` 后面。
- 短名至多 63 个字符（Kubernetes CRD 复数名的 DNS-1035 标签上限）；超过的协议名不合法。协议名本身最多 61 个字符，带 `-` 的名字按展开后的短名再检查。
- 插件只能在自己的命名空间下定义协议；命名空间就是插件 ID。命名空间 `coda` 保留给核心协议。
- 同一大版本内只加可选字段、新操作；改含义、删字段或删操作就升大版本。新旧大版本可以并存，由实现声明支持哪个。

```js
import { parseProtocolName, formatProtocolName, protocolNameProblem } from '@coda-console/protocol/protocol';

parseProtocolName('coda/run@1'); // { namespace: 'coda', name: 'run', major: 1 }
formatProtocolName({ namespace: 'my-plugin', name: 'task', major: 1 }); // 'my-plugin/task@1'
protocolNameProblem('My/run@1'); // 说明哪里不合
```

### 短名

给存储表、Kubernetes CRD 的复数名（`<复数>.<group>` 里的 `<复数>`）和变化流 section 用同一个确定、DNS 安全的短名。Kubernetes CRD 的复数名须是 DNS-1035 标签，至多 63 个字符，因此短名也限制在 63 个字符以内；超过的协议名不合法，不截断也不哈希。推导规则只有三条替换：

| 协议名里的字符 | 短名里写成 |
| --- | --- |
| 字面 `-` | `-0` |
| 命名空间与名字之间的 `/` | `-1` |
| 版本前的 `@` | `-2` |

其余小写字母和数字原样保留。例：

| 协议名 | 短名 |
| --- | --- |
| `coda/run@1` | `coda-1run-21` |
| `my-plugin/tool@2` | `my-0plugin-1tool-22` |
| `a-/b-@9` | `a-0-1b-0-29` |

因为原协议名里的每个 `-` 都变成 `-0`，短名里出现的每个 `-` 都开始一次替换：`-0` 还原为 `-`，`-1` 还原为 `/`，`-2` 还原为 `@`，再按协议名解析。替换是前缀码，一种协议名只对应一个短名，一个短名也只对应一种协议名。短名只含小写字母、数字和 `-`，以命名空间的字母开头、以大版本的数字结尾，最长 63 个字符；`parseProtocolName` 和 `definitionProblem` 会按展开后的实际长度拒绝超长的协议名。

```js
import { protocolShortName } from '@coda-console/protocol/protocol';

protocolShortName('coda/run@1'); // 'coda-1run-21'
```

短名只作内部键。新的界面、链接与导出不要写出它；旧引用里的短名用 `decodeReference` 读（见[对象地址](#对象地址)）。

### 复数名

定义可以写 `plural`，给人寻址用的复数名，和 Kubernetes CRD 的 `names.plural` 同一个位置：引用 `coda://<复数名>/<ID>`、资源列表的种类、节点内核 CRD 的复数名都用它。不写就是协议的短名。写法是小写字母开头，只用小写字母、数字和「-」，至多 63 个字符（`^[a-z][a-z0-9-]{0,62}$`）。

复数名是协议的一部分：同一大版本内不可改，改名等于新协议。核心协议之间的复数名（不写的按短名算）互不相同，本包的自测会拦下重复的。`coda/agent@1` 写 `"plural": "agents"`，所以 Agent 的引用仍是 `coda://agents/<ID>`。

## 定义文档

一份定义是一个 JSON 对象：

| 字段 | 含义 |
| --- | --- |
| `name` | 协议名，必填 |
| `title` | 给人看的名字，可选 |
| `description` | 一句话说明，可选 |
| `plural` | 复数名（见「复数名」），可选；不写就是短名 |
| `spec` | 记录的 spec 的 JSON Schema；没写 `events` 时必填，与 `status` 一起写 |
| `status` | 记录的 status 的 JSON Schema；没写 `events` 时必填，与 `spec` 一起写 |
| `operations` | 操作名 → `{ description?, input, result, safe?, idempotent?, timeout? }` 或 `{ description?, input, run: true, timeout? }`；没写 `events` 时必填，不定义操作写 `{}` |
| `streams` | 流名 → `{ description?, input, shape?, frames?, subprotocol? }`，可选（见「记录流」） |
| `events` | 事件名 → `{ description?, payload, starts?, ends? }`，可选（见「事件」） |
| `resource` | 展示声明 `{ columns, symbol? }`，可选（见「资源展示」） |
| `permissions` | 权限组名 → `{ title, trial?, operations?, streams?, events?, read?, sessions? }`，可选（见「权限组」） |
| `resourceCapabilities` | 能力名 → `{ title, operations }`，可选（见「原生调用的资源能力」） |
| `friendCapabilities` | 能力名 → `{ title, operations?, streams?, conditions?, give? }`，可选（见「好友共享能力」） |
| `capabilities` | 能力名 → `{ title, operations?, streams?, events?, read?, carriers, trial?, grantable? }`，可选；把上面三个键合成一种写法，不能与它们同时写（见「统一的能力声明」） |

`spec`、`status`、`input`、`result` 都是 JSON Schema draft 2020-12，只引用自己文档里的 `#/$defs/...`，不引用别的文件。`input` 必有。操作的输出二选一：

- `result`：立即返回结果的 schema；
- `run: true`：返回一个运行引用，运行记录由被调用方持有。

`safe: true` 只能和 `result` 一起写，不能和 `run` 一起写，表示只读、没有副作用、立即给结果的操作；调用方和被调用方都不按 `requestId` 留它的请求和回答（见「调用信封」）。

`idempotent: true` 也只能和 `result` 一起写，不能和 `run` 一起写，表示可以改状态、但重发做的是同一件事的立即结果操作，比如把草稿设成某一段：调用双方和 `safe` 一样，都不按 `requestId` 留请求和回答。两者是 HTTP 的 safe 与 idempotent 之分：`safe` 只读，`idempotent` 可以改状态。`safe` 已含 `idempotent`，两个不同时写。

`timeout` 可选，是这个操作的默认期限：毫秒数，正整数。调用方没给截止时刻（请求信封的 `deadline`，见「调用信封」）时，持有方从收到请求起按它算；不写就用宿主的默认期限，具体数由宿主定。

```json
{
  "name": "my-plugin/task@1",
  "title": "任务",
  "spec": {
    "type": "object",
    "properties": {"title": {"type": "string"}},
    "required": ["title"],
    "additionalProperties": false
  },
  "status": {
    "type": "object",
    "properties": {"state": {"enum": ["working", "done"]}},
    "required": ["state"],
    "additionalProperties": false
  },
  "operations": {
    "start": {
      "input": {
        "type": "object",
        "properties": {"title": {"type": "string"}},
        "required": ["title"],
        "additionalProperties": false
      },
      "run": true
    },
    "peek": {
      "input": {"type": "object", "maxProperties": 0},
      "result": {
        "type": "object",
        "properties": {"title": {"type": "string"}},
        "required": ["title"],
        "additionalProperties": false
      },
      "safe": true
    }
  }
}
```

```js
import { definitionProblem } from '@coda-console/protocol/protocol';

definitionProblem(definition); // null，或「位置：说明」
definitionProblem(definition, { namespace: 'my-plugin' }); // 同时核对命名空间
```

## 调用信封

记录引用 `{ kind, id }` 的 `kind` 是协议名，如 `coda/run@1`、`coda/session@1`、`git/source@1`；`id` 是记录的不透明 ID。Coda 自己还没定义成协议的东西（会话、流程运行等）暂用它现有的资源种类名，如 `threads`、`workflow-runs`，等后续定义成协议再改用协议名。

一次调用是：

```json
{
  "record": {"kind": "coda/session@1", "id": "chat-1"},
  "operation": "post",
  "input": {"text": "构建通过了"},
  "requestId": "request-1",
  "parent": {"kind": "coda/run@1", "id": "caller-run"},
  "awaited": true
}
```

`parent` 是发起这次调用的一方（调用方的运行、会话或其他记录），`awaited` 表示调用方是否在等它。被调用方建运行时把这两项照抄进 `coda/run@1` 的 spec。

可选的 `deadline` 是调用方给的截止时刻：绝对时刻的毫秒时间戳，即自 1970 年起的毫秒数，正整数，与调用内核（`@coda-console/kernel`）定时器的 `due` 是同一种表示。持有方到点就触发处理函数的取消。不带 `deadline` 时，持有方从收到请求起按操作定义里的 `timeout`（毫秒数）算；操作没写 `timeout` 就用宿主的默认期限。

回答二选一：

```json
{"result": {"accepted": true}}
```

```json
{"run": {"kind": "coda/run@1", "id": "run-1"}}
```

`requestId` 由调用方给，重发同一个请求只做一次。`safe` 与 `idempotent` 的操作例外：调用双方都不按 `requestId` 留请求和回答，重发就再做一次。`safe` 读回来的是对方的数据，比如群消息、环境里的文件内容，留在调用双方的库里就成了镜像；`idempotent` 重做一遍结果相同，留着也没用。协议还可以给自己的写操作声明一种例外：持有机只在**幂等保留窗口**内按 `requestId` 去重，超窗的重发不保证只做一次；这时调用方能不能自动重发、什么时候必须先查回，以那份协议的规范为准（如 `coda/resource-grant@1`）。立即结果用 `result`；慢的操作用 `run` 指向被调用方自己的 `coda/run@1` 记录，调用方 watch 这条记录取结果，被调用方不推送。取消也是一次调用（`coda/run@1` 的 `cancel` 操作），不是写别人的记录。

```js
import { invocationRequestProblem, invocationResponseProblem } from '@coda-console/protocol/protocol';

invocationRequestProblem(request);   // null 或说明
invocationResponseProblem(response); // 恰好有 result 或 run 之一
```

### 原生写调用的只读查回

原生客户端直连原记录的持有机。对按请求号留存的写操作，持有机在独立的原生调用范围内按认证主体和 `requestId` 去重，绑定记录、操作和输入。同号同参接回原调用，同主体同号异参报 `idempotency_conflict`，不同主体互不命中。

回包丢失时，原主体保留原 `record`、`operation` 和 `requestId`，设 `lookupOnly: true`、`input: {}`，每次重新签名。传输防重放与业务请求号分开。省略 `lookupOnly` 或写 `false` 是普通调用。查回只接受空对象，跳过原操作的业务输入校验。持有机重新认证原生来源和主体，只查该笔写的留存记录，绝不读当前资源、调用处理器或补做。授权撤销后原主体仍可在保留期内查回。授权簿的 `lookup-request` 只查授权变更。

查回答复用 [response.json](../schemas/protocol/v1/response.json) 的 `{ result }` 外壳。下表是内层 `result` 的约定，通用 schema 只校验外壳。

| 结局 | 内层值 | 含义 |
| --- | --- | --- |
| 待定 | `{"status":"pending"}` | 已受理，尚无最终结局，稍后再查 |
| 已完成 | `{"status":"completed","result":{"accepted":true}}` | 内层的 `result` 是原写留存的成功结果，此处为示例 |
| 失败 | `{"status":"failed","error":{"code":"invalid_input","message":"窗口无效"}}` | `error` 是原写留存的失败，此处为示例 |
| 未知 | `{"status":"unknown"}` | 没有匹配记录或已超保留期，不能据此断定写未生效，不自动重发或换号重做 |

查回本身失败（如持有机不可达）时保留原请求号，结果仍待确认。未支持查回的宿主不得把查回降级为执行。报文示例见 [resource-calls](../vectors/resource-calls.json)。

### 记录流

流是协议记录上的第三种入口，和查询、操作并列：按记录 `{ kind, id }` 寻址，内容是一条流（而不是一个 JSON 结果）。一条流就是一次 HTTP 交换，同一时刻只有一个方向在流；要两个方向同时流，就开一条读加一条写。定义用顶层 `streams` 声明，键是流名（写法同操作名：小写字母开头，只用小写字母、数字和「-」，至多 64 个字符，至多 50 条），值是：

| 字段 | 含义 |
| --- | --- |
| `description` | 可选，一句话说明 |
| `input` | 必填，参数的 JSON Schema（draft 2020-12，和操作的 `input` 同一写法，`definitionProblem` 查它能编译） |
| `shape` | 可选，形状：`read`、`write`、`http` 之一，不写就是 `read`，见下 |
| `frames` | 可选，只能写 `true`，表示内容是帧流；不写就是字节流。`shape` 为 `http` 时不能写 |
| `subprotocol` | 带版本的子协议名，如 `git-smart-http/2`：小写字母开头，只用小写字母、数字和「-」，后面是「/」加数字。`shape` 为 `http` 时必须写，其余形状不能写 |

不许有别的键。三种形状：

| `shape` | 方法 | 请求体 | 应答体 |
| --- | --- | --- | --- |
| `read`（不写就是它） | GET | 无 | 流，字节或帧 |
| `write` | POST | 流，字节或帧 | 结束时给一个短应答 |
| `http` | GET、POST | 有限 | 有限 |

`http` 是原样的 HTTP，给自带 HTTP 语义的子协议用（如 git smart HTTP）：地址后面可以带路径后缀，里面跑的是什么由 `subprotocol` 说。

`read` 的字节流可以认 HTTP 的 `Range` 请求头，认不认由流的说明写明。认的流，`206`（带 `Content-Range`）和 `416`（带 `Content-Range: bytes */size`、空正文）是正常应答，不是出错；说明里没写认 `Range` 的流，调用方不要带。

参数都来自查询串，取值都是字符串，所以 `input` 里的属性按字符串写约束。流名可以和操作名相同，两者各管各的。定义里不写 `streams` 就是没有流。本包只管声明的形状；怎样寻址、怎样传字节是宿主的事。

```json
"streams": {
  "log": {
    "description": "一个步骤的日志，可从字节偏移取起",
    "input": {
      "type": "object",
      "properties": {"job": {"type": "string"}, "after": {"type": "string", "pattern": "^[0-9]+$"}},
      "required": ["job"],
      "additionalProperties": false
    }
  },
  "changes": {
    "description": "状态变化，一帧是一次变化",
    "frames": true,
    "input": {"type": "object", "additionalProperties": false}
  },
  "git": {
    "description": "仓库的 git smart HTTP",
    "shape": "http",
    "subprotocol": "git-smart-http/2",
    "input": {"type": "object", "additionalProperties": false}
  }
}
```

**帧流**（`frames: true`）是 `application/x-ndjson`，UTF-8，一行一个 JSON 对象，每行以 `\n` 收尾：

- **空行是心跳**（只含空格、制表符、回车的行也算），读的一方跳过。发送方一段时间没写过东西就写一个空行；
- 一行（不含 `\n`）默认至多 1 MiB，`readFrames` 的 `maxBytes` 可以改，收发双方要约定一致；
- 流结束时最后一行没有 `\n` 又不是空的，就是被截断，不算一帧；
- 一帧里有什么由这条流的 `description` 说，不写进定义的 schema，宿主不解释。

没写 `frames` 的是字节流，内容不解释，没有帧也没有心跳。读写帧流用 `@coda-console/protocol/frames`，只用 Web 标准的流，Node 和浏览器都能跑：

```js
import { readFrames, writeFrames, FrameError } from '@coda-console/protocol/frames';

// ReadableStream<Uint8Array> → 异步迭代器，逐个给出对象；提前 break 就取消底下的流；读完、出错、提前结束都释放它的锁。
for await (const frame of readFrames(request.body, { maxBytes: 1024 * 1024 })) handle(frame);
// （异步或同步）可迭代的对象 → ReadableStream<Uint8Array>；15 秒没写过东西就写一个空行。
const body = writeFrames(frames, { heartbeatMs: 15000 });
```

读到坏的帧抛 `FrameError`，消息说是第几帧（心跳不算），`code` 是 `truncated`（被截断）、`too_large`（一行超过 `maxBytes`，不等收完就抛）或 `invalid`（不是合法 JSON，或不是对象）。`writeFrames` 不给 `heartbeatMs` 就不发心跳；消费方没在读时不往里堆心跳；遇到不是普通对象的值，或写出来（经 `toJSON`）不是 JSON 对象的，流以 `invalid` 出错，那个值不写出去。

### 事件

定义用顶层 `events` 声明协议的事件，键是事件名，值是：

| 字段 | 含义 |
| --- | --- |
| `description` | 可选，一句话说明 |
| `payload` | 必填，载荷的 JSON Schema（draft 2020-12，`definitionProblem` 查它能编译）；顶层不能定义 `coda`，那是留给宿主的 |
| `starts` | 可选，布尔，默认 `true`；`false` 表示这个事件不开新流程，只交给已在跟这个主体的运行 |
| `ends` | 可选，布尔；`true` 表示这个事件结束它的主体（如 PR 关闭） |

事件名是点分的全名：「域.名」，小写字母、数字和「_」，以字母开头，至多 100 个字符，至少两段，如 `pull_request.closed`；至多 50 条。`coda/` 以外的协议不能用 `workflow`、`session`、`user` 做域，那是 Coda 自己的。事件的版本就是所在协议的大版本，没有另外的版本号。事件名在本机是否唯一、谁能发、怎样投递是宿主的事，本包只管声明的形状。

只有事件的协议：写了 `events` 的定义可以不写 `spec`、`status`、`operations`，那样的协议没有记录；`spec` 与 `status` 要么都写，要么都不写。判断一份定义有没有记录用 `protocolHasRecords(definition)`（有 `spec` 就有记录），宿主据此不把只有事件的协议列成记录种类。操作、流、读记录都按记录寻址，所以没有记录的协议不能有非空的 `operations`、非空的 `streams`，也不能有 `read: true` 的组（`definitionProblem` 查）；要这些就必须同时写 `spec` 和 `status`。没写 `events` 的定义，`spec`、`status`、`operations` 仍必填。

```json
{
  "name": "my-plugin/pulls@1",
  "events": {
    "pull_request.opened": {"payload": {"type": "object", "properties": {"number": {"type": "integer"}}, "required": ["number"]}},
    "pull_request.closed": {"payload": {"type": "object"}, "starts": false, "ends": true}
  },
  "permissions": {
    "notify": {"title": "收到 PR 的打开与关闭通知", "trial": true, "events": ["pull_request.opened", "pull_request.closed"]}
  }
}
```

### 资源展示

定义可以写 `resource`，声明这个种类在资源列表里怎么展示：

```json
"resource": {"columns": ["name", "region", "port"], "symbol": "server.rack"}
```

| 字段 | 含义 |
| --- | --- |
| `columns` | 必填，非空、不重复、至多 8 项的字符串数组，每项是 `spec` 的顶层字段名（1–64 个字符） |
| `symbol` | 可选，客户端画的 SF Symbol 名，1–64 个字符 |

不许有别的键。写了 `resource` 的种类成为可列出、可引用的资源：列表里每条按 `columns` 的顺序显示，第一列是名字；所在机器那一列由宿主自己加，不用写；列名取该字段 schema 的 `title`，没有就用字段名；只展示这些列与 `spec` 里带 `description` 的字段。不写就和没有这个声明一样。

`definitionProblem` 还查：每一列都必须是 `spec.properties` 里声明的字段，且该字段是标量：它的 schema 的 `type` 是 `string`、`number`、`integer` 或 `boolean` 之一（`type` 是数组时，去掉 `"null"` 后只剩一种标量也算；有 `enum` 而无 `type` 不算）。没写 `spec` 的定义（只有 `events` 的协议）不能写 `resource`。报错写明 `<位置>.resource.columns[i]` 与原因。

### 权限组

本节的 `permissions` 也可以改用 `capabilities` 写，见「统一的能力声明」。

一切对插件开放的能力都以协议提供，权限挂在协议上：定义用 `permissions` 把自己的操作、流、事件与记录的读取分成组，插件在清单的 `uses`（必需）或 `optionalUses`（可选）里声明用到哪些组，没声明的调用被宿主拒绝。组名的写法同操作名（小写字母开头，只用小写字母、数字和「-」，至多 64 个字符）。每组：

| 字段 | 含义 |
| --- | --- |
| `title` | 必填，给用户看的一句话，说这组让插件能做什么，如「读取会话的标题与状态」 |
| `trial` | 可选，布尔，这组是否试行；只影响展示，不影响能否调用 |
| `operations` | 可选，不重复的操作名数组，归这组管的操作 |
| `streams` | 可选，不重复的流名数组，归这组管的流 |
| `events` | 可选，至少一项、不重复的事件名数组，归这组管的事件；插件在 `uses` 或 `optionalUses` 里写了这组，就是订了组里全部事件 |
| `read` | 可选，布尔，管不管读这个协议的记录（get、list、watch）。写记录只许实现方，不分给插件 |
| `sessions` | 可选，布尔，为 true 表示把这组里的操作与流做成会话的 MCP 工具。不写或为 false 只是不做成工具，不是不许会话发起，见「统一的能力声明」的归一 |

不许有别的键。写了 `permissions` 的定义还要满足（`definitionProblem` 查）：每个操作、每条流、每个事件最多属于一组；组里列的操作都在 `operations` 里，列的流都在 `streams` 里，列的事件都在 `events` 里；每组至少管一样东西（有操作、有流、有事件，或 `read` 为 true）；有 `events` 的组只放事件：`events` 至少一项，且不能再出现 `operations`、`streams`、`read`、`sessions` 这几个键，写成 `[]` 或 `false` 也不行；写了 `sessions` 的组（不论 true 还是 false）必须至少有一个操作或一条流，只有 `read` 不够。**不在任何组里的操作、流和事件不对插件开放**，只有 Coda 自己和它的客户端调；不写 `permissions` 的定义照旧合法，那时整个协议都不对插件开放。

```json
"permissions": {
  "read": {"title": "读取任务的标题与状态", "read": true, "operations": ["peek"]},
  "start": {"title": "开始一个任务", "operations": ["start"]}
}
```

`coda/run@1`、`coda/agent@1`、`coda/session@1`、`coda/environment@1`、`coda/resource@1` 的分组如下，都标 `trial`（还不在稳定面里）。`coda/session@1` 的流 `draft`（外部会话输入框的击键流）、流 `friend-read`（好友只读共享，只经好友共享能力 `session-read` 开放）和将退役的 `draft` 操作都不分组，不对插件开放：

| 协议 | 组 | 说明 | 管什么 |
| --- | --- | --- | --- |
| `coda/run@1` | `read` | 查看运行的状态与结果 | 读记录 |
| | `cancel` | 取消正在进行的运行 | `cancel` |
| `coda/agent@1` | `read` | 查看机器上装着哪些 Agent，以及它们的模型与模式 | 读记录 |
| | `spawn` | 用 Agent 开一个新会话并交给它任务 | `spawn` |
| | `lend` | 把本机 Agent 借给不在空间里的一方：只给受信的本机桥插件 | `forget`、流 `acp-out`、`acp-in`、`project-in`、`project-out`、`attachment-in`、`file-out` |
| `coda/session@1` | `read` | 读取外部会话的标题、参与者与消息 | 读记录、`read` |
| | `post` | 以你的身份往外部会话里发消息 | `post` |
| `coda/environment@1` | `read` | 浏览并读取外部环境里的目录与文件 | 读记录、`list`、`read` |
| `coda/resource@1` | `read` | 查看资源类型与它们的读数 | 读记录 |
| | `act` | 做资源上的动作、登录和安装 | `act`、`sign-in`、`install` |

插件申请权限写在清单根的 `uses`（必需）或 `optionalUses`（可选）里（见「插件清单」）。可选权限缺席时不阻止插件运行，可用性判定与鉴权由 Coda 宿主负责。

### 原生调用的资源能力

本节的 `resourceCapabilities` 也可以改用 `capabilities` 写，见「统一的能力声明」。

插件在 `contributes.protocols` 的记录协议定义上写 `resourceCapabilities`，省略即关闭。能力名写法同操作名，至多 50 项。每项只写给人看的 `title` 和恰含一个本定义操作名的 `operations` 数组，不接流或条件。只有事件的协议不能写这个字段。两类能力共用授权簿，同一协议内不得与 `friendCapabilities` 重名。扩大范围要另起能力并重授。插件权限组和好友委托都不因此开放。

| 定义 | `resourceCapabilities` 示例 |
| --- | --- |
| `observe/inbox@1` | `{"submit-report":{"title":"上报观测窗口","operations":["report"]}}` |
| `observe/query@1` | `{"read-range":{"title":"查询时间范围内的观测数据","operations":["range"]}}` |

`manifestProblem` 查形状，随后 `ownedProtocolsProblem` 通过 `definitionProblem` 查记录、操作引用和能力重名。声明本身不授予调用权。

**可信来源与主体**　持有机宿主验证签名绑定的目标、路径和完整请求体，构造或核对设备父引用。只有宿主可填写处理器的 `caller.source`（原生为 `"native"`，页面为 `"page"`）和 `caller.principal`（`subject` 为认证个人根；6.116.0 起类型里没有 `owner`，处理器要区分各人的数据就按 `subject` 分）。页面保留所属插件和实例，不能透传原生信封。即使机主打开页面也不能按原生调用处理。来源缺失、设备配对、机器凭据、`parent` 和 `awaited` 都不能证明原生身份。

首期只允许经认证的原生机主调用已开放项，无需自授。持有机只在本机核对真实记录、提供方、操作实现和当前声明，不转发。其他个人根须等对应入口开放，届时按记录、能力和认证根现查有效授权。每次 `safe` 查询重新核权和求值，撤权中断在途读取，不交付结果。写操作在交付前重核，包括排队、恢复和重试。撤权阻止新执行，已交付的写不保证回滚。回包丢失见「原生写调用的只读查回」。

### 好友共享能力

本节的 `friendCapabilities` 也可以改用 `capabilities` 写，见「统一的能力声明」。

定义可以写 `friendCapabilities`，**显式**声明这个种类的哪些操作与流可以经资源授权（`coda/resource-grant@1`）共享给好友。不写就是没有任何共享能力：好友经委托到不了这个种类的任何操作与流。它和 `permissions` 互不相干：权限组不会因此整组对好友开放，能力也不是插件可以申请的东西；一项能力只放行它自己列出的操作与流。键是能力名（写法同操作名，至多 50 项），值是：

| 字段 | 含义 |
| --- | --- |
| `title` | 必填，给人看的一句话，说这项让好友能做什么，如「查看会话（只读）」 |
| `operations` | 不重复、至少一项的操作名数组，这项放行的操作 |
| `streams` | 不重复、至少一项的流名数组，这项放行的流 |
| `conditions` | 可选，授出这项能力时须附的条件的 JSON Schema（如目录限制、额度），按资源种类定义；声明了它，授出的请求与授权上就必须带条件，没声明就不能带（见 `coda/resource-grant@1`） |
| `give` | 可选，写了它，这个种类的东西就能在好友对话里用 @ 选中发给好友，见下 |

`operations`、`streams` 至少写一个；不许有别的键。`definitionProblem` 还查：

- 列的每个操作都在本定义的 `operations` 里，每条流都在本定义的 `streams` 里，报错写到能力名与数组项，如 `<位置>.friendCapabilities.<能力>.streams[1]：没有流「x」`；
- `conditions` 是**纯标准 JSON Schema 2020-12** 的同步规则：按宿主编译协议 schema 的同一份严格配置编译（`Ajv2020` 的 `{ allErrors: true, addUsedSchema: false, strict: true, strictTypes: false, strictRequired: false, allowUnionTypes: true }`，不挂任何自定义关键字），编译不过的不收，严格模式拒绝的写法（如没写长度的 `prefixItems` 元组）也不收；不能是异步的，`$async` 不论写 `true` 还是 `false` 都不收。它是自包含的一份 schema，每个子 schema，连同没被引用到的 `$defs`、`definitions` 里的，都要满足下面几条，报错写到所在的位置，如 `<位置>.friendCapabilities.<能力>.conditions.$defs.x.$ref`：
  - 只写标准关键字：`x-…` 这类自定义关键字（包括 Coda 内部清单专用的 `x-max-contains`、`x-ref`、`x-placeholders`、`x-unique-by`、`x-file`）、Ajv 自带的非标准扩展（如 `nullable`、`discriminator`、`$async`，宿主的 Ajv 认得也不收）、空字符串键和别的未知关键字一概不收；要写注解，用标准的 `title`、`description`、`examples`、`default`、`$comment`；
  - 根以下的子 schema 不能写 `$id`；
  - 不用动态引用与锚点：`$dynamicRef`（不论指向别的文件、`#/$defs/…` 还是 `#<名>`）、`$dynamicAnchor`、`$anchor`，以及 2019-09 的 `$recursiveRef`、`$recursiveAnchor` 都不收。一份自包含的 schema 用不着动态作用域；Ajv 8.20.0 对 `$dynamicRef: "#/$defs/…"` 编译不报错，却会把合法的值判成不合，宿主的严格配置也不认 `$anchor`；
  - 引用只用 `$ref`，只能是 `#` 或指向它自己某个子 schema 的 JSON Pointer `#/…`，如 `#/$defs/quota`（可以自引用、递归引用；指向 `#/type` 这样的关键字取值或数据的不收）；`#<名>` 和别的文件一概不收，Ajv 预先认得的元 schema（如 `https://json-schema.org/draft/2020-12/schema`）也不收。子 schema 只按 2020-12 的位置找：`not`、`if`、`then`、`else`、`items`、`additionalProperties`、`contains`、`propertyNames`、`unevaluatedItems`、`unevaluatedProperties`、`contentSchema`，`allOf`、`anyOf`、`oneOf`、`prefixItems` 的各项，`properties`、`patternProperties`、`dependentSchemas`、`$defs`、`definitions` 的各值，以及 Ajv 也会应用的 `dependencies` 的各值；`const`、`enum`、`default`、`examples` 里的是数据，里面的 `$ref` 不算引用；
- 没写 `spec`、`status` 的定义（只有 `events` 的协议）不能写 `friendCapabilities`，写成 `{}` 也不行。

声明检查与持有机共用一个编译入口 `compileFriendConditions(conditions, where = 'conditions')`（`@coda-console/protocol/protocol`）：先查上面几条，再用那份严格配置编译，返回同步的校验函数；不合格时抛 `TypeError`，消息是「`<where>`：说明」，和 `definitionProblem` 报的是同一句。每次调用都另起一个 Ajv 编译，不留跨调用的缓存：同一个条件对象原地改过再编译，判的就是改后的规则。持有机核对授权里的 `conditions` 也须用它编译、校验，所以声明检查收下的条件，持有机编译得了、判得一样。

```js
import { compileFriendConditions } from '@coda-console/protocol/protocol';

const check = compileFriendConditions({
  $defs: { quota: { type: 'integer', minimum: 1, description: '每天至多调用几次' } },
  type: 'object', properties: { quota: { $ref: '#/$defs/quota' } }, required: ['quota'],
});
check({ quota: 1 }); // true
check({ quota: 0 }); // false
compileFriendConditions({ type: 'object', 'x-example': {} }); // 抛 TypeError：conditions.x-example：conditions 只收标准 JSON Schema 2020-12 的关键字…
```

插件在 `contributes.protocols` 里给出的定义照样查，但分两步，**两步都要调、先后不能换**：

1. `manifestProblem`（`@coda-console/protocol/validate`）只按 schema 查整份清单的 JSON 形状，加上清单级既有的两条跨键约束（可选实现不与必需实现重复、保留种类的命名空间等于插件 ID）。它**不调** `definitionProblem`：`friendCapabilities` 的键与值的形状（`title`、`operations`/`streams` 至少一个、不重复、没有别的键）在这里就查，但列的操作与流在不在这份定义里、`conditions` 能不能编译，它都不管，这样的清单它照样答 `null`；
2. 形状通过后再调 `ownedProtocolsProblem`（`@coda-console/protocol/protocol`）：对 `contributes.protocols` 的每份定义调 `definitionProblem`，做协议的语义检查：命名空间须是插件 ID（`coda` 保留）、`friendCapabilities` 列的操作与流都是这份定义自己的、`conditions` 能同步编译且只做本地引用、不写禁用的关键字，以及上面其余各条。报错写到 `contributes.protocols[<序号>].…`。

`give` 说这项能力怎样经 @ 给出去：

| 键 | 含义 |
| --- | --- |
| `agents` | 必填，布尔，对方能不能在会话里 @ 给自己的 Agent 用 |
| `open` | 可选，`{ view, label }`：对方打开的界面。`view` 是同一个插件 `contributes.views` 里的界面 ID，它只能用这项能力列出的流；`label` 是打开它的按钮上的字 |
| `install` | 可选，`{ label }`：对方把它装到自己机器上，`label` 是按钮上的字。6.116.0 起 |
| `note` | 可选，至多 200 个字符，给之前画在输入框上方的一句话 |

`open`、`install` 与 `agents: true` 至少有一个，由 schema 查；一个种类至多一项能力写 `give`，由 `definitionProblem` 查。`view` 在不在包里，这里不查，由打开它的宿主核对。6.94.0 以前的校验不收 `give`，写了它的插件须把 `engines.coda` 提到支持它的 Level。完整的例子：

```json
{
  "name": "remote-browser/browser@1", "title": "远程浏览器",
  "spec": {"type": "object", "properties": {"name": {"type": "string", "minLength": 1, "title": "名字"}}, "required": ["name"], "additionalProperties": false},
  "status": {"type": "object", "properties": {}, "additionalProperties": false},
  "operations": {},
  "streams": {"page": {"input": {"type": "object"}, "shape": "http", "subprotocol": "remote-browser/1"}},
  "resource": {"columns": ["name"], "symbol": "globe"},
  "friendCapabilities": {
    "use": {
      "title": "使用这台机器上的远程浏览器", "streams": ["page"],
      "give": {"agents": false, "open": {"view": "browser", "label": "连接"}, "note": "TA 也能打开这台机器本机和它所在网络里的网页"}
    }
  }
}
```

准入时谁能用哪项能力，由持有记录的机器的宿主按资源授权的正本和单跳委托的好友身份实时判定，本包只管声明的形状。

```json
"friendCapabilities": {
  "session-read": {"title": "查看会话（只读）", "streams": ["friend-read"]}
}
```

### 统一的能力声明

`capabilities` 把 `permissions`、`resourceCapabilities`、`friendCapabilities` 合成一种写法：每项能力只说放行什么、允许哪类程序载体发起、能不能授给别人，不写给哪类人。

```json
"capabilities": {
  "manage": {"title": "管理", "operations": ["stop"], "read": true, "carriers": ["plugin", "host"], "trial": true},
  "write": {"title": "读写这本记忆", "operations": ["note"], "carriers": ["client", "session"]},
  "fetch": {
    "title": "取这个插件", "streams": ["archive"], "carriers": ["client", "session", "host"],
    "grantable": {
      "conditions": {"type": "object", "properties": {"tree": {"type": "string"}}, "additionalProperties": false},
      "give": {"agents": false, "install": {"label": "安装到此机器"}}
    }
  }
}
```

| 字段 | 含义 |
| --- | --- |
| `title` | 必填，给人看的一句话 |
| `operations`、`streams`、`events`、`read` | 放行什么，至少写一个。三个数组写了就至少一项，`read` 只能写 `true` |
| `carriers` | 必填，允许哪些载体发起，至少一种，不重复；写了 `client` 就要写 `session`。这是代码上限，不是人群 |
| `trial` | 可选，是否试行，只影响展示；`carriers` 里有 `plugin` 才能写 |
| `grantable` | 可选，写了才能授给别人，可以是 `{}`。里面可写 `conditions`、`give`，规则见「好友共享能力」 |

载体由宿主按入口判定，调用方不能自报：

| 载体 | 是什么 |
| --- | --- |
| `client` | 人在原生客户端直接发起。与 `session` 是同一个面，不能只写它 |
| `session` | 会话里的 Agent 替人发起：做成工具的经工具，没做成的经控制面。可以不带 `client` |
| `plugin` | 插件模块、插件页面与流程步骤，另受清单 `uses` 约束 |
| `host` | 宿主自己的后台工作 |

- **写了 `client` 就要写 `session`**：人能做的，替他做事的 Agent 也能提，所以没有「只能由人发起」这种声明，写出来 Schema、`definitionProblem` 与 `loadDefinition` 都拒绝。要限制，就让这个操作要审批。反过来只写 `session` 可以，如 `["plugin", "session", "host"]`。
- `carriers` 里有 `session` 只说会话能不能发起，不表示做成会话的 MCP 工具。
- 有 `events` 的能力只放事件（会话没有订阅的路），载体只能是 `plugin`、`host`，不能写 `grantable`。写了 `client` 或 `session`，不论成不成对，Schema、`definitionProblem` 与 `loadDefinition` 都拒绝。
- 可授出的能力只放 `operations`、`streams`，不能有 `read`。
- 不同能力可以列同一个操作、流或事件，如 `tell` 与 `wake` 都带 `withdraw`。有其中一项就能用它。
- 没有记录的协议（只有 `events`）只能写放事件的能力。
- 至多 150 项，与三个旧键各 50 项相加一样多；一个名字只有一份内容。
- `conditions: false` 不等于没写：它是合法的 JSON Schema，任何取值都不合，所以这项能力授不出去。

**两种较早的写法照旧可用**，三种不能混用：

1. 三个旧键。写了 `capabilities` 就不能再写任何一个旧键，写成 `{}` 也不行。
2. `capabilities` 加 `audiences`（6.105.0 起）：给谁在 `audiences` 里逐个写明，没写的受众没有。只要有一项写了 `audiences`，整份定义的各项都不能写 `carriers`、`grantable`。

混写由 Schema、`definitionProblem`、`normalizeCapabilities` 与 `loadDefinition` 拒绝。`audiences` 的受众：

| 受众 | 对应的旧键 | 可写的字段 | 限制 |
| --- | --- | --- | --- |
| `plugin` | `permissions` | `trial`、`sessions` | 与权限组相同：每个操作、流、事件至多属于一项；有 `events` 的只放事件，不能写 `sessions`；写了 `sessions` 的至少有一个操作或一条流。写成 `false` 也算写了 |
| `owner` | `resourceCapabilities` | 无，写 `{}` | 恰好一个操作，没有 `streams`、`events`、`read` |
| `friend` | `friendCapabilities` | `conditions`、`give` | 至少一个操作或一条流，没有 `events`、`read` |

每种受众至多 50 项。`owner` 与 `friend` 共用授权簿，不能同写在一项里。没有记录的协议只能把事件开放给 `plugin`。

它与插件清单的 `contributes.capabilities`（流程用的能力名数组）只是同名，互不相干。`audiences` 写法从 API Level 108 起可用。`carriers` 写法从 6.116.0 起能通过校验，`client` 须带 `session` 从 6.117.0 起，但后端还没按它放行；插件要等支持它的 API Level 并写进 `engines.coda` 后才能用。本包自带的定义仍用旧键。

**归一**　`@coda-console/protocol/capabilities`（`capabilities.mjs`，类型在 `capabilities.d.mts`；`@coda-console/protocol/protocol` 也导出同一组函数）把三种写法读成同一种行：

```js
import { capabilitiesOpening, grantedCapability, loadDefinition, olderDefinition } from '@coda-console/protocol/capabilities';

const loaded = loadDefinition(definition); // 先过 definitionProblem；四个能力键都没了，只有 capabilityRows
capabilitiesOpening(loaded.capabilityRows, { carrier: 'session', operation: 'note' }); // 放行它的各行
grantedCapability(loaded.capabilityRows, 'session-read'); // 授权账里这个名字指的一行，或 null
olderDefinition(loaded); // 改写成三个旧键，发给还不认识 capabilities 的机器
```

每行是 `{ id, audience, name, title, operations, streams, events, read, carriers, grantable, trial, sessions, conditions, give }`，没写的给空数组、`false` 或 `null`，结果深冻结。用 `carriers` 写的，一项一行，`id` 就是能力名，`audience` 是 `null`。较早的写法按受众转：

| 来源 | `id` | `carriers` | `grantable` |
| --- | --- | --- | --- |
| `plugin`、`permissions` | `<能力名>#plugin` | `plugin`、`session`、`host` | `null` |
| `owner`、`resourceCapabilities` | `<能力名>#owner` | `client`、`session` | `null` |
| `friend`、`friendCapabilities` | `<能力名>#friend` | 四种都有 | 原来的 `conditions` 与 `give`，没写的是 `null` |

- **同名不合并**：旧键允许同一个名字在不同受众下开放不同的东西。归一后各成一行，各自只有原来的操作、流、事件与 `read`。
- `capabilitiesOpening` 可按 `carrier`、`name`、`operation`、`stream`、`event`、`read` 查，写几项就同时满足几项。一项没写、写了不认识的键或空值（含空文本），都抛 `TypeError`，不会当成没有限制。
- **`sessions` 只管做不做成工具**：由 `plugin` 受众来的行都向会话开放操作、流与 `read`，写没写 `sessions` 都一样；原值留在行的 `sessions` 上，为 `true` 才把操作与流做成会话的 MCP 工具。用 `carriers` 写的行 `sessions` 是 `false`。
- **会话不能订事件**：由 `plugin` 受众来的事件行，`carriers` 里也有 `session`，但 `capabilitiesOpening` 从不把它给会话。按动作判断时用它，不要自己拿 `carriers` 与 `events` 去比。
- `grantedCapability` 用来读只存了能力名的授权账：先找 `friend` 行，或用 `carriers` 写且可授出的行，没有再找 `owner` 行，从不给 `plugin` 行。找到 `owner` 行只说明旧授权指的是它，能不能新授出要看 `grantable`。
- `capabilitiesFor`、`capabilityFor` 按受众查，只看得到较早写法的行。行里的 `conditions`、`give` 也是为它们的调用方留的，与 `grantable` 里的相同。谁能发起看 `carriers`，能不能授出看 `grantable`。
- `loadDefinition` 只认自己给出的对象，已装载的原样返回。别处写的 `capabilityRows`，包括把装载结果摊开复制的，一律抛 `TypeError`；要改就改原始定义再装载。

**发给旧机器**　`olderDefinition` 只在这时用，结果 6.104.0 的校验都收。较早的两种写法，没写 `give.install` 的，投影后再归一与原来相等。用 `carriers` 写的，只有旧键不会多开放给别的载体时才写出去，其余整项省略，只会少开放，不会多开放。认识 `carriers` 的机器会把 `permissions` 也向会话开放，不要发给它：

| 新写法 | 写成 |
| --- | --- |
| `plugin`、`host`，不可授出 | `permissions` |
| `plugin`、`session`、`host`，不可授出 | `permissions`，不带 `sessions`；旧机器上会话用不了它 |
| 四种载体，可授出 | `friendCapabilities` |
| 其他，如 `["client", "session"]`、`["session"]`，或四种载体但不可授出 | 省略 |

- 从不写 `sessions: true`：旧机器会因此给会话多出工具，而 `carriers` 只说能不能发起。
- 不可授出的能力从不写成 `resourceCapabilities`：旧机器允许按那里的名字签发授权。
- 旧键里一个操作、流或事件只能属于一个权限组。几项能力共用时，先声明的写出去，后面的整项省略。每个旧键至多写 50 项，超出的省略。
- `give.install` 旧机器不认识，三种写法里都不发。去掉它后 `give` 没有别的动作，这项能力就整项省略；只去掉 `give` 会让旧机器把它当成普通授权，不再要求机主在自己的客户端上给出，也不在重新加好友后作废。

共用测试向量是 `vectors/capabilities.json`，说明见 [`vectors/README.md`](../vectors/README.md)。

## 插件清单

```json
{
  "id": "my-plugin",
  "contributes": {
    "protocols": [
      {"name": "my-plugin/task@1", "spec": {}, "status": {}, "operations": {}}
    ],
    "protocolImplementations": ["coda/run@1", "my-plugin/task@1"]
  }
}
```

`contributes.protocols` 是插件拥有的定义，每份都按定义文档 schema 校验；定义里的命名空间必须等于插件 ID。`contributes.protocolImplementations` 是插件实现的协议列表，可以包含别的命名空间下的协议（包括 `coda/...`），最多 100 项。每项有两种写法：

```json
"protocolImplementations": [
  "my-plugin/task@1",
  {"kind": "coda/run@1", "commands": {"cancel": "bin/cancel.sh"}}
]
```

- 协议名（文本）：这个协议的全部操作都由模块实现。
- `{ "kind": "<协议名>", "commands": { "<操作名>": "<文件>" } }`：`commands` 至少一项，键是操作名（格式同定义里 `operations` 的键，这个操作在不在协议定义里由 Coda 装载时查），值是插件目录里的文件（相对路径，不离开插件目录）。`commands` 里列出的操作由这个文件实现，**没列在 `commands` 里的操作由模块实现**。对象里不能有 `kind`、`commands` 之外的键。命令怎么写、怎么跑由 Coda 的文档讲，这里不重述。

同一个协议在数组里只能出现一次，写成文本还是对象都算。

`contributes.optionalProtocolImplementations` 是插件可选实现的协议列表：协议名的数组，至多 100 项、不重复，只收文本，不收 `{ kind, commands }`。这些协议本机没有时，插件照常运行，只是这一项不生效；同一个协议不能既写在这里又写在 `protocolImplementations` 里（文本项、对象项的 `kind` 都算）。

`contributes.reservedAccordKinds` 声明哪几种 Accord 签名记录（AIP-01）的种类只归本插件：「命名空间/名字」的数组，至多 32 项、不重复，每项须匹配 `^[a-z0-9-]{1,64}/[a-z0-9-]{1,64}$`（比 Accord 的种类规则少了可选的命名空间：必须带），命名空间须等于插件 ID（没写 `id` 时用 `name`）。只有本插件能直接发布、撤回、读这些种类。

这两个键协议包只校验形状与上面两条跨键规则；协议在不在、这一项生不生效、谁被拒绝由 Coda 宿主判定。

`contributes.friendStreams` 声明插件持有的记录里，哪个种类的哪几条流也对此刻绑定着的好友（空间之外、与本机互认的节点）开放：

```json
"friendStreams": [{"kind": "my-plugin/box@1", "streams": ["draft", "lines"]}]
```

- 数组，至多 100 项，每项 `{ kind, streams }`，不收别的键。`kind` 是协议名，同一种类只写一项；`streams` 是 1 到 64 个不重复的流名（格式同定义里 `streams` 的键）。不写就是都不开放。
- 它的 schema 是 `schemas/plugin/friend-streams.json`，不在通用清单 `plugin.json` 里（同 `agents`、`modelProviders` 等 Coda 自己的键）：由登记这个键的 Coda 组件引用，用 `contributionProblem` 在整份清单里查；`manifestProblem` 对它不作判断。
- 这里只校验形状：没有跨键规则，`kind` 不要求写在 `protocolImplementations` 里，流在不在协议定义里也不在这里查。只对本插件持有的记录起作用、后端怎么放行好友、`ctx.caller.friend` 的内容，都由 Coda 宿主定；好友能不能用由流的处理函数自己判。

`contributes.friendTunnels` 声明插件在多跳好友隧道（端到端认证、可经好友中继）里担任的角色：

```json
"friendTunnels": {"relay": true, "endpoints": ["files"]}
```

- 对象，不收别的键。`relay` 为 `true` 表示本插件是中继放行策略的所有者（票据的 `policy` 指向本插件 ID）；`endpoints` 是本插件对外开放的端到端认证隧道端点名，1 到 64 个不重复（格式同定义里 `streams` 的键）。不写就是都不参与。
- 至少要有效声明一项：`relay` 为 `true`，或 `endpoints` 非空。所以 `{}`、`{"relay": false}`、`{"endpoints": []}` 都不收；`{"relay": false, "endpoints": ["a"]}` 收。
- 它的 schema 是 `schemas/plugin/friend-tunnels.json`，不在通用清单 `plugin.json` 里（同 `friendStreams`）：由登记这个键的 Coda 组件引用，用 `contributionProblem` 在整份清单里查，报错以 `contributes.friendTunnels` 开头；`manifestProblem` 对它不作判断。
- 模块里用 `coda.serveTunnel({ relay, endpoints })` 注册，`coda.openTunnel({ route, endpoint, policy?, context?, signal? })` 拨号，类型见 `./types`。用 `openTunnel` 要在清单 `uses` 或 `optionalUses` 里写 `coda/accord@1` 的 `friend-tunnels` 权限组，这个权限组由 Coda 宿主定义，不在本包里。端点看到的对端身份来自端到端独立认证，不含中继身份或可继承的中继权限。隧道在不在、谁被放行都由 Coda 宿主定。

`contributes.modelProviders` 声明插件提供的模型服务（`schemas/plugin/model-providers.json`，不在通用清单 `plugin.json` 里，由登记这个键的 Coda 组件引用），6.33.0 起每项可写 `scope`：

```json
"modelProviders": [
  {"id": "main", "title": "主力模型", "api": "openai-completions", "url": "${config:kit.url}", "key": "${config:kit.key}"},
  {"id": "router", "title": "模型路由", "api": "openai-completions", "scope": "local"},
  {"id": "friend", "title": "好友分享的模型", "api": "anthropic-messages", "scope": "local", "ownerOnly": true}
]
```

- `scope` 是 `space` 或 `local`，省略即 `space`。`space`：发布为空间里这台机器的物理模型服务，`url` 必填，与 6.32.0 及以前完全一致。`local`：只在本机作为不带机器哈希的稳定名逻辑入口提供，不进空间目录、不跨机交付；`url` 可以不写，模块运行时用 `coda.modelServices.registerLocal(id, { url, revision? })` 登记本机的回环地址与模型目录 revision；写了就是静态地址。
- `key` 不受 `scope` 限制；`local` 入口通常不配 `key`。其余键与形状不变。
- 6.65.0 起可写 `ownerOnly`（开或关，省略即 `false`，与原来一致）。`true` 表示这个本机模型服务只交给本机机主本人的会话使用：受限访客会话与借出的隔离运行时拿不到它，也不能把它的模型设成访客邀请或授权的默认值、锁定值。用于背后走好友授权的服务（如好友分享给机主本人的模型），免得把授权转授给第三方。`ownerOnly: true` 须同时写明 `scope: "local"`：`scope` 省略或为 `space` 都拒绝（「ownerOnly 为 true 时须写明 scope: local」）。由宿主执行，插件只声明；要宿主照办，插件须提升 `engines.coda` 到支持 `ownerOnly` 的 API Level（由 Coda 宿主同批提升），旧宿主不认这个键。
- **用量由 Coda 记**。会话和插件用 Coda 给的地址调模型服务时，Coda 的入口按每次答复里写的用量记一次，调用方不用报。所以服务要照接口的写法把用量写进答复：OpenAI Chat 写 `usage`（流式的，请求带了 `stream_options: {"include_usage": true}` 就写在最后），Responses 写 `response.usage`，Anthropic 写 `message.usage` 与 `usage`，Gemini 写 `usageMetadata`。没写的不记，Coda 不估算。
- 6.115.0 起，服务可在答复头写 `x-coda-usage: estimated`，说明答复里的用量是估的（例如背后是网页，没有真实数字）。Coda 见到它就不记，也不把这个头传给调用方；不认它的旧宿主照常收下。
- 模块里的 `coda.modelServices`（Trial）：`listPhysical({ api? })` 列空间里全部物理模型服务（只含 `scope` 为 `space` 的，绝不含 `local`），`registerLocal` 登记本插件的 `local` 入口，`onPhysicalChanged` 在列表变化时回调；类型见 `PhysicalModelService`、`LocalModelServiceHandle`。
- 6.67.0 起 `coda.modelServices.provide(id, { api, title, url, incarnation, revision?, keySet? })`（Core API Level 81）：插件在运行时登记本机的空间物理模型服务，不必写进清单。返回 `ProvidedModelServiceHandle`：`{ id, api, name, service, ready, update(), dispose() }`。
  - 只登记 `space` 范围；`api` 只能是 `openai-completions`、`openai-responses`、`anthropic-messages`；`url` 必须是本机回环的 `http` 地址（规则见下）。
  - `id` 与清单 `id` 同规则（小写字母、数字和「-」，字母开头，至多 40 个字符），不得与本插件 `contributes.modelProviders` 里的 `id` 相同；ref 为 `<插件>/<id>`。
  - 服务 ID 由机器、接口、ref 与 `incarnation`（1–64 个字符，由插件持久保存）派生：同一 `api`、同一 `incarnation` 重新登记得到同一 ID，授权照旧生效；删除后用同一 `id` 重建须换新 `incarnation`，得到新 ID，旧授权不再生效。
  - 当场抛出 `invalid_input`，不登记，也不向宿主发任何请求：`id`（含与本插件清单里的 `modelProviders` 重复）、`api`、`incarnation` 不合规；`title` 不是字符串，或去掉首尾空白后为空；`url` 宿主不收（见下一条）；给了 `revision` 却不是字符串；给了 `keySet` 却不是布尔。另有两种当场抛出 `invalid_state`：模块已在退出，或这台机器还没有 ID。
  - `url` 的校验，`provide` 与 `update`（给了 `url` 时）共用同一套：须是字符串，且能解析成完整的地址；解析后的协议是 `http:`；解析后的主机是 `127.0.0.1`、`localhost` 或 `[::1]`；不带用户名和密码；给出的文本里没有 `?` 和 `#`；端口没有额外要求。路径（URL 解析、规范化之后，末尾的 `/` 已去掉）至多 200 个字符，按 URL 编码后的字符数计，这是空间目录列出路径的上限。
  - 要靠宿主侧状态才能判定的，不在调用处抛出（插件模块跑在独立进程里，同步拿不到），而是 `ready` 带同样的错误码拒绝，没有向节点交付任何东西、节点表不变：名称先规范化再判重，与任何已有服务重名（`conflict`，本模块已提供且还没 `dispose` 的同名服务也算）；全机节点表最多 500 条，已满（`invalid_state`）；不是正式宿主当前有效的模块代次（`invalid_state`），预览不能登记，同样这样拒绝。
  - 接替：同一插件、同一 `id` 的旧登记正在撤下（已调用 `dispose()`，或所在模块代次已结束，节点还没放掉它）时，再对这个 `id` 调用 `provide` 就接替它，不算重名。最常见的是模块换代后新代次再次提供；同一代次里 `dispose()` 之后马上再 `provide` 同一个 `id`，也一样。是否接替只看插件与 `id`，`api` 和 `incarnation` 不影响，只影响服务 ID：两者都相同时服务 ID 不变，授权照旧。接替和别的 `provide` 一样受 500 条上限约束：节点表已有 500 条时，`ready` 仍以 `invalid_state` 拒绝。模块代次结束时，它提供的全部服务由宿主撤下。
  - `ready` 的兑现条件只有节点收下。兑现之后，宿主再把它放进空间目录、`listPhysical` 与可授权列表。除上面几种外，节点拒收时 `ready` 失败；节点收下前就被撤下（`dispose`，或所在模块代次结束）时 `ready` 以 `invalid_state` 失败。失败后这次登记不会发布。
  - `ready` 被拒与撤下完成是两回事：`ready` 被拒只表示这次登记没有就绪，不代表节点已经清理干净。节点是一次只处理一份节点表、按顺序提交的：首次登记的那份表还在提交途中就调用 `dispose()`，`ready` 立刻被拒，可节点仍可能先收下这份在途的表，到下一份不含它的表才移除。所以 `ready` 被拒并不说明节点已停止转发；主动撤下时调用 `dispose()`（`ready` 被拒之后也一样），本地服务继续正常应答，不再提供的请求干脆拒绝（例如回 404），不要把 `ready` 被拒当作可以关端口的信号。
  - `update({ url?, revision?, keySet? })` 改地址、模型目录 revision 或 `keySet`，有变化才刷新。只认这三项，别的字段被忽略；没给或为 `undefined` 的项不算给了。给了的项按 `provide` 同样的规则同步校验，不合规当场抛出 `invalid_input`，什么都不改；`dispose()` 之后再调用抛出 `invalid_state`。
  - `dispose()` 不会被拒绝。节点接受不含这项服务的节点表的正常路径上，节点先停接新请求，再把它从目录撤下，在途请求由插件自己跑完。但它可能在节点停止转发之前就兑现，例如：同一 `id` 的 `provide` 接替它时（宿主在提交新表之前就放掉旧登记）；节点拒收不含它的新表时（节点保留上一份表，宿主照样兑现并从目录撤下）；节点没在运行时；所在模块代次已结束的模块调用它时（宿主直接回成功）。这些只是举例，不是全部。所以 `dispose()` 兑现后，本地服务仍可能收到零星请求，应正常拒绝（例如回 404），不要依赖它判断可以关掉端口。
  - Key 不交给宿主：`keySet` 只是「是否填了 Key」的展示提示，Key 由插件在本机最后一跳自己注入。

`contributes.records` 声明哪些种类的记录由命令给出，每种一项，至多 20 项：

```json
"records": [
  {"kind": "my-plugin/task@1", "command": "bin/tasks.sh", "every": "PT5M"}
]
```

- `kind`：协议名；同一种类只能出现一次。须是这个插件 `protocolImplementations` 里的种类，由 Coda 装载时查。
- `command`：插件目录里的文件（相对路径，不离开插件目录），写法同 `commands`。
- `every`：可选，定时重跑的间隔，ISO 8601 风格：周 `W`、天 `D`、时 `H`、分 `M`、秒 `S`（如 `PT5M`、`PT90S`、`P1W1D`），只有秒能带小数点，不收年、月；不短于 `PT1M`；不写就不定时。下限 schema 表达不了，由 Coda 判。
- 不许别的键。命令怎么跑、打印什么由 Coda 的文档讲，这里不重述。

插件用到别的协议的权限，必需的写在清单根的 `uses`，可选的写在 `optionalUses`（见下），都不放进 `contributes`（`contributes` 里只有 Coda 认得的键）。键是带大版本的协议名，值是权限组名的数组，至少一项、不重复：

```json
{
  "id": "my-plugin",
  "uses": {"coda/session@1": ["read"], "coda/environment@1": ["read"]}
}
```

协议名与组名只查写法；协议和组在不在目录里，由 Coda 校验。实现一个协议不用在 `uses` 里申请它。

可选用到的协议写在 `optionalUses`，形状与 `uses` 完全相同。对应的协议、权限组或提供方缺席、未启用、停用时不阻止插件运行；可用不可用的判定与鉴权由 Coda 宿主负责，协议包只校验形状。

清单根的 `requires` 可列出安装机器必须自己实现的协议（1 到 100 个带大版本的协议名，不重复）。协议包只校验形状；支持 `requires` 的 Coda 发现本机缺少任何一个实现就不允许安装，更早的 Coda 不会据此拦截，要让它们也装不上，用 `engines.coda` 写明最低 API Level。

`requires` 与 `uses` 独立：`uses` 要求本机有协议定义和所写的权限组，实现可以在其他机器上。`requires` 不授予调用权限，调用沿用上面的规则。

```json
{"id": "my-plugin", "requires": ["coda/macos@1"]}
```

清单根上的 `engines.coda` 写插件要的最低 Coda API Level，正整数（`0`、负数、小数、字符串都被拒）；不写视为不限。`engines` 里的其余键（如 `node`）不管：

```json
{"id": "my-plugin", "engines": {"coda": 3}}
```

这里只查形状；Coda 当前的 API Level 与兼容判定由 Coda 实现。

`manifestProblem` 校验清单的外壳与通用键（这两个键在其中），只查形状与既有的跨键约束，不调 `definitionProblem`；别的键由 Coda 的贡献点登记表声明，按登记方的 schema 校验，本包不管它们的形状。协议定义的语义（命名空间须是插件 ID、两类能力是否重名、列的操作与流在不在、`conditions` 能否编译）在 `manifestProblem` 通过之后再调 `ownedProtocolsProblem` 查，两步都要调（见「好友共享能力」）：

```js
import { ownedProtocolsProblem } from '@coda-console/protocol/protocol';

ownedProtocolsProblem(manifest); // null 或说明
```

## coda/run@1

被调用方为一次调用开出的运行记录，由被调用方持有和写入。调用方 watch 它取结果；它不会被复制回调用方的记录。

spec：

| 字段 | 含义 |
| --- | --- |
| `record` | 调用的是哪条记录，`{ kind, id }` |
| `operation` | 操作名 |
| `input` | 原样保存的输入 |
| `requestId` | 调用方的请求 ID |
| `parent` | 谁让它存在：发起它的记录引用，必填 |
| `awaited` | 父是否在等它，布尔 |

`parent` 与 `awaited` 来自调用请求，被调用方建运行时照抄这两项。

status：

| 字段 | 含义 |
| --- | --- |
| `state` | `working`、`input-required`、`completed`、`failed`、`canceled`；后三个是终态 |
| `result` | 完成、失败或取消时的结果：`completed`/`failed` 必带；`canceled` 可带取消前说过的话和留下的东西；`working`/`input-required` 不带 |
| `progress` | 进展说明，可选 |
| `awaiting` | 等输入时那张卡片的引用，指向一条 `coda/card@1`；`input-required` 必填，其他状态不写 |

`failed` 的 `result` 约定为 `{ code, message }`。`code: "unknown"` 表示结局不明（例如执行连接中断），调用方据此显示「结果未知」，不当作失败。

终态是最后的写入：`runStatusProblem(previous, next)` 在 `previous` 已是终态时返回说明，同一状态再写也不行。进行中的状态可以互相转换（`working` 与 `input-required`），也可以进入任一终态。

操作 `cancel` 的输入是空对象，立即返回空结果；是否真的停下看 status。

`cancel` 交给运行的持有者处理：被调用方按 `spec.record.kind` 找到持有这条运行的一方。

```json
{
  "spec": {
    "record": {"kind": "coda/session@1", "id": "chat-1"},
    "operation": "post",
    "input": {"text": "构建通过了"},
    "requestId": "request-1",
    "parent": {"kind": "coda/run@1", "id": "parent-run"},
    "awaited": true
  },
  "status": {"state": "working", "progress": "准备中"}
}
```

## coda/agent@1

一台机器上装着的 Agent 程序，记录格式照 Coda 的 Agent 资源 spec。复数名是 `agents`。记录的 provider 是写记录的一方，即编排（现在是 `coda`），不是提供 Agent 程序的插件；那个插件写在 `spec.plugin`。

| 字段 | 含义 |
| --- | --- |
| `agent` | Agent 的 ID，必填 |
| `title` | 给人看的名字 |
| `plugin` | 提供这个 Agent 程序的插件 ID，可选 |
| `defaultModel` | 不指定模型时用的模型 ID；读到目录前为空 |
| `models` | `[{ id, name?, shortName?, group?, efforts, options }]` |
| `modes` | `[{ id, name?, shortName? }]` |
| `tiers` | 权限档位，可选（旧记录没有）：`{ manual, auto, full, safe, default }` 或 `null`。`manual`、`auto`、`full` 各是哪个模式的 id（插件声明的档位各对应哪个模式，`null` 为没有这一档），`safe` 是安全模式的 id 列表，`default` 是 ACP 没报当前模式时相当于哪一档（`safe`、`manual`、`auto`、`full` 或 `null`）；五个键都必填，不收别的键；提供它的插件没声明档位的为 `null`。这些 id 取自提供它的插件声明的档位，**不保证出现在这条记录的 `modes` 里**（`modes` 是 Agent 报上来的，目录没读到时为空）；读它的一方用之前自己看它在不在 `modes` 里 |

`models[].efforts` 是 `[{ id, name?, shortName? }]`；`models[].options` 是 `{ id, name?, shortName?, type: "boolean"|"select", choices? }`，`select` 带 `choices`，`boolean` 不带。status 是空对象。

操作 `spawn`（`run: true`）：在这台机器上用这个 Agent 开一个子会话，返回运行引用。输入是 `{ projectId, threadId, title, text, settings?, checkout?, parentTitle, parentUnattended?, parentApproval? }`：子会话所在的项目与工作树（`checkout`）、Agent 的设置（`settings`，如模型与推理强度）、标题与第一条任务（`text`）；`threadId` 是调用方给的子会话 ID，重试找到的是同一个；`parentTitle` 是发起方在这里显示的名字，`parentUnattended`（旧字段，已废弃）说发起方是否无人值守；`parentApproval`（`safe`、`manual`、`auto`、`full`）说发起方的权限档位，省略 `settings` 里的模式时，子会话据此选不高于它的最高档（规则见 [Agent 接入协议](agent-protocol.md#权限档位)）。两个至少写一个。同时传 `parentApproval` 与 `parentUnattended` 时以 `parentApproval` 为准；只传 `parentUnattended` 时，`true` 当作 `auto`，`false` 当作 `manual`，旧调用方照旧可用。子会话为谁工作由调用信封的 `parent` 说，不写在输入里；`parent` 不是会话、是登记过的调用方记录时，开的是顶层会话，不是子会话。

```json
{
  "spec": {
    "agent": "codex",
    "title": "Codex",
    "plugin": "codex",
    "defaultModel": "gpt-5",
    "models": [{"id": "gpt-5", "efforts": [], "options": []}],
    "modes": [{"id": "auto", "name": "自动"}]
  },
  "status": {}
}
```

会话可以用空间里另一台机器上的 Agent（会话和项目在这台，Agent 程序跑在那台）：这台的后端打开那台这条记录的 `acp-out`、`acp-in`，就等于在持有记录的机器上干净启动这个 Agent、把 ACP 接上。记录的流是半双工的（拿到响应后不再读请求体），所以 `acp-out`、`acp-in` 分成一条常开的下行和一条逐条提交的上行。这六条流不在 `read`、`spawn` 里，只在权限组 `lend` 里（连同操作 `forget`）：`lend` 把本机 Agent 借给不在空间里的一方，只给受信的本机桥插件；空间里别台后端的调用由 Coda 自己的组件开和答；`spawn` 不变。查询参数除 `attachment-in` 的 `name`（文件名）与 `file-out` 的 `path`（文件路径）外都是 UUID 字符串，不收别的参数；六条流各有可选的 `grant`（出借端本机授权号）：经 `lend` 权限的本机插件调用时必带，空间里别台后端的调用不能带。

| 流 | 形状 | 查询参数 | 约定 |
| --- | --- | --- | --- |
| `acp-out` | `read`，`frames: true` | `participant`、`connection`（都必填） | 打开即在持有这条记录的机器上启动这个 Agent。`participant` 是借用方会话里这个参与者的 UUID，持有方用它连同来访机器、记录一起定出工作目录；`connection` 是这一次接入的 UUID，每次接入新取。成功后第一帧是一个非 JSON-RPC 的对象 `{"cwd":"<持有方实际使用的工作目录，绝对路径>"}`（带 `grant` 时见下，另有可选的 `root`），其后每帧是 Agent 标准输出的一行 JSON 对象：持有方把读到的每一行用 JavaScript 的 JSON 解析后重新序列化成一帧，不保证逐字节相同（如 `{ "x": 1 }` 发出去是 `{"x":1}`，超出双精度的数字会变），也不校验它是不是 ACP 消息（通常是，不作保证）；持有方从 Agent 读到的一行超过 16 MiB（量的是读到的那一行，不是发出的帧：重新序列化后长度可能不同；读的一方按自己的上限量收到的帧，Coda 的借用方也是 16 MiB，超过的同样结束这次接入），或非空白的一行不是 JSON 对象（数组、坏的 JSON 等；空白行跳过），这条流出错结束，这次接入随之结束、Agent 进程被结束。空闲时每 30 秒补一个空行保活。读的一方断开，持有方就结束这个 Agent 进程。握手之前的失败按开流错误回答。带 `grant` 时另有：首帧 `cwd` 是 `/project` 或其下 Agent 工作的目录，另给可选的 `root`（字符串）：Agent 进程看到的项目副本根目录的绝对路径。这次接入有项目副本、且问候里的 `cwd` 不是按 Agent 进程看到的路径写的（现在就是带 `grant` 的接入）时才给；`cwd` 本身就是真实路径时不给，借用方照旧从 `cwd` 推出根；没有项目副本时也不给。借用方只用它认出 Agent 发出的内容（回复正文、命令输出）里落在这个根之下的路径，对应到自己项目里的同一相对位置，也可以把这样的绝对路径作为 `file-out` 的 `path`（它在项目副本里，本来就在可取范围内）；不得把它当成能在自己这台打开的路径。它不改变别的字段：`cwd`、工具步骤里的位置等结构化字段在带 `grant` 时仍用 `/project`；`session/update` 的 `tool_call`、`tool_call_update` 更新（`params.update`）与 `session/request_permission` 的 `params.toolCall` 里的路径——`locations[].path`、类型为 `diff` 的 `content` 项的 `path`、`rawInput` 与 `rawOutput` 里的字符串——副本的真实路径换成 `/project` 下的路径（`file:` URI 同）；`session/load` 时按记下的对应，此后双向消息的 `params.sessionId` 在两边的会话号间互换；`session/load` 被当作 `session/new` 处理（见 `acp-in`）后，第一个 `session/prompt` 到达后，在 Agent 产出的下一帧之前插入一条提示上下文已过期的 `agent_message_chunk`。 |
| `acp-in` | `write`，`frames: true` | `connection`（必填，同一次接入的那个） | 一次请求交一帧 JSON-RPC 消息，至多 16 MiB。持有方只核对这一帧形如 JSON-RPC 2.0（`jsonrpc` 是 `"2.0"`；要么是带字符串 `method` 的请求或通知，要么是带 `id`、且 `result` 与 `error` 恰有其一的答复；`id` 出现时须是字符串、数字或 `null`，请求、答复都一样），不核对 ACP 的方法和参数；通过了才按到达顺序写进真 Agent 的标准输入、回 204。写进去的不保证与交来的逐字相同：借出什么由持有方说了算，它可以在写入前改写消息。方法是 `session/new`、`session/load` 的，`params.cwd` 写成持有方实际的工作目录（副本里有工作子目录时包含它），`params.mcpServers` 置为空数组，借用方给的 `params.additionalDirectories` 不采用，持有方可以换成自己的目录。不带 `grant` 时，写进去的 `params.cwd` 就是 `acp-out` 问候里的 `cwd`，别的消息、别的字段持有方不改写（同样是 JSON 解析后重新序列化）。带 `grant` 时，写进去的 `params.cwd` 是真实目录，不是问候里的逻辑目录；另外 `prompt` 里 `resource_link` 块的 `uri` 与 `resource` 块的 `resource.uri` 中 `/project` 下的绝对路径（`file:` URI 同）换成真实路径；原生状态整个重建过（目录里有重建标记）时，`session/load` 被当作 `session/new` 处理并按 load 应答，没有这个标记而单个原生会话找不到时，照常转交。多于一帧、形状不对、超过 16 MiB、请求体没传完，都拒绝且什么也不写。204 只表示已交给 Agent，ACP 的回答从 `acp-out` 回来。连接号对不上活着的进程时拒绝。 |
| `project-in` | `write` | `participant`、`turn`（都必填） | 把借用方这一轮的起点（git bundle）交给持有方，准备好回 204；缺前置对象时以 `conflict` 拒绝。持有方收下起点时，副本里还没取回的改动会被丢掉：借用方应先用 `project-out` 取回（见下一行的接续轮次）。 |
| `project-out` | `read` | `participant`、`turn`（都必填） | 取回这一轮结束时的结果（git bundle，以这一轮的起点为前置）；这一轮还没结束时以 `not_found` 拒绝。`turn` 是持有方仍记得的那一轮时，再取是同一份快照；持有方对每个参与者只记最近一轮，不记得的轮次号都按接续轮次处理（没收过的新 UUID、之后又取过别的号而被替换掉的那一轮、持有方重启后不再记得的那一轮）：持有方把这个参与者的副本此刻的状态固定为这一轮的结果，交出自上一次 `project-in` 的起点以来的累计结果（git bundle，以那个起点为前置），用于 Agent 不经 `session/prompt` 改了副本之后取回；不记得的轮次号重新固定的是副本此刻的状态，所以借用方要保证同一份结果，只能在取下一个号之前重取；还有一轮没结束时以 `not_found` 拒绝，没有可接续的起点（没收过 `project-in`，或副本已不在，如好友副本在持有方重启时被清掉）时也以 `not_found` 拒绝。 |
| `attachment-in` | `write` | `participant`、`attachment`、`name`（都必填） | 把借用方的一个附件交给持有方：请求体是这个文件的原始字节，1 至 104857600 字节（含上限），空的、超过上限的、没传完的都拒绝，什么也不留。`attachment` 是借用方那边这个附件的 UUID；`name` 是文件名：非空，不含 `/`，不是 `.` 或 `..`，不含 ASCII 控制字符和 DEL，UTF-8 至多 255 字节。文件完整收下、Agent 能读之后回 200、`application/json`，应答体 `{"path":"<绝对路径>"}`：`path` 是这个参与者的 Agent 进程能打开的绝对文件路径，借用方把它当不透明字符串，只用来告诉 Agent 文件在哪，不拿它读自己这台的文件。同一个参与者（带 `grant` 时连同 `grant`）下，`attachment` 与 `name` 都相同的再送一次，替换原来的；替换完成前读到的仍是原来那份完整文件，失败时原来那份不变。这个参与者此刻没有活着的接入（`acp-out` 还没开，或已经结束）时拒绝，什么也不留，拒绝的方式同 `acp-in` 连接号对不上活着的进程时；按开始接收时判断，接收途中接入结束的，结果不作保证（可能成功，成功时文件也可能随即被回收）。只保证保留到这个参与者此刻的接入（`acp-out`）结束，之后是否还在不作保证，需要时重新送。 |
| `file-out` | `read` | `participant`、`path`（都必填） | 取回这个参与者的 Agent 那边的一个文件，应答体是文件的原始字节。不需要活着的接入（没有 `connection`）：接入结束后文件还在的话照样能取（带 `grant` 时仍受出借限制）。取法、`Range` 与失败见表后。 |

`file-out` 的取法：

- `path` 必须是绝对路径，不收相对路径：可以是这个参与者的 Agent 进程看到的真实绝对路径（包括问候里 `root` 之下的路径），带 `grant` 时也可以是逻辑路径，即恰好是 `/project`，或以 `/project/` 开头的，指项目副本里的对应位置（`/project` 是副本根，问候里的 `cwd` 是 `/project` 或其下 Agent 工作的子目录）；没有项目副本时指 Agent 的工作目录（问候是 `{"cwd":"/project"}`、不给 `root`，`/project` 就是它）；按路径段匹配，`/project-cache/x` 不是逻辑路径。带 `grant` 时 `/project` 这个前缀留给逻辑路径，持有方不把可取的文件放在真实的 `/project` 之下；其余的 `path` 按 Agent 进程看到的真实路径解读。不带 `grant` 时没有逻辑路径，问候里的 `cwd` 就是真实路径。`path` 以 `/` 开头，不含 NUL、ASCII 控制字符和 DEL，UTF-8 至多 4096 字节。这条流只收绝对路径，不收 `file:` URI：手上是 `file:` URI 的，调用方取出其中的绝对路径再填（`acp-out`、`acp-in` 段里「`file:` URI 同」说的是持有方对 ACP 结构化字段里路径的对应，是另一层）。
- 能取：这个参与者的项目副本（没有项目副本时是 Agent 的工作目录）、经 `attachment-in` 收到的附件、它的临时目录里的普通文件；按真实路径判断，符号链接指到外面的不给，别处一律拒绝；空间内与带 `grant` 是同一条规则。问候里的 `root` 只用于对应路径，可取与否只看上面的范围。不设文件大小上限。
- 没有 `Range`：`200`，`application/octet-stream`，带 `Content-Length` 和 `Accept-Ranges: bytes`；空文件也是 `200`、长度 0。
- 只认小写 `bytes=` 开头的三种单段写法（`bytes=a-b`、`a-`、`-n`），能解析、且与文件有交集的：`206`，带 `Content-Range: bytes a-b/size` 和实际的 `Content-Length`。没有交集：`416`，`Content-Range: bytes */size`，空正文，是正常应答，不是出错。其余（多段、解析不了、别的写法）的 `Range` 按没有 `Range` 处理。
- 一次读取以打开文件那一刻的长度为准；文件之后又变长的部分下次再取。
- 失败：`path` 不合上面的形状、或指向的不是普通文件，`invalid_input`；文件存在、但真实路径不在可取范围内，或调用方身份与 `grant` 不允许，`forbidden`；`path` 在可取范围内、但指向的文件不存在或路径解析不了（文件本身没了，或它所在的目录已被清理），`not_found`；既不存在、又不在可取范围内的，`forbidden` 或 `not_found`，由持有方定，调用方不要依赖这两者的分界。读取不会为此新建或恢复任何目录。带 `grant` 时，持有方另有自己的出借限制（例如同一时刻只借给一份授权），不满足时以 `conflict` 拒绝。已经开始回文件之后读出错，中断应答，不把错误文字写进正文。

三个限制写在说明文字里，定义格式没有地方写：一是 16 MiB 的单帧上限，两个方向都量一行（流的声明里没有大小字段；`readFrames` 的默认单帧上限是 1 MiB，用的一方要自己放宽）：`acp-in` 量的是请求体里的那一帧，超过的请求被拒绝；`acp-out` 量的是持有方从 Agent 读到的那一行，超过则这条流出错、接入结束、Agent 进程被结束，发出的帧因重新编码长度可能不同；二是参数是 UUID（查询参数的 schema 用 `pattern` 约束，不依赖 `format` 断言；`attachment-in` 的 `name`、`file-out` 的 `path` 不在此列）；三是 `attachment-in` 的请求体大小，和 `name`、`path` 的 UTF-8 字节数：`maxLength` 量的是字符不是字节，schema 里写的 255、4096 只是较宽的上界，字节上限写在说明里。

操作 `forget`：输入 `{ grant }`（UUID，必填），清掉这份授权在本机的全部借出状态（活连接、项目副本、原生会话）。幂等，没有状态也成功；寻址这份授权指向的那条 Agent 记录。不要求这条 Agent 此刻可借，记录在就能调；清不干净时调用以错误失败，可以重试；这条 Agent 记录已不在（Agent 已卸载）时调不到，本机留下的状态没有定时清理：持有方在启动时清掉所有好友的项目副本，并在启动时、之后每次收到带 `grant` 的 `project-in` 或 `acp-out` 时，回收闲置超过 7 天的好友原生状态。

## coda/agent-gateway@1

> **已退役**：Coda 自插件 API Level 58（coda#3265）起不再承认这个协议（宿主把它从核心协议里剔除），替代者是 Coda 宿主自己登记的 `coda/agent-runtime-gateway@1`，不在本包里。本包仍带它的 schema（`schemas/protocol/v1/agent-gateway.json`）、`AGENT_GATEWAY_PROTOCOL` 与 `CORE_PROTOCOLS` 条目，暂留待清理；下面是它原来的契约，不要照它新写插件。

本机一个「可借 Agent 的来源」，复数名是 `agent-gateways`。每个提供方在本机写一条，由提供方插件实现；Coda 的会话配置组件只在本机调用它。不在任何权限组里：除 Coda 自己的组件外，只有网关的提供方（定义或实现这个种类的插件）自己能调，别的插件不能。

| 字段 | 含义 |
| --- | --- |
| spec | 空对象，不收别的键 |
| status | `{ catalogRevision }`，必填，1–200 字符：不透明的变更标记，目录变了就换一个值，以触发记录变更通知；不含目录内容 |

操作 `catalog`（`safe`）：输入空对象；结果 `{ targets }`，至多 500 项，每项 `{ id, location, spec }` 都必填：`id` 是本机稳定的目标号（UUID，用作会话的 `agentTarget`，也是下面各条流的 `target`；目标号与借用端和空间里 Agent 记录的 UUID、其他网关的目标号共用一个寻址范围，按小写比较，须唯一），`location` 是选择器里的分节名（1–200 字符），`spec` 与 `coda/agent@1` 的 spec 相同。只列可见，不代表授权；真正使用时由出借端复查。按 `{ "result": { "targets": [...] } }` 整个编码后的 UTF-8 字节数计，不超过 1 MiB，超出时整次查询失败（`handler_error`）。

六条流同 `coda/agent@1` 的同名流（形状、帧、参数都一样），各多一个必填的 `target`（UUID，取 `catalog` 的 `id`），没有 `grant`：

| 流 | 形状 | 查询参数（都必填，不收别的参数） |
| --- | --- | --- |
| `acp-out` | `read`，`frames: true` | `target`、`participant`、`connection` |
| `acp-in` | `write`，`frames: true` | `target`、`connection` |
| `project-in` | `write` | `target`、`participant`、`turn` |
| `project-out` | `read` | `target`、`participant`、`turn` |
| `attachment-in` | `write` | `target`、`participant`、`attachment`、`name` |
| `file-out` | `read` | `target`、`participant`、`path` |

`attachment-in` 的成功应答体和失败都原样带回给调用方，不能只转完请求体就回 204。`file-out` 的请求的 `Range`，应答的状态（`200`、`206`、`416`）、`Content-Range`、`Content-Length`、`Accept-Ranges`，以及失败和中断，都原样带给调用方。

## coda/work-environment@3

[定义](../schemas/protocol/v1/work-environment.json)导出为 `WORK_ENVIRONMENT_PROTOCOL`。环境没有类型：一条记录就是名字、配置和挂在下面的东西。机器、分组（原来的 Tag）、目录、无目录环境都是这同一种记录，差别只在写了什么、挂了什么。

记录由宿主持有、计算和写入，本机一份。宿主登记时自己加 `local`、`nativeOnly` 等标记，不开 spaceProjection；协议定义里没有这些键，也没有 permissions、friendCapabilities。不要把本机记录、ID 或会话经通用列表区段、空间目录或访客投影泄出。修订号用记录信封的 revision（`<sequence>:<version>`，按整串比较）。身份是 `{kind:"coda/work-environment@3",id}`，会话等引用另带 `holder`（持有机 UUID），与外部会话的 `coda/environment@1` 无关。ID 不给别的环境用，删除后记录转为 `retired`，留给旧会话引用；重新添加同一路径的目录时，宿主用回它原来的环境。

| spec 段 | 约束 |
| --- | --- |
| name、icon | name 必填，其余各段都可选。名字只有这一处：目录环境的名字就是目录的名字，改它不改磁盘上的文件夹 |
| config.plugins | 插件 ID → `{enabled?, settings?}`，只写这一层要改的，没写的跟随父环境。唯一往下继承的部分 |
| config.execution | 历史形状：旧无目录环境的执行定义，见[执行定义](#执行定义)。不继承；现行宿主不读、不给出，写入带它就拒绝 |
| mounts | 直接挂在下面的东西，有序不重复：`{kind:"coda/work-environment@3",id}` 或 `{kind:"coda/project@1",id}`。父子关系只记在上面一侧，一条环境只挂在一处，不成环。一个目录只由一条环境直接挂，一条环境至多直接挂一个目录，更多的目录挂它们各自的环境；目录项只由宿主写 |
| origin | `{kind:"git",repo,path,ref,adoptedCommit}` 或 `{kind:"directory",path,adoptedDigest}`，只供拉取。历史形状，同 config.execution |
| legacy | `{environmentId}`，从 `@1` 迁来的旧编号，只由宿主写 |
| local | 历史形状，现行宿主不给出也不改，已存的原样留着。本机部分：席位执行绑定 `presets[]{presetId,binding:{agentRef,model?,effort?,options?}}`、槽位绑定 `slots[]`（记录槽位 `{slot,record}`、设置槽位 `{slot,value}`，密文槽位不能绑定）、批准上限 `approved{plugins,grants,slots}` |

status：`state` 必填，`active`、`disabled`（可重新启用）或 `retired`（已删除，没有操作能改回；唯一的例外是重新添加同一路径的目录，见 `remove`）。`setup`（`ready`、`incomplete`）只在带执行定义时有，现行宿主不再给出。停用只管在这条环境里直接开会话，不影响下面的环境。

**设置怎么存**　`config.plugins[ID].settings` 的每个键是一项：普通设置 `{value}`；密文只有标记 `{secret:true}`，明文不进记录；表格 `{entries}`，按行名，每行 `{value}` 整行盖住上面的同名行，`null` 是删除标记（上面的同名行到这里没有了）。行里的密文列同样只记 `{secret:true}`。

**继承**　宿主按树现算，读取方不算。每条环境至多一个父，机器环境是唯一的根，所以从根到自己只有一条父链。沿这条链自上而下叠，后叠的盖住先叠的：一个开关、一个设置键、表格的一行，各自取离自己最近、写过它的那条。同一条下面的兄弟互不影响，mounts 的先后只是显示次序。`resolved`、`inherited` 与目录行的 `plugins` 都照这条链算。例如机器下挂 [A, B]，A 挂 X，X 挂 Z：Z 上依次以 Z、X、A、机器为先，B 写什么都与 Z 无关；把 X 换到 B 下面，就依次以 Z、X、B、机器为先。

整条链都没写的开关是开，本机装的和别台分享来的都一样。目录里的 `.coda/environment.json` 只用于多仓装配，不产生父子关系，也不影响继承。

**待处理**　宿主说不清该放在哪里的环境（如旧的多父数据没能归到一个父）先不进树，它下面的也一样：每个插件都算关着，不回落到机器环境；记录与挂载保持原样，读改它的设置、往它下面挂都拒 `invalid_state`。怎么解开见「谁能写」。

### 执行定义

> **历史形状，只为兼容保留。** 直接在环境里开的无目录会话、成品席位和本机绑定已经停用：现行宿主不再运行它们，`get` 不给出 `execution`、`origin`、`local`，`save`、`create` 带 `execution` 或 `origin` 就拒绝，`bind` 没有实现。库里已有的原样留着，旧会话只留历史。新会话都开在目录里。本节、[`get(use)`](#操作) 的席位与候选、[授权、物化与准入](#授权物化与准入)里关于执行定义与席位的部分和[配方清单](#工作环境配方清单)说的都是这套旧形状，供读取方认得旧机器发来的内容。

`config.execution` 的字段、形状与校验规则沿用 `@2` 的同名字段：

| 字段 | 约束 |
| --- | --- |
| plugins | 按 plugin 唯一：`{plugin,scope,source?}`，scope 为 `machine` 用机器安装，为 `private` 须带来源锁；或 `{plugin,sharedFrom}` 选用某台机器分享的插件 |
| capabilities | 可选 `disabled`（skills、mcpServers、tools、commands，各为 `{plugin,name}`）、`allowedOperations`（本机具体记录上的授权 `{protocol,operation,recordId}`，至多 32 项）、`grants`（私有实例授权 `{plugin,protocol,operation,recordId?}`） |
| settings | 插件 ID → 设置键 → 值，只存非敏感值 |
| role、instructions | 角色正文；额外指令按序 `{kind:"text",text}` 或 `{kind:"file",path}`（直接挂着的目录下的相对路径） |
| harness | `minimumIsolation`，`disabled` 列可删的自带项 |
| requires | isolation 与 harness.minimumIsolation 取高，mcpReload 按 session-locked < cold-reload < dynamic 判定，systemPrompt、modalities.imageInput、modalities.imageToolResult 各自为 true 时才要求支持。席位的 requires 与环境的取较高要求 |
| preferredAgents | 至多 32 个不重复的 Agent 实现 ID，仅对通过能力和就绪检查的候选稳定排序 |
| slots | 至多 64 项，按 id 唯一，三类：记录槽位 `{id,kind,operations}`、设置槽位 `{id,plugin,setting}`、密文槽位 `{id,plugin,field,purpose}`。只声明，任何槽位都不收值 |
| presets、selectionMode、defaultPresetId | selectionMode 缺省 `free`，机主自由选型；`preset` 只经成品席位使用。席位至多 16 个，按 presetId 唯一，工具子集 `tools{plugins?,slots?}` 只能收紧，不带 binding，`agent` 只限定 Agent：`implementations`、`model`、`effort`、`options`，不含 agentRef 或运行时引用。`selectionMode: "preset"` 时须带非空 presets 与 defaultPresetId |

### 操作

`save`、`create`、`remove`、`bind` 按调用信封的 `requestId` 去重，输入里不再带。标 idempotent 的写操作照[调用信封](#调用信封)的规则不留请求和回答（`set-plugin` 可能带密文明文），重发就再做一次：它们都是把点名的一处设成给定的样子，结果相同。`remove` 不在其中：目录重新添加后用回原来的环境，重做会把它再删一次。回执都带修订号；带 `expectedRevision` 的写操作，修订不符就拒绝。

| 操作 | 输入 | 结果 | 资源能力 |
| --- | --- | --- | --- |
| `get`（safe） | `projection`：`use` 或 `manage`；manage 可加 `plugin` 只读一个插件 | 见下 | `read-environment` |
| `save` | `expectedRevision`、完整的 `spec`。mounts 里的目录项与 legacy 须同原样。新增的环境项须是正常可用的，按换父处理，规则同 `mount`；新增待处理的环境拒 `invalid_state`，怎么裁定、要什么前提见下文「谁能写」。去掉的环境项改挂到机器环境下面；在机器环境上去掉它直接挂着的环境，拒 `invalid_state` | `{revision}` | `save-environment` |
| `set-plugin`（idempotent） | `plugin`，加 `enabled`（true、false、null）、`settings` 至少一项，null 是删掉这里写的、跟随父环境 | `{revision}` | `set-environment-plugin` |
| `mount`（idempotent） | `record`，可选 `before`（已挂在这里的一条环境），都只收环境引用。挂在别处的，同一事务里先从原来的父摘下再挂过来，就是换父；已挂在这里的，就是重排。不给 before 排最后。机器环境、自己，以及会成环的都拒绝 | `{revision}` | `mount-environment` |
| `unmount`（idempotent） | `record`。直接挂在这里的，取下后改挂到机器环境下面，排最后；不直接挂在这里的什么都不做，照常回修订；在机器环境上取下它直接挂着的，拒 `invalid_state` | `{revision}` | `unmount-environment` |
| `create` | `name`，可选 `icon`、`config`、`origin`（历史形状，带了就拒绝）、初态 `state`（默认 active）。在父环境上调，新环境挂在它下面的最后 | `{record,revision}`，修订是新环境的 | `create-environment` |
| `remove` | `{}`。直接挂着的目录从 Coda 移除、不动文件；它从父环境里取下，它下面的环境接到这个父下面，占它原来的位置，次序不变；待处理的数据另有规则，见表后。机器环境拒绝。重新添加同一路径的目录时，宿主把原来那条恢复成 `active`，名字与配置照旧，重新挂上这个目录，自己挂到机器环境下面，和新加的目录一样 | `{revision,state:"retired"}` | `remove-environment` |
| `bind` | 历史形状，现行宿主没有实现，调用得 `not_found`。`expectedRevision`，`presets[]{presetId,binding\|null}`、`slots[]` 至少一项，null 为解绑。输入只核形状，点名的席位与槽位是否存在、种类是否相符、密文槽位不可绑定，由宿主按目标记录核对 | `{revision}` | `bind-environment` |
| `configure`（idempotent） | `state`：`active` 或 `disabled` | `{revision,state}` | `configure-environment` |

`remove` 碰到待处理的数据时，占原位置的规则改成下面这样：

- 它下面的环境若还挂在别处（只有待处理的会这样），就留在那里，不再接过来。
- 被删的这条自己待处理时，它可能挂在几处，也可能哪里都没挂：只挂在它下面的环境，接到第一条仍挂着它的环境下面，占它的位置；没有这样的环境，就排到机器环境的最后。

`set-plugin` 的 `settings` 是设置键 → 新值：`null` 删掉这个键；普通设置与密文给 `{value}`，密文只写不读；表格给 `{entries}`，只动点名的行：`{value}` 写这一行（只给要改的列，null 清除一列），`null` 删这一行（上面也有同名行时留删除标记），`{}` 不再写这一行、跟随父环境。

**谁能写**　全部写操作只在持有机上做。Agent 可以经控制面申请 `set-plugin`（密文除外）、`mount`、`unmount`、不带 `execution` 与 `origin` 的 `create`，以及没有执行定义的环境的 `remove`。其余只认本机机主的原生客户端：`save`、`bind`、`configure`、写密文、带 `execution` 或 `origin` 的 `create`、有执行定义的环境的 `remove`（其中 `bind` 与带 `execution`、`origin` 的 `create` 是历史形状，现行宿主对谁都拒绝）。申请来自别台时，由发起的那台按控制面的规则放行，持有机执行，能申请的范围相同。访客、好友和其他跨机调用都不能写。

待处理的环境放到哪里只认机主的原生客户端：把它 `mount` 到一条能用的环境下面、`unmount` 它，或 `remove` 它（以及直接挂着它的那条）。用 `mount`、`unmount` 裁定还须迁移前的快照已经做成，没做成拒 `invalid_state`。Agent 经控制面申请这几项都拒绝，不能替机主裁定。

**谁能读**　本机机主的原生客户端，以及控制面（列出、读取和 `get`，别台的控制面也行）。访客、好友和其他跨机调用都读不到。

**`get(manage)`**　`{projection,record,revision,machine?,spec,status,parents,below,plugins,gaps,secrets,seatAgents?}`，拿到就能画，不带算好的设置值：

- `machine: true` 是这台机器自己的环境，不能删。
- `parents[]` 是父环境 `{kind,id,name}`，仍是数组，至多一项；机器环境、已删除的和待处理的为空。`below[]` 是挂在下面的环境（同形）或目录 `{kind:"coda/project@1",id,name,path,empty}`，照实际的 mounts 与先后给，待处理的环境也照原挂载列出。
- 环境项的 `fromManifest: true` 是旧宿主给的，表示这处关系来自 `.coda/environment.json`；现行宿主不再给出。读取方仍须容忍旧机器发来的多个父与 `fromManifest`，schema 与测试向量里带它们的样例就是为此保留的，不代表现行规则。
- `plugins[]` 是本机装着的与收到分享的每个插件：现在开没开 `enabled`、来自哪条 `from`（null 时怎么读见下）、这里写的开关 `own`（没写就没有）、这里有没有写过设置 `ownSettings`、不写时会是什么 `inherited{enabled,from}`、有没有能在这里改的设置 `configurable`、重名冲突 `conflicts`（同 `plugin-contributions`）。分享来的另带 `machines`（机器名字）。
- `from` 是 null 时连同 `enabled` 一起读：`enabled: true` 是没有哪条写过，默认开；`enabled: false` 是未开启，这里自己没写、上面关了，或这条环境待处理，不能显示成「默认」。`inherited` 的 `enabled` 与 `from` 同样这么读。
- `gaps[]`、`secrets[]{slot,set}` 只说执行定义的缺口与密文槽位是否已设，现行宿主恒给空数组。

带 `plugin` 时只给 `{projection,record,revision,plugin:{id,resolved,inherited,own,missing}}`：

- `resolved{values,sources}` 是现在的值与来源，`inherited` 同形，是这里一项都不写时的。`sources[键]` 为 `{from}`，表格另带 `entries`（行名 → `{from}`）。密文（含表格的密文列）在 values 里只有布尔：已设是 true，没设是 false。
- `own` 是这里写了哪些键：普通设置与密文为 true；表格是行名 → true（写了这一行）或 false（删了上面的这一行）。
- `missing[]{key,title}` 是必填却没有值的设置。

**`get(use)`**　开会话用，不给定义。现行宿主一律按没有席位的环境回答，`runtimes` 恒为空数组；下面的席位、候选与 `seatAgents` 是历史形状，见[执行定义](#执行定义)开头的说明。没有席位的环境 `{projection,record,revision,name,icon?,state,setup?,selectionMode:"free",runtimes,legacy?}`；成品席位环境 `{…,selectionMode:"preset",presets,defaultPresetId,legacy?}`，presets 只是席位摘要 `{presetId,title,icon?,summary?,available,reason?}`。

`runtimes` 是首投时的 Agent 候选，形状见 `client/common.schema.json#/$defs/runtimeChoice`，由宿主按环境的有效要求和运行时就绪状态填写；环境非 active 时全部不可用。

`seatAgents` 是机主给成品席位选 Agent 时的候选，只在有席位的环境的 `get(manage)` 给，使用态不带：

```json
"seatAgents": [
  {"agentRef": "coda://agents/11111111-1111-4111-8111-111111111111", "title": "Codex",
   "models": [{"id": "gpt-x", "name": "GPT X", "efforts": [{"id": "high"}]}], "defaultModel": "gpt-x", "efforts": [{"id": "low"}],
   "seats": [{"presetId": "editor"}, {"presetId": "writer", "reason": "运行时不支持系统提示词"}]}
]
```

- 每个 Agent 一项，按 agentRef 唯一，`seats` 逐个席位说能否选用：没有 `reason` 就是能选，有则是给机主看的一句原因。`models`、`defaultModel`、`efforts` 同 `runtimeChoice` 的同名字段，模型自带 `efforts` 时以它为准，不可用时也可以带。
- 判断同启用后用席位开会话：合并环境与席位的要求、席位限定的实现、运行时就绪。它不看环境是否启用、席位和槽位是否已绑定，所以停用时也给。只供挑选，启用与每次投递照旧复核。
- 空数组表示本机没有可作席位的 Agent；没有这个字段表示宿主不提供候选，读取方不得当作「没有可选的 Agent」。

**副本**　`save` 的 `spec` 与 `create` 的 `config`、`origin` 在输入里只限为对象，由宿主按上面的 spec 校验。宿主逐个编译 schema，不能跨 schema 引用，所以 `get` 结果的 `$defs` 里有一份 spec、status 与 `client/common.schema.json` 的 `runtimeChoice` 的副本；`client/` 单独分发，它的 `common.schema.json` 里也有一份 `environmentPlugins`、`environmentBelow` 等。改正本后跑 `node scripts/sync-work-environment.mjs`，测试核对副本一致。

### 列表与变更

整台机器的环境在快照与变化的 `environments` 区段，每行 `environmentRow`，机器环境在最前，其余按建立先后，只给机主原生客户端。没有这个区段的后端不认 `@3`。列表行不带生效结果，用法见[客户端契约](../client/README.md#管理与选择)。

一次改动影响后代时，宿主一次报全：生效结果可能变了的每条环境的 ID 都列进变化的 `records["coda/work-environment@3"]`，受影响的目录行随 `sections.projects` 给出，树或行变了给整份 `sections.environments`。读取方凭这些重读 `get(manage)`，不自己推算波及谁。换父与删除会波及原来的父、新的父和整条下游，也照此一次报全。

单父规则只收窄了语义：协议仍是 `coda/work-environment@3`，操作名、输入输出与记录的形状都没有变，变更通知与重读的约定也照旧。还没升级的机器对同名操作仍按多父处理。

### 旧引用

`@2` 的环境就是 `@3` 里 ID 相同的那条。`@1` 有自己的旧编号，按环境的 `legacy.environmentId` 对到现在的一条。会话、草稿、待发消息、提交与推送里的引用照收，宿主按原样保存和回显，不改写 kind；新写的一律用 `@3`。比较两个引用是不是同一条环境用 `sameWorkEnvironment(a, b, legacy)`（`@coda-console/protocol/validate`），`legacy` 是 `{旧编号: 现 ID}`。旧编号只能引用，本包没有 `@1`、`@2` 的记录格式和操作。

### 目录与插件上的旧字段

`coda/project@1`、`coda/plugin@1`、`coda/shared-plugin@1` 与 `coda/machine@1` 由宿主定义，不在本包里。环境接管分组与插件配置后，它们按同一大版本只加不删的规则保留，约定如下：

- `coda/project@1` 的 `tags`、`disabledPlugins`，`coda/plugin@1` 与 `coda/shared-plugin@1` 的 `tags` 标废弃，恒为空。写 Tag 的操作和参数一律拒绝。
- `coda/project@1` 的 `set-plugin` 与 `coda/machine@1` 的 `set-plugin-settings` 保留，直接转给这个目录或这台机器的环境的 `set-plugin`，不另存一份。
- `coda/machine@1` 的 `create-project` 加可选 `plugins`，形状是 `client/common.schema.json#/$defs/environmentPlugins`，写进新目录的环境，不带密文。
- `coda/project@1` 的 `plugin-contributions` 结果里，`plugins[]` 每项加 `from`：这个插件的开关来自哪条环境，null 是默认。
- `coda/project@1` 的名字由宿主跟着环境的名字给。

### 授权、物化与准入

**授权**　`allowedOperations` 与 `grants` 都禁授 `coda/*` 和 `remote-exec/machine` 的所有版本，也不能据此开放记录流、权限组或跨机调用。持有机须按 `(protocol, recordId)` 查本机记录（记录实际 `kind` 必须等于 `protocol`）并核对 `operation` 属于该协议已声明的 `operations`，不符则该条授权无效，不得仅凭裸 `recordId` 反查记录绕开禁授协议。`grants` 的作用域限该环境的该插件私有实例，省略 recordId 覆盖此实例持有的同协议记录，指定 ID 只能进一步缩小范围。私有插件的记录不得转入 `allowedOperations`。

**物化**　记录槽位绑定 `{recordId, holder?}` 后，按 operations 逐项展开为 `{protocol: kind, operation, recordId}` 写入 `allowedOperations`，改绑时据此重算。holder 缺省为本机，首版只接受本机持有的记录，跨机绑定一律拒绝。Git 来源的 `allowedOperations` 只能来自槽位，其他来源可另有手写项；派生项与手写项重合的绑定拒绝，解绑只删派生项。设置槽位的取值只在 local.slots，密文槽位只经只写密文通道。

**批准**　保存（`save`、`create`）即机主确认：`local.approved` 整份替换为这份定义所需的私有插件锁、插件授权与记录槽位操作，不与旧上限取并集。读到配方的新版本只给出内容，保存前会话沿用当前定义，不自动扩权。撤权或停用立即作用于所有会话。

**使用态黑盒**　席位 binding、所绑运行时与 model、effort、options 只是持有机的私有真值。对成品席位（preset）环境及其会话，持有机在所有使用态出口（环境 `get` 的使用态、`/v1/submissions` 应答与查回、快照、变化、会话详情、输入框、历史与推送）只投影席位元数据 `{presetId, title, icon?, summary?, available, reason?}` 与会话的 views，任意深度不出现底层厂商名、实例、运行时引用、模型、推理强度、模式、选项、设置与绑定，错误文案不回显请求值或锁定值；不可用原因只有「环境尚未完成本机配置」与「助手当前暂不可用」两类。使用者只提交环境引用与 presetId，夹带执行字段在受理入口即硬拒、`effects: "none"`。黑盒不禁会话控制：停止、取消、重试、卡片作答、待发送消息改写撤回、等待项、循环与后台任务的停止和纯会话管理照常可用，同样不收执行字段（只扫执行配置能出现的位置，卡片答复、正文、附件、草图状态等用户负载不扫，见[执行字段的扫描范围](../client/README.md#执行字段的扫描范围)）；旧式发消息与能改执行配置的入口不收。投递、启动与冷恢复由持有机按受理时冻结的私密绑定重验，失败不降级、不退回自由选型、不换席位或静默换绑。不满足[第 3 版的使用条件](../client/README.md#列表epochrevision条目游标)的客户端看不到这类会话。客户端契约见[成品席位使用态](../client/README.md#成品席位使用态)。

**准入**　首投、续投、恢复执行、切换、派生子会话与流程启动，都由宿主在动作前按当前记录判断，协议不提供操作。只有 `active` 放行，其余仍可读历史；拒绝原因是已删除、已停用、本机配置未完成、不获准许或定义无效。放行时用的有效定义由 `effectiveEnvironment(spec, presetId?)` 从已校验的定义派生：只取批准上限内的私有插件锁与授权，设置槽位的本机取值并进设置；指定席位（缺省为默认席位）时角色接在环境角色之后，要求取较高，席位给了 `tools` 就只保留点名的插件与槽位派生授权，手写授权全部排除。它由 `@coda-console/protocol/client/environment-definition.mjs` 导出，同处还有 `environmentApproval`、`slotOperations`、`environmentSizeProblem`。

跨字段规则用 `workEnvironmentRecordProblem({spec, status}, {holder?})`（`@coda-console/protocol/validate`）检查：插件 ID 唯一、Git 地址可解析；设置只给已声明的插件；槽位 ID 唯一，设置与密文槽位引用已声明的插件，同一字段只被一个槽位引用；密文字段不写进 settings，设置槽位的取值只在 local.slots；free 不带席位，preset 的席位 ID 唯一、默认席位存在、席位工具子集在环境范围内；local 的绑定目标存在、种类相符、密文槽位不可绑定、记录槽位只绑本机记录；已绑定的记录槽位已物化进 allowedOperations；Git 来源的 allowedOperations 只来自槽位，grants 不带 recordId，须有 local.approved，需求与私有插件锁都在其内。只有整棵树才看得出的（成环、一个目录挂了两处）由宿主检查。

本机会话仍由宿主定义 `coda/thread@1`。spec 的 project 与 workEnvironment 恰一：开在目录里的写 project，它属于哪条环境看 `projects` 行的 `environment`。opened、退出、额度及其恢复事件中的 projectId 与 workEnvironment 同样恰一，含嵌套的原事件。无目录时 worktree 和 onDisk 为 false，workspace 查询返回协议错误 `unsupported`，不返回 gone。旧目录会话、目录查询结果和外部会话不变。

### 工作环境配方清单

[配方清单 schema](../schemas/protocol/v1/work-environment-blueprint.json)导出为 `WORK_ENVIRONMENT_BLUEPRINT`，`schemaVersion` 为 1，描述配方根目录下的 `.coda/work-environment.json`。它是独立版本化的文件格式，不是协议定义。持有机读配方时校验它，产出上面记录的定义，本机绑定另存在记录的 local。跨字段规则用 `workEnvironmentBlueprintProblem` 检查。

| 字段 | 约束 |
| --- | --- |
| schemaVersion、name、selectionMode、minimumIsolation | 必填。selectionMode 为 free 或 preset |
| role | 可选，环境角色文件，相对配方根目录，禁绝对路径与 `.`、`..` 段 |
| requires、preferredAgents | 可选，同记录 |
| plugins | 可选，按 plugin 唯一。source 为 npm 精确 `version`（integrity 可选，由宿主解析落锁），或 Git HTTPS `repo`、`path` 加跟踪的 `ref` 或完整 `commit`。grants 只写 `{protocol, operation}`，不带 recordId。settings 只收与单机无关的普通值 |
| slots | 可选，按 id 唯一。记录槽位 `{id,kind,operations}` 沿用 allowedOperations 的禁授范围，设置槽位 `{id,plugin,setting}` 用于 `coda-record`、`coda-model-provider` 与本机路径类设置，密文槽位 `{id,plugin,field,purpose}` |
| presets | 可选，1 至 16 项：presetId、title、可选 icon、summary、席位角色文件 role、requires、tools |
| defaultPresetId | preset 必填 |

配方不得出现记录 UUID、机器 ID、本机绝对路径、密文值、agentRef 或运行时引用、真实 model、effort、options，以及模型路由地址。形状上这些字段一律没有位置，settings 的取值另由校验函数拒绝 UUID、`coda://` 等 Coda 地址、绝对路径、`file:` 与回环地址。跨字段规则：插件、槽位、席位 ID 各自唯一；槽位引用的插件已声明；同一插件设置只被一个槽位引用；设置槽位与密文槽位的键不在 settings 写值；free 不带 presets 与 defaultPresetId，preset 至少一个席位且默认席位存在；席位 tools 只引用已声明的插件与记录槽位；整份配方全部绑定后须放得进一条记录，即记录槽位的 operations 合计不超过 allowedOperations 的 32 项，每个插件固定 settings 与设置槽位合计不超过 64 键。

值的形状看不出它是不是本机引用或密文，所以持有机解析插件锁后，还须按插件设置定义校验（`workEnvironmentBlueprintSettingsProblem(blueprint, definitions)`）：配方写死的每个键都须有定义，所指字段连同列表 items、表格 additionalProperties 及其列都不得含 `coda-record`、`coda-model-provider`、`coda-model-url`、`coda-directory`、`coda-agent` 格式或 `writeOnly`；首版设置槽位只能指向 `type: "string"`、格式为 `coda-record`、`coda-model-provider`、`coda-model-url` 或 `coda-directory` 的设置，绑定一段文本；指向列表、表格或对象（含 `coda-agent`）设置的槽位一律拒绝，后续再扩。密文槽位须指向含 writeOnly 的字段。不合一律拒绝。

## coda/work-environment@4

[定义](../schemas/protocol/v1/work-environment-v4.json)导出为 `WORK_ENVIRONMENT_V4_PROTOCOL`，形状的正本是 `client/common.schema.json` 里 `env4` 开头的定义，类型在 `@coda-console/protocol/types/work-environment-v4`。一台机器上的环境是一棵树：根没有上级，每层有自己的实例、开关、参数和说明，往下传。它与 `@3` 各是各的记录，`@3` 照旧。

宿主自己登记，只在本机。下表的全部操作只给机主的原生客户端，访客另有一条窄口。记录还可经控制面 `coda/control@1` 的 `list`、`get` 读：密钥只有 `{secret:true}`，持有机认不出哪项是密钥的实例不带 `config`；参数的 `defaults`、`options` 和各层的 `fills` 只在至少有一项设置用它、而且用它的设置都能给时才给，不给值的参数只有名字和类型（写了 `sessionInput` 的带上它），`fills` 里没有它，`agent` 这类不归设置用的类型照给；`query`、`invoke` 对它一律拒绝。`coda/control@1:protocols` 有意不列它，点名问也没有：旧客户端凭那份清单决定用新界面还是旧界面。新客户端不看清单，直接调本协议的 `list`，答得出就用新界面。

调用走 `POST /v1/calls`（[`environment-calls`](../client/README.md#按环境开场codawork-environment4)）。`record.id` 是目标：`list`、`sources` 和新建用持有机 ID，其余用环境 ID，且与 `input.id` 或 `input.action.layer` 相同。`revision` 是不透明字符串，原样带回。

| 操作 | input | result | 要点 |
| --- | --- | --- | --- |
| `list` | `{}` | `{environments[]}` | 每行 `id,parentId,name,icon,summary,revision`，根的 `parentId` 是 null |
| `contents` | `{id,answers?}` | 机主得 `env4Contents`，访客得 `env4VisitorContents` | 答案变了带 `answers` 再读，`open` 随之变。`open` 必有 |
| `act` | `{revision,action}` | `{id,revision}` | `switch-layer`、`switch-instance`、`switch-item`、`write-field`；`mode` 为 `ask` 时不带 `value` |
| `write` | `{id,revision,spec}` | `{id,revision,spec}` | `revision:null` 是新建，ID 由客户端生成。更新发整层：没有 ID 的实例是新增，没写的本层实例是移除；不能移除时拒绝 `instance_in_use` |
| `remove` | `{id,revision}` | `{id}` | 挂在里面的东西、密钥、定时、工作区、给访客的授权和没认领的邀请随它一起没。还有下层时拒绝 `environment_in_use`，`details` 是最新的 `removal`；旧后端在还有有效授权或在用定时时也这样拒绝 |
| `write-secrets` | `{id,revision,instanceId,changes[]}` | `{id,revision}` | 值是非空字符串，null 清除；表格单元格另带 `row`、`column` |
| `sources` | `{}`、`{path}`、`{id}` 或 `{environmentId,kinds[]}` | `{sources[]}`；`{id}` 得 `{branches,default}` | 四种问法不能混用。前两种只列目录和仓，行里没有 `kind`；带 `kinds` 的按类别列，见下文「候选」。候选从来源行的 `configuration` 取。`{id}` 只为兼容 |

**拒绝**　形状是 `env4Refusal`。都可能是 `forbidden`、`invalid_input`；已有的层可能是 `not_found`、`revision_conflict`。上层写死、项没传到本层、依赖没选、删根、工作区回收失败是 `invalid_state`；能定位到字段的带 `details:{parameter,field}`。`write` 移除本层的一个实例，而它被上层或本层列为必需，或正在被用，是 `instance_in_use`：什么也没做（`effects:"none"`），`message` 直接给人看，`details:{instanceId,blockers[]}`，每个 `blocker` 是 `{kind,id,name,summary?}`，`kind` 为 `required`（要求它的那一层）或 `in_use`（用着它的定时、流程等）。先处理完再重试，客户端不自己拆。`instanceId` 必须是这次移除的一个：持有机拿旧 `revision` 那一层的实例集合，减去提交的 `spec.instances`，差集就是这次要移除的，只在其中找。`in_use` 的 `blocker` 要在这次写入之后仍然存在；同一次 `write` 里一起移除的定时不挡住它的目标。6.110.0 以前的后端对增装或卸载挂载以外的实例答 `unsupported`。

**整层保存**　客户端以读到的原始 JSON `spec` 为底稿，只改编辑过的键，不认识的键（顶层、实例、参数声明里）原样带回；持有机不得丢掉。新增的实例不带 ID，由持有机给。移除本层的任何实例都是从 `instances` 删掉那一项，引用它的开关由持有机清理，客户端不用管，留在 `switches` 里也不算错。加参数时按 `parameterTypes[].fields` 一次写好声明和 `defaults`；`defaults` 只给默认值，写死由下层 `fills` 表达。只有 `choice` 类型带 `options`，它的字段是 `value`。

**候选**　`sources({environmentId,kinds})` 列出能挂到那一层的候选，`kinds` 是要哪几类（非空、不重复）。每行都有 `kind`、`id`、`name`、`repeatable`、`instance`、`configuration`，另按类别带重验要用的字段：

| `kind` | 是什么 | 另带 | `repeatable` | `write` 时持有机重验 |
| --- | --- | --- | --- | --- |
| `directory`、`repository` | 本机目录、仓 | `path`、`projectId`（没登记是 null） | `true` | 目录还在，仍是同一个仓 |
| `installed-plugin` | 本机已装的插件 | `packageVersion`、`sourceRef` 至少一项 | `false` | 还装着，版本或来源对得上 |
| `shared-plugin` | 别的机器分享来的插件 | `providerMachineId`、`grantRef`，可有 `providerMachineName` | `false` | 授权此刻有效 |
| `builtin` | 宿主内置类型，如 `timer` | `type` | `true` | 类型存在，配置里引用的目标有效 |

候选只是线索，不是许可：`write` 时一律重验。`instance` 是要加进 `spec.instances` 的草稿，没有 `id`；它的 `source` 必带：`kind` 和上表「另带」的重验字段，这一行有什么就写什么，值相同（只有 `providerMachineName` 是给人看的，不写），随实例存下。以前存下的实例没有 `source`，照常有效。不带 `kinds` 的旧行不受这条约束，草稿的形状同 6.109.0；`write` 收实例时，`source` 不是对象的当作旧草稿自带的扩展键，照收照存，是对象的才按来源核对。

草稿的 `config` 只有结构上的默认值，不保证能直接 `write`：`configuration` 里 `required` 而草稿没给值的项，先由用户在客户端补填。例如 `timer` 的草稿有 `time` 的默认值，没有 `flow`，选了流程才能写入。

`repeatable:false` 的在同一层只能挂一份。是不是同一份，`installed-plugin` 看插件 ID（`instance.plugin`，不看版本），`shared-plugin` 看 `(providerMachineId, grantRef)`；`write` 时持有机按同样的身份去重。已在本层的由客户端按 `contents` 里 `spec.instances` 的这两样标注，不从结果里藏掉。

**定时**　定时是内置类型 `timer` 的实例，只有挂着它才会排期，流程里的 `timeCycle` 只是建议。它没有专门的页面，两项设置用通用控件：`time` 是周期（文本），`flow` 是目标（单选）。`flow` 的值是 `[实例 ID, 流程名]` 的紧凑 JSON 文本，如 `["inst-1","clean-uploads"]`，实例是流程定义所在的那个，所以同名流程不会互相顶替。`time` 是无限重复的 ISO 8601 间隔，至少 5 分钟，与 `timeCycle` 字面量同一条规则，不收 `=vars...` 表达式；只有一种写法：以 `R/` 开头，不留空白，`R-1/PT6H` 不收。JS 用 `@coda-console/protocol/timer` 编解码与校验，其他语言照[共用向量](../vectors/README.md#timer-target)；客户端只把候选的 `id` 原样写回，用不着解它。

**设置描述**　`configuration` 只说怎么画、能填什么，不带值：普通值读 `spec` 里的 `config`，密钥在那里只有 `{secret:true}`，表格里填过的密钥单元格列在 `presentSecrets`。上层来的实例到它的来源层改。挂载带 `placement:"workspace"` 和 `path`，上层挂的也带。来源行的 `configuration` 是同一个形状；没有分支的目录没有 worktree 这个放法，也没有起点。

**密钥**　与今天写插件密文同一条路：机主的原生调用，请求不留账，不另加连接要求。值不进回包、错误、草稿和日志。它不按 `requestId` 去重：成功后原样重发得 `revision_conflict`，重读再看。

**访客**　只能调 `contents`。先核身份与授权，再看答案；没有这个环境和没有授权是同一份 404。回包是独立、封闭的 `env4VisitorContents`，多一个字段就不合法，持有机发出前按它校验（操作的 result 同时容得下两种回包，单靠它挡不住漏裁剪）。

**变了怎么知道**　没有新通道：变化流第 2 版的 `records["coda/work-environment@4"]` 列出变过的环境 ID，上层一改，受影响的下层也列出。见[变化流](../client/README.md#变化流changes)。

## coda/workflow@2 与 coda/workflow-run@2

[流程](../schemas/protocol/v1/workflow-v2.json)导出为 `WORKFLOW_V2_PROTOCOL`，[流程运行](../schemas/protocol/v1/workflow-run-v2.json)导出为 `WORKFLOW_RUN_V2_PROTOCOL`，由宿主登记、持有和写入，样例见[共用向量](../vectors/README.md#workflow-v2)。`@1` 说的是「目录里的流程」，由宿主自己定义，不在本包里；`@2` 说的是「某个环境里、某个实例带来的流程」。

**归属**　四个字段都是文字，写了就不能为空：

| 字段 | 是什么 | `coda/workflow@2` | `coda/workflow-run@2` |
| --- | --- | --- | --- |
| `environment` | 哪个环境 | 必填 | 只有换到环境以前的历史运行没有 |
| `workspace` | 用的哪个工作区 | 不带 | 没有工作区的省略 |
| `instance` | 定义出自环境里的哪个仓实例或插件实例 | 可省 | 可省 |
| `project` | 仓所在的项目 | 没有仓的省略 | 没有仓的省略 |

同名流程靠 `instance` 区分；同一个仓挂在两个环境里是两条流程。机器根上的定时没有仓：`project` 省略，`commit`、`ref` 是 null，不拿空串或假的项目 ID 填。

**历史运行**　`spec` 没有 `environment` 的运行只读：读的操作和日志照常，`cancel`、`renew`、`resume`、`task`、`message` 一律拒绝。

**定时**　流程自己不排期。`spec.schedule` 只有 `cycle`，是流程里 `timeCycle` 给出的建议周期；没有 `once`，`status` 里也没有排期。真正的定时是环境里的 `timer` 实例，见[上文](#codawork-environment4)。

**设置**　`save-settings` 只存会话自己的（`scope` 只有 `"session"`）。环境里的设置写在环境记录里，由 `coda/work-environment@4` 的 `write` 改。`settings` 与 `save-settings` 的回包里，`enabled.source` 是 `session`、`environment`、`plugin`、`template` 之一；`inputs[].source` 是 `session`、`environment`、`template` 之一，插件设置不给输入取值，所以没有 `plugin`。两处都没有 `project`。刚为会话存下的项，来源是 `session`。

其余的操作、权限组和 `log` 流与 `@1` 相同。

## coda/agent-sandbox@1

[定义](../schemas/protocol/v1/agent-sandbox.json)导出为 `AGENT_SANDBOX_PROTOCOL`，由宿主登记，不进 `CORE_PROTOCOLS`。出借机只在本机持有沙箱记录，宿主内置 MCP（`mcp-builtin`）和外部插件（`lend@1`）可各自提供记录。跨机和好友只经运行时目录看到实际可用的能力。`spec.isolation` 投影到 `coda/agent-runtime@1` 的 `spec.capabilities.isolation` 时，`app-sealed` 保持原值，`process-sandbox` 和 `vm` 都映射为 `os-sandbox`。

内置 MCP 不带 `spec.artifact`。外部实现缺包时可省略它，执行前必须提供。宿主 Core 解析 `manifest` 的相对路径，复核真实路径仍在制品版本根内，防止符号链接逃逸。

插件只能申请 `read` 组读取本机记录。`recheck` 和 `init` 均以空对象为输入，都不进插件权限组。`recheck` 刷新并返回完整状态，技术就绪（`state: "ready"`）与机主放行（`enabled`）独立。`init` 仅限持有机本人通过原生入口发起，由宿主核验身份并拒绝任何层级的 Agent 调用。

## coda/agent-runtime@1

[定义](../schemas/protocol/v1/agent-runtime.json)导出为 `AGENT_RUNTIME_PROTOCOL`。宿主用 name 作 kind，替换原本机定义。唯一权限组 runtime 仍为 trial，含读记录、三条帧流 runtime-out、runtime-in、runtime-result 和幂等 forget。资源列依次为 title、agent、platform。展示不授予调用权。nativeAgent 是本机 Agent 实例 UUID，与中转的 transit 互斥。settlementOwner 标记代结算方。网关仍由宿主定义。

`RUNTIME_CATALOG_FIELDS` 直接引用 spec.properties 中两个独立可选、出现即完整的封闭对象。网关目录与好友 v2 签名目录共用它，逐项校验，单项不合不影响另一项。保留原字段层级和每跳合法字段。缺失沿用旧目录读法，不能作为本机净室就绪证明。

- `capabilities` 的 isolation 为 app-sealed 或 os-sandbox，mcpReload 为 dynamic、cold-reload 或 session-locked，systemPrompt 是布尔值，modalities 的 imageInput 和 imageToolResult 均为布尔值，residualMetaTools 是至多 32 个长度 1–200 的字符串。
- `readiness` 的 installed、published 为布尔值。credentials 和 catalog 都要求 state，可选 reason 为 1–200 字的脱敏说明。credentials.state 为 ready、missing 或 error，catalog.state 为 probing、ready、empty 或 error。非就绪状态也可合法上报。

[本机净室绑定](../schemas/protocol/v1/local-sealed-binding.json)导出为 `LOCAL_SEALED_BINDING`，是宿主参与者联合类型的新分支。必填 version 1、mode `local-sealed`、agent（程序 ID）、agentRef（`coda://agents/<UUID>`）、target（本机运行时 UUID）、provider（kind 固定 local、machine 为持有机 UUID、plugin 为运行时提供方 ID）。旧绑定照旧，缺绑定沿用 local，不能据此恢复净室会话。

持有机在首投、续投和恢复执行时核验环境、实例和绑定。target 对应的 runtime 与环境同机，nativeAgent 必须匹配 agentRef 和参与者实例，agent 匹配程序，provider.plugin 同时匹配运行时提供方和本机 Agent 的 spec.plugin。拒绝中转、封装、远端或不匹配的替代品。两项元数据都必须有效，隔离满足最低要求，installed 和 published 都为 true，credentials 和 catalog 都 ready，且能落实工具裁剪。失败不得降级或换绑。此分支不改变原 local、remote-mcp 和旧历史分支的含义。

## coda/session@1

插件提供的外部会话，比如一个微信群：参与者、消息、草稿和发消息。

spec：

| 字段 | 含义 |
| --- | --- |
| `title` | 给人看的名字 |
| `container` | `{ id, title }`：Provider 给的容器，例如插件登录的微信号；列表按 provider 与 `container.id` 分组 |
| `environment` | 可选，`{ kind: "coda/environment@1", id }`：外部会话自带的环境 |

status：

| 字段 | 含义 |
| --- | --- |
| `head` | 最新一条消息的游标，不透明；Provider 每追加一条就写，还没有消息时不写 |
| `participants` | `[{ id, name, kind: "person"\|"agent"\|"bot", self?, avatar? }]`；`self: true` 是这个 Provider 登录的账号，即 Coda 的 Bot；`avatar` 见下 |
| `state` | 可选，`active` 或 `unreachable` |
| `reason` | 可选，状态说明 |
| `activity` | 可选，`{ participant, text }`：参与者正在做什么 |
| `accepts` | 可选，`post` 除文字以外还收哪些媒体 part，见下 |
| `notify` | 可选，布尔：`true` 表示这条记录来了新消息要提醒用户，见下 |

`activity.participant` 须是 `status.participants` 中某一项的 `id`；Provider 负责保证这个对应关系。`text` 是 1 到 200 个字符的单行文字（不含换行符），如「正在搜索代码」。
像聊天软件的「正在输入」：Provider 不提供就不写，对方停下时删掉整个 `activity`。它不是消息，不进 `read`，不推进 `head`。

`accepts` 是一个对象，键是媒体 part 的 `type`，值是这一类型的限制，没有限制就写 `{}`。只有 `audio` 一个键；图片、视频、文件收不收，由 `read` 结果的 `attachments` 答，见下：

| 键 | 值 |
| --- | --- |
| `audio` | `{ maxDuration? }`：收 `upload` 引用的语音；`maxDuration` 是一条语音最长多少秒，大于 0 |

参与者的 `avatar` 是一个指针（见下面「指针」）；图片长边一般取 100 到 200 像素就够。
不写、或读不到（404、`owner` 连不上）时，观察方用名字代替（如名字的第一个字），不当成错误。头像换了，Provider 就换一个 `path`，观察方按 `owner` 加 `path` 缓存。
旧写法 `{ service, path }` **将退役，改写指针**，现在照收：头像图片在 provider 插件登记的本机流式服务里的路径，`service` 1 到 200 个字符，`path` 1 到 2048 个字符，两个都要有，不能和指针的字段混写；在记录持有方的 `/v1/plugins/<provider 插件>/services/<service>/<path>`。

不写 `accepts` 就是不收语音。客户端据此决定显示不显示录音入口，录音时到 `maxDuration` 自动停止。放在 status 而不在 spec，是因为 Provider 的能力可能随状态变化，例如手机上的麦克风权限被收回。

```json
{"participants": [], "accepts": {"audio": {"maxDuration": 60}}}
```

`notify: true` 表示这条记录来了新消息要提醒用户：观察方（Coda）在 `head` 越过用户的已读位置时推到手机、在电脑上弹横幅，读到 `head` 后撤掉。不写或写 `false` 就不提醒，这是缺省，所以不认识这个字段的旧 Provider 不会开始提醒。
写不写由 Provider 按记录决定，比如只给用户在设置里选中的群写 `true`；设置改了就改 status，所以它放在 status 而不在 spec。提醒只说「有新消息」，不带消息正文。

观察方 watch 这条记录，`head` 变了就用 `read` 读游标之后的消息。`read` 与 `draft` 是立即结果，`read` 是 `safe` 的，`draft` 是 `idempotent` 的；`post` 开运行；击键走流 `draft`，见下：

- `read`：输入 `{ after?, before?, limit?, accept? }`，`after`、`before` 是游标，`limit` 为 1 到 100；结果 `{ messages, cursor, more, attachments?, interactions? }`，没有消息时 `cursor` 为 `null`。`messages` 总按先后排，旧的在前：
  - 都不带游标：最新的 `limit` 条，`more` 表示更早还有没有；客户端打开会话时先读这一页；
  - 只带 `after`：这个游标之后的，`more` 表示之后还有没有；
  - 只带 `before`：这个游标之前最新的 `limit` 条，`more` 表示更早还有没有；往前翻页就拿这一页第一条的 `cursor` 作下一次的 `before`；
  - `after` 与 `before` 不能同时带；
  - `accept` 是读的一方另外要的东西，有 `"reference"`、`"attachments"` 与 `"interactions"`，可以同时写，各写一次。没要就绝不给，所以旧的读法不受影响。持有会话的机器或 Provider 旧、不认得 `accept` 或其中一项时会拒绝：每被拒一次，就按 `"interactions"`、`"attachments"`、`"reference"` 的顺序去掉请求里还写着的一项再读，一项不剩时整个省略 `accept`（更旧的实现不认这个字段）；
  - 没要 `"reference"` 就只给文字：结果里不带 `reference`，`text` 里已写着它；
  - 要了 `"attachments"`，结果才可以带 `attachments: { types, maxSize, maxCount }`，说这个对话的 `post` 收哪些用 `upload` 引用的附件：`types` 是 `image`、`video`、`file` 里的几种，不空、不重复；`maxSize` 是单个附件最多多少字节，`maxCount` 是一条消息最多几个，都是正整数。三项都要有。它说的是整个对话，与读哪一页无关；要了而结果里没有，或去掉它才读得成，都是不收，客户端不显示附件入口。语音不在这里，只看 `status.accepts.audio`；
  - 要了 `"interactions"`，结果和消息上才可以带引用预览、撤回与回应，见下面的[引用回复、@、撤回与表情回应](#引用回复撤回与表情回应)。
- `post`（`run: true`）：输入 `{ text, parts?, replyTo?, mentions?, about? }`，以 `self` 发一条消息。发一条可能要十几秒到几十秒（排队、按真人节奏输入、发出后确认），所以开运行：
  - 发送者固定是 `self`；重发同一个 `requestId`，得到的是同一个运行，只发一次；
  - 运行 `completed` 时，`result` 是 `{ message: { id, cursor } }`，就是以后 `read` 会读到的那条消息；
  - 发送失败时运行为 `failed`，`result` 是 `{ code, message }`；不确定发没发出去时（例如输入到一半进程没了）`code` 为 `unknown`，调用方显示「结果未知」，不自动重发；
  - 输入里有没声明收的媒体 part（语音看 `status.accepts`，其余看 `read` 结果的 `attachments`），或超出声明的限制（比如语音长过 `maxDuration`）时，运行 `failed`，`code` 为 `unsupported`；
  - 输入里的媒体 part 可以用 `upload` 引用记录持有方的上传，见下；
  - 输入里可以带 `reference`；不收它的一方在发之前整条拒绝，不去掉它照发。它不是媒体，不写进 `status.accepts`；
  - 带 `about` 的是撤回、回应或取消回应，见下面的[引用回复、@、撤回与表情回应](#引用回复撤回与表情回应)；
  - 取消沿用 `coda/run@1` 的 `cancel`：还没开始发的停下，得到 `canceled`；已经开始发的，Provider 可以不停，是否停下看 status；
  - 全文总在 `post` 的输入里；没有先写过草稿的 `post` 也照常发出去。
- `draft`（`idempotent`，**将退役，改用流 `draft`**）：设定 `self` 在这个会话里还没发出去的文字，结果 `{}`。输入 `{ text, version, steps? }`：
  - `text` 是当前草稿的全文，至多 65536 个字符；空串表示清空或放弃；
  - `version` 是调用方给的非负整数版本号，比大小：Provider 收到不大于已见最大版本的直接丢掉，多台设备都在写时后写的为准；建议用毫秒时间；
  - `steps` 可选，至多 1000 项，是从上一版到这一版之间按先后排的中间状态 `{ text, delayMs }`：每一步的全文，以及距上一步的间隔（毫秒，0 到 600000）；Provider 可以照这个节奏回放，最后一步等于 `text`；
  - Provider 可以把草稿同步到对方平台的输入框，用户发出时那边基本已经打完；用不上草稿的 Provider 直接答 `{}`。

流 `draft`（`shape: "write"`、`frames: true`，没有查询参数）是外部会话输入框的击键流，不在任何权限组里，不对插件开放：

- 一帧是 `{ text, version, steps? }`，含义同上面 `draft` 操作的输入；
- 一帧序列化后（不含换行）至多 1 MiB，即 `readFrames` 的默认上限；放不下时发送方去掉 `steps`，只发 `text` 和 `version`；接收方对超过的一帧报错、断开这条流；
- 客户端打开外部会话的页面时开流，页面离开就结束请求体，Provider 给一个短应答；
- 没有新帧时按空行心跳：15 秒没写过东西就写一个空行，从开流算起，每写一行重新计。空行不更新草稿，也不算版本。

流 `friend-read`（`shape: "http"`、`subprotocol: "friend-session-read/1"`）是好友只读共享：会话、历史、消息与附件的白名单 `GET` 读取，由持有这条记录的机器的宿主统一接管，按单跳委托的好友身份与持有机上的资源授权正本放行。外部会话的 provider 不用实现它，宿主也不把它交给 provider。它不在任何权限组里，不对插件开放，只经好友共享能力开放：

```json
"friendCapabilities": {
  "session-read": {"title": "查看会话（只读）", "streams": ["friend-read"]}
}
```

参数分两层，不要混：

- **打开流的参数 `input`** 是空对象 `{}`，不收任何键：读哪个会话由记录本身定，好友身份由宿主从单跳委托得到，都不写在参数里；
- **读什么写在流里跑的 HTTP 请求上**：`http` 流的路径后缀与查询串归子协议（`OpenStreamOptions` 的 `suffix`、`search`），就是下面 `friend-session-read/1` 的请求路径与查询参数。

**子协议 `friend-session-read/1`** 沿用持有机现行会话只读共享的白名单（主库 `coda-console/coda` 的 `backend/src/components/history/friend-shares.mjs`，与插件库 `coda-console/coda-plugins` 里 `plugins/friends/lib/session-read.mjs` 的 `session-read` 路径白名单一致）：

- 只收 `GET`，别的方法一律答 `method_not_allowed`，什么也不做；
- 路径只能是下表几种，别的答 `not_found`；路径段里的 ID 按 `encodeURIComponent` 编码，查询参数不合下文约束答 `invalid_input`；
- 每一次请求（每个 `Range` 请求也是）持有机都按资源授权正本重新核对，不放行就拒绝，不给任何字节。

| 路径 | 读什么 | 适用 |
| --- | --- | --- |
| `GET /status` | 会话状态与元数据：`{ target: { kind, id }, spec, status }`，记录的 `spec`、`status` 原样（含 `head` 游标） | 都可 |
| `GET /history` | 分页历史，见下 | 都可，应答形状按会话种类 |
| `GET /messages` | 用户消息的分页定位表 | Coda 会话 |
| `GET /history/process/<id>` | 从条目 `<id>` 起折叠的一段执行过程，分页展开 | Coda 会话 |
| `GET /items/<id>` | 单个条目的全文详情 | Coda 会话 |
| `GET /media/<messageId>/<index>` | 消息 `<messageId>` 的第 `<index>` 个附件的原文件 | 都可 |
| `GET /media/<messageId>/<index>/preview` | 同一附件的预览图 | 都可 |

「Coda 会话」是 Coda 自己的会话（`coda/thread@1`，宿主自己登记，不在本包里），它的好友只读也走这个子协议；`coda/session@1` 的外部会话只有 `/status`、`/history`、`/media/…`，另外三种答 `not_found`。

**分页历史**：外部会话（`coda/session@1`）的 `GET /history`：

- 查询参数 `before`、`after` 是游标：provider 给的不透明字符串（1–2048 个字符），不能排序、不能比先后，只能原样带回、按相等判断；两个不能同时给；`limit` 是 1–100 的整数（默认 50）；都不给读最新一页；
- 应答 `{ target: { kind, id }, messages, cursor, more, nextBefore }`：`messages`、`cursor`、`more` 原样是这条记录的操作 `read` 的结果（消息旧在前）；`nextBefore` 是往前翻下一页要带的 `before`，由宿主按这一页算：`more` 为真、且这一页第一条（最早）消息的 `cursor` 不等于所带的 `before` 时，就是那个 `cursor`；否则为 `null`（`more` 为假、页是空的，或最早的游标正是所带的 `before`），往前翻不会重复同一页。带 `after` 读时 `more` 说的是之后还有没有，`nextBefore` 照同一规则算，不说明更早还有没有；
- 往前翻：把上一页的 `nextBefore` 作 `before` 带上，直到它为 `null`；往后读新消息：把上一页的 `cursor` 作 `after`，读回空页或 `cursor` 等于所带的 `after` 就是没有更新的；
- 空历史照常答一页，不是错误：`{ target, messages: [], cursor: null, more: false, nextBefore: null }`。

Coda 会话的 `GET /history`、`GET /messages` 与它自己客户端的读法相同，游标是条目的 `seq`（正整数）：

- `/history` 不给 `task` 时按对话视图分页：`before`、`after`、`around` 至多给一个，`limit` 为 1–200（默认 50），可带 `historyVersion`（与当前不符答 `history_changed`）。都不给或给 `before` 是往前一页，应答 `{ view: "conversation", historyVersion, items, turns, nextBefore }`，更早还有时 `nextBefore` 是这一页第一条的 `seq`，否则为 `null`；给 `after`（非负整数）是往后一页，应答带 `nextAfter` 而不是 `nextBefore`，后面还有时是这一页最后一条覆盖到的 `seq`（过程摘要是它的 `data.lastSeq`），否则为 `null`，没有更新的条目时答空页 `{ view: "conversation", historyVersion, items: [], turns: [], nextAfter: null }`；给 `around`（一个 `seq`）是跳到它附近：宿主以 `before = around + 1` 往前找最近的一条可见条目作锚点（含这个 `seq` 的那一条，或它之前最近的一条），往前找不到时从 `seq = 1` 起；锚点之前取前半页（`limit` 的一半，向下取整），从锚点起取后半页，应答同时带 `nextBefore` 与 `nextAfter`，各按同样的规则为 `null`。`around` 指的 `seq` 没有对应的可见条目时，可能返回含邻近锚点的页面；若会话本身没有任何可见历史，则与普通空历史一致，返回 `items: []`、`turns: []` 及两个 `null` 游标。所以 200 不代表精确命中了目标条目，客户端要检查返回条目实际的 `seq`；
- `/history` 给 `task`（一个原生子 Agent 的任务条目 ID）时读这个子 Agent 自己的过程，只能用 `before` 往前翻（带 `after`、`around` 答 `invalid_input`），应答 `{ items, turns, nextBefore }`，同时带的 `historyVersion` 与当前不符时答 `history_changed`；
- `/messages`：`before`、`limit`（1–500），应答 `{ historyVersion, messages, nextBefore }`，每条是 `{ id, seq, text, createdAt, requestId? }`，`text` 只截开头；
- `/history/process/<id>` 展开对话视图里的一条过程摘要（`kind: "process_summary"`）：路径里的 `<id>` 必须是摘要的 `data.startItemId`，不是摘要自己的顶层 `id`（如 `process:…`），传错答 `history_changed`；必带 `historyVersion`、`lastSeq`（摘要的 `data.lastSeq`）、`revision`（摘要的 `data.revision`），与当前的摘要不符也答 `history_changed`；`limit` 为 1–200（默认 50）。翻页按方向二选一：不带 `before` 时从 `after`（默认 0）往后读，按 `seq` 升序，应答 `{ items, historyVersion, revision, nextAfter }`，后面还有时 `nextAfter` 是这一页最后一条的 `seq`，否则为 `null`；带 `before`（不大于 `lastSeq + 1`，此时不带 `after`）往前读，按 `seq` 降序，应答 `{ items, historyVersion, revision, nextBefore }`，更早还有时 `nextBefore` 是这一页最后一条（最早的）`seq`，否则为 `null`；
- `/items/<id>` 不带查询参数；
- 空历史同样答空页：`items`（`/messages` 是 `messages`）为 `[]`，往前翻的 `nextBefore`、往后读的 `nextAfter` 为 `null`。

**附件**：`<messageId>` 是消息 ID（Coda 会话是条目 ID），`<index>` 是附件在这条消息的 `parts`（Coda 会话是条目的 `attachments`）里的序号，0–1023 的整数；那一项不是图片、视频、文件、语音，或要预览图而它没有时，答 `not_found`。字节按 provider 自己的读法取（上传、本机按摘要保存的内容，或 provider 的流式服务），不收好友给的路径。来源比普通会话的 blob 读取更窄，原文件与 `/preview` 一样（普通读法里指针的 `owner` 不是所连那台时由 Coda 转去读，这里不转）：

- 附件的指针（原文件是 `blob`，预览是指针写法的 `preview`）的 `owner` 必须是当前持有机自己：持有机不替好友转去读另一台机器持有的附件内容，`owner` 是别的机器时答 `not_found`（404）；
- 指针的 `path` 落到插件服务（`plugins/<插件 ID>/services/…`）时，那个插件必须是这条会话记录的 `provider`：不读别的插件的服务内容，不是时也答 `not_found`（404）。旧写法（`service` 加 `path`、字符串的 `preview`）本来就只从 `provider` 自己的服务取。

读取时：

- 读本机上传或本机保存（按摘要）的附件时（Coda 会话的附件都是这种），宿主只处理请求头 `Range`，不理 `If-Range`：不做 `If-Range` 的条件校验，客户端不能指望本机附件按 `If-Range` 应答；
- 只有附件由外部会话 provider 的流式服务给时，`Range` 与 `If-Range` 才一并原样透传，认不认、怎样应答由 provider 决定；
- 认 `Range` 时应答 `206 Partial Content` 带 `Content-Range`，越界是 `416`（带 `Content-Range: bytes */size`），都是正常应答；应答都带 `Cache-Control: no-store`；
- 字节还在流着时撤权（授权被撤销、过期，或不再给这位好友），持有机立即中断这条在途的流式应答，读的一方看到流异常结束，读不完。

样例，`<流>` 代表这条记录的 `friend-read` 流的地址（怎样寻址是宿主的事）。历史翻页：先读最新 20 条，再凭 `nextBefore` 往前翻：

```http
GET <流>/history?limit=20

200 OK
{"target": {"kind": "coda/session@1", "id": "chat-1"},
 "messages": [{"id": "m-41", "cursor": "c-41", "sender": "u-1", "text": "早"}, …, {"id": "m-60", "cursor": "c-60", "sender": "u-2", "text": "好"}],
 "cursor": "c-60", "more": true, "nextBefore": "c-41"}

GET <流>/history?before=c-41&limit=20
```

附件分段读取与预览：

```http
GET <流>/media/m-41/0
Range: bytes=0-65535

206 Partial Content
Content-Type: video/mp4
Content-Range: bytes 0-65535/1048576
Cache-Control: no-store

GET <流>/media/m-41/0/preview

200 OK
Content-Type: image/jpeg
Cache-Control: no-store
```

消息是 `{ id, cursor, sender, senderName?, text, parts?, replyTo?, mentions?, about?, createdAt? }`：

- `sender` 与 `mentions` 写参与者 ID，`replyTo` 写消息 ID；
- `senderName` 是发送者当时的显示名，可选：大群不必把每个发送者都写进 `status.participants`；
- 回复一条消息就算 @ 了它的发送者，Provider 把被回复消息的发送者也写进 `mentions`：只有 Provider 知道被回复的那条是谁发的，观察方不用记住 Bot 发过哪些消息；
- `text` 是纯文本兜底，看不懂 `parts` 的一方只看它；
- 撤回、编辑、表情回应都是一条新消息，`about: { message, change: "edit"|"recall"|"reaction", value? }` 指向旧消息；
- `createdAt` 只供显示，顺序看 `cursor`。

`parts` 的每一项是下面之一：

- `{ type: "text", text }`；
- `{ type: "image"|"video"|"file"|"audio", name, size?, mime?, width?, height?, duration?, thumb?, blob?, preview?, service?, path?, upload?, reply? }`：媒体，大文件只给引用，字段见下；
- `{ type: "thinking"|"tool", text }`；
- `{ type: "reference", kindTitle, symbol, title, machine, target? }`：引用，消息里 @ 到的一样东西，见下。

`reference` 的 `kindTitle` 是种类的名字，`symbol` 是 SF Symbol 名（种类没声明图标时，写发送方 @ 列表里画的那个），`title` 是这样东西的名字，`machine` 是它所在机器的名字，只供显示。`target` 是 `{ kind, id, holder }`，写法同 `coda/resource-grant@1` 的 `resource`：`kind` 是协议名或宿主原生模型服务的接口名；只是提到时不写。**引用没有权力**：它不带授权号，也不写给了谁，能不能用按消息作者与 `target` 现查。同一条消息的 `text` 总把它写成「@<title> · <machine>」：

```json
{"type": "reference", "kindTitle": "远程浏览器", "symbol": "globe", "title": "远程浏览器", "machine": "dickda1",
 "target": {"kind": "remote-browser/browser@1", "id": "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b", "holder": "9f0c0a9e-6d0b-4a4c-9a36-0c4b8ae7e0d1"}}
```

媒体 part 的 `type`、`name` 以外都可选。`read` 的消息用指针（`blob`、`preview`）指向文件；`post` 的输入用 `upload`，不收指针：

| 字段 | 含义 |
| --- | --- |
| `name`、`size`、`mime` | 文件名、字节数、MIME 类型 |
| `width`、`height` | 像素，整数，至少 1，已按拍摄方向转正；图片和视频用 |
| `duration` | 时长，秒，不为负；视频和语音用 |
| `thumb` | 内嵌 JPEG 的 base64（不带 `data:` 前缀），至多 8192 个字符；视频用封面帧 |
| `blob` | 只在 `read` 的消息里：原文件的指针 |
| `preview` | 预览图。`read` 的消息里写指针；写字符串是旧写法，**将退役，改写指针**：预览图在同一个 `service` 里的服务内路径，1 到 2048 个字符 |
| `service` | **将退役，改用 `blob` 和指针的 `preview`**。旧写法：provider 插件登记的本机流式服务 ID |
| `path` | **将退役，改用 `blob`**。旧写法：原文件的服务内路径，1 到 2048 个字符 |
| `upload` | 只在 `post` 的输入里：持有这条记录的机器上 Coda 上传的 ID（那台机器 `POST /v1/uploads` 返回、`GET /v1/uploads/<id>` 能读回的），1 到 200 个字符 |
| `reply` | 只在 `file` 上：这个文件是 Agent 会话里一条回复的快照，见下 |

新旧写法不混写：`blob` 与 `service`、`path` 互斥，指针的 `preview` 与 `service` 互斥。旧写法照收：有 `path` 或字符串的 `preview` 就必须有 `service`。什么都不指的 part（如只有 `thumb`）也有效。
`upload` 与 `service`、`path`、`preview` 互斥。`post` 的输入里 `service`、`path`、字符串的 `preview` 的形状没变。

**回复快照**是把 Agent 会话里的一条回复存成 Markdown 文件发出来，`reply` 说它从哪来。`read` 的消息和 `post` 的输入写法一样，只有 `type` 是 `file` 时可以写。形状是 `{ title, agent, at, source? }`，不许别的键：

| 字段 | 含义 |
| --- | --- |
| `title` | 来源会话的标题，1 到 200 个字符 |
| `agent` | Agent 的名字，1 到 200 个字符 |
| `at` | 时间，只供显示，1 到 40 个字符，约束同消息的 `createdAt` |
| `source` | 可选，来源会话，`{ kind, id, holder }`，写法同引用的 `target`；不知道就不写 |

`source` 只说明来源，**没有权力**：打不打得开，打开时现查授权。附件的 `mime` 写普通的 `text/markdown`；认快照只看有没有 `reply`，不看 `mime` 和文件内容。`post` 发一条回复快照：

```json
{"text": "[文件] 修登录超时.md", "parts": [{"type": "file", "name": "修登录超时.md", "size": 2048, "mime": "text/markdown", "upload": "up_2",
 "reply": {"title": "修登录超时", "agent": "Codex", "at": "2027-01-02T08:00:00Z",
  "source": {"kind": "coda/thread@1", "id": "1c79fe8d-d534-4cb8-a53a-64c03a117027", "holder": "9f0c0a9e-6d0b-4a4c-9a36-0c4b8ae7e0d1"}}}]}
```

**指针**说内容在哪台后端的哪个地址，内容本身不在消息和记录里。形状是 `{ owner, path, name?, size?, mime?, sha256? }`，`owner`、`path` 必写，不许别的键：

| 字段 | 含义 |
| --- | --- |
| `owner` | 后端的机器 ID，小写 UUID |
| `path` | 那台上的地址，见下 |
| `name`、`size`、`mime` | 文件名、字节数、MIME 类型，约束同媒体 part 的同名字段 |
| `sha256` | 内容的 SHA-256，64 位小写十六进制；是写的一方的声明 |

`path` 是 URL 路径的写法，已按段百分号编码，不带 `/v1/`、不带开头的 `/`、不带 `?` 和 `#`，至多 2048 个字符。只收三类：

| 写法 | 是什么 |
| --- | --- |
| `uploads/<上传 ID>`、`uploads/<上传 ID>/preview` | 那台上的一个上传，和它的预览图；上传 ID 是小写 UUID |
| `plugins/<插件 ID>/services/<服务 ID>/<路径>` | 那台上一个插件登记的本机流式服务里的内容；两个 ID 都是小写字母、数字和「-」，以字母开头，至多 40 个字符，路径至少一段 |
| `content/<sha256>` | 内容寻址：按内容的 SHA-256 取，`<sha256>` 是 64 位小写十六进制，后面没有别的段；供后端内容寻址缓存、头像与跨尾网小图等复用同一套指针 |

每一段非空，只用 RFC 3986 的路径字符（字母、数字、`-._~!$&'()*+,;=:@`）和百分号编码，百分号后面必须是两位十六进制；不是 `.`、`..`，也不是它们的百分号写法（URL 解析器会把 `%2e%2e` 当成 `..`）；不许有编码过的斜杠和反斜杠（`%2f`、`%5c`，大小写都算）。

**谁来取**：读的一方拿着指针找 Coda 取，不自己拼插件服务的地址；`owner` 不是它连着的那台时由 Coda 转。schema 只查写法，不核对 `owner`、插件和写的一方是不是同一个，取的时候由 Coda 判。

三类路径列在 `@coda-console/protocol/blob` 的表里，schema 的 `pattern` 和它判得一样：

```js
import { parseBlobPath } from '@coda-console/protocol/blob';

parseBlobPath('uploads/1c79fe8d-d534-4cb8-a53a-64c03a117027/preview');
// { kind: 'upload', upload: '1c79fe8d-d534-4cb8-a53a-64c03a117027', preview: true }
parseBlobPath('plugins/wechat/services/media/msg/m7/IMG_0412.jpg');
// { kind: 'service', plugin: 'wechat', service: 'media', path: 'msg/m7/IMG_0412.jpg' }，path 是原样的，没有解码
parseBlobPath('content/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
// { kind: 'content', sha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef' }
parseBlobPath('plugins/wechat/services/media/../secret'); // null
```

`audio` 是一段语音消息，即对方平台的「语音条」，不是任意音频文件：

- 用 `name`、`size`、`mime`、`duration` 和 `blob`（`post` 里是 `upload`）；`width`、`height`、`thumb`、`preview` 对它没有意义，不用；
- `blob` 给出的文件应当是常见播放器能直接播放的格式（如 AAC/M4A、MP3、WAV），`mime` 写实际给出的格式；对方平台的原始编码不能直接播时，由 Provider 转换；
- 观察方看不懂 `audio` 时照常退回 `text`：Provider 给语音消息写一个可读的 `text` 兜底，例如「[语音] 5″」，具体写法由 Provider 定。

发语音时，调用方先把录好的文件传到记录的持有方（`POST /v1/uploads`），再在 `post` 里用 `upload` 引用；持有方的 Coda 负责把上传交给 Provider 读取，Provider 不经网络取。Provider 只须对它声明收的类型支持 `upload`：语音由 `status.accepts` 声明，图片、视频、文件由 `read` 结果的 `attachments` 声明。

一个媒体分三档，从小到大：

- **`thumb`**：内嵌在消息里，框一出现就能画。约束只是至多 8192 个字符：自己生成时长边取 64 像素左右；Provider 手上已有的小缩略图，只要在上限以内，可以原样放进来。
- **`preview`**：指针 `owner` 那台上就有的较小版本，那台不一定是记录的持有方；旧的字符串写法是持有方本地就有的。图片是一张静图，长边一般不超过约 1280 像素；视频是封面帧。观察方在会话里画它，原图只在打开时取。
- **`blob`**：原文件，在指针 `owner` 那台上。旧写法是 `path`，在记录的持有方。

尺寸和 `thumb` 让框在图到达前就是最终大小：先显示放大、模糊的 `thumb`，`preview` 到了在原地换上；没有 `preview` 的，照旧换上原图。
观察方拿指针找 Coda 取。旧写法没有写在哪台，读的是记录持有方的 `/v1/plugins/<provider 插件>/services/<service>/<preview 或 path>`；路径原样接在后面，Provider 写它时就按 URL 路径编码好，不以 `/` 开头。
字节、Range 和流中断语义沿用 Coda 的本机流式服务。

取不到时这样降级：

- `blob` 取不到（回 404，即 `owner` 那台上没有原文件，比如微信还没下载；或 `owner` 连不上）而有 `preview`：显示预览图，并注明原文件暂时取不到，不当成「文件已清理」；
- 旧写法取 `path` 回 404 而有 `preview`：显示预览图，并注明原图不在持有方，不当成「文件已清理」；
- 没有 `preview` 或 `preview` 也取不到（指针的 `owner` 连不上和 404 一样）：退回 `thumb`；
- 三档都没有或都取不到：显示文件卡。

缺字段时这样降级，旧消息不补算：

- 缺 `width`、`height`：按默认比例占位；
- 缺 `thumb`：图到之前是空框；
- `blob`、`preview` 都没有（旧写法里是没有 `path` 和 `preview`）：只显示文件卡，不能打开原文件。

一个图片 part：

```json
{"type": "image", "name": "IMG_0412.jpg", "size": 2310144, "mime": "image/jpeg", "width": 3024, "height": 4032,
 "thumb": "/9j/4AAQSkZJRgABAQ…",
 "blob": {"owner": "0947ce49-321d-4d63-bd66-415fb6a0ebce", "path": "plugins/wechat/services/media/msg/m7/IMG_0412.jpg"},
 "preview": {"owner": "0947ce49-321d-4d63-bd66-415fb6a0ebce", "path": "plugins/wechat/services/media/msg/m7/IMG_0412.preview.jpg"}}
```

`post` 发一条语音：

```json
{"text": "[语音] 5″", "parts": [{"type": "audio", "name": "voice.m4a", "mime": "audio/mp4", "duration": 5, "upload": "up_1"}]}
```

一条记录：

```json
{
  "spec": {"title": "项目群", "container": {"id": "wx-1", "title": "我的微信"}},
  "status": {
    "head": "c2",
    "participants": [
      {"id": "u1", "name": "小王", "kind": "person"},
      {"id": "bot", "name": "Coda", "kind": "bot", "self": true}
    ]
  }
}
```

`read` 的一条结果，第二条撤回了第一条：

```json
{
  "messages": [
    {"id": "m1", "cursor": "c1", "sender": "u1", "text": "消息已撤回"},
    {"id": "m2", "cursor": "c2", "sender": "u1", "text": "", "about": {"message": "m1", "change": "recall"}}
  ],
  "cursor": "c2",
  "more": false
}
```

### 引用回复、@、撤回与表情回应

`replyTo`、`mentions`、`about` 是消息上一直有的键，含义不变，读它们不用协商。下面这些只在 `read` 的 `accept` 要了 `"interactions"` 时给，没要就绝不给，所以结果仍合旧版 schema：

| 在哪 | 键 | 含义 |
| --- | --- | --- |
| 结果 | `interactions` | 这个对话的 `post` 现在收哪些互动：`{ reply?, mention?, recall?, reactions? }`，前三个只写 `true`，`reactions` 是允许的表情，不空、不重复。没给的键就是不收，要了而结果里没有就是都不收 |
| 消息 | `quote` | `replyTo` 那条的短预览 `{ sender?, senderName?, text?, recalled? }`：`text` 是一行纯文字，至多 200 字，媒体写兜底文字（如「[图片]」）。目标找不到就不给；目标撤回了只给 `recalled: true` 与发送者，不给 `text` |
| 消息 | `recalled` | `true` 表示这条已撤回：`text` 写「消息已撤回」，不得含原内容；不带 `parts`、`replyTo`、`mentions`、`quote`、`reactions`；`id`、`cursor`、`sender`、`createdAt` 不变 |
| 消息 | `reactions` | 当前的回应 `[{ emoji, by: [{ id, name? }] }]`，按第一次出现的先后；没有就不给，不给空数组 |
| `about` | `reactions` | `change` 是 `reaction` 的行必给，别的行不给：目标消息**现在**的全部回应，形状同上；空数组表示现在一个都没有 |

客户端只按这次 `read` 答的 `interactions` 显示入口、发消息，表情照 `reactions` 画，不自己写死。

发的一方：`post` 的 `replyTo`、`mentions` 照旧，可与 `parts` 同时给；回复一条消息时，Provider 照 `mentions` 的说明把被回复者也写进去，回复自己的不写。改旧消息用 `about`，与 `read` 的同名：

| 做什么 | `about` |
| --- | --- |
| 撤回 | `{ message, change: "recall" }` |
| 回应 | `{ message, change: "reaction", value: "<表情>" }` |
| 取消回应 | `{ message, change: "reaction", value: "<表情>", remove: true }` |

带 `about` 时 `text` 必须是空串，不能带 `parts`、`replyTo`、`mentions`。

**改动那一行与目标消息**：每次改动是一条新消息，有自己的 `id`、`cursor`，推进 `head`；运行 `completed` 的 `result.message` 指的是它，不是目标。目标消息原位不动，之后读到它时是现在的样子。读到带 `about` 的行，用它更新已载入的目标（撤回则连同引文；回应则拿 `about.reactions` 直接替换，不自己加减，万一没给就不动已载入的回应）；目标没载入就跳过，翻到时读出来的本来就是最新的。

没要 `"interactions"` 的读法，改动那一行照旧给 `text`，意思要对（取消回应不能显示成回应了）；带 `about` 会让旧读法显示错的就不带。撤回了的内容任何读法都读不到，没要 `"interactions"` 的也一样。

**失败**：下面几种运行 `failed`，`result` 是 `{ code, message, effects: "none" }`，`message` 写给人看：

| `code` | 什么时候 |
| --- | --- |
| `unsupported` | 这个对话不收这种互动 |
| `invalid_input` | 目标不存在；撤回的不是自己的；回应或回复的目标已撤回 |

重复撤回同一条算成功，不再追加，`result.message` 指第一次撤回的那一条。

**旧实现**：持有机或 Provider 不认 `"interactions"` 时拒绝 `read`，按上面的顺序去掉它再读，当作什么互动都不收。更早的 Provider 的 `post` 不认 `about`，整条拒绝；更早的持有机可能丢掉不认识的字段，所以没答 `interactions` 就不发。

## coda/environment@1

插件提供的外部环境，比如别家 Agent 自带的云主机。本版本只读。

spec 是 `{ title, container?, actions }`：`container` 同 `coda/session@1` 的 `{ id, title }`；`actions` 是 `read`、`checkout`、`delete`、`exec` 的子集，界面按它显示能做什么，本版本只认 `read`。以后同一大版本里只加这几个动作对应的操作。

status 是 `{ state: "available"|"unreachable", reason? }`。

两个操作都是立即结果，都是 `safe` 的；路径是 Provider 自己的命名空间，Coda 不解析：

- `list`：输入 `{ path, after? }`，`path` 为 `""` 表示根，`after` 是上一页的 `next`；结果 `{ entries: [{ name, type: "file"|"dir"|"link", size? }], next }`，没有下一页时 `next` 为 `null`。
- `read`：输入 `{ path, offset?, length? }`，`length` 至多 1 MiB（1048576）；结果 `{ path, size, base64, more }`，`size` 是文件总字节数，`base64` 是这一段的内容，`more` 表示后面还有。

```json
{
  "spec": {"title": "云主机", "actions": ["read"]},
  "status": {"state": "available"}
}
```

## coda/resource@1

插件持有的一种资源类型在一台机器上的现状，复数名是 `resource-types`。一条记录是一台机器上一个插件的一个资源类型，`key` 是类型 ID；记录由插件的记录命令写，资源页只读记录、调操作。整条记录编码后不超过 64 KiB，schema 不另设字节上限，由 Coda 在写入时查。`status` 是 `{}`，不用。

spec：

| 字段 | 含义 |
| --- | --- |
| `type` | 必填，类型 ID，和 `key` 相同（读别家记录的页面拿不到 `key`）；schema 比不了两者，由 Coda 查 |
| `title` | 必填，类型名，一行，至多 40 字 |
| `resources` | 必填，至多 50 项；没登录的类型写空数组 |
| `signIn` | 可选，`{ installed, installable, input?, note?, methods? }`：没写就是不能从 Coda 登录；`installed` 是登录用的程序装好了没有，`installable` 是有没有 `install` 命令，`input` 只认 `authorizationCode`（登录页给出授权码要贴回来），`note` 是登录前的一句话，至多 200 字；`methods` 是登录有几种方式时给人选的 2–5 项 `{ id, title, note? }`，`id` 是名字、不得重复（由 Coda 在写入时查），`title` 一行、至多 40 字，`note` 至多 200 字，只有一种方式就不写 |

`resources` 每项 `{ name?, identity?, values, error?, buttons }`：`name`（至多 80 字）与非空 `values` 至少有一样；`identity` 至多 200 字，只用来比较；`error` 一行，至多 80 字。

- `values` 至多 8 项，每项 `{ label?, value?, fraction?, time? }`：`value`（至多 80 字）与数值 `fraction`（0–1）至少有一样；`time` 是 ISO 8601 时间。
- `buttons` 至多 8 项，每项 `{ label, action | view | url, args?, confirm?, disabled? }`，`action`、`view`、`url` 三选一：`action` 调 `act` 操作，`view` 打开本插件的视图，`url` 只认 https（至多 2000 字），不带 `args` 与 `confirm`。`args` 是 JSON 对象，序列化后至多 4096 字节；JSON Schema 说不了字节数，schema 不查，由宿主在写记录和收 `act` 调用时检查。`action`、`view` 有没有对应的动作与视图 schema 查不了：不认识的动作由 `act` 失败，不认识的视图由页面打开时失败。

三个操作都是立即结果 `{}`，不分 `safe`：

| 操作 | 输入 | 期限 | 说明 |
| --- | --- | --- | --- |
| `act` | `{ action, args }` | 10 分钟 | 做按钮上的动作，由插件的命令按 `action` 分派；`args` 必填，没有参数的按钮传 `{}` |
| `sign-in` | `{ method? }` | 15 分钟 | `method` 是从 `signIn.methods` 里选的 `id`，不带时由命令取默认的一种；带了而目标记录没写 `methods`、或其中没有这个 `id` 时，持有机在交给命令之前以 `invalid_input` 拒绝，什么都不做（schema 比不了，登录命令因此只会收到自己列出的方式）；进度 `{ url, code? }` 报登录链接（和设备码）；`signIn.input` 为 `authorizationCode` 时提问 `{ input: "authorizationCode" }`，回答 `{ code }` |
| `install` | `{}` | 10 分钟 | 装上登录要用的程序 |

```json
{
  "key": "claude",
  "spec": {
    "type": "claude",
    "title": "Claude",
    "resources": [{
      "name": "leavan",
      "values": [{"label": "5 小时", "value": "80%", "fraction": 0.8, "time": "2026-11-20T08:00:00.000Z"}],
      "buttons": [{"label": "移除", "action": "remove", "args": {"id": "a1"}, "confirm": "确定移除？"}]
    }],
    "signIn": {"installed": true, "installable": false, "input": "authorizationCode"}
  },
  "status": {}
}
```

## coda/card@1

会话向用户或上层 Agent 要的一个输入。复数名是 `cards`。由提出它的会话所在的后端持有；持有方可以按自己的表读穿给出，不另存。运行等它时，`coda/run@1` 的 `status.awaiting` 指向这条记录。卡片自己没有操作。

spec：

| 字段 | 含义 |
| --- | --- |
| `kind` | 卡片种类，如 `permission`、`form`、`workflow_task` |
| `title` | 一行标题 |
| `thread` | 提出它的会话，持有方给的 ID |
| `location` | 提出它的会话在哪台机器，给人看；本机的不写 |
| `answers` | 谁能答：`user` 只有用户，`any` 上层 Agent 也能代答 |
| `shown` | 代答的 Agent 要看的内容，对象；`answers` 为 `user` 时不写 |

spec 不带答案的 schema：答案的形状由卡片种类定，持有者在收到答案时校验。

status：

| 字段 | 含义 |
| --- | --- |
| `state` | `pending`、`submitting`、`answered`、`expired`、`unknown` |
| `holder` | `pending` 时在谁手上：`user`，或持有它的会话 ID（持有方给的） |
| `reason` | 到这个持有者手上的原因 |
| `note` | 说明 |
| `toldAlong` | `true`：持有它的会话还没被告知，下一条输入时才告诉它 |
| `setAside` | `true`：用户把它搁置了，仍在等，不再要人处理 |

`holder` 是字符串，不是 `{ kind, id }` 引用：镜像发布时会改写 status 里的引用，而持有者可能是别台的会话，本机不一定认得它的持有方。

```json
{
  "spec": {"kind": "workflow_task", "title": "确认发布", "thread": "t1", "answers": "any", "shown": {"text": "要发布 5.2.0 吗？"}},
  "status": {"state": "pending", "holder": "t1", "reason": "assigned", "toldAlong": true}
}
```

## coda/resource-grant@1

资源授权（Resource Grant）：持有机把一份资源的一项显式声明的能力授给一个经个人证书认证的根身份 `rootAuthor`。**授权正本只在持有机**（`resource.holder`），准入时由持有机按正本实时核验；调用都发给持有机上的这条记录。本包提供定义 `RESOURCE_GRANT_PROTOCOL`，它通过 `definitionProblem` 的全部检查，但**不在 `CORE_PROTOCOLS` 里**：由宿主实现之后自己登记，免得宿主还没装配就已经露出这个协议。

记录是持有机的授权簿：spec、status 都是空对象，不收别的键。

| 对象 | 含义 |
| --- | --- |
| `grantId` | 授权号：持有机首次授出时生成的不透明字符串（1–2048 个字符），之后查询、改范围、撤销都凭它定位。它不是幂等键：同一份授权多次改范围共用同一个 `grantId` |
| `requestId` | 调用方为每一次写操作各自生成的幂等键，就是调用信封的 `requestId`（1–2048 个字符），不写在写操作的输入里 |
| `resource` | `{ kind, id, holder }`：`kind` 是协议名（写法同定义的 `name`），或宿主原生模型服务的接口名（见下）；`id` 是资源记录的 ID，`holder` 是持有它、保存正本的机器（后端 ID）；都必填，不收别的键 |
| `subject` | 受让方，`{ kind: "rootAuthor", key }`：`key` 是 `ed25519:` 加 64 位小写十六进制；或 `{ kind: "group", key }`：`key` 是群 ID，`grp:` 加 32 位小写十六进制（见下）。都不收别的键 |
| Grant | `{ grantId, resource, subject, capability, conditions?, expiresAt?, state, createdAt, updatedAt, revokedAt?, display? }`，不收别的键 |

`resource.kind` 二选一，别的写法（含 `gemini-generate` 等其他接口名，以及大写或带 `@N` 的写法）都拒绝：

- **协议名**（`命名空间/名字@大版本`），能力由那份定义的 `resourceCapabilities`（原生调用）或 `friendCapabilities`（好友委托）声明；
- **原生模型接口名** `openai-completions`、`openai-responses`、`anthropic-messages`、`openai-speech`（6.104.0 起）之一（schema 里的 `modelKind`）：资源是宿主的一项模型服务，机主可按它的引用 `coda://<接口名>/<UUID>` 逐人授给好友。这时 `resource.id` 必须是那项服务的记录 ID，小写 UUID（8-4-4-4-12，同本仓其他 UUID），非 UUID、大写都拒绝；`list` 的筛选 `resource` 写了原生接口名又写了 `id`，`id` 也须是小写 UUID。这类资源没有协议定义，能力由宿主的模型服务组件声明（例如 `model-use`），本包不规定能力名与它的 `conditions`，持有机照样按宿主的声明核对。例：

```json
{"resource": {"kind": "openai-completions", "id": "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b", "holder": "9f0c0a9e-6d0b-4a4c-9a36-0c4b8ae7e0d1"},
 "subject": {"kind": "rootAuthor", "key": "ed25519:0a0a…0a"}, "capability": "model-use"}
```

**群作受让方**（6.94.0 起）目前只保证读得进、留得住，**不表示可以放行**：Grant（各操作的结果）与 `list` 的筛选收 `group`，`issue` 的输入仍只收 `rootAuthor`；准入时 `group` 的授权不匹配任何人，机主能查看、能撤销。先收下这种格式，是为了以后写过群授权的授权簿退回这一版时，整本仍读得出。比对受让方须先比 `kind` 再比 `key`；不认识的受让方单独显示，不让整页失败。

**兼容风险**：原生模型接口名是 6.66.0 新加的，其中 `openai-speech` 是 6.104.0 新加的。仍按旧 schema 校验授权簿的旧后端，读到一份原生模型授权就可能判整本授权簿不合法、整本加载失败（不只是那一份授权），具体行为以宿主的说明为准。

Grant 里：`capability` 是资源种类声明的一项能力名（写法同操作名）；`conditions` 按目标能力的声明由持有机核对（规则见下）；`expiresAt`、`createdAt`、`updatedAt`、`revokedAt` 是 Unix 毫秒时间戳，非负安全整数；`state` 是 `active`、`revoked`、`expired` 之一；`display` 是按受众裁剪的展示投影 `{ resourceTitle?, resourceKindTitle?, capabilityTitle?, scopeSummary? }`，只供显示，不作授权判断。

`conditions` 的规则，通用报文 schema 判不出，由持有机按目标能力核验，不合的拒绝：

- 目标能力**没声明** `conditions`：`issue`、`update-scope` 的输入与 Grant 都不能带 `conditions`；
- 目标能力**声明了** `conditions`：`issue` 的输入与完整的 Grant（`issue`、`update-scope`、`revoke`、`get`、`list`、`lookup-request` 返回的授权）都**必须**带 `conditions`，且合那项能力的 `conditions` schema；能力若允许不加具体限制，就在它自己的 schema 里收 `{}`；
- `update-scope` 的输入是局部更新：声明了 `conditions` 的能力也可以不写（原条件不变），写了就须合那份 schema。

| 操作 | 输入 | 结果 | 标记 |
| --- | --- | --- | --- |
| `issue` | `{ resource, subject, capability, conditions?, expiresAt? }` | Grant（含新生成的 `grantId`） | 写 |
| `update-scope` | `{ grantId, conditions?, expiresAt? }`：给了的换成新值，没给的不变 | 改后的 Grant | 写 |
| `revoke` | `{ grantId }` | 撤销后的 Grant，`state` 恒为 `revoked`（不会是 `active`、`expired`） | 写 |
| `get` | `{ grantId }` | Grant | `safe` |
| `list` | `{ resource?: { kind?, id? }, subject?, state?, limit?, cursor? }`，`limit` 为 1–100 | `{ grants, nextCursor? }` | `safe` |
| `lookup-request` | `{ requestId }`：原写请求的 `requestId` | 见下 | `safe` |

**写操作**（`issue`、`update-scope`、`revoke`）不标 `safe`、`idempotent`，是通用调用契约里「按持有机幂等保留窗口去重」的例外：持有机只在**幂等保留窗口**内按信封的 `requestId` 去重，返回该次写的结果。保留窗口只约束写重试与写去重，调用方的重发边界是：

- **自动重发**同一 `requestId` 的写请求，只限调用方能明确确认仍在持有机保留窗口内的短时连接重试（原路径、原 `requestId`），超窗一律禁止；
- **无法确认仍在窗口内**（进程重启、离线恢复、跨会话恢复，或已超过约定的窗口）就不得自动重发写请求，必须先凭原 `requestId` 调只读的 `lookup-request` 查回，按下面的结果处理。

**只读查回不受窗口限制**：回包丢失或结果待确认时，不论是否还在窗口内，都可以凭原 `requestId` 调 `lookup-request`。结果二选一：

- `{ status: "found", operation, outcome }`：持有机命中该次写，`operation` 是 `issue`、`update-scope`、`revoke` 之一，`outcome` 是 `{ result: Grant }` 或 `{ error: { code, message, retryable?, effects? } }`，直接采用并展示，不再重发；`operation` 为 `revoke` 时 `outcome.result` 同 `revoke` 的结果，`state` 恒为 `revoked`，撤销失败照样是 `{ error }`；
- `{ status: "not-found" }`：持有机明确查无（已过窗口被清除，或从未落账）。调用方停止自动重发，进入「结果无法确认」，请用户先核对目标的实际状态，再决定是否以新的 `requestId` 作为新的写操作重新发起。

持有机不可达时调用本身失败，不是 `not-found`：调用方保持「结果待确认」，保留原 `requestId`，稍后恢复可达再查，不借机重发写请求。

权限组只有只读的 `inspect`（`get`、`list`、`lookup-request`，标 `trial`）。写操作不进任何权限组，不对插件开放，只由机主入口或本人批准后执行。

## coda/share-receiver@1

好友分享给机主的东西，由收到通知的那台机器答。每台机器一条记录，只由宿主写，只答同一机主的机器；没有权限组，不对插件开放。本包提供定义 `SHARE_RECEIVER_PROTOCOL`，由宿主实现后自己登记，不在 `CORE_PROTOCOLS` 里。它只说有什么、还在不在，**不放行任何使用**：能不能用，由持有机按 `coda/resource-grant@1` 的正本判断。

spec 是空对象。status 是 `{ revision, until, holder: { root, cert } }`：`revision` 在收到的东西变化时增大，别的机器据此重新 `list`；`until` 是这条记录有效到何时（Unix 毫秒）；`holder` 是机主的个人根与它签给这台机器的证书，别的机器据此核对是不是同一机主。

| 操作 | 输入 | 结果 | 标记 |
| --- | --- | --- | --- |
| `list` | `{}` | `{ revision, shares }`，此刻有效的全部分享，不分页 | `safe` |
| `state` | `{ issuer, target }` | `{ state }`：`active` 有效；`stopped` 收到过，已停止或到期；`unknown` 从没见过 | `safe` |

`shares` 每项是 `{ issuer, target, kindTitle, symbol, title, machine, open, label?, agents, expiresAt? }`：`issuer` 是签发人的个人根公钥，`target` 同引用片段的 `target`，两者合起来认一样东西；`open` 说能不能打开界面，为 `true` 时必有按钮上的字 `label`；`agents` 说能不能在会话里 @ 给自己的 Agent 用；`expiresAt` 不写就是不到期。

status 与结果不封闭，以后可能加键，读的一方忽略不认识的；输入不收别的键。

## 对象地址

`@coda-console/protocol/address`（`address.mjs`，类型在 `address.d.mts`）读写对象地址，也读旧引用。和 `accord.mjs` 一样是纯函数、零依赖，页面可直接加载；返回的对象都深冻结。Swift 端按同一份向量逐字节对齐。目前后端与客户端还没有接上，写出来的仍是旧引用。

```text
coda://<发布者.模块>/<类型>/<ID>[?参数]
```

```js
import { parseAddress, formatAddress, appendParameters, decodeReference, recordOf } from '@coda-console/protocol/address';

const thread = parseAddress('coda://coda.session/thread/0f1e2d3c-4b5a-4978-8a6b-5c4d3e2f1a0b'); // 不合法给 null；要原因用 decodeAddress 或 addressProblem
formatAddress(thread); // 与原文逐字相同
recordOf(thread, 'coda/thread@1'); // { kind: 'coda/thread@1', id: '0f1e…' }
appendParameters(thread, [['mode', 'read only']]); // …?mode=read%20only，返回新对象
```

- **发布者.模块**：恰好两段，各 1–40 个字符，小写字母开头，只用小写字母、数字和「-」。宿主也写全，如 `coda.session`，没有短名。发布者 `coda` 只给宿主，插件的发布者由持有机按安装来源登记，插件不能自报。
- **类型**：对象是什么（Struct），不是它实现的协议（Trait），所以不带 `@N`。同一个对象可以实现几个协议，调用时另给协议。
- **ID**：1–200 个字母、数字、`.`、`_`、`-`，字母或数字开头，不含 `..`；UUID 须全小写，其余区分大小写。
- **参数**：`键=值`，用 `&` 分隔，至多 64 个；解码后键 1–128 字节，值至多 4096 字节、可以为空。除字母、数字和 `-._~` 外都写成大写的 `%XX`。不收控制符（C0、DEL、C1）与双向控制符。
- **只有一种写法**：`formatAddress(parseAddress(x)) === x`，不合就拒绝，不替人改写；整个地址至多 8192 字节。字符串相等就是地址相等。
- **只解码一次**：`%252F` 的值是三个字符 `%2F`。不要把解出的值再解一次，也不要拼回 URL。
- **不含 `#`**：消息锚点不是对象身份，写在外面一层的引用里：`<地址>#<锚点>`，只有 `coda.session/thread` 能带，用 `formatReference(address, anchor)` 写。

### 参数只追加

参数是对这次使用的限制，按原序保留，重复键也都留着。唯一的修改函数是 `appendParameters`，没有删除、替换、排序和去重；`parameterValues(address, key)` 给一个键的全部值。

`extendsAddress(child, parent)` 只说是不是同一对象、父的参数是不是子的前缀，不说权限大小。参数的意思由提供方定：全部限制同时成立，互相冲突就拒绝，不认识的键必须拒绝。裸地址谁都能重写，限制要靠核对票据里的地址，不能靠字符串本身。

### 旧引用

`decodeReference(text, { registered, knownHolder, protocolForPlural })` 新旧都收：先去首尾 ASCII 空白，authority 里有点的按新地址严格读，其余按旧引用读。旧引用的结果各栏分开：

| 栏 | 内容 |
| --- | --- |
| `original` | 去掉首尾空白后的原文 |
| `kind`、`id`、`protocol`、`interface` | 写明的种类与 ID，它是哪个协议或哪个模型接口。`kind` 可能是转义短名，不要显示给人 |
| `address` | 对象身份，不带参数；说不出就是 `null`，原因在 `unresolved` |
| `parameters` | 全部键值对，原序，含重复与空值 |
| `values` | 旧读法：每个键取最后一个非空值，`+` 读成空格 |
| `holder` | `coda+space://<机器>/…` 里的机器，只提示往哪走，不是身份 |
| `anchor` | 消息锚点 |

- 旧参数是选择，新参数是限制，两者不互转，所以 `address` 不带旧参数。遇到自己不处理的非空 `values` 要报错，不能只拿 `address` 继续。
- `values` 与 `parameters` 可能含 C1 与双向控制符：用之前拒收，或转义后再显示。
- 机器文件的旧链接 `coda://machines/<机器>?path=<绝对路径>` 继续走既有入口，路径不从 `values` 取：入口从原文按序取首个能解码、以 `/` 开头的 `path`，只解百分号，裸 `+` 就是 `+`。两者会不同：

  | 旧链接的参数 | 既有入口打开的文件 | `values` 里的 `path` |
  | --- | --- | --- |
  | `?path=%2Fa+b.md` | `/a+b.md` | `/a b.md` |
  | `?path=%2Fa.md&path=%2Fb.md` | `/a.md` | `/b.md` |
  | `?path=a.md&path=%2Fb+c.md&path=%2Fd.md` | `/b+c.md` | `/d.md` |

- `coda+space` 的机器须是 UUID，且 `knownHolder(机器)` 为真；不给 `knownHolder` 就一律拒绝。入口已知请求发往哪台时，还须与 `holder` 一致。
- 插件的旧记录只查 `registered(holder, protocol, id)`，不从协议名推导：`a/thing@1` 与 `a/thing@2` 可能是两家发布者的两个对象。`holder` 是引用里写明、已过 `knownHolder` 的机器，只能查那一台的登记；引用没写机器时是 `null`。查不到就是 `unresolved: 'registration'`。
- 插件定义里声明的[复数名](#复数名)由 `protocolForPlural(holder, plural)` 换成协议名（`holder` 同上），再照上一条查登记。内置别名、定位器（`plugin-views`、`shared-sessions`）、模型接口名与合法转义短名是保留种类名，优先于复数名，从不问这个回调；插件的 `plural` 不得与它们相同，持有机登记时应拒收。问回调之前，`coda+space` 的机器须先过 `knownHolder`。未命中复数名的未知种类（不给回调、它返回 `null` 或返回的不是插件协议名）仍先过 UUID 校验，非 UUID 报 `bad_id`，通过后才返回 `unresolved: 'unknown-kind'`。一个复数名在那台机器上对不上唯一的协议时应返回 `null`。
- 插件旧记录（经转义短名或复数名读出的）的 ID 与 `createRegistrations` 用同一套规则：1–200 个字母、数字、`.`、`_`、`-`，字母或数字开头，不含 `..`，区分大小写、原样保留；UUID 读时大小写都收、一律转小写，登记时须写小写。其余种类的旧引用仍只收 UUID（`shared-sessions` 除外）。
- `createRegistrations(holder, entries)` 核对一台机器的整份登记并给出这个查表函数，问别的机器一律给 `null`。一个地址只能出现一项，它的全部旧记录写在同一项里。
- 模型接口的旧引用没有 `address`（`unresolved: 'interface'`），只有持有机能解析。

`decodeScope(text)` 是**部分审计解析器**：只认得一部分票据范围串，供审计显示。返回 `null` 不说明票无效，返回非空也不能作为放行依据；验票永远逐字比较签过的字节。

### 内置类型

`BUILTIN_TYPES` 是下表的机器可读版，发布者都是 `coda`。旧模型接口不是协议名；只读别名是旧引用里的种类名，只读不写。

| 类型 | 现役 Trait | 旧模型接口 | 只读别名 |
| --- | --- | --- | --- |
| `coda.session/thread` | `coda/thread@1` | — | `threads` |
| `coda.session/external` | `coda/session@1` | — | `sessions` |
| `coda.agent/instance` | `coda/agent@1` | — | `agents` |
| `coda.agent/gateway`（已退役） | — | — | `agent-gateways`（`coda/agent-gateway@1`） |
| `coda.agent/sandbox` | `coda/agent-sandbox@1` | — | `agent-sandboxes` |
| `coda.agent/runtime` | `coda/agent-runtime@1` | — | — |
| `coda.agent/runtime-gateway` | `coda/agent-runtime-gateway@1` | — | — |
| `coda.agent/quota` | `coda/agent-quota@1` | — | — |
| `coda.model/source` | — | `openai-completions`、`openai-responses`、`anthropic-messages`、`openai-speech`、`gemini-generate` | — |
| `coda.model/receiver` | `coda/model-receiver@1` | — | — |
| `coda.workflow/workflow` | `coda/workflow@1`、`coda/workflow@2` | — | — |
| `coda.workflow/run` | `coda/workflow-run@1`、`coda/workflow-run@2` | — | `workflow-runs`（`coda/workflow-run@1`） |
| `coda.workflow/group` | `coda/group@1` | — | — |
| `coda.run/run` | `coda/run@1` | — | — |
| `coda.card/card` | `coda/card@1` | — | `cards` |
| `coda.project/project` | `coda/project@1` | — | `projects` |
| `coda.environment/environment` | `coda/work-environment@3` | — | — |
| `coda.environment/external` | `coda/environment@1` | — | — |
| `coda.machine/machine` | `coda/machine@1`、`coda/control@1`、`coda/macos@1`（仅 macOS） | — | `machines` |
| `coda.machine/inbox` | `coda/inbox@1` | — | — |
| `coda.plugin/shared` | `coda/shared-plugin@1` | — | — |
| `coda.resource/type` | `coda/resource@1` | — | `resource-types` |
| `coda.resource/sample` | `coda/resource-sample@1` | — | — |
| `coda.access/grant-book` | `coda/resource-grant@1` | — | — |
| `coda.access/share-receiver` | `coda/share-receiver@1` | — | — |
| `coda.composer/composer` | `coda/composer@1`，只限会话的输入框 | — | — |

这些类型的 ID 都是小写 UUID；机器、信箱、授权簿与两种接收簿用机器 ID。`recordOf(address, protocol)` 给出地址在某个协议下的记录 `{ kind, id }`；类型不实现这个协议，或 ID 不是小写 UUID（如 `coda://coda.session/thread/local`），都给 `null`。

下面这些没有地址，照旧在本机用 `(kind, id)` 调用。前四个协议列在 `UNADDRESSABLE`：

- `coda/plugin@1`：每台机器都有一条同名的。分享出去的插件用 `coda.plugin/shared`。
- `coda/accord@1`、`coda/usage@1`：每台都叫 `local`，也不是 `coda.machine/machine` 的记录。
- `coda/submission@1`：ID 由客户端随意给。
- 新会话草稿（`coda/composer@1` 的 `new:<目录 ID>`）：只在本机有效。

共用测试向量是 `vectors/address.json` 与 `vectors/address-failures.json`，说明见 [`vectors/README.md`](../vectors/README.md)。

## Accord 身份的显示

`@coda-console/protocol/accord`（`accord.mjs`，类型在 `accord.d.mts`）是 Accord 公钥 `author`（`ed25519:<64 位小写十六进制>`）怎样给人看的唯一实现：Coda 的 Swift 客户端与后端、各插件都与它逐位一致，不各写一份。纯函数，零依赖，只用标准 JS（`Uint8Array`、`BigInt`），不 import 任何 `node:*` 模块、不用 `Buffer`，Node 与浏览器（WKWebView）的原生 ESM 都能直接加载。`test/accord.test.mjs` 守着这一点。

| 函数 | 约定 |
| --- | --- |
| `isAuthor(value)` | 是不是合法的 `author` |
| `parseAuthor(author)` | 合法给 32 字节 `Uint8Array`，否则 `null` |
| `shortAuthor(author)` | 合法给 `ed25519:` 后的前 8 位十六进制，否则 `''` |
| `nicknameOf(input)` | 公钥拼出的昵称；`input` 是 32 字节 `Uint8Array` 或 `author`。非 32 字节的 `Uint8Array` 抛 `TypeError`；非合法 `author` 或别的值给 `''`；拼不出 2 个字符给 `''` |
| `tailOf(input)` | 公钥按大端无符号整数写成的十进制，左补 `0` 到 78 位；输入规则同 `nicknameOf` |
| `accordIdentity(author)` | `{ author, key, short, name, tail, tag }`，`tag` 是 `tail` 的末 4 位；非法给 `null` |
| `identityTitle(author, fallback = '')` | 有昵称给 `name #tag`，没有昵称给 `short`，非法给 `fallback` |
| `disambiguateTails(entries, { minDigits = 4 })` | `entries` 是 `{ stem, tail }` 的数组或可迭代对象，返回等长的尾号后缀数组；`minDigits` 不是正整数抛 `RangeError` |
| `identityTitles(authors, { minDigits = 4 })` | 一组 `author`（可迭代，去重，只收合法的）到标题的 `Map`；有昵称的按昵称为主干消歧，没有昵称的给 `short` |
| `identiconPattern(input)` | 5×5 水平轴对称的布尔网格（`grid[r][c] === grid[r][4 - c]`），亮格 8 到 18 个；`input` 是 `Uint8Array`（按字节）、合法 `author`（按公钥）或别的文字（按字符码，空值当空串） |

**昵称**：公钥从第 0 字节最高位起每 7 位一组，至多读 36 组（最后 4 比特不读）。组的值 `v` 小于 78 是字母 `a` 起的第 `v % 26` 个，小于 88 是数字 `v - 78`；88 到 127 在昵称已有 2 个以上字符时结束，否则跳过这一组。读完后不足 2 个字符就没有昵称。

**撞号消歧**（`disambiguateTails`）：每项的后缀至少 `minDigits` 位；同一个非空 `stem` 下，与另一个**尾号不同**的项比较，两者从最右位向左的公共后缀有 `same` 位，这一项就至少取 `same + 1` 位（不超过它自己的位数）；完整尾号相同的项是同一个人，不互相加位，不会死循环。`tail` 不是非空的纯数字、或 `stem` 为空时不参与比较；`tail` 不是纯数字的项给 `''`。

**头像网格**：种子取字节的 FNV-1a，再用 mulberry32 取数，每次取数按 `draw >>> (行 * 3 + 列)` 读左 3 列并镜像，亮格数不在 8 到 18 就接着取下一个数。

共用测试向量 `vectors/accord.json` 随包导出（`@coda-console/protocol/vectors/accord.json`），Swift 的 `AccordChecks.swift`、后端与插件的测试直接引用它对齐，键如下：

- `identities`：每项 `{ hex, author, short, name, tail, tag, title }`，含全 0、全 `ff`、拼不出昵称与昵称到 36 个字符等边界；
- `invalidAuthors`：都不是合法 `author` 的字符串；
- `disambiguate`：每项 `{ name, minDigits, entries, suffixes }`；
- `identityTitles`：每项 `{ name, minDigits, authors, titles }`，用真实的 32 字节公钥构造同昵称、末 4 位十进制相同的撞号；`titles` 的键按 `Map` 的顺序；
- `identicons`：每项 `{ kind, input, rows }`，`rows` 是 5 行 0/1 字符串（1 是亮格），`kind` 为 `author` 或 `text`（非公钥的回退输入）。

## 版本

- 协议名里的大版本是协议自己的版本，和 npm 包版本、插件清单的 v2 独立。
- 同一大版本只加可选字段和新操作；改含义、删字段或删操作就升大版本。新旧版本可并存，插件在 `contributes.protocolImplementations` 里声明实现哪个。
- 复数名同一大版本内不可改。
- 3.0.0 删除了 `executor`、`execution` 两个旧协议与 `@coda-console/protocol/executor`，是不兼容变更；不提供旧格式兼容代码。
