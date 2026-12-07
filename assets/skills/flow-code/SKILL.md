---
name: flow-code
description: 用于在 worktree 内按公共 Test Seam 行为 TDD（RED→GREEN→regression→verification）实现 Task 并本地提交。当进入编码阶段或修复 Bug 时触发；不要用于 PR 审查、合并或任务拆解。
---

# flow-code

认领 Task Record（GitHub Sub Issue），在独立 `.worktree/<task-slug>` 内按行为 TDD 协议实现代码与测试并本地提交（由 `@dev-lifecycle` 负责 worktree 创建、push 与 PR）。

## 适用与前置
- **输入**：Task Record（`Builds` / `Acceptance Criteria`）、`docs/specs/` 的 `Testing Decisions`、根 `AGENTS.md` `## Project Profile`（`test command` / `regression command`）
- **前置**：设计基线与前置依赖 Task 已合并；若 `Testing Decisions` 缺失或只能通过内部实现观测行为 → 停止编码并返回 Design Gap

## 步骤
1. **准备 worktree（编排器执行）**：
   ```bash
   BASE=$(gh repo view --json defaultBranchRef --jq '.defaultBranchRef.name')
   git worktree add ".worktree/<task-slug>" -b "feat/<task-slug>" "$BASE"
   cd ".worktree/<task-slug>" && pwd
   ```
   （已存在时校验分支一致后复用；Bug 修复用 `fix/<slug>`。）
2. **逐行为执行 TDD 循环（一次一个最窄行为切片，advisory + self-report）**：
   - **`cycle-start`**：从 `Testing Decisions` 选 1 个未满足行为，声明 `cycle / behavior / test_seam / test`。
   - **`red`**：只写该行为的测试（通过公共 Test Seam 触发与观测，名称描述行为），运行 Profile `test command` 确认**因目标行为未实现而失败**（环境/语法错误不算 RED 证据）。
   - **`green`**：编写使测试通过的最小实现，仅做当前 cycle 内的局部行为保持整理，运行 `test command` 确认 PASS。
   - **`abandon-cycle`**（必要时）：测试设计有误或需重设计时回退当前修改（`git checkout -- <files>`），记录原因后重开 `cycle-start`。
3. **`final-regression`**：全部 cycle 完成后，运行 Profile `regression command`，确认全量通过（记录 `passed / failed / total`）。
4. **`final-verification`**：对照 `Acceptance Criteria` 逐条确认均由公共 Test Seam 行为测试或验证命令覆盖（记录 `total / met / pending`）。
5. **本地提交（多次小提交，Conventional Commits，不 push）**：
   ```bash
   git add <changed-files>
   git commit -m "feat: <concise-summary>"
   ```
6. 交回 `@dev-lifecycle` 执行 `git push` 与 `gh pr create`（测试质量由 CI 把关）。

## 输出
- `.worktree/<task-slug>` 上的本地 commits（branch + head SHA）
- 简洁 TDD self-report（每 cycle `cycle-start / red / green`、`final-regression`、`final-verification`）

## 约束
- **好测试反模式禁止**：不测试私有方法/调用次数/调用顺序；不绕过公共 Seam 侧信道验库或内部状态；不用同算法循环论证；不先批量写完所有测试再实现；不为 mock 造生产抽象
- 不跳过 RED、不伪造测试输出、不在 `abandon-cycle` 后保留残余修改
- 只改 Task 相关文件；遵循仓库 `AGENTS.md` 工程原则（KISS/YAGNI/DRY/SRP），不引入未约定第三方依赖、不提交密钥
- 禁止 `git add .`（限定文件）；`@developer` 禁止 `git push`、创建 PR 或操作 Issue
- 若改动影响系统对外行为或用户指南，同 PR 同步更新 `docs/specs/` 与 `docs/guides/`
