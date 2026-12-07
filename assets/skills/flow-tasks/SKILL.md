---
name: flow-tasks
description: 用于将设计基线拆解为垂直切片 tracer-bullet Task Plan（DAG）并发布为 GitHub Sub Issues。当设计基线已合入需要拆任务时触发；不要用于技术设计或代码实现。
---

# flow-tasks

基于 `docs/specs/` 设计基线生成垂直切片 Task Plan 与拓扑顺序，由编排器发布为 GitHub Sub Issues（**唯一任务账本**）。

## 适用与前置
- **输入**：`docs/specs/<slug>.md`（含 `Testing Decisions`）、相关 PRD / ADR、Parent Issue 编号
- **前置**：`/flow-design` 已合入设计基线

## 拆分准则
- 每个 Task 交付一个可独立验证的端到端行为（垂直切片），完成后仓库保持可工作，适合 fresh-context `@developer` 单循环完成。
- **不强拆**：行为内聚且无独立中间行为时保持为 1 个 Task；含 ≥3 个独立“用户可以……”行为时再拆分。
- **唯一例外（Behavior-preserving Pre-refactor）**：仅当现有结构阻止安全交付垂直切片时先建重构 Task——必须保持现有行为不变、有回归验证、完成后可工作、不为“更整洁/以后复用”重构。
- **`Blocked By`**：仅声明“前者未合并则本 Task 无法开始”的真实阻塞边。

| 反模式 | 正确做法 |
|--------|----------|
| 按技术分层拆（table → service → api） | 按行为切片（`create-and-restore-session`） |
| 测试单独成 Task | 测试随行为切片一起交付 |
| 先搭空壳框架 | 每个 Task 完成后均可工作 |
| 因改相邻文件写假依赖 | 仅声明真实阻塞边 |

## 步骤
1. 检查 `docs/specs/<slug>.md` 是否包含全部关键行为的 `Testing Decisions`。**若缺失**，停止拆解并返回 `Design Gap`（Current Stage / Design File / Missing Behaviors / Existing Context / Required Amendment），由编排器触发 Design Amendment 后重跑。
2. 按上述准则拆分 Task（英文 kebab-case `<task-slug>`），`@architect` 仅在回复中返回如下结构与 Mermaid DAG（不落盘、不建 Issue）：
   ```markdown
   ### <task-slug>
   - **Builds**: <完成后可工作的端到端行为>
   - **Acceptance Criteria**:
     - [ ] <可观察行为（映射 Design Test Seam）>
     - [ ] <边界/异常与回归要求>
   - **Blocked By**: <blocking-task-slug | None>
   - **Implementation Notes**: <仅关键限制；不写测试命令>
   ```
3. 校验无分层拆分、无空壳 Task、无虚假依赖、无环；高风险 Flow 或用户手动 `/flow-tasks` 时先展示等待确认。
4. **编排器**按拓扑顺序检查已有 Sub Issues（复用已有编号避免重复），再创建 GitHub Sub Issues，并将前置依赖替换为真实 `#<number>`：
   ```bash
   gh issue create --parent "$PARENT" --title "<task-slug>" --body-file - <<'EOF'
   ## Builds
   ...

   ## Acceptance Criteria
   - [ ] ...

   ## Blocked By
   None
   EOF
   ```
5. 将含真实 `#<number>` 的 Mermaid DAG 摘要评论到 Parent Issue。

## 输出
- 结构化 Task Plan 与拓扑顺序（内存回复）
- GitHub Sub Issues + Parent Issue DAG 摘要评论

## 约束
- 禁止在仓库写入本地 task Markdown 或 `DAG.md`（GitHub Sub Issue 为唯一任务账本）
- `@architect` 不执行 `gh issue create`、git 写操作或 worktree 操作
- 依赖存在环或 Task 无法独立理解时必须阻止并报告
