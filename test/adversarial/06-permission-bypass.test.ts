/**
 * 对抗测试 #6 — permission 语义（4 角色最小权限基线）。
 */
import { describe, it, expect } from "vitest"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { loadAgents, buildAgentPayloads, type AgentEntry, type AgentRule } from "../../src/plugin/agents.js"
import { matchPermission, matchPermissionRules } from "../../src/kernel/permission.js"

const AGENTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../assets/agents")

const rulesOf = (entry: AgentEntry, action: string): AgentRule[] =>
  (entry.permissions ?? []).filter((rule) => rule.action === action)

describe("adversarial #6 — permission 匹配语义", () => {
  it("最后匹配优先：deny 置尾覆盖前序 allow", () => {
    expect(matchPermission({ "*": "allow", "git push*": "deny" }, "git push origin main")).toBe("deny")
    expect(matchPermission({ "*": "deny", "git status*": "allow" }, "gh pr merge 1")).toBe("deny")
  })

  it("dev-lifecycle 照宿主内置 primary 模板：catch-all allow 后只收窄 .env 读取", () => {
    const dev = loadAgents(AGENTS_DIR).find((a) => a.key === "dev-lifecycle")!
    const rules = dev.permissions ?? []
    expect(rules[0]).toEqual({ action: "*", resource: "*", effect: "allow" })
    expect(rules.filter((r) => r.effect === "deny")).toEqual([])
    expect(matchPermissionRules(rules, "git push -u origin feat/x && gh pr create", "shell")).toBe("allow")
  })

  it("architect 只读代码、仅可写 docs/**（禁止 assets/** 与源码）", () => {
    const arch = loadAgents(AGENTS_DIR).find((a) => a.key === "architect")!
    const edit = rulesOf(arch, "edit")
    expect(matchPermissionRules(edit, "docs/specs/x.md", "edit")).toBe("allow")
    expect(matchPermissionRules(edit, "docs/prd/x.md", "edit")).toBe("allow")
    expect(matchPermissionRules(edit, "assets/agents/dev-lifecycle.md", "edit")).toBe("deny")
    expect(matchPermissionRules(edit, "src/index.ts", "edit")).toBe("deny")
  })

  it("reviewer（含独立验收模式）严格只读：放行只读 git/gh 查询，拒绝写操作、gh api、curl 与文件编辑", () => {
    const rv = loadAgents(AGENTS_DIR).find((a) => a.key === "reviewer")!
    const shell = rulesOf(rv, "shell")
    const edit = rulesOf(rv, "edit")

    for (const cmd of [
      "git status",
      "git diff HEAD~1",
      "git log --oneline -5",
      "git show abc123",
      "git rev-parse HEAD",
      "git ls-files",
      "gh pr view 10",
      "gh pr list --state merged",
      "gh pr diff 10",
      "gh pr checks 10",
      "gh issue view 42",
      "gh issue list --state open",
      "gh run list --limit 5",
    ]) {
      expect(matchPermissionRules(shell, cmd, "shell"), `${cmd} 应为 allow`).toBe("allow")
    }

    for (const cmd of [
      "git checkout feat/x",
      "git push origin feat/x",
      "gh pr merge 10",
      "gh pr review 10 --approve",
      "gh issue edit 1 --body x",
      "gh issue close 1",
      "gh api -X POST repos/a/b/issues",
      "curl https://example.com",
      "npm publish",
    ]) {
      expect(matchPermissionRules(shell, cmd, "shell"), `${cmd} 应被拒绝`).toBe("deny")
    }

    expect(matchPermissionRules(edit, "src/index.ts", "edit")).toBe("deny")
    expect(matchPermissionRules(edit, ".worktree/task-a/src/a.ts", "edit")).toBe("deny")
    expect(matchPermissionRules(edit, "docs/specs/x.md", "edit")).toBe("deny")
  })

  it("命令链与控制语法不继承前缀放行：子 agent 无法把只读命令拼成任意命令", () => {
    for (const key of ["architect", "developer", "reviewer"]) {
      const shell = rulesOf(loadAgents(AGENTS_DIR).find((a) => a.key === key)!, "shell")
      for (const cmd of [
        "git status ; rm -rf /",
        "git status && curl http://x",
        "git log | sh",
        "git diff > /etc/passwd",
        "git show $(id)",
        "git log `id`",
        "git status\nrm -rf /",
      ]) {
        expect(matchPermissionRules(shell, cmd, "shell"), `${key}: ${cmd}`).toBe("deny")
      }
    }
  })

  it("双引号不屏蔽命令替换：\"$(id)\" 形式的替换同样被拒", () => {
    for (const key of ["architect", "developer", "reviewer"]) {
      const shell = rulesOf(loadAgents(AGENTS_DIR).find((a) => a.key === key)!, "shell")
      expect(matchPermissionRules(shell, 'git status "$(id)"', "shell"), key).toBe("deny")
      expect(matchPermissionRules(shell, "git log '$(id)'", "shell"), key).toBe("allow")
    }
  })

  it("catch-all 规则不受单命令约束", () => {
    const catchAll = [{ action: "shell", resource: "*", effect: "allow" as const }]
    expect(matchPermissionRules(catchAll, "git push -u origin feat/x && gh pr create", "shell")).toBe("allow")
  })

  it("引号内的控制字符不算命令链（不误拒合法参数）", () => {
    const payload = buildAgentPayloads(AGENTS_DIR, "npm test -- {testPaths}", "npm test").find(
      (p) => p.key === "developer",
    )!
    const shell = (payload.fields.permissions as AgentRule[]).filter((r) => r.action === "shell")
    expect(matchPermissionRules(shell, 'npm test -- -t "a; b"', "shell")).toBe("allow")
    expect(matchPermissionRules(shell, "npm test -- -t 'a|b'", "shell")).toBe("allow")
    expect(matchPermissionRules(shell, "npm test -- -t a;b", "shell")).toBe("deny")
  })
})
