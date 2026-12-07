---
name: flow-review
description: 用于 PR 双轴只读审查（规格轴 + 规范轴）、Flow 整体验收核查以及审查通过后的合并与 worktree 清理。当 PR 待审、合并或 Flow 完成需独立验收时触发；不要用于日常本地未提交 diff 快看（用原生 /review）或编写业务代码。
---

# flow-review

定义两种只读核查模式与编排器合并收尾流程。`@reviewer` **全程只读**，所有 `gh pr review` / `gh pr merge` / `git worktree remove` 由 `@dev-lifecycle` 执行。

## 适用与前置
- **输入**：
  - PR 审查模式：本地 worktree 路径、PR 编号、Task Record（Sub Issue）、PRD 与 `docs/specs/`（含 `Testing Decisions`）
  - 整体验收模式：Flow Record（Parent Issue）编号与 `docs/specs/`
- **前置**：PR 已创建；存量 Design 缺 `Testing Decisions` 时先返回 Design Gap，不提前下结论

## 步骤

### 模式 A：PR 双轴审查（`@reviewer` 只读执行）
1. 在编排器提供的本地 worktree/分支内用 `git diff` / `gh pr diff <pr>` / `Read` 读取真实源码与上下游（不切分支）。
2. **规格轴（Specification — 是否做对的事）**：
   - 对照 PRD、Task `Builds`、`Acceptance Criteria` 与 `Testing Decisions` 检查遗漏、边界/错误/状态转换偏差与 scope creep。
   - 核查每条 AC 是否由约定的公共 Test Seam 行为测试证明（实现与测试共同误解需求仍须报告）。
3. **规范轴（Convention — 是否写得正确）**：
   - 仓库文档化规范与 ADR 优先；参考 `references/smell-baseline.md`（气味属判断性建议，不冒充硬规）。
   - 检查 KISS / YAGNI / DRY≥3 / SRP、浅 Module/空壳抽象/假设 Adapter 的 Seam；跳过 formatter/lint/typecheck 已强制的机械项。
   - 核查测试描述行为且避免私有方法/调用顺序/侧信道/循环论证；**明确不检查 commit 历史顺序**。
4. 分轴输出结构化结论（**不混排、不互相抵消**；任一轴有 Critical/High → `CHANGES_REQUESTED`，否则 `APPROVED`）：
   ```text
   ## 审查结论: APPROVED | CHANGES_REQUESTED
   ### 摘要
   ### 规格轴 (PASS|FAIL | 发现数: N | 最高严重度: ...)
   - [SPEC][SEVERITY] 标题 — path:line | 问题 | 修复建议
   ### 规范轴 (PASS|FAIL | 发现数: N | 最高严重度: ...)
   - [CONVENTION][SEVERITY] 标题 — path:line | 问题 | 修复建议
   ```

### 模式 B：Flow 整体验收（`@reviewer` fresh-context 只读执行）
全部 Task PR 合并后，从空白上下文核查 Flow Record（Parent Issue）：
1. 用 `gh issue view <n>` 读取 Objective 与全部 AC，逐条拆解。
2. 阅读完整相关文件与 `docs/specs/`，按需运行 Profile 测试命令，并用 `gh pr list` / `gh pr checks` 确认关联 PR 已合并且 CI 全绿。
3. 逐条给出结论与真实证据：`SATISFIED` / `NOT SATISFIED` / `UNCERTAIN`。全部 `SATISFIED` 方可通过；任一未满足须输出缺口报告。

### 合并与清理（`@dev-lifecycle` 执行）
```bash
gh pr review <pr> --approve   # 或 --request-changes --body "<原因>"
HEAD_SHA=$(gh pr view <pr> --json headRefOid --jq .headRefOid)
gh pr merge <pr> --squash --delete-branch --match-head-commit "$HEAD_SHA"
git worktree remove ".worktree/<task-slug>"   # 脏目录时提示用户处理，不强删
```
已合并 PR 幂等跳过；清理失败记录警告不阻塞。

## 输出
- 分轴审查报告（`APPROVED` / `CHANGES_REQUESTED`）或整体验收证据报告（`SATISFIED` / 缺口）
- 已合并 PR 与已清理 worktree（编排器）

## 约束
- **禁止通过 WebFetch 或浏览器拉取远程 PR 页面代码**，必须本地读取真实源码
- `@reviewer` 禁止修改文件、切分支或执行 `gh pr review` / `gh pr merge` / `git push`
- 禁止默认使用 `--force` 强制清理 worktree
- 合并前必须确认 CI 全绿 + `--match-head-commit` 匹配已验证 head SHA
