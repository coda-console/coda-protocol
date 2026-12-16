# Coda 协议仓约定

本仓维护 `@coda-console/protocol`：核心协议与插件清单的 JSON Schema、通用校验器、TypeScript 类型声明、共用测试向量，以及随包公开文档（`docs/`、`vectors/`、`client/`）。
随包规范的正本留在本仓维护，不复制到 `coda-env`；`coda-env` 的 `docs/` 只编目与引用。

## 本地验证

- 提交前跑 `npm test`，必须全部通过。
- 块评审前和 PR 评审前，Coda 自动跑挂在 `check` 上的 `.coda/workflows/protocol-check.bpmn`：稳定面对照 `origin/main` 只增不减、本仓 BPMN 合方言、schema 与向量、类型声明测试；全量测试与 npm 打包演练只在 PR CI 里跑。
- 改动涉及稳定 API 面（`stable/`）时，对照 PR 目标分支跑 `node scripts/stable-grows.mjs <目标分支提交>`（CI 的 `check.yml` 会跑）；打包检查用 `node scripts/publish-npm.mjs --dry-run`。
- 根 `AGENTS.md` 不在 `package.json` 的 `files` 白名单里，不进 npm 包。

## 架构演进与日常开发守则

- 开工五问：① 哪个提供方实现？② 走哪个协议的记录或操作？③ 谁是持有机？④ 当前走哪个已上线搭桥入口？⑤ 将来在哪个里程碑替换哪层薄接缝？
- 日常功能 PR 五项纪律：`base-business-words`、业务 `http-routes`、无预算主库 `storage-columns`、`api-surface` 下业务专用 `window.coda.*` 条目均零新增；`cross-owner-refs`、`cross-owner-writes` 零上升，`cross-owner-methods`、`cross-owner-schema` 保持 0（插件页面走既有 `window.coda` 授权桥与 `coda-view://record/…`）。协议封闭契约（核心协议、`window.coda` 成员、`stable/` 等）扩面须走接收方先行与里程碑预批，不在日常 PR 里顺手加。
- 多仓环境开发时先查 `self/.coda/construction-rules.md` 的单点状态牌与五类需求合法搭桥入口；单仓独立开发按本段执行，正本见 [coda-env 施工活路牌](https://github.com/coda-console/coda-env/blob/main/.coda/construction-rules.md)。
