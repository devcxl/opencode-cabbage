---
name: flow-requirements
description: 用于渐进式需求澄清、沉淀 PRD 并创建 GitHub Parent Issue（Flow Record）。当新功能或需求模糊需要访谈定稿时触发；不要用于技术方案设计、Bug 快修或纯调研。
---

# flow-requirements

用「战争迷雾」方法逐个澄清前沿待决策问题，凝固 PRD，并创建 GitHub Parent Issue（Flow Record）作为目标与验收权威。

## 适用与前置
- **前置**：`gh` CLI 已认证（未认证提示 `gh auth login`）
- **输入**：用户功能描述（如已有 `docs/dev/decision-map.md` 则从中断点续跑）

## 步骤
1. **Phase A — 建立决策映射（Decision Map）**：在 `docs/dev/decision-map.md` 创建 2–4 个当前可见前沿 Ticket（含 `slug` / `Blocked by` / `Status` / `Type` / `Question` / `Answer`），不试图一次穷举。
   - Ticket 类型：`Grilling`（对话澄清）/ `Research`（加载 `flow-research` 核查）/ `Prototype`（最小验证）。
2. **Phase B — 渐进式解决**：
   - 每次只处理**一个**未阻塞 Ticket（`Status: in-progress` → `resolved` 并记录 Answer）。
   - `Grilling` 型**一次只问一个问题**，附推荐选项；可用追问：“然后呢？”“不做会怎样？”“谁来判断做对了？”。
   - 出现新问题时追加前沿 Ticket，直至全部 resolved。
3. **Phase C — 凝固 PRD**：从 Answer 提炼 PRD 写入 `docs/prd/<slug>.md`（已存在则更新），请用户确认一次需求基线。
4. **Phase D — 创建 Flow Record**：使用英文 kebab-case 功能短语作为标题（已有编号则复用，不重复创建）：
   ```bash
   gh issue create --title "<functional-slug>" --body-file - <<'EOF'
   ## Objective
   <目标>

   ## Acceptance Criteria
   - [ ] <可验证验收标准>

   ## Stages
   - [x] requirements
   - [ ] design
   - [ ] tasks
   - [ ] code
   - [ ] review
   EOF
   ```
5. **术语同步**：澄清中确认的新领域术语即时写回根 `CONTEXT.md`；冲突时暂停确认。

## 输出
- `docs/dev/decision-map.md`（PRD 确认后可删除）
- `docs/prd/<slug>.md`
- GitHub Parent Issue（Flow Record）

## 约束
- 不跳过 Phase A/B 直接输出 PRD
- 不一次向用户抛出多个问题
- Issue 创建失败时记录错误，不阻塞 PRD 落盘；不创建重复 Parent Issue
