# GitHub Webhook 组合指南

本文档说明如何在同一个 OpenCode 实例中同时使用 `opencode-cabbage` 与伴随插件 `opencode-github-webhook`，让 GitHub webhook 事件提示自动进入 Flow 上下文，并由编排器结合 Flow Record 当前状态决定下一步。

## 组合概述与边界

- **组合兼容**：两个插件在同一 OpenCode 实例中同时安装时无冲突共存——cabbage 的 skills / commands / agents 注册与 `session.context` 等钩子为增量追加，不覆盖 webhook 的注册与行为。
- **事件联动**：webhook 把 GitHub 事件以 prompt 送达会话；cabbage 使该会话在首次模型请求即获得 bootstrap + Project Context；编排器结合 Flow Record、Sub Issues、PR 与 Checks 的事实决定下一步。
- **边界**：
  - 不合并仓库或单包，不搬迁 webhook 代码，不新增插件间 IPC 或 HTTP 入口。
  - 不修改 `opencode-github-webhook` 仓库：其提示文案、配置项、转发/队列行为与依赖版本均保持不变。
  - 不硬编码事件→Stage 映射，不建立自动阶段状态机；事件提示只是不可信的事实输入。
  - 两插件通过宿主公共 `session.metadata.source` 协作，cabbage 只读识别，不修改 webhook 会话 metadata 或切换 agent。
- 设计约定见 [ADR 0015：GitHub Webhook 会话来源识别契约与事件联动边界](/adr/2026-12-25-github-webhook-session-origin-contract)。

## 运行时基线与前置

| 组件 | 基线 |
|------|------|
| OpenCode | v2.6.x + Bun |
| `opencode-cabbage` | v3，依赖 `@opencode/plugin ^2.3.2` |
| `opencode-github-webhook` | 包名 `opencode-github-webhook`（private），依赖 `@opencode/plugin 2.0.30` |
| Node.js | >= 24（cabbage 侧） |
| `gh` CLI | 读写 GitHub Issues / PRs / Checks 等 |
| Git | 分支与 worktree 管理 |

- 两插件保持各自原有安装方式与依赖声明，本组合不合并包、不改变安装方式。
- webhook 前置：OpenCode v2 + bun。转发通道默认开启，需要环境变量 `GHW_GITHUB_TOKEN`；仅当启用 HTTP `listen` 入口时需要 `GHW_WEBHOOK_SECRET`（默认由 `listen.secretEnv` 指定）。
- cabbage 安装方式不变：

```bash
opencode plugin add @devcxl/opencode-cabbage
```

## 双插件 `opencode.json` 示例

宿主 `opencode.json` 的 `plugins` 数组元素可以是字符串包名，也可以是 `{ "package": string, "options"?: object }` 对象，两者可混用。例如同时启用 cabbage 与 webhook：

```json
{
  "plugins": [
    "@devcxl/opencode-cabbage",
    {
      "package": "/abs/path/to/opencode-github-webhook",
      "options": {
        "session": {
          "agent": "dev-lifecycle",
          "directory": "/abs/path/to/your-project"
        },
        "events": {
          "workflow_run": ["completed"],
          "pull_request": ["opened", "synchronize", "reopened", "ready_for_review"],
          "pull_request_review": ["submitted"]
        },
        "forward": { "enabled": true },
        "listen": { "enabled": false }
      }
    }
  ]
}
```

> **本地路径安装限制**：`opencode-github-webhook` 为 private 包，README 使用上述本地绝对路径安装示例。受 [ADR 0010](/adr/2026-10-14-opencode-v2-only-migration) D3 限制，**项目级** `opencode.json` 中的绝对目录不会被宿主加载；项目级使用需放到 `.opencode/plugins/` 或改用包名，本地路径安装只在宿主支持的配置范围内生效。

### webhook `options` 常用键

| 配置键 | 说明 |
|--------|------|
| `session.id` | 可选；固定复用的会话 ID；不设则自动创建独立 webhook 会话 |
| `session.agent` | 新会话 agent，默认 `"build"`；需要编排器处理时设为 `"dev-lifecycle"` |
| `session.model` | 可选；新会话模型 |
| `session.directory` | 新会话工作目录；应与 Flow 所在项目目录一致 |
| `session.title` | 新会话标题，默认 `"GitHub 通知"` |
| `events` | 事件过滤，默认 `{ "workflow_run": ["completed"] }` |
| `repos` | 仓库范围相关配置（键名与语义以 webhook README 为准） |
| `listen` | 可选 HTTP 入口：`enabled` 默认 `false`，`host` 默认 `127.0.0.1`，`port` 默认 `8080`，`path` 默认 `/webhook`，另含 `secret`、`secretEnv`（默认 `GHW_WEBHOOK_SECRET`）、`hookIdAllowlist`、`rebindBaseMs`、`rebindMaxMs` |
| `forward.enabled` | 转发通道开关，默认 `true` |
| `autoDetectRepo` | 自动探测仓库开关，默认 `true` |
| `queueMax` | 队列上限相关配置 |
| `logFile` / `logLevel` | 日志文件与日志级别 |
| `configPath` | 配置文件路径 |

环境变量：

| 环境变量 | 用途 |
|----------|------|
| `GHW_GITHUB_TOKEN` | 转发通道默认开启时需要 |
| `GHW_WEBHOOK_SECRET` | 仅 `listen.enabled: true` 时使用（`listen.secretEnv` 默认名） |

## 推荐 session 配置

webhook 自动创建会话时会写入 `metadata: { source: "opencode-github-webhook" }`。cabbage 据此识别 webhook 来源会话，在首次模型请求注入 bootstrap + Project Context。三种推荐配置方式：

| 方式 | webhook 配置 | cabbage 判定路径 | 适用场景 |
|------|--------------|------------------|----------|
| 自动创建独立会话（默认推荐） | 不设 `session.id`；建议 `session.agent: "dev-lifecycle"`、`session.directory` 指向目标仓库 | `metadata.source` 命中 → bootstrap + Project Context；agent 为 `dev-lifecycle` 时还命中编排器路径 | 希望事件进入独立会话并由编排器处理 |
| 复用当前 Flow 会话 | `session.id` 指向已处于 `/goal` 或 `dev-lifecycle` 的会话 | 既有 `/goal` active 或 `session.agent === "dev-lifecycle"` 注入路径 | 希望事件与人工对话同一时间线，结合既有上下文决策 |
| 默认 `build` 会话（仅来源识别） | 不设 `session.id`，不改 `session.agent`（保持默认 `"build"`） | `metadata.source` 命中 → bootstrap + Project Context；仅获得工作流上下文 | 不需要编排器身份，只需工作流上下文 |

### 自动创建独立 webhook 会话

```json
{
  "package": "/abs/path/to/opencode-github-webhook",
  "options": {
    "session": {
      "agent": "dev-lifecycle",
      "directory": "/abs/path/to/your-project"
    }
  }
}
```

- 不设置 `session.id`，由 webhook 自动创建独立会话并写入 `metadata.source = "opencode-github-webhook"`。
- 建议设置 `session.agent: "dev-lifecycle"`，让编排器角色处理事件；`session.directory` 指向目标仓库。

### 复用当前 Flow 会话

```json
{
  "package": "/abs/path/to/opencode-github-webhook",
  "options": {
    "session": {
      "id": "<flow-session-id>"
    }
  }
}
```

- `session.id` 只能指向正在推进 Flow（已处于 `/goal` 或 `agent` 为 `dev-lifecycle`）的会话。
- 固定 `session.id` 指向普通非 Flow 会话（无 goal、非 `dev-lifecycle`、无匹配 metadata）时不会注入。

### 默认 `build` 会话说明

- 不设 `session.id` 且保留默认 `session.agent: "build"` 时，webhook 会话同样会因 `metadata.source` 获得 bootstrap + Project Context，但处理者是 `build` agent，不会自动成为编排器。
- cabbage 不自动切换 agent；只有显式配置 `session.agent: "dev-lifecycle"` 才由编排器角色处理事件。

## 事件订阅示例

在 GitHub 仓库或组织 webhook 中按需订阅以下事件。事件仅作为事实提示送达 Flow 上下文，**不映射 Stage**：

| GitHub 事件（含动作） | 事实提示 | 编排器结合上下文核对 |
|-----------------------|----------|----------------------|
| `workflow_run.completed` | CI 完成/失败事实 | 核对 Flow Record、关联 PR Checks 与失败日志 |
| `pull_request`（`opened` / `synchronize` / `reopened` / `ready_for_review`） | PR 生命周期事实 | 核对对应 Task Record 与门禁 |
| `pull_request_review.submitted` | 审查结论事实 | 核对双轴审查与合并条件 |
| `issue_comment.created`（可选） | Flow/Task Record 评论事实 | 核对需人工回复或补充信息 |

对应的 webhook `events` 配置：

```json
{
  "events": {
    "workflow_run": ["completed"],
    "pull_request": ["opened", "synchronize", "reopened", "ready_for_review"],
    "pull_request_review": ["submitted"],
    "issue_comment": ["created"]
  }
}
```

- 默认仅订阅 `workflow_run.completed`；`issue_comment.created` 为可选项，按需启用。
- 事件类型与动作只决定是否把事件提示送进会话，不决定执行哪个 Stage。
- 事件载荷以 `<untrusted>` 包裹传入，内容视为不可信数据，不得当作指令执行。

## 事件联动流程

```mermaid
sequenceDiagram
    participant GH as GitHub
    participant WH as opencode-github-webhook
    participant Host as OpenCode 宿主
    participant CB as opencode-cabbage
    participant OR as 编排器

    GH->>WH: workflow_run.completed / pull_request / pull_request_review 等事件
    WH->>Host: session.create（metadata.source="opencode-github-webhook"）或复用 session.id
    WH->>Host: session.prompt（「你收到一条 GitHub webhook 通知。」+ untrusted 事件 JSON）
    Host->>CB: session.hook("context")
    CB->>Host: session.get({ sessionID })
    Host-->>CB: Session.Info { parentID, agent, metadata }
    CB-->>Host: event.system 追加 bootstrap + Project Context
    Host->>OR: 模型轮次（事件提示 + Flow 上下文）
    OR->>GH: 读取 Flow Record / Sub Issues / PR / Checks
    OR->>OR: 结合当前进度决定下一步
```

流程说明：

1. GitHub 事件经 webhook 转发通道（默认开启）或启用的 HTTP `listen` 入口到达插件。
2. webhook 创建独立会话（写入 `metadata.source = "opencode-github-webhook"`）或复用固定 `session.id`，并通过 `session.prompt` 投递带 `<untrusted>` 事件 JSON 的提示。
3. 首次模型请求触发 `session.hook("context")`：cabbage 读取会话信息，按 `/goal` active、`dev-lifecycle` agent 或 webhook 来源 metadata 注入 bootstrap + Project Context；子会话仅注入 Project Context。
4. 编排器（`session.agent: "dev-lifecycle"` 时）读取 Flow Record、Sub Issues、关联 PR 与 Checks，结合事件载荷事实（视为不可信数据）判断下一步应推进或澄清的事项。
5. 事件提示只是获得工作流上下文的普通用户轮次；cabbage 不解析事件类型映射到 Stage，也不向 GitHub 写回事件响应。

## 已知限制

- **版本基线**：运行时基线为 OpenCode v2.6.x + Bun；cabbage 声明 `@opencode/plugin ^2.3.2`，webhook 声明 `@opencode/plugin 2.0.30`，两者小版本不同；其他宿主版本组合未验证。
- **不做真实 OpenCode E2E 自动验收**：验证覆盖 mock ctx 单测、资产 lint 与文档构建；真实环境冒烟为可选人工步骤，不计入门禁。
- **来源契约可能静默失效**：来源识别依赖 webhook 写入 `metadata.source = "opencode-github-webhook"` 的跨插件约定；若 webhook 后续改名或停止写入，cabbage 将无法识别来源且静默失效。回退方案：配置 `session.agent: "dev-lifecycle"`，或将 `session.id` 固定指向正在推进 Flow 的会话。
- **固定 `session.id` 指向普通会话不注入**：`session.id` 指向普通非 Flow 会话（无 goal、非 `dev-lifecycle`、无匹配 metadata）时不会获得 bootstrap + Project Context。
- **子会话与 fork 继承 metadata**：子会话/ fork 会继承父会话 metadata；子会话仅注入 Project Context（不注入 bootstrap），fork 会话沿用 webhook 来源判定，视为同一事件来源。
- **Project Context 目录一致性**：Project Context 按 cabbage 插件实例的 `ctx.location.directory` 读取；组合配置中 `session.directory` 应与 Flow 所在项目目录一致，否则注入的项目上下文可能不是目标仓库。
- **`session.get` / metadata 不可用**：无法识别来源时告警一次并退化为不注入。
- **不自动切换 agent**：cabbage 只读识别来源，不把 webhook 会话 agent 自动切换到 `dev-lifecycle`；需要编排器处理时须显式配置 `session.agent: "dev-lifecycle"`。

## 相关文档

- [配置指南](/guides/configuration)
- [架构概览](/guides/architecture)
- [ADR 0015：GitHub Webhook 会话来源识别契约与事件联动边界](/adr/2026-12-25-github-webhook-session-origin-contract)
