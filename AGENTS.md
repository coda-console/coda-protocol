# Coda 协议仓约定

本仓维护 `@coda-console/protocol`：核心协议与插件清单的 JSON Schema、通用校验器、TypeScript 类型声明、共用测试向量，以及随包公开文档（`docs/`、`vectors/`、`client/`）。
随包规范的正本留在本仓维护，不复制到 `coda-env`；`coda-env` 的 `docs/` 只编目与引用。

## 本地验证

- 提交前跑 `npm test`，必须全部通过。
- 每版由 `check` 挂点跑 `.coda/workflows/protocol-check.bpmn`：稳定面对照 `origin/main` 只增不减、本仓 BPMN 合方言、schema 与向量、类型声明测试；全量测试与 npm 打包演练只在 PR CI 里跑。
- 改动涉及稳定 API 面（`stable/`）时，对照 PR 目标分支跑 `node scripts/stable-grows.mjs <目标分支提交>`（CI 的 `check.yml` 会跑）；打包检查用 `node scripts/publish-npm.mjs --dry-run`。
- 根 `AGENTS.md` 不在 `package.json` 的 `files` 白名单里，不进 npm 包。

## 改协议时

先核对现有协议、权限组与接收方。核心协议、页面桥和 `stable/` 等封闭契约扩面须接收方先行，并由维护者预批。日常不加业务专用桥或路由、不跨归属读写。多仓开发按改动查 `self/.coda/construction-rules.md`，独立检出见 [Coda 开发边界](https://github.com/coda-console/coda-env/blob/main/.coda/construction-rules.md)。
