---
name: flow-setup
description: 用于探测仓库环境并确认写入根 AGENTS.md 的 Project Profile。当首次启用工作流或切换新项目时触发；不要用于需求澄清、编码或版本发布。
---

# flow-setup

探测 git/gh 与 workflow 就绪状态，经用户确认后将技术栈无关的 `## Project Profile` 写入根 `AGENTS.md`。

## 适用与前置
- **前置**：`gh` CLI 已安装并认证（未认证时提示执行 `gh auth login` 后重试）
- **输入**：用户对 readiness 报告与各 Profile 字段的确认

## 步骤
1. **探测环境**并输出 readiness 报告（缺失 CI/release workflow 时提醒用户补充）：
   ```bash
   gh auth status
   gh repo view --json nameWithOwner,defaultBranchRef
   ls .github/workflows/
   ```
2. **逐项向用户确认 Project Profile**（按项目实际技术栈，不假设 npm）：
   - `test command`（推荐带 `{testPaths}` 占位符，用于精确收敛子 agent 测试权限前缀）
   - `regression command`（全量回归精确命令）
   - `test file patterns` / `implementation file patterns`
   - `version bump rule` / `version file` / `tag format` / `release workflow`
3. **写入根 `AGENTS.md`**（已有区块则幂等替换为最新确认值）：
   ```markdown
   ## Project Profile

   - test command: `<runner test -- {testPaths}>`
   - regression command: `<runner test>`
   - test file patterns: `test/**/*.test.ts`
   - implementation file patterns: `src/**/*.ts`
   - version bump rule: `breaking→major, feature→minor, fix→patch`
   - version file: `package.json $.version`
   - tag format: `v{version}`
   - release workflow: `.github/workflows/release.yml`
   ```

## 输出
- 环境 readiness 报告
- 根 `AGENTS.md` 中的 `## Project Profile` 区块

## 约束
- 不写入未经用户确认的 Profile 字段
- `test command` 禁止填裸通用 shell/包管理器（如 `npm`、`bash`），避免触发安全拦截导致子 agent 无法跑测
- 向用户提示：测试命令在宿主环境执行，仅应对可信仓库运行
