# opencode-cabbage

opencode-cabbage 提供一套融合 OpenSpec 活规格与 Matt Pocock 工程工作流的开发流程，由精简的 4 agent + 8 skill（纯 Prompt）编排全流程，以 GitHub Issues 为唯一任务账本并复用 OpenCode v2.3+ 原生 `/goal` 循环。

## Language

**Flow（流程）**:
从需求澄清到变更合并的一次完整开发过程。
_Avoid_: 将 Flow 等同于单个 slash command

**Stage（阶段）**:
Flow 中目标和完成条件明确的一个逻辑环节。
_Avoid_: 将 Stage 限定为 slash command

**Goal（目标）**:
OpenCode v2.3 原生 `/goal` 会话目标循环（通过 `opencode.goal` RPC 读取状态），配合 GitHub Flow Record 驱动全流程推进；不再在插件内重复自建 `goal` 工具与续接状态机。
_Avoid_: 在本地 JSON 或 session metadata 中自建第二套 goal 状态循环

**Project Context（项目上下文）**:
目标项目持续维护的规范领域术语及术语关系。
_Avoid_: 会话上下文、插件内置术语表

**Project Profile（项目配置）**:
目标项目在 AGENTS.md 中确认的验证与发布约定。
_Avoid_: 插件通用默认值、流程执行状态

**Flow Record（流程记录）**:
描述 Flow 目标、验收条件并组织其 Task Records 的 GitHub Parent Issue（目标与验收的权威来源）。
_Avoid_: 会话 metadata、本地 JSON 状态

**Functional Slug（功能短语）**:
由 Flow 或 Task 所交付功能派生的稳定、可读、唯一的短标识符。
_Avoid_: Task 001、task-1、仅含序号的名称

**Task Record（任务记录）**:
描述单个可交付任务及其依赖、验收条件的 GitHub Sub Issue。
_Avoid_: Task Markdown、manifest task、本地 task state

**Worktree Lifecycle（Worktree 生命周期）**:
一个 Flow 或 Task 的 Worktree 从创建、复用校验到安全销毁的完整过程。

**Planning Baseline（规划基线）**:
创建 Task Records 前已经确认并合并的需求、领域语言与技术设计集合。

**Release（发布）**:
将一个或多个已完成 Flow 的变更交付给使用者的独立人工流程。
_Avoid_: 每个 Flow 必经的 Stage

**Corrective Flow（纠正流程）**:
针对已合并回归，以恢复已确认行为为目标的轻量 Flow。
_Avoid_: 修改原 Flow 的完成历史

**Setup（初始化）**:
在首个 Flow 开始前建立项目流程运行前提的一次性准备过程。
_Avoid_: Flow Stage

**Composition Compatibility（组合兼容）**:
opencode-cabbage 与伴随 OpenCode 插件（如 opencode-github-webhook）在同一 OpenCode 实例同时安装时无冲突共存，并让外部事件提示进入 Flow 上下文的能力。
_Avoid_: 将多个插件合并为单包、插件内置集成

**Event Linkage（事件联动）**:
伴随插件把 GitHub 事件以 prompt 送达会话后，cabbage 使该会话获得 Flow 上下文、由编排器结合 Flow Record 决定下一步的配合方式；不硬编码事件到 Stage 的映射。
_Avoid_: 硬编码事件→Stage 自动流转、自动化状态机

## Relationships

- 一个 **Flow** 包含多个有序 **Stage**
- OpenCode 原生 `/goal` 配合 **Flow Record**（Parent Issue）驱动长流程自动推进，完成后由 `@reviewer`（独立验收模式）fresh-context 验证
- 每个 **Stage** 读取 **Project Context**；确认的新术语和关系即时写回
- **Project Profile** 为流程提供项目特定的测试与发布约定，确立测试执行的命令基线
- 每个 **Flow** 只有一个 **Flow Record**
- 每个可交付任务只有一个 **Task Record**
- **Flow Record** 和 **Task Record** 都使用英文功能标题，据此派生 **Functional Slug**
- 一个 **Flow** 或任务的 **Functional Slug** 唯一确定其 **Worktree Lifecycle** 身份
- **Flow Record**、**Task Record**、关联 PR 和 Checks 共同构成工程进度的权威事实
- **Planning Baseline** 合并后才能创建对应的 **Task Records**
- 一个 **Corrective Flow** 链接导致回归的原 **Flow**，但不改变原 Flow 的完成状态
- 一个 **Release** 可以包含一个或多个已完成 **Flow**
- **Setup** 必须在项目的首个 **Flow** 之前完成
- **Composition Compatibility** 要求共存无冲突，且 **Event Linkage** 把外部事件提示送进 **Flow** 上下文

## Example dialogue

> **Dev:** “模型可以为任务直接填写 `Task 001` 并创建 Worktree 吗？”
> **Domain expert:** “不可以。模型描述任务交付的功能，据此确定 Functional Slug 并管理完整的 Worktree Lifecycle；高风险写操作由 primary 编排器统一执行。”

## Flagged ambiguities

- “Context”曾同时表示会话上下文、插件内置术语表和目标项目领域词汇表；本流程中的 **Project Context** 专指目标项目维护的领域语言。
- “Stage”曾被限定为 slash command；现统一为逻辑环节，命令只是可能的触发方式。
- “Thin Kernel”曾表示用生命周期工具约束高风险动作；现回归纯 Prompt 编排 + OpenCode v2.3+ 原生 `/goal` + 最小 TS 插件加载与权限渲染层。
- “Agent Permission”曾依赖多层转译与宽松通配；现统一与 **Project Profile** 的测试命令基线精确对齐。
