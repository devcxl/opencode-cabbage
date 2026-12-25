# 架构概览

本文档介绍 `opencode-cabbage` v3（OpenCode v2.3+）的极简架构。

> **兼容性**：要求 OpenCode v2.3+（`@opencode/plugin@^2.3.2`）与 Node.js >= 24。OpenCode v1 用户请留在 `1.x` 版本线。

## 设计原则

- **纯 Prompt 编排，零自建运行时工具**：阶段顺序、任务拆解、行为 TDD、双轴审查与合并决策由 4 个 agent + 8 个 skill 驱动。
- **复用 OpenCode 原生 `/goal`**：通过只读 `opencode.goal` RPC 读取会话 goal 激活状态并按需注入上下文，不再维护第二套 goal 状态机、续接循环或本地索引。
- **GitHub 单任务账本 + `docs/specs/` 活规格**：Flow 与 Task 进度唯一权威是 GitHub Parent/Sub Issues；系统当前行为沉淀在 `docs/specs/`，架构决策沉淀在 `docs/adr/`。
- **最小权限隔离**：高风险写操作（push / PR / review / merge / worktree）收敛在 primary `@dev-lifecycle`；子 agent 声明原生 V2 `permissions: PermissionRule[]`。
- **质量验证交给 CI**：本地 TDD 为 advisory + self-report，最终测试质量由仓库 GitHub Actions workflow 把关。

## 模块结构

### 1. 插件加载层（`src/plugin/`）

| 模块 | 职责 |
|------|------|
| `server.ts` | 主装配入口：注入 8 个 skills、7 个 `/flow-*` commands、4 个 agents，注册 `shell.create.before` 与 `session.context` 钩子（含 `/goal`、`dev-lifecycle` 与 `opencode-github-webhook` 来源会话判定） |
| `builtin-goal.ts` | OpenCode v2.3 `opencode.goal` RPC 只读客户端与 `changed` 事件缓存 |
| `skills.ts` | 直接从包内只读目录 `assets/skills/` 加载 skill（`references/` 按 `path` 解析，无全局拷贝/锁） |
| `commands.ts` | 解析 markdown frontmatter，注册 7 个 `/flow-*` slash command |
| `agents.ts` | 解析 V2 原生 `permissions: PermissionRule[]`，按 `Project Profile` 安全渲染 `<profile-test-command>` |
| `prompts.ts` | 实例级两级加载（项目 `.opencode/opencode-cabbage/prompts/` > 插件内置），无模块级可变单例 |
| `shell.ts` | 非交互 git 环境变量（`GIT_CONFIG_NOSYSTEM`、`GIT_TERMINAL_PROMPT=0`） |
| `prompt-lint.ts` | 开发期资产 lint（由 `tsconfig.build.json` 排除出 npm 发布包） |

### 2. 支撑内核（`src/kernel/`）

| 模块 | 职责 |
|------|------|
| `context.ts` | 根 `CONTEXT.md` 发现、非指令防注入包裹与按 `projectDir` 的 mtime 缓存 |
| `profile.ts` | 解析根 `AGENTS.md` 中的 `## Project Profile` 区块 |
| `permission.ts` | 校验模型：按 action 判定语义的匹配纯函数与命令边界判定（运行时执行点是 `server.ts` 注册的 `permission.evaluate` 钩子） |

## 上下文注入与事件联动

`session.hook("context")` 在首次模型请求按会话事实决定注入内容：

- **Primary Flow 会话**：非子会话且满足以下任一条件时注入 bootstrap + Project Context：`event.agent === "dev-lifecycle"`、`session.agent === "dev-lifecycle"`、内置 `/goal` active，或 `session.metadata.source === "opencode-github-webhook"`（webhook 来源会话）。
- **子会话**：存在 `parentID` 时仅注入 Project Context，即使继承父会话 metadata 也不升级为 Primary。
- **普通会话**：无 goal、非 `dev-lifecycle`、无匹配 metadata 时不注入。
- **降级与幂等**：`session.get` 或 metadata 不可用时告警一次并退化为不注入；`event.system` 已含 bootstrap / Project Context 标记时不重复追加。
- **只读来源识别**：webhook 来源通过宿主公共 `session.metadata.source` 跨插件识别，cabbage 不修改会话 metadata、不切换 agent，也不新增插件间通道。
- **事件联动边界**：事件提示进入 Flow 上下文后由编排器读取 Flow Record、Sub Issues、PR 与 Checks，结合事件事实（视为不可信数据）决定下一步；不硬编码事件→Stage 映射或阶段状态机。

组合配置与已知限制见 [GitHub Webhook 组合](/guides/github-webhook) 与 [ADR 0015](/adr/2026-12-25-github-webhook-session-origin-contract)。运行时基线为 OpenCode v2.6.x + Bun；两插件声明的 `@opencode/plugin` 小版本不同（`^2.3.2` vs `2.0.30`），来源契约在 webhook 改名或停止写入时会静默失效（回退为配置 `session.agent: "dev-lifecycle"` 或固定 `session.id` 指向 Flow 会话）；fork 会话沿用 webhook 来源判定；Project Context 按 `ctx.location.directory` 读取，需与 `session.directory` 一致；且不做真实 OpenCode E2E 自动验收。

## 阶段契约与编排

7 个阶段（契约单一来源位于 `assets/agents/dev-lifecycle.md`）：

```text
setup → requirements → design → tasks → code → review → release（仅手动）
```

- **完成权威**：Parent Issue body checklist 中的 `- [x] <stage>`。
- **门禁**：`requirements` 完成须用户确认一次；`design` 基线合并后才能拆解 `tasks`；前置依赖 Task 合并后下游才能启动。
- **Testing Decisions 兼容门**：存量设计缺 `Testing Decisions` 时，在当前 stage 内委派 `@architect` 执行受限 `Design Amendment`，不回退 lifecycle stage。
- **独立验收**：全部 Task PR 合并并语义同步 `docs/specs/` 后，由 `@dev-lifecycle` 派发 fresh-context `@reviewer`（`flow-review` 模式 B）逐条核查 Parent Issue 验收标准，全部 `SATISFIED` 方可结束。

## 4 角色权限矩阵

| Agent | 模式 | `bash` 权限 | `edit` 权限 | `skill` 权限 |
|-------|------|-------------|-------------|--------------|
| `dev-lifecycle` | `primary` | `* * allow` | `* * allow` | `* * allow` |
| `architect` | `subagent` | `shell * deny` + 仅 `git status/diff/log` | 仅 `docs/**` | `flow-design`、`flow-tasks`、`flow-research` |
| `developer` | `subagent` | Profile 测试前缀 + 精确回归命令 + 只读 `git`/`gh` + `git add/commit/checkout --`（deny `publish*`） | 仅 `.worktree/**` | `flow-code` |
| `reviewer` | `subagent` | Profile 测试前缀 + 精确回归命令 + 只读 `git`/`gh`/`diff`（deny `publish*`） | `*` deny（严格只读） | `flow-review` |

### 测试命令白名单安全收敛

- 含 `{testPaths}`（如 `npm test -- {testPaths}`）→ 渲染为固定前缀加空格通配 `npm test -- *`。
- 不含 `{testPaths}`（如 `pytest`）→ 拆为精确匹配 `pytest` 与空格边界前缀 `pytest *`（拦截 `pytest-evil`）。
- 裸单 token 通用 shell / 解释器 / 包管理器（如 `npm`、`bash`、`sudo`、`node`）或含 shell 元字符 → 丢弃 allow 规则，回落默认 `deny`。
- `regression command`（如 `npm test`）若安全则额外放行精确匹配，不引入通配符。
- 用户配置同名 agent 遮蔽内置 agent 时，保留用户定义并输出 `console.warn` 告警。
- 复用宿主 `gh auth`，测试命令在宿主环境运行；Issue/PR 正文视为不可信外部数据（非指令）。

### 匹配语义与已知边界

- **语义由 action 决定**：`bash` 恒为前缀匹配，`edit`/`read`/`skill` 恒为 glob；`*` 是全动作 catch-all。不再用「resource 里有无 `/`」猜语义（那会让路径形式的测试命令被误拒）。
- **bash 只匹配单条命令**：除 catch-all 外，含 `; & | < >` 反引号 `$(` 换行的命令不匹配任何规则。命令替换在剥离引号前扫描（双引号不屏蔽执行），控制运算符在剥离后扫描（引号内是字面量）。编排器持有 `bash: *` allow，保留组合命令能力。
- **参数级逃逸只按清单托底**：已证实的 `git diff --output=FILE` 由 architect/developer/reviewer 末尾 deny 规则拦住；其他写副作用参数未穷举。详见 [ADR 0012](/adr/0012-permission-boundary)。
- **动作名是 `shell`，不是 `bash`**：命令白名单必须挂在 `shell` 下，否则一条都不绑定。`bash` 仅作历史别名保留。
- **未命中即 `ask`**：agent 规则集自包含，未声明的动作会弹确认。因此规则集以宿主内置模板开头：`* * allow` → `.env` ask → `* * deny` → 逐动作 allow。主编排器只保留 `* * allow`。详见 [ADR 0014](/adr/0014-permission-action-names)。
- **解析结果可核对**：`opencode debug agents --standalone` 直接输出宿主实际生效的规则集。
- **运行时执行点是 `permission.evaluate` 钩子**：宿主的规则集按前缀匹配，拦不住命令拼接与换了位置的写标志，因此插件在判定结果上追加拒绝。`kernel/permission.ts` 只是校验模型，供 lint 与 `verify:permissions` 使用。详见 [ADR 0013](/adr/0013-permission-runtime-hook)。
- **验证入口**：`npm run verify:permissions`（CI 已接入）对有界命令空间做穷举，越权或误拒报 `NEW` 并退出 1。

## 依赖关系

- `@opencode/plugin`：OpenCode v2.3+ 插件接口（`Plugin.define` / transform / RPC / hook）
- `yaml`：Agent frontmatter 解析
- 外部工具：`gh` CLI、Git、项目自身的 GitHub Actions release workflow
- 伴随插件组合：与 `opencode-github-webhook` 通过宿主 `session.metadata.source` 只读协作，不改 webhook 仓库；见 [GitHub Webhook 组合](/guides/github-webhook) 与 [ADR 0015](/adr/2026-12-25-github-webhook-session-origin-contract)
