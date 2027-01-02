# Coda 自带协议

插件可以用 Coda 自带的协议读会话、目录、机器、插件和用量，也可以往输入框里添字、告诉 Agent 用户刚做了什么。这一页列出能用的每一样：传什么、返回什么、要声明哪个权限、从哪个 API Level 起。

> **都在试行。** 这一页的协议以后可能改，不在兼容承诺里。没有它们插件也能用的，写在清单的 `optionalUses`（API Level 13 起）里：旧版 Coda 上插件照常装、照常开，只是用不了这一项。写在 `uses` 里是「必须有」：用户的 Coda 没有这一项，插件就不能用。

<!-- 生成：总览 -->

这一页的签名、权限和字段从 Coda 的协议定义生成，不要直接改。

| 协议 | 是什么 | 权限组 | 能做什么 | API Level |
| --- | --- | --- | --- | --- |
| `coda/thread@1` | 会话 | `read` | 查看你的会话：标题、所在目录、用的 Agent 与是否归档 | 1 |
| `coda/thread@1` | 会话 | `workspace` | 查看会话的工作目录、上传目录与所在项目 | 1 |
| `coda/thread@1` | 会话 | `changes` | 查看会话里改了哪些文件和完整改动内容 | 1 |
| `coda/thread@1` | 会话 | `append-draft` | 往会话的输入框末尾追加文字 | 1 |
| `coda/thread@1` | 会话 | `tell` | 告诉会话里的 Agent 发生了什么 | 115 |
| `coda/thread@1` | 会话 | `wake` | 主动叫醒会话里的 Agent（会花额度） | 115 |
| `coda/thread@1` | 会话 | `workflows` | 查看会话能发起的流程，以及它们在这个会话里的设置 | 1 |
| `coda/project@1` | 目录 | `read` | 查看目录名与分支 | 1 |
| `coda/project@1` | 目录 | `repository-identity` | 查看目录对应的仓库标识 | 47 |
| `coda/composer@1` | 输入框 | `read` | 查看输入框里选的模式与参数 | 1 |
| `coda/machine@1` | 机器 | `read` | 查看空间里的机器 | 9 |
| `coda/plugin@1` | 插件 | `read` | 查看这台机器装了哪些插件 | 1 |
| `coda/macos@1` | macOS | `read` | 查看本机的 macOS 版本 | 101 |
| `coda/usage@1` | 用量 | `read` | 查看本机的 Token 用量统计 | 4 |
| `coda/usage@1` | 用量 | `report` | 登记本机插件产生的模型用量 | 70 |
| `coda/agent-quota@1` | Agent 额度 | `read` | 查看各台 Agent 账号的额度 | 25 |

<!-- 生成结束 -->

## 先认识几个词

- **协议**：一类东西的约定，名字像 `coda/thread@1`，`@1` 是大版本。它说清这类东西有哪些字段、能对它做什么。
- **记录**：协议下的一个具体东西，如某一个会话。用 `{ kind, id }` 指它：`kind` 是协议名，`id` 是它的 ID。它有两部分内容：`spec` 是它是什么，`status` 是它现在怎样。
- **操作**：对一条记录能问的事、能做的事，如告诉这个会话的 Agent 一句话。
- **权限组**：一个协议的能力分成几组，插件在清单里按组声明，用户安装时看得到。没声明的用不了。
- **API Level**：Coda 对插件开放的能力每变一次，这个整数加一。「API Level 115 起」就是 115 和更新的 Coda 才有。它只说这一项什么时候出现；后来加的字段在签名里看不出，如 `wake` 的 `key` 是 116 才有的。

## 怎么调用

### 在清单里声明

清单是插件目录里的 `package.json`。在最外层写协议名和要用的权限组。下面「三种用法」里的例子，这一份就够：

```json
{
  "uses": { "coda/project@1": ["read"] },
  "optionalUses": { "coda/thread@1": ["read", "workspace", "tell"] }
}
```

### 三种用法

| 要做什么 | 用哪个方法 | 例子 |
| --- | --- | --- |
| 读记录 | `get` 读一条，`list` 读全部，`watch` 先给现有的、再给每次变化 | `await coda.get({ kind: 'coda/thread@1', id })` |
| 只读查询 | `query(记录, 操作, 输入)` | `await coda.query({ kind: 'coda/thread@1', id }, 'workspace')` |
| 做事 | `call(记录, 操作, 输入)` | `await coda.call({ kind: 'coda/thread@1', id }, 'tell', { text })` |

下面每个操作都写明是查询还是做事。用反了会被拒绝。

`get` 没找到时是 `null`。读到的每条记录长这样：

```ts
{
  id: string
  owner: string     // 哪台机器的，机器 ID
  location: string  // 那台机器的名字
  local: boolean    // 是不是这台机器自己的
  plugin: string    // 谁写的；这一页的都是 'coda'
  spec: object      // 各协议不同，见下
  status: object    // 各协议不同，见下
  version: string   // 内容变了它就变，不能比大小
}
```

`watch` 交给你的函数的是 `{ type, id, entry }`：`type` 是 `'ADDED'`、`'MODIFIED'` 或 `'DELETED'`，`entry` 是上面这样的一条。不看了就调它返回的 `dispose()`。

```js
const sessions = await coda.list('coda/thread@1');
const mine = await coda.list('coda/thread@1', { scope: 'local' });          // 只要这台机器的
const watching = await coda.watch('coda/thread@1', ({ type, id, entry }) => {
  if (type !== 'DELETED') console.log(id, entry.status.title);
}, { id });                                                                 // 只看这一条；不写就是全部
watching.dispose();                                                         // 不看了
```

### 页面里和后台模块里

插件有两处能写代码：**页面**是用户看到的网页（清单的 `contributes.views`），**后台模块**在 Coda 所在的机器上运行（清单的 `main`，导出 `activate(coda)`）。方法名和写法一样，不同在：

| | 页面 | 后台模块 |
| --- | --- | --- |
| `coda` 从哪来 | 全局的，直接用 | `activate(coda)` 的参数 |
| 什么时候在跑 | 页面开着的时候 | 不用开着页面 |
| 旁边的会话 | `coda.session`，没有就是 `null` | 从打开的页面拿：`view.context.session` |
| 问哪台机器 | 页面所在的那台；`coda.machines` 里还有别的时，最后多传一个 `{ machine }` 选 | 按记录的 ID 自动找到 |
| `list`、`watch` 能看到 | 只有 `coda.machines` 里那几台的 | 这台的，加上共享到空间里的别台的 |
| 读流 | `fetch('coda-view://record/<协议名>/<ID>/streams/<流名>')` | `coda.openStream(记录, 流名)` |

后台模块的 TypeScript 类型在 [`plugin.d.mts`](https://github.com/coda-console/coda-protocol/blob/main/plugin.d.mts)：`import type { Coda } from '@coda-console/protocol/types'`。

访客是用户请来用这台机器的人。他们打开的页面里，这一页的查询和做事都不能直接用，会得到 `forbidden`；要 `tell`、`wake`、`withdraw`，就发消息给后台模块，由它来做。

### 没成的时候

方法会抛错。看 `error.code` 知道为什么，看 `error.effects` 知道做没做：`'none'` 是什么也没做，`'some'` 是做了一部分，`'unknown'` 是说不准，没带下面说的 `{ id }` 就别直接重试。

| `code` | 多半是 |
| --- | --- |
| `forbidden` | 清单里没声明这个权限组 |
| `not_found` | 没有这条记录，或这个版本的 Coda 没有这个操作 |
| `invalid_input` | 传的内容不合下面写的格式，或用 `call` 去做只读查询 |
| `unsupported` | 用 `query` 去做事 |
| `idempotency_conflict` | 同一个编号换了内容：下面说的 `id`，或记用量的 `changeKey` |

做事的操作要能放心重试，就在最后多传一个 `{ id }`，编号自己定、每件事一个。编号和内容都一样就算同一次，不会做两次，得到的是第一次的结果。那次调用结束后 7 天内保证如此，更久不保证。不传时每次都算新的：

```js
await coda.call({ kind: 'coda/thread@1', id: session }, 'wake', { text }, { id: `deploy-${number}` });
```

### 下面的签名怎么读

写法接近 TypeScript。字段名后有 `?` 是可以没有，`//` 后面是限制和说明。操作后的括号空着，就是不用传内容。要传的内容只收列出来的字段，多传别的会被拒绝；能多传的，说明里会写。

文字里不能有 NUL 字符（`\0`），只有会话操作里的 `key` 例外。字数用 JavaScript 的 `length` 数最稳：有几处一个表情算两个字。

## 会话 `coda/thread@1`

一条记录是用户和 Agent 的一个会话，ID 是会话 ID。可以读它的标题和状态，看它在哪里工作、改了什么，也可以给它的 Agent 递话。

### 告诉 Agent：用 `tell` 还是 `wake`

Agent 看不见用户在插件里做了什么。做完一件它该知道的事，就说一句：

| | `tell` | `wake` |
| --- | --- | --- |
| 什么时候用 | **默认用它**：让 Agent 知道就行 | 要 Agent 马上处理，如发布失败要它去查 |
| Agent 什么时候读到 | 跟着会话的下一条消息；用户在输入框上方看得到，也可以提前交给它 | 立刻。Agent 正忙时：页面里叫的会尽量插进它正在做的事，后台模块叫的等它做完这一轮 |
| 花不花额度 | 不会因此多跑一轮 | **会花用户的额度** |

- **连续操作停稳了再说。** 拖滑块、翻页这类，停下来再说一次，每次带同一个 `key`：还没交给 Agent 的旧话会被换掉。留下的是最后送到的那句，所以要等上一句有了结果，再说下一句。
- **同一个 `key` 只有一件事。** `tell` 和 `wake` 共用：后说的整个换掉前一句，连同要不要叫醒 Agent。每个插件、每个会话各算各的。
- **`wake` 带 `key` 从 API Level 116 起。** 在 115 上带了会得到 `invalid_input`，这句也没有说到。
- **还没交给 Agent 的，用户能在 App 里删掉**（API Level 116 起），删掉就是撤回了。
- **用第三人称写用户做了什么**，如「用户暂停了自动发布」。Coda 会在前面标上插件名。
- **不写密钥，也不写带参数的网址**：这句话会留在会话里，收回了也不保证抹掉。
- **先看旁边有没有会话。** 会话侧栏里的页面旁边才有会话；单独打开的页面和浮窗没有，这时 `coda.session` 是 `null`，要说给哪个会话，得另外知道它的 ID。
- **别让插件和 Agent 互相叫醒。** Agent 自己引起的变化不要再 `wake`。
- 返回 `{ told: false }` 是会话已经归档，这句没有说到。
- 插件在那个会话的目录里没有启用时，`tell`、`wake` 和下面的 `withdraw`、`delivery` 都会得到 `not_found`。

### 例子：一个部署看板

三个文件放进一个目录就是完整的插件。页面里用户暂停发布、调实例数时 `tell`，点「让 Agent 看报错」时 `wake`；后台模块发布完，成了 `tell`，没成 `wake`。

清单 `package.json`：

```json
{
  "name": "deploy-board",
  "displayName": "部署看板",
  "version": "1.0.0",
  "engines": { "coda": 13 },
  "main": "main.mjs",
  "optionalUses": { "coda/thread@1": ["tell", "wake"] },
  "contributes": {
    "views": [{ "id": "board", "title": "部署看板", "entry": "view/board.html", "in": ["side"] }]
  }
}
```

`engines.coda` 是插件要的最低 API Level。写 13，是因为 `optionalUses` 从 13 起才有。`tell`、`wake` 写在 `optionalUses` 里，所以不用写到 115：更早的 Coda 上看板照常能用，只是告诉不了 Agent。

侧栏页面 `view/board.html`：

```html
<!doctype html>
<meta charset="utf-8">
<p><button id="pause">暂停自动发布</button></p>
<p>实例数 <input id="replicas" type="range" min="1" max="10" value="2"></p>
<p><button id="look">让 Agent 看报错</button></p>
<p><button id="deploy">发布</button></p>
<script type="module">
  const $ = id => document.getElementById(id);

  // 告诉会话 session 的 Agent，回答说到没有。旁边没有会话、Coda 太旧时说不到，页面照常能用。
  async function say(session, operation, input) {
    if (!session) return false;
    try {
      const { told } = await coda.call({ kind: 'coda/thread@1', id: session }, operation, input);
      return told;
    } catch (error) {
      console.warn(`没有告诉 Agent：${error.message}`);
      return false;
    }
  }

  // 让 Agent 知道就行：tell。
  $('pause').onclick = () => say(coda.session, 'tell', { text: '用户在部署看板里暂停了自动发布。' });

  // 连续操作：停稳半秒再说，用同一个 key，只留一句。
  // 留下的是最后送到的那句，所以等上一句说完再说下一句，免得先说的后到。
  let timer, last = Promise.resolve();
  $('replicas').oninput = event => {
    const session = coda.session, count = event.target.value;
    clearTimeout(timer);
    timer = setTimeout(() => {
      last = last.then(() => say(session, 'tell', { key: 'replicas', text: `用户把实例数调成了 ${count}。` }));
    }, 500);
  };

  // 用户要 Agent 现在就动手：wake。
  $('look').onclick = () => say(coda.session, 'wake', { text: '用户想请你看一下最近一次发布的报错。' });

  // 要很久的事交给后台模块，页面关了也会做完。
  $('deploy').onclick = () => coda.postMessage({ type: 'deploy' });
</script>
```

后台模块 `main.mjs`：

```js
// 换成你自己的发布。
async function deploy() {
  return { ok: false, reason: '健康检查没有通过' };
}

export function activate(coda) {
  async function say(session, operation, input) {
    if (!session) return;
    try {
      await coda.call({ kind: 'coda/thread@1', id: session }, operation, input);
    } catch (error) {
      console.warn(`没有告诉 Agent：${error.message}`);
    }
  }

  coda.views.register('board', {
    open(view) {
      let session = view.context.session;
      view.onContext(context => { session = context.session; }); // 用户在侧栏换了会话
      view.onMessage(async message => {
        if (message?.type !== 'deploy') return;
        const asked = session; // 记住从哪个会话发起的，发布完再告诉它
        const { ok, reason } = await deploy();
        if (ok) await say(asked, 'tell', { text: '用户发起的发布已经完成。' });
        else await say(asked, 'wake', { text: `用户发起的发布失败了：${reason}。` });
      });
    },
  });
}
```

### 反悔，和查到哪了

说的时候带了 `key`，之后就能用同一个 `key` 收回它，或查它到哪了（API Level 116 起）：

- 用户撤销了刚才做的事，那句不该再给 Agent：用 `withdraw` 收回。
- 要在页面上显示那句到哪了：用 `delivery` 查。

声明了 `tell` 或 `wake` 任一组，这两个都能用。下面是页面里的例子，部署看板那份清单就够：用户写了批注就告诉 Agent，删了就收回，批注旁显示到哪了。

```js
// note 是一条批注：{ id, page, text, session }。session 是写它时的 coda.session，是 null 就别调下面这些。
const at = note => ({ kind: 'coda/thread@1', id: note.session });
const keyOf = note => `note-${note.id}`; // 每条批注一个 key

// 写了批注：说一句。等它有了结果，再收回、再查。text 连前面的话至多 4000 字，太长要先截短。
async function added(note) {
  await coda.call(at(note), 'tell', { key: keyOf(note), text: `用户在第 ${note.page} 页写了批注：${note.text}` });
}

// 删了批注：收回那句。收不回，就再告诉 Agent 批注删了。
async function removed(note) {
  const { withdrawn } = await coda.call(at(note), 'withdraw', { key: keyOf(note) });
  if (!withdrawn) await coda.call(at(note), 'tell', { key: keyOf(note), text: `用户删掉了第 ${note.page} 页的批注。` });
}

// 在批注旁的元素 label 里显示那句到哪了。
const words = { waiting: '等待中', delivered: '已交给 Agent', withdrawn: '已撤回' };
async function show(note, label) {
  const { state } = await coda.query(at(note), 'delivery', { key: keyOf(note) });
  label.textContent = words[state] ?? '';
}
```

- **状态变了不会通知插件。** 要用时查一次，如打开页面时、用户回到页面时。
- `'waiting'` 包括正在交的路上，这时收不回。Agent 闲着时 `wake` 一说就在路上，多半收不回。
- `'delivered'` 是 Agent 拿到了，不是它处理完了。
- 撤回后再用同一个 `key` 说，是新的一件，`delivery` 说的是新的这件。要是还传了 `{ id }`，每次说、每次撤都换一个：用旧的只会得到上次的结果，什么也不做。
- 后台模块正在处理某个会话的 Agent 发来的调用时，用 `delivery` 查别台机器上的会话会得到 `forbidden`。
- 115 上没有这两个操作，会得到 `not_found`。插件离了它们不能用的，把清单的 `engines.coda` 写成 116：更早的 Coda 就不会装上它。

<!-- 生成：coda/thread@1 da3fc6d2 -->

### 权限组 `read`：查看你的会话：标题、所在目录、用的 Agent 与是否归档

在清单里写 `"coda/thread@1": ["read"]`，API Level 1 起。

**读记录**（`get`、`list`、`watch`，API Level 1 起），记录里有：

```ts
// 只合一种：有 project；或有 environment、workspace
spec: {
  project?: string
  environment?: string
  workspace?: string
  parent?: { kind: string; id: string }
}
status: {
  title?: string
  archived?: boolean
  familyArchived?: boolean
  agent?: string
  lastTurn?: string | null
}
```

### 权限组 `workspace`：查看会话的工作目录、上传目录与所在项目

在清单里写 `"coda/thread@1": ["workspace"]`，API Level 1 起。

**`workspace`**（只读查询，用 `query`，API Level 1 起）：会话在哪个目录、哪里工作：工作目录的状态（准备中、就绪、失败、已不在），就绪时给路径；多仓环境就绪时另给各仓的目录名：入口仓排第一，目录名是 self，其余按目录名排；会话可用本机上传目录时另给它的绝对路径。

```ts
workspace(): {
  path: string | null
  project: { id: string; name: string }
  state: 'preparing' | 'ready' | 'failed' | 'gone'
  members?: string[]
  uploadsPath?: string
}
```

### 权限组 `changes`：查看会话里改了哪些文件和完整改动内容

在清单里写 `"coda/thread@1": ["changes"]`，API Level 1 起。

**`changes`**（只读查询，用 `query`，API Level 1 起）：会话在它的工作树里改了什么：自起点提交以来的每个文件与增删行数。

```ts
changes(): {
  available: boolean
  kind: string
  base?: { ref: string | null; commit: string }
  files?: unknown[]
  count?: number
  additions?: number
  deletions?: number
}
```

**流 `diff`**（读一串字节，API Level 1 起），参数：

```ts
diff: {
  path?: string  // 只要这一个文件的：changes 的 files 里列出的完整路径，别的会被拒绝；不能为空
}
```

### 权限组 `append-draft`：往会话的输入框末尾追加文字

在清单里写 `"coda/thread@1": ["append-draft"]`，API Level 1 起。

**`append-draft`**（做事，用 `call`，API Level 1 起）：往会话输入框的草稿末尾追加一段文字，不发出去。草稿里已有文字时用空格隔开，line 为 true 就另起一行。加完后整份草稿不能超过 100000 字。

```ts
append-draft(input: {
  text: string  // 不能为空
  line?: boolean
}): {}
```

### 权限组 `tell`：告诉会话里的 Agent 发生了什么

在清单里写 `"coda/thread@1": ["tell"]`，API Level 115 起。

**`tell`**（做事，用 `call`，API Level 115 起）：告诉会话里的 Agent 发生了什么。不叫醒它，跟着会话的下一条消息一起给它。同一个 key 只留最新、还没给出去的那条，与 wake 共用。told 为 false 是会话已归档，没有告诉。

```ts
tell(input: {
  text: string  // 不能全是空白；1–4000 字
  key?: string  // 1–80 字
}): { told: boolean }
```

**`withdraw`**（做事，用 `call`，API Level 116 起）：收回还没交给 Agent 的一句话。是自己用这个 key 说的，tell 和 wake 说的都行；收回后 Agent 不会读到，也不会为它开工。withdrawn 说这句现在是不是撤回了的：之前就撤回的也是 true；已经交给 Agent、正在交的路上、从没说过的是 false。会话归档后，还在等的收不回，也是 false。

```ts
withdraw(input: {
  key: string  // 1–80 字
}): { withdrawn: boolean }
```

**`delivery`**（只读查询，用 `query`，API Level 116 起）：查自己用这个 key 最近说的那句到哪了：waiting 还没交到 Agent，delivered 已交给 Agent，withdrawn 已撤回（用户删掉的也是），从没说过是 null。

```ts
delivery(input: {
  key: string  // 1–80 字
}): { state: 'waiting' | 'delivered' | 'withdrawn' | null }
```

### 权限组 `wake`：主动叫醒会话里的 Agent（会花额度）

在清单里写 `"coda/thread@1": ["wake"]`，API Level 115 起。

**`wake`**（做事，用 `call`，API Level 115 起）：告诉会话里的 Agent 一件事，并叫它马上处理，会花用户的额度。同一个 key 只留最新、还没给出去的那条，与 tell 共用。told 为 false 是会话已归档，没有叫醒。

```ts
wake(input: {
  text: string  // 不能全是空白；1–4000 字
  key?: string  // 1–80 字
}): { told: boolean }
```

**`withdraw`**（做事，用 `call`，API Level 116 起）：收回还没交给 Agent 的一句话。是自己用这个 key 说的，tell 和 wake 说的都行；收回后 Agent 不会读到，也不会为它开工。withdrawn 说这句现在是不是撤回了的：之前就撤回的也是 true；已经交给 Agent、正在交的路上、从没说过的是 false。会话归档后，还在等的收不回，也是 false。

```ts
withdraw(input: {
  key: string  // 1–80 字
}): { withdrawn: boolean }
```

**`delivery`**（只读查询，用 `query`，API Level 116 起）：查自己用这个 key 最近说的那句到哪了：waiting 还没交到 Agent，delivered 已交给 Agent，withdrawn 已撤回（用户删掉的也是），从没说过是 null。

```ts
delivery(input: {
  key: string  // 1–80 字
}): { state: 'waiting' | 'delivered' | 'withdrawn' | null }
```

### 权限组 `workflows`：查看会话能发起的流程，以及它们在这个会话里的设置

在清单里写 `"coda/thread@1": ["workflows"]`，API Level 1 起。

**`workflows`**（只读查询，用 `query`，API Level 1 起）：会话所在目录里能发起的流程，与它们在这个会话里的设置；目录自己的流程读不出时 error 说原因。

```ts
workflows(): {
  project: string
  workflows: {
    id: string
    // 只合一种：有 error；或有 name、inputs、mergedOnly、manual
    spec: {
      workflow: string  // 流程的文件名，不带 .bpmn
      project: string  // 会话所在目录的 ID，同外层的 project
      plugin?: string
      capability?: true
      name?: string
      inputs?: { [name: string]: {
        type: 'string' | 'boolean' | 'number' | 'branch' | 'agent'
        label?: string
        description?: string
        required?: boolean
        defaultFrom?: 'session.branch' | 'session.agent'
        default?: string | number | boolean
      } }
      mergedOnly?: boolean
      manual?: boolean
      joins?: {
        hook: string
        name?: string
        detail?: string
        default: boolean
        order?: number
        inputs?: { id: string; label: string }[]
      }[]
      startedBy?: string[]
      key?: string
      autoRun?: string
      lifecycle?: true
      error?: string  // 读不出来时为什么；这时没有 name 等其他说明
      schedule?: { cycle: string; once: boolean }
    }
    plugin?: { id: string; name: string }
    settings?: WorkflowSettings
  }[]
  sources: { 'session.branch'?: string; 'session.agent'?: AgentChoice }  // 所在会话此刻给得出的来源
  error?: string
}

// 一个 Agent 组合：哪个 Agent，和用它开会话时的起始设置
type AgentChoice = {
  agent: string
  model?: string
  effort?: string
  mode?: string
  options?: { [name: string]: boolean | string }  // 每个值 1–200 字
}

type WorkflowSettings = {
  enabled?: {
    value: boolean
    source: 'session' | 'environment' | 'plugin' | 'template'
  }
  inputs: {
    name: string
    type: 'string' | 'boolean' | 'number' | 'branch' | 'agent'
    label?: string
    description?: string
    required?: boolean
    defaultFrom?: 'session.branch' | 'session.agent'
    default?: string | number | boolean
    // 没给值时从哪里取：写定的值，或所在会话的一个来源
    rule?: {
      value: string | number | boolean | AgentChoice  // 给一个输入的值，按声明的类型；至多 16384 字
    } | { from: 'session.branch' | 'session.agent' }
    source: 'session' | 'environment' | 'template'
    value: string | number | boolean | AgentChoice | null  // 一次运行实际用的值；没有给的 agent 输入是 null；至多 16384 字
  }[]
}
```

**`environment-workflows`**（只读查询，用 `query`，API Level 114 起）：会话所在环境里能发起的流程，每条说出自哪个环境的哪个实例，与它们在这个会话里的设置；仓里的流程读不出时 error 说原因。

```ts
environment-workflows(): {
  environment: { id: string; name: string }
  workflows: {
    id: string
    // 只合一种：有 error；或有 name、inputs、mergedOnly、manual
    spec: {
      environment: string  // 流程出自哪个环境
      workflow: string  // 流程的文件名，不带 .bpmn
      instance?: string  // 定义出自这个环境里的哪个实例：仓实例或插件实例。同名流程靠它区分
      project?: string  // 流程所在目录的 ID，没有就省略
      plugin?: string
      capability?: true
      name?: string
      inputs?: { [name: string]: {
        type: 'string' | 'boolean' | 'number' | 'branch' | 'agent'
        label?: string
        description?: string
        required?: boolean
        defaultFrom?: 'session.branch' | 'session.agent'
        default?: string | number | boolean
      } }
      mergedOnly?: boolean
      manual?: boolean
      joins?: {
        hook: string
        name?: string
        detail?: string
        default: boolean
        order?: number
        inputs?: { id: string; label: string }[]
      }[]
      startedBy?: string[]
      schedule?: { cycle: string }  // 流程写的 timeCycle：只是挂定时时给出的建议周期，不排期
      key?: string
      autoRun?: string
      lifecycle?: true
      error?: string  // 读不出来时为什么；这时没有 name 等其他说明
    }
    plugin?: { id: string; name: string }
    settings?: WorkflowSettings
  }[]
  sources: { 'session.branch'?: string; 'session.agent'?: AgentChoice }  // 所在会话此刻给得出的来源
  error?: string
}

// AgentChoice、WorkflowSettings 见上面
```

<!-- 生成结束 -->

### 会话的字段怎么看

- `spec.project` 是会话所在目录的 ID，可以拿去读 `coda/project@1`。
- `spec.environment`、`spec.workspace` 是在环境的工作区里开的会话才有的。环境是一套插件、仓库和设置的组合，工作区是照它开出来的一份工作目录。**这种会话插件现在还读不到**：`get` 是 `null`，`list` 里没有，每个查询（包括 `environment-workflows` 和 `delivery`）和流 `diff` 都是 `not_found`，它旁边也不一定打得开插件的页面。只有已经知道它的 ID 时，`append-draft`、`tell`、`wake`、`withdraw` 能用。
- `spec.parent` 是派出这个会话的会话，没有就不是派出来的。
- `status.archived` 是它自己归档了没有，`familyArchived` 是最上层的那个会话归档了没有。界面上的「已归档」看后一个。
- `status.lastTurn` 是最近做完的一轮的 ID。它变了，就是 Agent 又做完了一轮。
- 别台机器的会话只有标题和 `archived`，`spec` 是空的。
- `workspace` 只在 `state` 为 `'ready'` 时给 `path`；`members` 是各仓库的目录名，只有目录配了几个仓库一起工作时才有；说明里的「多仓环境」指这种目录，不是上面说的环境的工作区。
- 说明里有的地方把目录叫「项目」，`workspace` 返回的 `project` 也是它，都是 `coda/project@1` 的一条记录。
- 有的会话有自己单独的工作目录，也就是说明里的「工作树」。没有、还没准备好或已经不在时，`changes` 的 `available` 是 `false`，流 `diff` 是 `not_found`。`files` 每项是 `{ path, status, additions, deletions, binary? }`。
- 流 `diff` 是全部改动的原文，和 `git diff` 的输出一样。
- 读流程用哪个查询：平时用 `workflows`；还要知道环境的名字、每条流程出自哪个实例时，用 `environment-workflows`（API Level 114 起）。两个列出的流程和设置一样，同名的都只列一条。
- 流程是写在仓库或插件里的自动化步骤。`manual` 为 `true` 的，用户可以手动发起；`startedBy` 是能触发它的事件；`mergedOnly` 是只跑已经合并的提交；`joins` 是它挂在别的流程的哪一步上。`settings` 是在这个会话里的设置，`source` 说每个值从哪来。

清单里要声明 `"coda/thread@1": ["changes"]`：

```js
// 页面里读一个文件的改动
const url = `coda-view://record/coda/thread@1/${coda.session}/streams/diff?path=${encodeURIComponent(path)}`;
const text = await (await fetch(url)).text();

// 后台模块里读全部改动
const response = await coda.openStream({ kind: 'coda/thread@1', id: session }, 'diff');
const all = await response.text();
```

## 目录 `coda/project@1`

一条记录是用户在这台机器上加进 Coda 的一个目录，ID 是目录 ID。只有这台机器的，不给目录在磁盘上的路径。

<!-- 生成：coda/project@1 b68490b6 -->

### 权限组 `read`：查看目录名与分支

在清单里写 `"coda/project@1": ["read"]`，API Level 1 起。

**读记录**（`get`、`list`、`watch`，API Level 1 起），记录里有：

```ts
spec: {
  name: string
  provider?: 'path' | 'empty'
  tags?: string[]
  disabledPlugins?: string[]
}
status: {}
```

**`branches`**（只读查询，用 `query`，API Level 1 起）：这个目录的分支：默认分支在前，其余按最近提交排；第一次读时 pending，读不出时 error 说原因。

```ts
branches(): {
  branches: string[]
  default: string
  pending?: boolean
  error?: string
}
```

### 权限组 `repository-identity`：查看目录对应的仓库标识

在清单里写 `"coda/project@1": ["repository-identity"]`，API Level 47 起。

**`repository-identity`**（只读查询，用 `query`，API Level 47 起）：这个目录的工作副本 origin 指向的仓库标识（host/owner/repo），不含地址原文、用户信息、凭据与本机路径；没有 origin、不是 Git 或认不出来时为 null。

```ts
repository-identity(): { identity: null | string }
```

<!-- 生成结束 -->

- `provider` 为 `'path'` 是机器上已有的目录，`'empty'` 是 Coda 新建的空目录。
- `tags`、`disabledPlugins` 已经不用，总是空的。
- `branches` 的 `pending` 为 `true` 是第一次还在读，过一会儿再问。
- 仓库标识形如 `github.com/owner/repo`。它在各台机器上都一样，适合用来认出同一个仓库。

## 输入框 `coda/composer@1`

一条记录是一个输入框里选的模式和参数，读不到用户正在打的字。会话的输入框，ID 就是会话 ID；还没开始的新任务，ID 是 `new:<目录 ID>`。没用过模式的输入框没有记录，`get` 得到 `null`。只有这台机器的。

<!-- 生成：coda/composer@1 7f0a717e -->

### 权限组 `read`：查看输入框里选的模式与参数

在清单里写 `"coda/composer@1": ["read"]`，API Level 1 起。

**读记录**（`get`、`list`、`watch`，API Level 1 起），记录里有：

```ts
// 只合一种：有 thread；或有 project
spec: {
  thread?: string
  project?: string
  modes: { mode: string; values: object }[]
}
status: {
  compactions?: number  // 默认 0
  modes: {
    mode: string
    sent: number
    changedSinceSent: boolean
    presets: { [name: string]: { name: unknown; values: object[] }[] }
    edited?: string[]  // 不重复
  }[]
}
```

<!-- 生成结束 -->

- `mode` 写成 `插件/模式`，如 `my-plugin/plan`；`values` 是用户给这个模式填的参数。
- `sent` 是 Agent 现在记得的内容里，有几条消息带着这个模式。Agent 压缩上下文后从 0 重新数，`compactions` 加 1。
- `changedSinceSent` 为 `true`，是参数和上次发出时不一样了。`edited` 是用户改过的参数名。

## 机器 `coda/machine@1`

一条记录是空间里的一台机器，ID 是机器 ID。空间是用户连在一起的几台机器，别台的也读得到。

<!-- 生成：coda/machine@1 4c83f2ab -->

### 权限组 `read`：查看空间里的机器

在清单里写 `"coda/machine@1": ["read"]`，API Level 9 起。

**读记录**（`get`、`list`、`watch`，API Level 9 起），记录里有：

```ts
spec: {
  name: string
  platform?: string
  arch?: string
  form?: string
  model?: string
  os?: string
  chroot?: string
  release?: string
  apiLevel?: number
  channel?: string
  capabilities?: string[]
  notes?: string
  observedAt?: string
  summary?: string
  delegationKey?: string
}
status: {
  conditions: object[]
  heardAt?: number | null
  fields: { name: string; value: string }[]
  offline: boolean
}
```

<!-- 生成结束 -->

- `form` 是形态：`mac`、`linux` 或 `android`。`chroot` 只有安卓设备有，是 Coda 所在的那个 Linux 系统。
- `release` 是那台的 Coda 版本，`channel` 是更新通道：`stable` 或 `preview`。`capabilities` 是它能做什么，`notes` 是用户给它写的说明，`summary` 是一句话的概括。
- `fields` 是已经排好、可以直接显示的名称和值。`conditions` 是它报告的状况，每项有 `type`（哪一种）、`status`（`'True'`、`'False'` 或 `'Unknown'`）和 `message`（给人看的说明）。
- `offline` 为 `true` 是太久没收到那台的消息。`heardAt` 是最近一次收到的时刻（毫秒），这台自己没有。
- `delegationKey` 供 Coda 自己用。

## 插件 `coda/plugin@1`

一条记录是这台机器装的一个插件，ID 是插件 ID。只有这台机器的。

<!-- 生成：coda/plugin@1 c6733f68 -->

### 权限组 `read`：查看这台机器装了哪些插件

在清单里写 `"coda/plugin@1": ["read"]`，API Level 1 起。

**读记录**（`get`、`list`、`watch`，API Level 1 起），记录里有：

```ts
spec: {
  name: string
  version: string
  source: {
    kind: 'builtin' | 'npm' | 'git' | 'local'
    package?: string
    version?: string
    repo?: string
    root?: string
    path?: string
    ref?: string
    commit?: string
  }
}
status: {
  state: 'ready' | 'fetching' | 'incompatible' | 'failed'
  error?: string
  tags?: string[]
  skills?: string[]
  disabledSkills?: string[]
  tools?: {
    name: string
    state: 'ok' | 'missing' | 'outdated' | 'broken'
    path?: string
    version?: string
    minimum?: string
    source?: 'setting' | 'find'
    reason?: string
    since?: string
    installable: boolean
    hint?: string
  }[]
}
```

<!-- 生成结束 -->

- `source.kind` 是从哪装的：`'builtin'` 是 Coda 自带的，`'local'` 是用户指到本机的一个目录。其余字段看来源，没有的不给。
- `state`：`'ready'` 能用，`'fetching'` 正在取，`'incompatible'` 和这台的 Coda 合不上，`'failed'` 没取到；原因在 `error`。
- `tools` 是它依赖的外部程序在这台机器上的情况。`tags` 已经不用，总是空的。

## macOS `coda/macos@1`

Mac 上有一条记录，ID 是这台机器的 ID，说 macOS 的版本，如 `27.0`。别的系统上没有记录。只有这台机器的。

<!-- 生成：coda/macos@1 b153aef7 -->

### 权限组 `read`：查看本机的 macOS 版本

在清单里写 `"coda/macos@1": ["read"]`，API Level 101 起。

**读记录**（`get`、`list`、`watch`，API Level 101 起），记录里有：

```ts
spec: { version?: string }
status: {}
```

<!-- 生成结束 -->

- 刚启动还没读到版本时，没有 `version`。

## 用量 `coda/usage@1`

这台机器上用掉的 Token。只有一条记录，ID 固定是 `local`；数字用 `buckets` 读。插件自己调了模型，用 `report` 记进来。

<!-- 生成：coda/usage@1 9046f52a -->

### 权限组 `read`：查看本机的 Token 用量统计

在清单里写 `"coda/usage@1": ["read"]`，API Level 4 起。

**读记录**（`get`、`list`、`watch`，API Level 4 起），记录里有：

```ts
spec: { bucketMs: number; capabilities?: { [name: string]: boolean } }
status: { settlementSeq: number; receiptSeq: number }
```

**`buckets`**（只读查询，用 `query`，API Level 4 起）：按时间读 Token 用量，每 10 分钟、每个人、每个 Agent、每个模型一行，新的在前。超过 limit 行时 truncated 为 true。from 不能大于 to，一次最多 90 天。scope 不写是 agent：会话的。app 是插件的，每行带插件 ID（app）；没署名的模型服务调用也在这里，app 是 coda。friend 是好友用本机模型服务的，person 是那位好友，别的 scope 都不含它，它也不算进任何人的用量；spec.capabilities.friendScope 为 true 才有。scope 为 app 或 friend 时不能写 agent。

```ts
buckets(input: {
  from: number  // 整数；0–Number.MAX_SAFE_INTEGER
  to: number  // 整数；0–Number.MAX_SAFE_INTEGER
  person?: string  // 空字符串是这台机器的机主，还没有可以对外说的身份；至多 200 字
  scope?: 'agent' | 'app' | 'friend'
  agent?: string  // 不能全是空白；1–100 字
  service?: string  // 不能全是空白；1–200 字
  asked?: string  // 不能全是空白；1–200 字
  served?: string  // 不能全是空白；1–200 字
  model?: string  // 不能全是空白；1–200 字
  limit?: number  // 整数；1–500
}): {
  buckets: {
    start: number
    person: string  // 空字符串是这台机器的机主，还没有可以对外说的身份
    app?: string
    agent: string
    service: string | null
    asked: string | null
    served: string | null
    model?: string
    input: number
    output: number
    cacheRead: number
    cacheWrite: number
    turns: number
    reportedTurns: number
  }[]
  truncated: boolean
}
```

**`receipts`**（只读查询，用 `query`，API Level 70 起）：读访客对自己用量签过名的回执，每份只给最新的一版。还有更多时 more 为 true。from 不能大于 to。

```ts
receipts(input: {
  from?: number  // 整数；0–Number.MAX_SAFE_INTEGER
  to?: number  // 整数；0–Number.MAX_SAFE_INTEGER
  author?: string  // 格式 ^ed25519:[0-9a-f]{64}$
  after?: string  // 上一次给的 nextCursor，不能自己写；1–1000 字
  limit?: number  // 整数；1–200
}): {
  receipts: {
    author: string
    kind: 'coda/resource-usage'
    id: string  // 1–256 字
    version: number
    audience: ['public']
    body: object
    sig: string
  }[]
  more: boolean
  nextCursor: string | null
}
```

**流 `live`**（读一串帧：ndjson，一行一个 JSON 对象，API Level 118 起）：本机的用量有了动静就转达，只给本机的调用方。Coda 不合并、不换算，怎么合由读的一方按 Agent 接入协议的「实时用量」做。第一帧 `{ type: "snapshot", at, buckets, sessions }` 是全部：buckets 是已入账的行，字段与查询 buckets 一样（不写 scope 的那一种）；sessions 是有一轮在跑、或有没交出的用量的会话，每项 `{ key, person, agent, model, running, said, counted? }`，key 只在这条流里有用，不是会话 ID，model 是用量没写型号时记在哪个型号名下，said 是 Agent 最后一次说的 `{ at, usage }` 或 null，at 是收到的时刻，usage 是原话，counted 是说完 said 之后已经入账的几份原话，按先后排，没有就没有这一项；没入账的就是 said.usage 减去 counted 里的每一份。之后 `{ type: "session", at, key, person, agent, model, running, said, counted? }` 是一个会话变了，给整份；running 是 false 且 said 是 null 的，以后不再提。person 与查询 buckets 的一样，空字符串是这台机器的机主，还没有可以对外说的身份；打开时是这样的，这条流就一直这样说，机主后来有了身份，要重新打开才说。`{ type: "counted", at, key, usage, buckets }` 是一份用量刚入账：usage 是原话，没报或不合格式的是 null，buckets 是动到的行现在的值，按 start、person、agent、service、asked、served、model 整行覆盖；它一定在 Agent 接着补报的那条 session 之前，不再为它另发 session。读得慢、落下太多的，读完手上的会再收到一份 snapshot，替换此前的一切。空行是心跳，每 30 秒一个。snapshot 是一行，行数多时会超过 1 MiB，读的时候把 maxBytes 放大。

```ts
live: {
  from: string  // 毫秒时间戳，只给 start 不早于它的行；不能早于 49 小时前；格式 ^[0-9]{1,15}$
}
```

### 权限组 `report`：登记本机插件产生的模型用量

在清单里写 `"coda/usage@1": ["report"]`，API Level 70 起。

**`report`**（做事，用 `call`，API Level 70 起）：登记这个插件自己调模型用掉的 Token，记在这个插件名下。同一个 changeKey 只记一次，重复登记时 recorded 为 false；换了内容会被拒绝。模型必须写：只写 model，或写 service、asked、served 中的至少一样，两种不能混着写。四项 Token 不能全是 0。

```ts
report(input: {
  changeKey: string  // 1–200 字
  at?: number  // 不写就是现在，不能晚于 9999 年；整数；0–Number.MAX_SAFE_INTEGER
  person?: string  // 空字符串，或机主、这台机器认识的访客的公钥；至多 200 字
  service?: string  // 不能全是空白；1–200 字
  asked?: string  // 不能全是空白；1–200 字
  served?: string  // 不能全是空白；1–200 字
  model?: string  // 不能全是空白；1–200 字
  input: number  // 整数；0–Number.MAX_SAFE_INTEGER
  output: number  // 整数；0–Number.MAX_SAFE_INTEGER
  cacheRead?: number  // 整数；0–Number.MAX_SAFE_INTEGER
  cacheWrite?: number  // 整数；0–Number.MAX_SAFE_INTEGER
}): { recorded: boolean; bucketStart: number }
```

<!-- 生成结束 -->

- 时刻都是毫秒时间戳。`buckets` 取起点在 `from` 到 `to` 之间的，含 `from`、不含 `to`；不写 `limit` 是 500 行。
- `scope` 不写或 `'agent'` 是 Agent 用掉的；`'app'` 是插件自己记进来的，这时每行多一个 `app`，是插件 ID。先看 `spec.capabilities.bucketScope` 为 `true` 再用它。
- 四项 Token：`input` 不含缓存，`output`，`cacheRead` 是读缓存，`cacheWrite` 是写缓存。`turns` 是轮数，`reportedTurns` 是其中报了用量的轮数。失败的轮次和 Agent 在一轮之外自己接着干的活只算 Token，不算轮数。
- Agent 说了 Token 是什么时候用掉的，就记在那 10 分钟，没说的记在一轮结束时。所以过去时段的数之后还可能变大，别把它当定值存下来。
- 模型说三样：`service` 是哪个模型服务，`asked` 是请求的型号，`served` 是实际跑的型号，不知道的是 `null`。只有一个名字、分不清是哪样的，写在 `model` 里。
- `person` 是给谁用的，用那个人的公钥表示，形如 `ed25519:` 加 64 位小写十六进制；空字符串是这台机器的机主，机器还没有人认领，机主没有可以对外说的身份。用 `person: ''` 查，得到的就是这些行；机器认领以后，机主的行用机主的公钥表示。流 `live` 打开时机主还是空字符串的，这条流就一直这样说，重新打开才换成公钥。
- 要跟着看，用流 `live`（API Level 118 起），不用反复查 `buckets`：有用量入账就发 `counted`，带上动到的行现在的值，整行替换，不要相加。断了就重新打开，从新的快照开始。
- 还没入账的在会话的 `said` 里，是 Agent 的原话，Coda 不替你加。要算进去，照 Agent 接入协议的「实时用量」把 `said.usage` 换成行，再减去会话的 `counted` 里的每一份；收到 `counted` 帧，就把它的 `usage`（不是 `null` 时）添到这个会话的 `counted` 末尾。同一个会话的 `counted` 帧一定在 Agent 接着补报的那条之前。
- `live` 只在本机打开：好友、访客是 `forbidden`，插件在处理函数里替他们打开也是。
- 没人读 `live` 时，Coda 不为它查库、不计时。`said` 只在内存里，不进会话列表，不同步到别的机器，进程或连接没了就丢。
- `receipts` 的 `body` 是访客签过名的用量，`sig` 是签名。
- `report` 的 `changeKey` 由插件定，每次用量一个。重试时用同一个，不会重复记。同一个 10 分钟里，同一个人、同一个模型的每项 Token 加起来不能超过 `Number.MAX_SAFE_INTEGER`。
- `status` 里的两个数变了，是有了新的用量要核对；一般插件不用看。

清单里要声明 `"coda/usage@1": ["read", "report"]`，`report` 记用量，`read` 读回来：

```js
// 后台模块：记一次自己调模型的用量，再读最近一小时的
const usage = { kind: 'coda/usage@1', id: 'local' };
await coda.call(usage, 'report', { changeKey: 'summary-42', model: 'my-model', input: 1200, output: 300 });
const now = Date.now();
const { buckets } = await coda.query(usage, 'buckets', { from: now - 3_600_000, to: now, scope: 'app' });
```

声明了 `"coda/usage@1": ["read"]` 就能跟着看最近两天的：

```js
// 后台模块：跟着看最近 48 小时入账的用量，和有几个会话在跑
const live = await coda.openStream({ kind: 'coda/usage@1', id: 'local' }, 'live', { search: `?from=${Date.now() - 48 * 3_600_000}` });
const cells = new Map(), running = new Set();
for await (const frame of coda.frames.read(live.body, { maxBytes: 16 * 1024 * 1024 })) {
  if (frame.type === 'snapshot') { cells.clear(); running.clear(); }
  for (const row of frame.buckets ?? []) cells.set(JSON.stringify([row.start, row.person, row.agent, row.service, row.asked, row.served, row.model]), row);
  for (const session of frame.sessions ?? (frame.type === 'session' ? [frame] : [])) running[session.running ? 'add' : 'delete'](session.key);
}
```

## Agent 额度 `coda/agent-quota@1`

一条记录是一台机器上一个 Agent 账号的额度，由 Agent 报给 Coda。空间里别台的也读得到。

<!-- 生成：coda/agent-quota@1 6f1cad9b -->

### 权限组 `read`：查看各台 Agent 账号的额度

在清单里写 `"coda/agent-quota@1": ["read"]`，API Level 25 起。

**读记录**（`get`、`list`、`watch`，API Level 25 起），记录里有：

```ts
spec: {
  plugin: string
  resourceType: string  // 1–256 字
  accountId: string  // 1–128 字
  // 每个名字 1–64 字
  windows: { [name: string]: {
    label: string  // 1–64 字
    usedFraction: number  // 0–1
    resetsAt: string
  } }
  observedAt: string
}
status: {}
```

<!-- 生成结束 -->

- `plugin` 是提供这个 Agent 的插件，`accountId` 是哪个账号，`resourceType` 是哪一类额度。
- `windows` 是各个额度窗口，如 5 小时的、7 天的：`usedFraction` 是已用的比例，`resetsAt` 是什么时候恢复（ISO 时间）。
- `observedAt` 是这些数上次变化的时刻，不是上次核对的时刻。
