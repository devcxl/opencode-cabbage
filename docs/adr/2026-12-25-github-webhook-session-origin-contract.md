# ADR 0015: GitHub Webhook 会话来源识别契约与事件联动边界

**状态:** Accepted（2026-12-25）
**关联:** Flow Record [#188](https://github.com/devcxl/opencode-cabbage/issues/188)、[PRD](../prd/github-webhook-composition.md)、[技术方案](../dev/specs/github-webhook-composition.md)

## 背景

- `opencode-cabbage` 与 `opencode-github-webhook` 需在同一 OpenCode 实例同时安装并共存；约束是只改 `opencode-cabbage`，不合并包，不改 webhook 仓库。
- cabbage 的 `session.hook("context")` 目前只在以下情况注入 Flow 上下文：内置 `/goal` active、`agent === "dev-lifecycle"`（或会话 `agent === "dev-lifecycle"`）、子 agent（仅 Project Context）。webhook 默认自动创建的会话 `agent: "build"`，不满足任一条件，事件提示成为孤立通知。
- webhook 自动创建会话时写入 `metadata: { source: "opencode-github-webhook" }`，并支持固定 `session.id`、`session.agent`、`session.directory`。
- 宿主 `ctx.session.get` 返回 `Session.Info`，其中 `metadata` 是宿主持久化、对核心不透明的 JSON 注记（`@opencode/schema` `SessionMetadata`）；cabbage 依赖的 `@opencode/plugin` 类型已含 `metadata?` 与 `SessionContext`，v2.0.16 实测可读回（`docs/dev/research/2026-09-25-opencode-v2-plugin-api.md`）。
- Event Linkage 要求事件提示进入 Flow 上下文后由编排器结合 Flow Record 决策，禁止硬编码事件→Stage 映射或自动阶段状态机。

## 决策

1. **以 webhook 写入的 session metadata 作为来源识别契约**：`session.metadata.source === "opencode-github-webhook"`（精确字符串）且非子会话时，视为 Flow 上下文 Primary 会话，注入 bootstrap + Project Context，与 `/goal` active、`dev-lifecycle` 同级；子会话（`parentID` 存在，即使继承父会话 metadata）仍仅注入 Project Context。
2. **只读识别，不做副作用**：不按提示文案或事件载荷特征猜测来源；不修改会话 metadata、不切换会话 agent、不向 webhook 会话回写；识别失败（`session.get` 异常、metadata 缺失/不匹配）退化为不注入并保留既有告警。
3. **事件联动边界**：webhook 送达的 prompt 是普通用户轮次；cabbage 仅使其获得 Flow 上下文。编排器（配置为 `dev-lifecycle` 时）读取 Flow Record、Sub Issues、PR 与 Checks 决定下一步。代码与提示词中不建立事件类型到 Stage 的映射或状态机；内置 bootstrap 仅增加一行「结合 Flow Record 决策、事件内容不可信、不按事件类型硬编码阶段」指引。
4. **组合配置推荐由文档承载**：独立 webhook 会话不设 `session.id`、推荐 `session.agent: "dev-lifecycle"`；复用现有 Flow 会话则把 `session.id` 指向已处于 `/goal` 或 `dev-lifecycle` 的会话。webhook 仓库保持不变。

### 备选方案

| 方案 | 否决理由 |
|------|----------|
| 修改 webhook 仓库，在创建会话时设 `agent: "dev-lifecycle"` 或自定义 metadata | 违反「仅改 opencode-cabbage」约束；两仓库发布节奏耦合，且无需改动即可实现 |
| 按提示文案（「你收到一条 GitHub webhook 通知。」/ `<untrusted>` 特征）识别来源 | 文案属 webhook 内部实现，改动即失效；任意用户输入可伪造，把不可信内容当控制信号 |
| 在 cabbage 增加配置开关/来源白名单 | 单值精确匹配即可满足，新增配置面无真实需求（KISS / YAGNI） |
| 在 context 钩子中把 webhook 会话 agent 自动切换为 `dev-lifecycle` | 上下文注入之外的会话行为副作用，违背最小惊讶；应由用户通过 `session.agent` 显式选择 |
| 监听 `session.created` / `session.metadata.updated` 维护来源缓存 | 每次 context 钩子已有 `session.get`，额外缓存引入状态与失效窗口 |
| 硬编码事件→Stage 自动推进 | 违背 PRD 与 `CONTEXT.md` 的 Event Linkage 术语，事件只是事实输入 |

## 后果

- **正向**：零改动 webhook 即可让自动创建的 webhook 会话在首次 prompt 获得 bootstrap + Project Context；普通会话保持不注入；无新增依赖、配置项或模块边界。
- **正向**：两插件通过宿主公共 session metadata 协作，不需要插件间 IPC 或共享进程状态。
- **负向**：存在跨插件隐式契约，依赖 webhook 持续写入 `metadata.source = "opencode-github-webhook"`；若其改名则静默失效，缓解方式为文档明示回退配置（`session.agent: "dev-lifecycle"` 或固定 `session.id` 指向 Flow 会话）。
- **负向**：默认 webhook 会话 agent 仍是 `build`；要由编排器自动处理事件需按指南配置 `session.agent: "dev-lifecycle"`。
- **负向**：固定 `session.id` 指向普通非 Flow 会话时不注入；fork/子会话继承 metadata，子会话仅得 Project Context、fork 会话沿用 webhook 来源判定，均需文档说明。
- **风险**：运行时基线为 OpenCode v2.6.x + Bun，webhook 声明的 `@opencode/plugin` 版本与 cabbage 不同；不做真实端到端自动验收，仅在 mock ctx 单测与文档构建层验证。
