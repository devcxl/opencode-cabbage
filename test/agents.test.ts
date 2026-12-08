import { describe, it, expect, beforeEach, afterEach } from "vitest"
import fs from "node:fs"
import path from "node:path"
import os from "node:os"
import { buildAgentPayloads, loadAgents, type AgentRule } from "../src/plugin/agents.js"
import { matchPermissionRules } from "../src/kernel/permission.js"

const AGENTS_DIR = path.resolve(import.meta.dirname || __dirname, "..", "assets", "agents")

let tmpDir: string

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cabbage-test-"))
})

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

function writeAgent(name: string, mode: string, extraFrontmatter = ""): string {
  const content = `---
name: ${name}
description: Test agent ${name}
mode: ${mode}
${extraFrontmatter}
---

You are a test agent. Do test things.
`
  const filePath = path.join(tmpDir, `${name}.md`)
  fs.writeFileSync(filePath, content, "utf8")
  return filePath
}

describe("loadAgents", () => {
  it("returns empty array for non-existent dir", () => {
    expect(loadAgents("/non/existent/path")).toEqual([])
  })

  it("loads agents from both root and team dir, skipping non-md / invalid files", () => {
    writeAgent("root-agent", "primary", "color: '#abc'")
    fs.mkdirSync(path.join(tmpDir, "team"), { recursive: true })
    fs.writeFileSync(
      path.join(tmpDir, "team", "team-agent.md"),
      "---\nname: team-agent\ndescription: Team\nmode: subagent\n---\nbody",
      "utf8",
    )
    fs.writeFileSync(path.join(tmpDir, "readme.txt"), "not an agent", "utf8")
    fs.writeFileSync(path.join(tmpDir, "nofm.md"), "no frontmatter", "utf8")
    fs.writeFileSync(path.join(tmpDir, "noname.md"), "---\ndescription: x\n---\nbody", "utf8")

    const result = loadAgents(tmpDir)
    expect(result.map((a) => a.key)).toEqual(["root-agent", "team-agent"])
    expect(result[0]!.color).toBe("#abc")
  })

  it("ignores deprecated V1 permission/tools/capabilities frontmatter", () => {
    writeAgent(
      "v1-agent",
      "subagent",
      "tools:\n  write: false\ncapabilities:\n  create_pr: false\npermission:\n  bash:\n    \"*\": \"deny\"",
    )
    const [agent] = loadAgents(tmpDir)
    expect(agent?.permissions).toBeUndefined()
    expect((agent as unknown as Record<string, unknown>).capabilities).toBeUndefined()
  })

  it("parses native permissions array preserving order and skipping malformed rules", () => {
    writeAgent(
      "perm-agent",
      "subagent",
      `permissions:
  - action: shell
    resource: "*"
    effect: deny
  - action: shell
    effect: allow
  - action: shell
    resource: "git push*"
    effect: maybe
  - just-a-string
  - action: edit
    resource: ".worktree/**"
    effect: allow`,
    )
    expect(loadAgents(tmpDir)[0]!.permissions).toEqual([
      { action: "shell", resource: "*", effect: "deny" },
      { action: "edit", resource: ".worktree/**", effect: "allow" },
    ])
  })
})

describe("4 核心 Agent 资产（dev-lifecycle / architect / developer / reviewer）", () => {
  const agents = loadAgents(AGENTS_DIR)

  it("仅包含 4 个核心角色，无已移除的 goal-verify / researcher / backend / frontend", () => {
    expect(agents.map((a) => a.key).sort()).toEqual(["architect", "dev-lifecycle", "developer", "reviewer"])
  })

  it("dev-lifecycle 委派 @reviewer 独立验收、使用内置 /goal、使用单任务账本与防注入约束", () => {
    const dev = agents.find((a) => a.key === "dev-lifecycle")!
    expect(dev.prompt).toContain("`@reviewer`")
    expect(dev.prompt).toContain("flow-research")
    expect(dev.prompt).toContain("docs/specs/")
    expect(dev.prompt).toContain("不可信")
    expect(dev.prompt).not.toContain("@goal-verify")
    expect(dev.prompt).not.toContain("@researcher")
    expect(dev.prompt).not.toContain("docs/dev/tasks/")
    expect(dev.prompt).not.toContain("goal({op:")
    expect(dev.prompt).not.toContain("cabbage({op:")
  })

  it("architect 仅可写 docs/**（禁止 assets/**）且绑定 flow-design / flow-tasks / flow-research", () => {
    const arch = agents.find((a) => a.key === "architect")!
    const edit = (arch.permissions ?? []).filter((r) => r.action === "edit")
    const skill = (arch.permissions ?? []).filter((r) => r.action === "skill")
    expect(matchPermissionRules(edit, "docs/specs/auth.md", "edit")).toBe("allow")
    expect(matchPermissionRules(edit, "assets/foo.md", "edit")).toBe("deny")
    expect(matchPermissionRules(edit, "src/index.ts", "edit")).toBe("deny")
    expect(matchPermissionRules(skill, "flow-design", "skill")).toBe("allow")
    expect(matchPermissionRules(skill, "flow-tasks", "skill")).toBe("allow")
    expect(matchPermissionRules(skill, "flow-research", "skill")).toBe("allow")
    expect(matchPermissionRules(skill, "flow-code", "skill")).toBe("deny")
  })

  it("developer 仅在 worktree 内可写、绑定 flow-code、无硬编码 npm/push/PR 指令", () => {
    const dev = agents.find((a) => a.key === "developer")!
    expect(dev.mode).toBe("subagent")
    const rules = dev.permissions ?? []
    const edit = rules.filter((r) => r.action === "edit")
    expect(matchPermissionRules(edit, ".worktree/task-a/src/a.ts", "edit")).toBe("allow")
    expect(matchPermissionRules(edit, "/repo/.worktree/task-a/src/a.ts", "edit")).toBe("allow")
    expect(matchPermissionRules(edit, "src/a.ts", "edit")).toBe("deny")
    expect(matchPermissionRules(edit, "/repo/src/a.ts", "edit")).toBe("deny")

    const shell = rules.filter((r) => r.action === "shell")
    expect(shell[0]).toEqual({ action: "shell", resource: "*", effect: "deny" })
    expect(shell.at(-1)?.effect).toBe("deny")
    expect(matchPermissionRules(shell, "git add src/a.ts", "shell")).toBe("allow")
    expect(matchPermissionRules(shell, "git commit -m 'feat: x'", "shell")).toBe("allow")
    expect(matchPermissionRules(shell, "git checkout -- src/a.ts", "shell")).toBe("allow")
    for (const forbidden of [
      "git checkout -b feat/x",
      "git push origin feat/x",
      "git worktree add .worktree/x",
      "gh pr create --title x",
      "gh pr merge 1",
      "gh issue create --title x",
    ]) {
      expect(matchPermissionRules(shell, forbidden, "shell"), forbidden).toBe("deny")
    }

    expect(dev.prompt).toContain("flow-code")
    expect(dev.prompt).not.toContain("npm test")
    expect(dev.prompt).not.toContain("git push")
    expect(dev.prompt).not.toContain("gh pr create")
  })
})

describe("Profile 测试命令安全收敛（#137）", () => {
  const bashRulesOf = (testCommand: string, key: string, regressionCommand = ""): AgentRule[] => {
    const payload = buildAgentPayloads(AGENTS_DIR, testCommand, regressionCommand).find((p) => p.key === key)
    return ((payload?.fields.permissions ?? []) as AgentRule[]).filter((r) => r.action === "shell")
  }

  it("含 {testPaths} 渲染为固定前缀 + 空格 + `*`，并可选精确放行 regressionCommand", () => {
    for (const key of ["developer", "reviewer"]) {
      const shell = bashRulesOf("npm test -- {testPaths}", key, "npm test")
      expect(shell, key).toContainEqual({ action: "shell", resource: "npm test -- *", effect: "allow" })
      expect(shell, key).toContainEqual({ action: "shell", resource: "npm test", effect: "allow" })
      expect(matchPermissionRules(shell, "npm test -- test/foo.test.ts", "shell"), key).toBe("allow")
      expect(matchPermissionRules(shell, "npm test", "shell"), key).toBe("allow")
      for (const cmd of ["npm test-evil", "npm install", "npm run build", "npm publish", "npm exec -- rm -rf /", "npm ci"]) {
        expect(matchPermissionRules(shell, cmd, "shell"), `${key}: ${cmd}`).toBe("deny")
      }
    }
  })

  it("不含 {testPaths} 拆为精确匹配与空格边界前缀，阻断同前缀拼写绕过", () => {
    const shell = bashRulesOf("pytest", "developer")
    expect(matchPermissionRules(shell, "pytest", "shell")).toBe("allow")
    expect(matchPermissionRules(shell, "pytest test/foo.py", "shell")).toBe("allow")
    expect(matchPermissionRules(shell, "pytest-evil", "shell")).toBe("deny")
    expect(matchPermissionRules(shell, "pytest publish", "shell")).toBe("deny")
  })

  it("拒绝裸通用 shell/解释器/包管理器与 shell 元字符（杜绝权限放大）", () => {
    for (const unsafe of ["", "{testPaths}", "npm", "npm {testPaths}", "bash", "/bin/sh", "sudo", "node", "npm test && rm -rf /", "pytest; id"]) {
      const shell = bashRulesOf(unsafe, "developer")
      expect(shell.some((r) => r.resource.includes("<profile-test-command>")), unsafe).toBe(false)
      expect(matchPermissionRules(shell, "npm install", "shell"), unsafe).toBe("deny")
      expect(matchPermissionRules(shell, "bash -c id", "shell"), unsafe).toBe("deny")
      expect(matchPermissionRules(shell, "npm test && rm -rf /", "shell"), unsafe).toBe("deny")
    }
  })

  it("注册载荷中不存在未替换的占位符", () => {
    for (const payload of buildAgentPayloads(AGENTS_DIR, "npm test -- {testPaths}", "npm test")) {
      const rules = (payload.fields.permissions ?? []) as AgentRule[]
      for (const rule of rules) {
        expect(rule.resource, payload.key).not.toContain("<profile-test-command>")
      }
    }
  })
})
