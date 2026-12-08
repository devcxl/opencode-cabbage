import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { buildAgentPayloads, type AgentRule } from "../../src/plugin/agents.js"
import { matchPermissionRules } from "../../src/kernel/permission.js"
import { makeHarness } from "./harness.js"
import type { Harness } from "./harness.js"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const agentsDir = path.join(projectRoot, "assets", "agents")

describe("buildAgentPayloads — 4 角色资产加载与原生 permissions 装配", () => {
  const payloads = buildAgentPayloads(agentsDir, "npm test -- {testPaths}", "npm test")

  it("加载全部 4 个核心 agent", () => {
    expect(payloads.map((p) => p.key).sort()).toEqual(["architect", "dev-lifecycle", "developer", "reviewer"])
  })

  it("payload 含 V2 原生字段（无 V1 prompt/permission 结构）", () => {
    const architect = payloads.find((p) => p.key === "architect")!
    expect(typeof architect.fields.system).toBe("string")
    expect(architect.fields.mode).toBe("subagent")
    expect(architect.fields.color).toBe("#00bcd4")
    expect(architect.fields.prompt).toBeUndefined()
    expect(architect.fields.permission).toBeUndefined()
    const rules = architect.fields.permissions as AgentRule[]
    expect(rules).toContainEqual({ action: "skill", resource: "flow-design", effect: "allow" })
    expect(rules).toContainEqual({ action: "skill", resource: "flow-research", effect: "allow" })
    expect(rules).toContainEqual({ action: "edit", resource: "docs/**", effect: "allow" })
  })

  it("developer 与 reviewer 均使用安全前缀测试命令与精确回归命令", () => {
    for (const key of ["developer", "reviewer"]) {
      const rules = payloads.find((p) => p.key === key)!.fields.permissions as AgentRule[]
      expect(rules, key).toContainEqual({ action: "shell", resource: "npm test -- *", effect: "allow" })
      expect(rules, key).toContainEqual({ action: "shell", resource: "npm test", effect: "allow" })
      expect(rules.some((r) => r.action === "shell" && r.resource === "npm*"), key).toBe(false)
    }
  })

  it("Profile 未配置测试命令时丢弃占位规则", () => {
    const emptyPayloads = buildAgentPayloads(agentsDir, "")
    for (const key of ["developer", "reviewer"]) {
      const rules = emptyPayloads.find((p) => p.key === key)!.fields.permissions as AgentRule[]
      expect(rules.some((r) => r.resource.includes("<profile-test-command>")), key).toBe(false)
      expect(rules.some((r) => r.action === "shell" && r.resource === "*" && r.effect === "allow"), key).toBe(false)
    }
  })
})

describe("server agent transform — 装配、零自定义工具与同名遮蔽告警", () => {
  let tmpDir: string
  let harness: Harness

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "cabbage-server-perm-"))
    await writeFile(
      path.join(tmpDir, "AGENTS.md"),
      "## Project Profile\n\n- test command: `npm test -- {testPaths}`\n- regression command: `npm test`\n",
      "utf8",
    )
    harness = await makeHarness(tmpDir, projectRoot)
  })

  afterEach(async () => {
    harness.cleanup()
    await rm(tmpDir, { recursive: true, force: true })
  })

  it("注入 4 个核心 agent 且不注册旧 goal / cabbage 工具", () => {
    expect(harness.agentEditor.list().map((a) => a.id).sort()).toEqual([
      "architect",
      "dev-lifecycle",
      "developer",
      "reviewer",
    ])
    expect(harness.toolAdds).toEqual([])
  })

  it("developer 注册载荷放行测试与回归命令，拒绝提权命令", () => {
    const shell = ((harness.agentEditor.get("developer")?.permissions ?? []) as AgentRule[]).filter(
      (r) => r.action === "shell",
    )
    expect(matchPermissionRules(shell, "npm test -- test/a.test.ts", "shell")).toBe("allow")
    expect(matchPermissionRules(shell, "npm test", "shell")).toBe("allow")
    for (const cmd of ["npm test-evil", "npm install", "npm run build", "npm publish", "npm exec -- rm -rf /"]) {
      expect(matchPermissionRules(shell, cmd, "shell"), cmd).toBe("deny")
    }
  })

  it("用户同名 agent 遮蔽内置 agent 时保留用户定义并输出告警（#137）", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    try {
      const editor = harness.agentEditor
      editor.update("reviewer", (a) => {
        a.system = "custom reviewer"
      })
      const transformCb = (harness.ctx.agent as { transform: { mock: { calls: Array<[unknown]> } } }).transform.mock
        .calls[0]![0] as (e: unknown) => void
      transformCb(editor)

      expect(editor.get("reviewer")!.system).toBe("custom reviewer")
      const warns = warnSpy.mock.calls.map((c) => c.map(String).join(" ")).join("\n")
      expect(warns).toContain('agent "reviewer" already defined')
    } finally {
      warnSpy.mockRestore()
    }
  })
})

describe("server agent 注册校验护栏", () => {
  let tmpDir: string
  let warnSpy: ReturnType<typeof vi.spyOn>
  let harness: Harness

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "cabbage-agent-guard-"))
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    harness = await makeHarness(tmpDir, projectRoot, { agentUpsert: false })
  })

  afterEach(async () => {
    harness.cleanup()
    warnSpy.mockRestore()
    await rm(tmpDir, { recursive: true, force: true })
  })

  it("缺失 agent 未进入宿主注册表时输出告警", () => {
    const messages = warnSpy.mock.calls.map((call) => call.map(String).join(" ")).join("\n")
    expect(messages).toContain("agent registration incomplete")
    expect(messages).toContain("dev-lifecycle")
  })
})
