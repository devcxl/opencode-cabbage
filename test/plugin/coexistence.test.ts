import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { mkdtemp, writeFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { resetContextCache, CONTEXT_MARKER } from "../../src/kernel/context.js"
import { makeHarness } from "./harness.js"
import type { CompanionPreset, Harness } from "./harness.js"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const COMPANION_MARKER = "GITHUB_WEBHOOK_EVENT_MARKER"

function makeCompanion(overrides: Partial<CompanionPreset> = {}): CompanionPreset {
  return {
    pluginID: "opencode-github-webhook",
    skills: [
      {
        id: "github-webhook",
        name: "github-webhook",
        description: "GitHub webhook companion skill",
        path: "/companion/skills/github-webhook",
        content: "# webhook skill",
      },
    ],
    commands: [
      {
        name: "webhook-status",
        description: "Show webhook receiver status",
        execute: vi.fn(async () => undefined),
      },
    ],
    agents: [
      {
        id: "webhook-router",
        name: "webhook-router",
        mode: "subagent",
        system: "Route GitHub webhook notifications",
      },
    ],
    contextListeners: [
      async (event) => {
        await new Promise((resolve) => setTimeout(resolve, 0))
        const system = event.system as Array<{ type: string; text: string }>
        system.push({ type: "text", text: `## GitHub webhook event\n${COMPANION_MARKER}` })
      },
    ],
    ...overrides,
  }
}

const makeSystemEvent = (sessionID: string, agent = "build") => ({
  sessionID,
  agent,
  system: [] as Array<{ type: string; text: string }>,
})

describe("同宿主共存 — 注册与上下文钩子互不覆盖", () => {
  let tmpDir: string
  const harnesses: Harness[] = []

  const createHarness = async (companion?: CompanionPreset): Promise<Harness> => {
    const harness = await makeHarness(tmpDir, projectRoot, companion ? { companion } : {})
    harnesses.push(harness)
    return harness
  }

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "cabbage-coexistence-"))
    resetContextCache()
    await writeFile(path.join(tmpDir, "CONTEXT.md"), "## Terms\n- webhook\n", "utf8")
  })

  afterEach(async () => {
    for (const harness of harnesses.splice(0)) harness.cleanup()
    resetContextCache()
    await rm(tmpDir, { recursive: true, force: true })
  })

  it("伴随插件与 cabbage 的 skill / command / agent 条目同时存在且各自字段保持", async () => {
    const companion = makeCompanion()
    const harness = await createHarness(companion)

    expect(harness.companionPluginID).toBe("opencode-github-webhook")
    expect(harness.companionPluginID).not.toBe("opencode-cabbage")

    expect(harness.skillAdds).toHaveLength(9)
    expect(harness.skillAdds[0]).toBe(companion.skills![0])
    expect(harness.skillAdds.map((s) => s.id).sort()).toEqual(
      [
        "github-webhook",
        "flow-code",
        "flow-design",
        "flow-release",
        "flow-requirements",
        "flow-research",
        "flow-review",
        "flow-setup",
        "flow-tasks",
      ].sort(),
    )

    expect(harness.commandAdds).toHaveLength(8)
    expect(harness.commandAdds[0]).toBe(companion.commands![0])
    expect(harness.commandAdds.map((c) => c.name).sort()).toEqual(
      [
        "webhook-status",
        "flow-code",
        "flow-design",
        "flow-release",
        "flow-requirements",
        "flow-review",
        "flow-setup",
        "flow-tasks",
      ].sort(),
    )

    expect(harness.agentEditor.list().map((a) => a.id).sort()).toEqual([
      "architect",
      "dev-lifecycle",
      "developer",
      "reviewer",
      "webhook-router",
    ])
    expect(harness.agentEditor.get("webhook-router")).toBe(companion.agents![0])
  })

  it("已存在的同名 agent 保留已有定义并输出遮蔽告警", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    try {
      const existing = { id: "reviewer", name: "reviewer", system: "companion reviewer" }
      const harness = await createHarness(makeCompanion({ agents: [existing] }))

      expect(harness.agentEditor.get("reviewer")).toBe(existing)
      expect(harness.agentEditor.get("reviewer")!.system).toBe("companion reviewer")
      expect(harness.agentEditor.list().map((a) => a.id).sort()).toEqual([
        "architect",
        "dev-lifecycle",
        "developer",
        "reviewer",
      ])

      const warns = warnSpy.mock.calls.map((call) => call.map(String).join(" ")).join("\n")
      expect(warns).toContain('agent "reviewer" already defined')
    } finally {
      warnSpy.mockRestore()
    }
  })

  it("webhook 来源会话保留伴随监听器内容，cabbage 追加 bootstrap + Project Context", async () => {
    const harness = await createHarness(makeCompanion())
    expect(harness.sessionHookListeners.get("context")).toHaveLength(2)

    harness.sessions.set("webhook-sess", {
      agent: "build",
      metadata: { source: "opencode-github-webhook" },
      messages: [],
    })
    const event = makeSystemEvent("webhook-sess", "build")
    const system = event.system
    await harness.sessionHooks.get("context")!(event)

    expect(event.system).toBe(system)
    expect(event.system).toHaveLength(2)
    expect(event.system[0]!.text).toContain(COMPANION_MARKER)
    expect(event.system[0]!.text).not.toContain("EXTREMELY_IMPORTANT")
    expect(event.system[1]!.text).toContain("EXTREMELY_IMPORTANT")
    expect(event.system[1]!.text).toContain(CONTEXT_MARKER)
  })

  it("普通会话仅保留伴随监听器内容，cabbage 不追加且不重置 system", async () => {
    const harness = await createHarness(makeCompanion())
    harness.sessions.set("plain-sess", { agent: "build", metadata: {}, messages: [] })
    const event = makeSystemEvent("plain-sess", "build")
    const system = event.system
    await harness.sessionHooks.get("context")!(event)

    expect(event.system).toBe(system)
    expect(event.system).toHaveLength(1)
    expect(event.system[0]!.text).toContain(COMPANION_MARKER)
    expect(event.system[0]!.text).not.toContain("EXTREMELY_IMPORTANT")
    expect(event.system[0]!.text).not.toContain(CONTEXT_MARKER)
  })

  it("cabbage 保留全部原生钩子注册，伴随插件仍可调用未改写的 session.prompt / session.update", async () => {
    const harness = await createHarness(makeCompanion())

    expect(harness.sessionHooks.has("context")).toBe(true)
    expect(harness.permissionHooks.has("evaluate")).toBe(true)
    expect(harness.shellHooks.has("create.before")).toBe(true)

    expect(harness.sessionApi.prompt).not.toHaveBeenCalled()
    expect(harness.sessionApi.update).not.toHaveBeenCalled()

    const promptArgs = {
      sessionID: "webhook-sess",
      text: "你收到一条 GitHub webhook 通知。",
      delivery: "followup",
    }
    const updateArgs = {
      sessionID: "webhook-sess",
      metadata: { source: "opencode-github-webhook" },
    }
    const promptSnapshot = structuredClone(promptArgs)
    const updateSnapshot = structuredClone(updateArgs)

    await harness.sessionApi.prompt(promptArgs)
    await harness.sessionApi.update(updateArgs)

    expect(harness.sessionApi.prompt).toHaveBeenCalledWith(promptArgs)
    expect(harness.sessionApi.update).toHaveBeenCalledWith(updateArgs)
    expect(promptArgs).toEqual(promptSnapshot)
    expect(updateArgs).toEqual(updateSnapshot)
    expect((await harness.sessionApi.get({ sessionID: "webhook-sess" })).metadata).toEqual({
      source: "opencode-github-webhook",
    })
  })
})
