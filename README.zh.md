<div align="center">
  <h1>@devcxl/opencode-cabbage</h1>
  <p>面向 OpenCode v2.3+ 的极简全流程开发插件 — 4 核心 Agent、8 精简 Skill、7 个 <code>/flow-*</code> 命令，GitHub Issues 单任务账本 + <code>docs/specs/</code> 活规格，原生复用 <code>/goal</code>。</p>
  <p>
    <a href="https://github.com/devcxl/opencode-cabbage/actions/workflows/ci.yml"><img src="https://github.com/devcxl/opencode-cabbage/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
    <a href="https://github.com/devcxl/opencode-cabbage/actions/workflows/release-draft.yml"><img src="https://github.com/devcxl/opencode-cabbage/actions/workflows/release-draft.yml/badge.svg?branch=main" alt="Release"></a>
    <a href="https://github.com/devcxl/opencode-cabbage/actions/workflows/release-publish.yml"><img src="https://github.com/devcxl/opencode-cabbage/actions/workflows/release-publish.yml/badge.svg?branch=main" alt="Publish to npm"></a>
    <a href="https://www.npmjs.com/package/@devcxl/opencode-cabbage"><img src="https://img.shields.io/npm/v/@devcxl/opencode-cabbage" alt="npm version"></a>
    <a href="https://www.npmjs.com/package/@devcxl/opencode-cabbage"><img src="https://img.shields.io/npm/dm/@devcxl/opencode-cabbage" alt="npm downloads"></a>
    <a href="https://devcxl.github.io/opencode-cabbage"><img src="https://github.com/devcxl/opencode-cabbage/actions/workflows/pages.yml/badge.svg?branch=main" alt="GitHub Pages"></a>
  </p>
  <p><a href="README.md">English</a> | 简体中文</p>
</div>

---

## 环境要求

- **OpenCode v2.3+**（基于 `@opencode/plugin@^2.3.2`；OpenCode v1 用户请留在 `1.x`）
- **Node.js >= 24**
- **`gh` CLI**（已登录 GitHub）

## 安装

```bash
opencode plugin add @devcxl/opencode-cabbage
```

重启 OpenCode 或执行 `opencode reload` 后生效。插件自动注入 **7 个 `/flow-*` 命令**、**8 个 `flow-*` 技能**（直接从包内只读目录加载）和 **4 个核心 Agent**，无额外自定义运行时工具：

- **复用内置 `/goal`**：无人值守连续推进直接使用 OpenCode 原生 `/goal`（`/goal pause|resume|clear`）。插件通过 `opencode.goal` RPC 读取激活状态并注入 bootstrap 与根 `CONTEXT.md`。
- **保留内置 `/review`**：本地未提交 diff 快看沿用原生 `/review`；双轴 PR 审查、Flow 独立验收与自动合并走 `/flow-review`。
- **单一任务账本**：只以 GitHub Parent/Sub Issues 记录任务与依赖，不写本地 task Markdown、`DAG.md` 或 `.cabbage/` 变更记录。
- **统一活规格目录**：系统当前行为语义同步沉淀至 `docs/specs/`（含 `Testing Decisions`），重大决策记入 `docs/adr/`。

## 命令与技能

| 命令 | Skill | 用途 |
|------|-------|------|
| `/flow-setup` | `flow-setup` | 探测环境并确认写入根 `AGENTS.md` Project Profile |
| `/flow-requirements` | `flow-requirements` | 战争迷雾渐进澄清 → PRD（`docs/prd/`）+ GitHub Parent Issue |
| `/flow-design` | `flow-design` | 活规格（`docs/specs/`）+ `Testing Decisions` + ADR + 合并后语义同步 |
| `/flow-tasks` | `flow-tasks` | 垂直切片 Task Plan → GitHub Sub Issues |
| `/flow-code` | `flow-code` | worktree 编码 + 统一行为 TDD（`RED→GREEN`）→ PR |
| `/flow-review` | `flow-review` | 双轴 PR 审查 + Flow 独立验收 + `--match-head-commit` 合并 |
| `/flow-release` | `flow-release` | ⚠️ 仅手动：版本提议 → Release PR → tag → GitHub Actions 发布 |
| *（按需加载）* | `flow-research` | 一手来源调研、反方搜索与置信度评估 → `docs/dev/research/` |

## 核心 Agent（4 个）

| Agent | 模式 | 权限边界 | 职责 |
|-------|------|----------|------|
| `@dev-lifecycle` | `primary` | 全权 `bash` | 场景分诊、阶段门禁、worktree / push / PR / CI / merge |
| `@architect` | `subagent` | 只读 `git`；仅写 `docs/**` | 活规格、ADR、Design Amendment、DAG 拆解、按需调研 |
| `@developer` | `subagent` | Profile 测试前缀 + 精确回归命令 + 本地 `git add/commit`；仅写 `.worktree/**` | 技术栈无关 TDD 实现 |
| `@reviewer` | `subagent` | 只读 `git`/`gh` + Profile 测试/回归命令；`edit: deny` | 双轴 PR 审查与 fresh-context Flow 独立验收 |

## 快速开始

```bash
# 1. 安装
opencode plugin add @devcxl/opencode-cabbage

# 2. 在 OpenCode 中执行
# /flow-setup → /flow-requirements → @dev-lifecycle（可配合 /goal 自动续跑）
```

## 架构

```text
src/
├── index.ts                  # 插件默认导出
├── plugin.ts                 # Plugin.define 装配与包根解析
├── plugin/
│   ├── server.ts             # setup(ctx)：skills/commands/agents transform 与 context 钩子
│   ├── builtin-goal.ts       # OpenCode v2.3 opencode.goal RPC 读取器
│   ├── commands.ts           # /flow-* 命令加载器
│   ├── skills.ts             # 包内只读 skill 加载器
│   ├── prompts.ts            # 实例级 prompt / bootstrap 加载器（无全局单例）
│   ├── agents.ts             # Agent 加载与安全收敛的 V2 permissions 渲染器
│   ├── shell.ts              # 非交互 git shell 环境
│   └── prompt-lint.ts        # 开发期资产 lint（不打入 npm tarball）
└── kernel/
    ├── context.ts            # 根 CONTEXT.md 发现与 mtime 缓存注入
    ├── profile.ts            # AGENTS.md Project Profile 解析
    └── permission.ts         # 最后匹配优先权限匹配纯函数

assets/
├── commands/                 # 7 个 /flow-* slash command
├── skills/                   # 8 个单层精简 skill
├── agents/                   # 4 个核心 agent
└── prompts/                  # bootstrap.md
```

## 文档

| 文档 | 链接 |
|------|------|
| 快速开始 | [docs/guides/quickstart.md](docs/guides/quickstart.md) |
| 配置指南 | [docs/guides/configuration.md](docs/guides/configuration.md) |
| 使用指南 | [docs/guides/usage.md](docs/guides/usage.md) |
| 架构概览 | [docs/guides/architecture.md](docs/guides/architecture.md) |
| 贡献指南 | [docs/dev/guides/contributing.md](docs/dev/guides/contributing.md) |

## 许可

MIT
