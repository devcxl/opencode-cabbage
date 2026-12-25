# 配置指南

本文档说明 `opencode-cabbage` v3 的安装、自动注入项与自定义覆盖方式。

## 安装

```bash
opencode plugin add @devcxl/opencode-cabbage
```

等价于在全局 `opencode.json` 中加入：

```json
{
  "plugins": ["@devcxl/opencode-cabbage"]
}
```

### 自定义覆盖

可通过 `opencode.json` 自定义 agent、command 或 skill：

- **Agent**：插件缺位才注入；若已存在同名 agent，将保留你的配置并打印 `console.warn` 遮蔽告警。
- **Command**：OpenCode V2 中为 transform 注册，建议自定义命令使用不同名称避免被覆盖。
- **Prompt 覆盖**：在目标项目创建 `.opencode/opencode-cabbage/prompts/bootstrap.md` 可覆盖内置启动引导（实例级加载，多项目互不污染）。

### 组合使用

可与伴随插件 `opencode-github-webhook` 在同一 OpenCode 实例中组合使用：两插件无冲突共存，GitHub webhook 事件提示会自动进入 Flow 上下文，由编排器结合 Flow Record 当前状态决定下一步。双插件 `opencode.json` 示例、推荐 session 配置、事件订阅与已知限制见 [GitHub Webhook 组合](/guides/github-webhook)。

组合使用不改变上述独立安装方式，也不需要合并插件或修改 webhook 仓库。

## 自动注入内容

### 7 个 Slash Command（`/flow-*` 避让内置 `/goal`、`/review`、`/init`）

| 命令 | 对应 Skill | 说明 |
|------|-----------|------|
| `/flow-setup` | `flow-setup` | 探测环境、确认 `AGENTS.md` Project Profile |
| `/flow-requirements` | `flow-requirements` | 需求访谈 → PRD → Parent Issue |
| `/flow-design` | `flow-design` | 活规格（`docs/specs/`）+ `Testing Decisions` + ADR → Planning PR |
| `/flow-tasks` | `flow-tasks` | 垂直切片拆解 → GitHub Sub Issues |
| `/flow-code` | `flow-code` | Worktree 编码 + 行为 TDD → PR |
| `/flow-review` | `flow-review` | 双轴 PR 审查 / Flow 独立验收 → 合并 |
| `/flow-release` | `flow-release` | ⚠️ 仅手动：版本 → Release PR → tag → GitHub Actions 发布 |

另有按需技能 **`flow-research`**（一手来源调研、反方搜索与置信度评估，产出 `docs/dev/research/<topic>.md`），共 **8 个 skill**。所有 skill 直接从包内只读目录注册，不向用户 home 或项目目录复制文件。

### 4 个核心 Agent

| Agent | 模式 | 职责 |
|-------|------|------|
| `@dev-lifecycle` | `primary` | 全流程编排器（场景分诊、阶段门禁、worktree / push / PR / merge） |
| `@architect` | `subagent` | 活规格、ADR、Design Amendment、DAG 拆解、按需调研（仅写 `docs/**`） |
| `@developer` | `subagent` | 技术栈无关 TDD 实现（仅写 `.worktree/**`，不 push / 不建 PR） |
| `@reviewer` | `subagent` | 严格只读的双轴 PR 审查与 fresh-context Flow 独立验收 |

## 根 `AGENTS.md` Project Profile

执行 `/flow-setup` 会在仓库根 `AGENTS.md` 写入：

```markdown
## Project Profile

- test command: `npm test -- {testPaths}`
- regression command: `npm test`
- test file patterns: `test/**/*.test.ts`
- implementation file patterns: `src/**/*.ts`
- version bump rule: `breaking→major, feature→minor, fix→patch`
- version file: `package.json $.version`
- tag format: `v{version}`
- release workflow: `.github/workflows/release.yml`
```

> 请使用带子命令或 `{testPaths}` 的具体测试命令，不要填写裸 `npm`、`bash`、`node` 等通用命令，否则会被权限渲染器拒绝放行。

## 文档目录约定

```text
CONTEXT.md            # 项目领域术语权威（自动注入）
docs/
├── specs/            # 系统当前规格（Living Specs + Testing Decisions）
├── prd/              # 产品需求文档
├── adr/              # 架构决策记录（不可改写历史）
├── guides/           # 使用与架构指南
└── dev/research/     # 调研报告
```

任务与进度唯一权威是 **GitHub Parent/Sub Issues**，不再创建本地 task Markdown、`DAG.md` 或 `.cabbage/` 记录。

## 环境要求

| 工具 | 版本要求 | 用途 |
|------|---------|------|
| OpenCode | >= 2.3 | 插件宿主与原生 `/goal` |
| Node.js | >= 24 | 运行环境 |
| `gh` CLI | >= 2.0 | GitHub Issues / PRs / Checks / Releases |
| Git | >= 2.0 | 分支与 worktree 管理 |
