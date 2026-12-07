---
name: flow-release
description: 用于人工触发的版本发布流程（版本提议 → Release PR → 合并打 tag → 监控 GitHub Actions 发布）。仅当用户显式要求发版时触发；不要在自动开发流中触发。
---

# flow-release

按根 `AGENTS.md` `## Project Profile` 的 Release 规则完成技术栈无关的版本发布，实际发布交由项目自己的 GitHub Actions release workflow。

## 适用与前置
- **前置**：仅人工触发；待发布 PR 已全部合并、默认分支最新且 CI 全绿；Release Profile 已确认
- **输入**：用户对提议版本号与 Release Notes 的确认

## 步骤
1. **确定版本号**：聚合上一 tag 后全部 commit，按 `version bump rule`（`breaking→major, feature→minor, fix→patch`，0.x breaking 同样 major）提议版本；未分类 commit 请用户分类：
   ```bash
   git describe --tags --abbrev=0
   git log --oneline <last-tag>..HEAD
   ```
2. **创建 Release 分支并更新版本文件**（按 Profile `version file`，确认无同名 tag）：
   ```bash
   git checkout -b "release/<version>"
   # 更新 Profile 指定的版本文件
   git add <version-files> && git commit -m "chore: release <version>"
   git push -u origin "release/<version>"
   ```
3. **创建 Release PR**（用户确认后）：
   ```bash
   gh pr create --base <default-branch> --head "release/<version>" \
     --title "release: <version>" --body "<release notes>"
   ```
4. **合并并推送 tag**（按 Profile `tag format`）：
   ```bash
   HEAD_SHA=$(gh pr view <pr> --json headRefOid --jq .headRefOid)
   gh pr merge <pr> --squash --delete-branch --match-head-commit "$HEAD_SHA"
   MERGE_SHA=$(gh pr view <pr> --json mergeCommit --jq .mergeCommit.oid)
   git tag "v<version>" "$MERGE_SHA"
   git push origin "v<version>"
   ```
5. **监控发布 workflow**：跟踪 Profile 指定的 GitHub Actions release workflow 运行结果。瞬时失败可重跑；代码/配置缺陷转 Corrective Flow 并发布新版本。

## 输出
- 确认后的版本号与 Release PR
- 已推送的不可变 tag 与 GitHub Actions 发布结果

## 约束
- **严禁在自动模式中执行**（必须人工显式触发并确认版本）
- 严禁假设 npm 或特定生态；必须遵循 Project Profile + 项目 release workflow
- 禁止跳过 CI 直接发布；tag 已存在时阻止重复发布，绝不强制覆盖
