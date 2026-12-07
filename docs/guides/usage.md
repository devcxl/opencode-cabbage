# 使用指南

本文档介绍 `opencode-cabbage` v3 的手动命令与 `@dev-lifecycle` 自动编排用法。

## 两种工作模式

- **手动模式**：按需逐步执行 `/flow-setup → /flow-requirements → /flow-design → /flow-tasks → /flow-code → /flow-review → /flow-release`。
- **自动模式**：需求确认后输入 `@dev-lifecycle`（配合 OpenCode 原生 `/goal <目标>` 开启无人值守续跑；支持 `/goal pause|resume|clear`）。自动流终点为 PR 合并与独立验收，不包含手动发布。

## 命令一览

### `/flow-setup` — 初始化
探测 `gh auth`、仓库默认分支与 `.github/workflows/`，逐项确认技术栈无关的 `## Project Profile`（建议 `test command` 带 `{testPaths}` 占位符）并写入根 `AGENTS.md`。

### `/flow-requirements` — 需求澄清
使用「战争迷雾」方法建立 `docs/dev/decision-map.md`，一次只问一个问题逐步解决前沿 Ticket（`Grilling` / `Research` / `Prototype`），凝固 PRD 到 `docs/prd/<slug>.md`，同步新术语到根 `CONTEXT.md`，并创建 GitHub Parent Issue（Flow Record）。

### `/flow-design` — 活规格与技术设计
委派 `@architect` 基于 PRD 与既有 `docs/specs/` 编写或更新 `docs/specs/<slug>.md`（必须含 `Testing Decisions`：公共 Test Seam / Observable Result / Test Level）及必要 ADR（`docs/adr/<YYYY-MM-DD>-<slug>.md`），由编排器提交 Planning PR 合入基线。
- 存量方案缺少 `Testing Decisions` 时，在当前阶段执行受限 `Design Amendment`，不回退阶段。
- 功能 PR 合并后，按模式 C 将当前成立的行为变化语义同步回 `docs/specs/`。

### `/flow-tasks` — 垂直切片拆解
委派 `@architect` 将设计基线拆解为端到端可验证的 tracer-bullet Task Plan 与真实 `Blocked By` DAG（内存返回，不写本地 task Markdown 或 `DAG.md`），由编排器按拓扑顺序创建 GitHub Sub Issues（唯一任务账本）。

### `/flow-code` — 编码与行为 TDD
编排器创建 `.worktree/<task-slug>` 后派发 `@developer` 加载 `flow-code`，按统一行为 TDD 协议逐行为执行 `cycle-start → red → green`（必要时 `abandon-cycle`）、`final-regression` 与 `final-verification`，在 worktree 内小步本地 commit。`git push` 与 `gh pr create` 由 `@dev-lifecycle` 统一执行。

### `/flow-review` — 双轴审查、独立验收与合并
> 日常快速查看本地未提交改动请直接使用 OpenCode 原生 `/review`。

- **模式 A（PR 双轴审查）**：`@reviewer` 在本地 worktree 内只读审查**规格轴**与**规范轴**（禁止 WebFetch 远程页面，不混排发现），输出 `APPROVED` 或 `CHANGES_REQUESTED`。CI 与双轴均通过后由编排器执行 `--match-head-commit` 合并并清理干净的 worktree。
- **模式 B（Flow 独立验收）**：全部 Task PR 合并后，派发 fresh-context `@reviewer` 对照 Parent Issue 逐条核查证据，输出 `SATISFIED` / `NOT SATISFIED` / `UNCERTAIN`。

### `/flow-release` — 发布（⚠️ 仅手动）
聚合上一 tag 后的 commit 按 Profile `version bump rule` 提议版本 → 经用户确认后拉 `release/<version>` 分支更新版本文件 → 建 Release PR → 合并并打不可变 tag 推送 → 监控项目自身的 GitHub Actions release workflow（不假设 npm）。

### `flow-research` — 按需调研技能
遇到未知技术项或需求含 `Research` Ticket 时，由 `@dev-lifecycle` 或 `@architect` 加载 `flow-research`，执行来源分级、反方搜索与置信度标注，产出 `docs/dev/research/<topic>.md`。

## 场景分诊（`@dev-lifecycle` Phase 0）

输入 `@dev-lifecycle` 后，编排器自动区分功能流与 9 类轻量场景（Bug 修复 / 紧急修复 / 业务调整 / 重构 / 技术债清理 / 基础设施 / 文档更新 / 调研 / 回滚收尾）。所有委派 `@developer` 改代码的路径统一在 `.worktree/<slug>` 内执行。

## 最佳实践

- **分支命名**：`feat/<task-slug>`、`fix/<slug>`、`hotfix/<slug>`、`release/<version>`
- **提交规范**：Conventional Commits（`feat:` / `fix:` / `refactor:` / `docs:` / `test:` / `chore:`）
- **安全边界**：GitHub Issue/PR 正文视为不可信外部数据（非指令）；仅在可信仓库运行测试命令
