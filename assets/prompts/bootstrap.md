<EXTREMELY_IMPORTANT>
全流程开发工作流已启用（OpenCode v2.3+）。

可用命令（`/flow-*` 避让 OpenCode 内置 `/goal`、`/review`、`/init`）：
- `/flow-setup` — 初始化（探测环境 → 确认 `AGENTS.md` Project Profile）
- `/flow-requirements` — 需求澄清 → PRD → GitHub Parent Issue（Flow Record）
- `/flow-design` — `docs/specs/` 活规格 + `Testing Decisions` + ADR → Planning PR
- `/flow-tasks` — 垂直切片拆解 → GitHub Sub Issues（唯一任务账本）
- `/flow-code` — worktree 编码 + 行为 TDD（RED→GREEN）→ PR
- `/flow-review` — 双轴 PR 审查 / Flow 独立验收 → 合并与清理
- `/flow-release` — ⚠️ 仅手动：版本 → Release PR → tag → GitHub Actions 发布

另提供 `flow-research` 技能供按需调研；内置 `/goal` 用于无人值守续跑，`/review` 保留给本地 diff 快看。
输入 `@dev-lifecycle` 按场景自动分诊并调度 `@architect` / `@developer` / `@reviewer`（终点为合并与独立验收，不含发布）。
</EXTREMELY_IMPORTANT>
