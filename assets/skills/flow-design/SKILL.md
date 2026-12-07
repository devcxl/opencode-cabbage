---
name: flow-design
description: 用于编写与语义同步 docs/specs/ 活规格、技术方案、Testing Decisions 与 ADR，并提交 Planning PR。当需求已确认进入设计、存量方案需补 Testing Decisions，或合并后需同步活规格时触发；不要用于任务拆解或业务编码。
---

# flow-design

产出或更新 `docs/specs/` 活规格（含 `Testing Decisions`）与必要 ADR，通过 Planning PR 合入形成设计基线；也承担存量 Design Amendment 与合并后语义同步。

## 适用与前置
- **输入**：`docs/prd/<slug>.md`、既有 `docs/specs/`、已有 `docs/adr/`、根 `CONTEXT.md`、Parent Issue 编号
- **前置**：普通设计须 `/flow-requirements` 已完成并获用户确认

## 步骤

### 模式 A：普通设计基线（Planning PR）
1. 编排器基于默认分支拉设计分支（子 agent `@architect` 仅写 `docs/**`，不执行 git 写命令）：
   ```bash
   BASE=$(gh repo view --json defaultBranchRef --jq '.defaultBranchRef.name')
   git checkout "$BASE" && git pull origin "$BASE"
   git checkout -b "feat/<slug>-design"
   ```
2. 识别 **Module / Interface / Seam / Adapter**，检查：
   - **Depth**：Interface 尽量小而完整，复杂性隐藏在 Module 内部，避免浅透传层或 `FooService/FooServiceImpl` 空壳。
   - **真实 Seam**：调用者与测试共用同一公共 Seam；仅存在真实替换需求或多个 Adapter 时才引入抽象。
   - **简单性（KISS / YAGNI / DRY≥3 / SRP）**：能用更简单方案时拒绝过度设计；不引入未要求的新技术栈。
3. 写入/更新 `docs/specs/<slug>.md`（已存在则原地语义更新），**必须包含 `Testing Decisions`**：
   ```markdown
   ## Testing Decisions

   ### <behavior>
   - Test Seam: <公共 Interface，禁止私有方法/调用顺序>
   - Observable Result: <可观察结果或错误>
   - Test Level: <与仓库一致的最窄有效层级>
   ```
4. **按需写 ADR** `docs/adr/<YYYY-MM-DD>-<slug>.md`（仅改变组件边界、拓扑、关键依赖或数据归属时写）：
   - 必需标题：`Context`（仅现状与约束）/ `Decision`（选择、理由与否决的备选）/ `Consequences`（正负面影响与负担）。
   - 已合并 ADR 不可改写或重命名；新决策用新文件显式取代旧决策。
5. 发现新领域术语经用户确认后写入根 `CONTEXT.md`。
6. 编排器提交、建 Planning PR 并附摘要评论到 Parent Issue（合并后成为设计基线）：
   ```bash
   git add docs/ CONTEXT.md && git commit -m "docs: <slug> design baseline"
   git push -u origin "feat/<slug>-design"
   gh pr create --base "$BASE" --head "feat/<slug>-design" \
     --title "design: <slug>" --body "Planning Baseline for <slug>"
   ```

### 模式 B：存量 Design Amendment（兼容门）
当 tasks / code / review 发现旧方案缺 `Testing Decisions` 时，在**当前 stage 内**受限补齐：
- 只读取 Design Gap 与既有公共 Interface，仅补充缺失行为的 `Testing Decisions`，不重写其他设计。
- 不建 design 分支、Planning PR 或新 ADR，不回退 lifecycle stage。
- 若暴露高风险架构取舍或无法确定稳定 Seam → 暂停交由用户决策。

### 模式 C：活规格语义同步（Living Specs）
功能或修复 PR 合并后，将**当前仍成立的行为变化**语义合入 `docs/specs/<module>.md`（不原样覆盖丢失上下文）：
- 单一事实源：仓内相对路径链接（带扩展名），不复制正文，不留 `TODO`/`TBD`/`FIXME`，不用 `v2-final`/`_latest` 命名。
- Mermaid 围栏必须闭合；若仓库有文档站，执行文档构建确认无死链。

## 输出
- `docs/specs/<slug>.md`（含 `Testing Decisions`）
- 按需 `docs/adr/<YYYY-MM-DD>-<slug>.md` 与 `CONTEXT.md` 更新
- Planning PR（模式 A）

## 约束
- 禁止为单个假设 Adapter 创建 Seam，或以私有方法/内部状态作为 Test Seam
- ADR 与已有决策冲突时必须显式标注，不得静默覆盖
- 禁止直接 push 默认分支；已有完整 `Testing Decisions` 时不重复 amendment
- 统一文档目录：`docs/specs/`（活规格）、`docs/adr/`（不可变决策）、`docs/prd/`（PRD）、`docs/dev/research/`（调研）、`docs/guides/`（指南）；不写本地 task Markdown
