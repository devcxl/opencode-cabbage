# PRD: 与 opencode-github-webhook 组合兼容与事件联动

**状态:** Approved（用户确认需求基线）
**Flow Record:** [#188 github-webhook-composition](https://github.com/devcxl/opencode-cabbage/issues/188)
**日期:** 2026-12-25

## 概述

让 `opencode-cabbage` 与伴随插件 `opencode-github-webhook` 在同一 OpenCode 实例中同时安装、无冲突共存，并使 GitHub webhook 事件提示自动进入 cabbage 的 Flow 上下文，由编排器结合 Flow Record 当前状态决定下一步。

## 背景与现状

- `opencode-github-webhook` 是独立的轻量 OpenCode v2 插件：接收 GitHub 事件（默认转发通道，可选 HTTP 入口），格式化为 prompt 发送到目标 session。它自动创建/复用 session（创建时带 `metadata.source = "opencode-github-webhook"`，默认 `agent: "build"`，可配 `session.agent` / 固定 `session.id`）。
- `opencode-cabbage` 是 OpenCode v2 全流程开发插件：注册 7 个 `/flow-*` 命令、8 个 flow skills、4 个 core agents，并通过 session context hook 在 `/goal` 激活、`agent === "dev-lifecycle"` 或子 agent 时注入 bootstrap + Project Context。
- 当前问题：两插件虽无直接命名冲突，但 webhook 默认自动创建的 `build` 会话不会获得 cabbage 工作流上下文，收到的事件提示只是一条孤立通知；同时缺少共存验证与组合配置指引。

## 关键决策（需求澄清结论）

| 决策点 | 结论 |
|--------|------|
| 融入目标 | 不合并为单包；两插件同时安装、组合兼容 |
| 组合语义 | 共存无冲突 + 自动事件联动 |
| 联动边界 | 事件提示进 Flow 上下文，由编排器结合 Flow Record 决策下一步；不硬编码事件→Stage 映射 |
| 改动落点 | 仅改 `opencode-cabbage`；`opencode-github-webhook` 仓库不改 |
| 运行时基线 | 现有环境：OpenCode v2.6.x + Bun；两插件依赖与安装方式不变；差异记为已知限制并文档说明 |
| 验证与交付 | cabbage 单测（mock ctx harness）+ 组合配置文档 + 术语同步；不做真实端到端自动验收 |

## 用户故事

- 作为同时使用两个插件的开发者，我希望在同一条 `opencode.json` 中同时启用 `opencode-cabbage` 与 `opencode-github-webhook`，两者互不干扰。
- 作为使用 Flow 的开发者，我希望 CI 完成、PR 审查等 GitHub 事件通过 webhook 自动送达我当前推进 Flow 的会话，并带有工作流上下文，让编排器结合 Flow Record 继续推进，而不是收到一条没有上下文的孤立通知。
- 作为维护者，我希望仓库边界清晰：本次只改 `opencode-cabbage`，有自动测试与文档覆盖组合使用方式并防止回归。

## In Scope

1. **共存兼容**
   - 两插件同时加载时，cabbage 的命令/skills/agents 注册与 permission/shell/session hooks 正常工作，不受 webhook 插件影响；webhook 的转发通道、可选 HTTP 入口与队列行为不受 cabbage 影响。
   - 针对共存场景补充验证测试。

2. **事件提示进入 Flow 上下文**
   - webhook 通知会话能够在不修改 webhook 仓库的前提下进入 cabbage 工作流上下文（bootstrap + Project Context），由编排器结合 Flow Record 当前状态决定下一步；具体接入机制（如识别 webhook 来源 metadata 或推荐 session 配置）在 design 阶段确定。
   - 不引入事件→Stage 硬编码映射或自动跨阶段状态机。

3. **组合配置与文档**
   - 双插件 `opencode.json` 配置示例。
   - 推荐 session 配置（自动创建会话进入 Flow 上下文的方式，或复用正在推进 Flow 的 `session.id`）。
   - 事件订阅示例（如 `workflow_run.completed`、`pull_request` / `pull_request_review` 等）与"事件提示→Flow 上下文→编排器决策"联动说明。
   - 运行时基线与已知限制（OpenCode v2.6.x + Bun、webhook 依赖 `@opencode/plugin` 2.0.30、本地路径安装等）。

4. **术语同步**
   - 根 `CONTEXT.md` 补充确认的领域术语与关系。

## Out of Scope

- 不合并仓库或包，不搬迁 webhook 代码到 cabbage。
- 不修改 `opencode-github-webhook` 仓库（依赖版本、提示文案、配置项均不变）。
- 不硬编码事件→Stage 自动流转，不建设新的流程状态机。
- 不改变任一插件既有非目标（webhook 不向 GitHub 写回；cabbage 不自建 goal 循环等）。
- 不做真实 OpenCode 端到端自动验收（保持 mock ctx 单测；真实环境冒烟可选、不计入门禁）。

## 验收标准

- [ ] 共存：模拟同一宿主上下文同时加载两插件时，cabbage 注册项（commands/skills/agents）与 hooks 正常且无冲突/覆盖；相关单测通过。
- [ ] 事件提示进入 Flow 上下文：按组合配置指引使用时，webhook 通知会话在首次 prompt 即获得 bootstrap + Project Context 注入；普通会话（非 goal、非 `dev-lifecycle`、非子 agent、非 webhook 通知会话）保持不注入。
- [ ] 联动说明与实现一致：文档说明编排器如何结合 Flow Record 决策下一步，代码中不存在事件→Stage 硬编码映射。
- [ ] 组合安装与配置指引文档合入 `docs/`，包含双插件配置示例、推荐 session 配置、事件订阅示例与已知限制。
- [ ] 根 `CONTEXT.md` 补充相关术语。
- [ ] 全量 CI 通过：`npm run typecheck`、`npm run verify:permissions`、`npm test`、`npm run test:pack`、`npm run docs:build`。
