import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { mkdtemp, writeFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { buildFirstUserInjection } from "../../src/plugin/server.js"
import { resetContextCache, CONTEXT_MARKER } from "../../src/kernel/context.js"
import { resetWarnOnce } from "../../src/util/log.js"
import { makeHarness } from "./harness.js"
import type { Harness } from "./harness.js"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

let tmpDir: string
let harness: Harness

const makeSystemEvent = (sessionID = "sess-1", agent = "build") => ({
  sessionID,
  agent,
  system: [] as Array<{ type: string; text: string }>,
})

beforeEach(async () => {
  tmpDir = await mkdtemp(path.join(os.tmpdir(), "cabbage-server-context-"))
  resetContextCache()
  resetWarnOnce()
  harness = await makeHarness(tmpDir, projectRoot)
})

afterEach(async () => {
  harness.cleanup()
  resetContextCache()
  await rm(tmpDir, { recursive: true, force: true })
})

describe("setup — 资产与原生钩子注册", () => {
  it("直接从包目录注册 8 个 flow skills、7 个 /flow-* 命令、0 自定义工具与 context 钩子", () => {
    expect(harness.skillAdds.map((s) => s.id)).toEqual([
      "flow-code",
      "flow-design",
      "flow-release",
      "flow-requirements",
      "flow-research",
      "flow-review",
      "flow-setup",
      "flow-tasks",
    ])
    expect(harness.skillAdds[0]!.path).toBe(path.join(projectRoot, "assets", "skills", "flow-code"))

    expect(harness.commandAdds.map((c) => c.name).sort()).toEqual([
      "flow-code",
      "flow-design",
      "flow-release",
      "flow-requirements",
      "flow-review",
      "flow-setup",
      "flow-tasks",
    ])

    expect(harness.toolAdds).toEqual([])
    expect(harness.sessionHooks.has("context")).toBe(true)
    expect(harness.sessionHooks.has("experimental.idle")).toBe(false)
  })
})

describe("buildFirstUserInjection — 注入决策", () => {
  const bootstrap = "<EXTREMELY_IMPORTANT>bootstrap content</EXTREMELY_IMPORTANT>"
  const contextBlock = {
    path: "/tmp/CONTEXT.md",
    mtimeMs: 1,
    digest: "abc123",
    terms: ["Terms"],
    block: `## Project Context (auto-injected)\n<!-- ${CONTEXT_MARKER} -->\n...`,
  }

  it("Flow 会话 Primary 注入 bootstrap + context", () => {
    const text = buildFirstUserInjection({ isFlowSession: true, isSubAgent: false, contextBlock, bootstrap })
    expect(text).toContain(bootstrap)
    expect(text).toContain(CONTEXT_MARKER)
  })

  it("Flow 会话 Primary 无 CONTEXT.md 时仅注入 bootstrap", () => {
    expect(
      buildFirstUserInjection({ isFlowSession: true, isSubAgent: false, contextBlock: null, bootstrap }),
    ).toBe(bootstrap)
  })

  it("子 agent 仅注入 context 不注入 bootstrap（即使 isFlowSession=true）", () => {
    for (const isFlowSession of [false, true]) {
      const text = buildFirstUserInjection({ isFlowSession, isSubAgent: true, contextBlock, bootstrap })
      expect(text).toContain(CONTEXT_MARKER)
      expect(text).not.toContain("EXTREMELY_IMPORTANT")
    }
  })

  it("非 Flow 会话且非子 agent / 子 agent 无 CONTEXT.md → 不注入", () => {
    expect(
      buildFirstUserInjection({ isFlowSession: false, isSubAgent: false, contextBlock, bootstrap }),
    ).toBeNull()
    expect(
      buildFirstUserInjection({ isFlowSession: false, isSubAgent: true, contextBlock: null, bootstrap }),
    ).toBeNull()
    expect(
      buildFirstUserInjection({ isFlowSession: true, isSubAgent: true, contextBlock: null, bootstrap }),
    ).toBeNull()
  })
})

describe("context hook — OpenCode v2.3 内置 /goal 与编排器注入", () => {
  it("内置 opencode.goal 为 active 时注入 bootstrap + Project Context 块", async () => {
    await writeFile(path.join(tmpDir, "CONTEXT.md"), "## Terms\n- user\n", "utf8")
    harness.builtinGoals.set("sess-1", { id: "g1", objective: "Ship flow", status: "active" })
    const event = makeSystemEvent("sess-1", "build")
    await harness.sessionHooks.get("context")!(event)
    const text = event.system.map((p) => p.text).join("\n")
    expect(text).toContain("EXTREMELY_IMPORTANT")
    expect(text).toContain(CONTEXT_MARKER)
  })

  it("agent 为 dev-lifecycle 时（即使未开启 /goal）也注入 bootstrap + Project Context 块", async () => {
    await writeFile(path.join(tmpDir, "CONTEXT.md"), "## Terms\n- flow\n", "utf8")
    const event = makeSystemEvent("sess-1", "dev-lifecycle")
    await harness.sessionHooks.get("context")!(event)
    const text = event.system.map((p) => p.text).join("\n")
    expect(text).toContain("EXTREMELY_IMPORTANT")
    expect(text).toContain(CONTEXT_MARKER)
  })

  it("session.agent 为 dev-lifecycle 而 event.agent 为 build 时同样注入 bootstrap + Project Context", async () => {
    await writeFile(path.join(tmpDir, "CONTEXT.md"), "## Terms\n- flow\n", "utf8")
    harness.sessions.set("sess-orchestrator", { agent: "dev-lifecycle", metadata: {}, messages: [] })
    const event = makeSystemEvent("sess-orchestrator", "build")
    await harness.sessionHooks.get("context")!(event)
    const text = event.system.map((p) => p.text).join("\n")
    expect(text).toContain("EXTREMELY_IMPORTANT")
    expect(text).toContain(CONTEXT_MARKER)
  })

  it("子 agent 注入 Project Context 块（无 bootstrap）", async () => {
    await writeFile(path.join(tmpDir, "CONTEXT.md"), "## Terms\n- agent\n", "utf8")
    harness.sessions.set("sess-child", { parentID: "sess-1", metadata: {}, messages: [] })
    const event = makeSystemEvent("sess-child", "developer")
    await harness.sessionHooks.get("context")!(event)
    const text = event.system.map((p) => p.text).join("\n")
    expect(text).toContain(CONTEXT_MARKER)
    expect(text).not.toContain("EXTREMELY_IMPORTANT")
  })

  it("内置 goal 未激活、非 dev-lifecycle 且非子 agent → 不注入", async () => {
    await writeFile(path.join(tmpDir, "CONTEXT.md"), "## Terms\n- user\n", "utf8")
    const event = makeSystemEvent("sess-1", "build")
    await harness.sessionHooks.get("context")!(event)
    expect(event.system).toHaveLength(0)
  })

  it("system 已含注入 marker 时不重复注入（幂等）", async () => {
    harness.builtinGoals.set("sess-1", { id: "g1", objective: "Ship flow", status: "active" })
    const event = makeSystemEvent("sess-1", "dev-lifecycle")
    event.system.push({ type: "text", text: `already injected <!-- ${CONTEXT_MARKER} -->` })
    await harness.sessionHooks.get("context")!(event)
    expect(event.system).toHaveLength(1)
  })
})

describe("context hook — webhook 来源会话注入", () => {
  const webhookSession = {
    agent: "build",
    metadata: { source: "opencode-github-webhook" },
    messages: [],
  }

  it("webhook 来源会话（默认 build、无 goal）首次注入恰好一段 bootstrap + Project Context", async () => {
    await writeFile(path.join(tmpDir, "CONTEXT.md"), "## Terms\n- webhook\n", "utf8")
    harness.sessions.set("sess-webhook", webhookSession)
    const event = makeSystemEvent("sess-webhook", "build")
    await harness.sessionHooks.get("context")!(event)
    expect(event.system).toHaveLength(1)
    const text = event.system[0]!.text
    expect(text).toContain("EXTREMELY_IMPORTANT")
    expect(text).toContain(CONTEXT_MARKER)
  })

  it("webhook 来源会话无 CONTEXT.md 时仅注入 bootstrap", async () => {
    harness.sessions.set("sess-webhook", webhookSession)
    const event = makeSystemEvent("sess-webhook", "build")
    await harness.sessionHooks.get("context")!(event)
    expect(event.system).toHaveLength(1)
    expect(event.system[0]!.text).toContain("EXTREMELY_IMPORTANT")
    expect(event.system[0]!.text).not.toContain(CONTEXT_MARKER)
  })

  it("metadata.source 缺失、其他来源值、非字符串值及普通 build 会话均不注入", async () => {
    await writeFile(path.join(tmpDir, "CONTEXT.md"), "## Terms\n- user\n", "utf8")
    const cases: Array<{ sessionID: string; metadata: Record<string, unknown>; agent?: string }> = [
      { sessionID: "sess-missing", metadata: {}, agent: "build" },
      { sessionID: "sess-other", metadata: { source: "other-plugin" }, agent: "build" },
      { sessionID: "sess-number", metadata: { source: 42 }, agent: "build" },
      { sessionID: "sess-null", metadata: { source: null }, agent: "build" },
      { sessionID: "sess-array", metadata: { source: ["opencode-github-webhook"] }, agent: "build" },
      { sessionID: "sess-build", metadata: {}, agent: "build" },
      { sessionID: "sess-plain", metadata: {} },
    ]
    for (const { sessionID, metadata, agent } of cases) {
      harness.sessions.set(sessionID, { metadata, ...(agent ? { agent } : {}), messages: [] })
      const event = makeSystemEvent(sessionID, "build")
      await harness.sessionHooks.get("context")!(event)
      expect(event.system, sessionID).toHaveLength(0)
    }
  })

  it("继承 webhook 来源 metadata 的子会话仅注入 Project Context，不升级为 Primary", async () => {
    await writeFile(path.join(tmpDir, "CONTEXT.md"), "## Terms\n- child\n", "utf8")
    harness.sessions.set("sess-child", {
      parentID: "sess-webhook",
      agent: "developer",
      metadata: { source: "opencode-github-webhook" },
      messages: [],
    })
    const event = makeSystemEvent("sess-child", "developer")
    await harness.sessionHooks.get("context")!(event)
    expect(event.system).toHaveLength(1)
    const text = event.system[0]!.text
    expect(text).toContain(CONTEXT_MARKER)
    expect(text).not.toContain("EXTREMELY_IMPORTANT")
  })

  it("子会话即使 event.agent 为 dev-lifecycle 也不注入 bootstrap", async () => {
    await writeFile(path.join(tmpDir, "CONTEXT.md"), "## Terms\n- child\n", "utf8")
    harness.sessions.set("sess-child-orch", {
      parentID: "sess-webhook",
      agent: "developer",
      metadata: { source: "opencode-github-webhook" },
      messages: [],
    })
    const event = makeSystemEvent("sess-child-orch", "dev-lifecycle")
    await harness.sessionHooks.get("context")!(event)
    expect(event.system).toHaveLength(1)
    const text = event.system[0]!.text
    expect(text).toContain(CONTEXT_MARKER)
    expect(text).not.toContain("EXTREMELY_IMPORTANT")
  })

  it("webhook 来源命中后短路，不再查询内置 goal", async () => {
    await writeFile(path.join(tmpDir, "CONTEXT.md"), "## Terms\n- webhook\n", "utf8")
    harness.sessions.set("sess-webhook", webhookSession)
    const event = makeSystemEvent("sess-webhook", "build")
    await harness.sessionHooks.get("context")!(event)
    expect(event.system).toHaveLength(1)
    expect(harness.goalRpcGet).not.toHaveBeenCalledWith({ sessionID: "sess-webhook" })
    expect(harness.goalRpcGet).not.toHaveBeenCalled()
  })

  it("webhook 来源会话 system 已含 BOOTSTRAP_MARKER 或 CONTEXT_MARKER 时不重复注入", async () => {
    await writeFile(path.join(tmpDir, "CONTEXT.md"), "## Terms\n- webhook\n", "utf8")
    harness.sessions.set("sess-webhook", webhookSession)
    for (const marker of ["EXTREMELY_IMPORTANT", CONTEXT_MARKER]) {
      const event = makeSystemEvent("sess-webhook", "build")
      event.system.push({ type: "text", text: `already injected ${marker}` })
      await harness.sessionHooks.get("context")!(event)
      expect(event.system, marker).toHaveLength(1)
    }
  })
})

describe("context hook — 固定 session.id 复用 Flow 会话", () => {
  it("指向已有 goal active 的 Flow 会话时首次注入 bootstrap + Project Context", async () => {
    await writeFile(path.join(tmpDir, "CONTEXT.md"), "## Terms\n- fixed\n", "utf8")
    harness.sessions.set("flow-goal-session", { agent: "build", metadata: {}, messages: [] })
    harness.builtinGoals.set("flow-goal-session", { id: "g1", objective: "Ship flow", status: "active" })
    const event = makeSystemEvent("flow-goal-session", "build")
    await harness.sessionHooks.get("context")!(event)
    expect(event.system).toHaveLength(1)
    const text = event.system[0]!.text
    expect(text).toContain("EXTREMELY_IMPORTANT")
    expect(text).toContain(CONTEXT_MARKER)
  })

  it("指向 session.agent 为 dev-lifecycle 的既有会话时首次注入 bootstrap + Project Context", async () => {
    await writeFile(path.join(tmpDir, "CONTEXT.md"), "## Terms\n- fixed\n", "utf8")
    harness.sessions.set("flow-orchestrator-session", {
      agent: "dev-lifecycle",
      metadata: {},
      messages: [],
    })
    const event = makeSystemEvent("flow-orchestrator-session", "build")
    await harness.sessionHooks.get("context")!(event)
    expect(event.system).toHaveLength(1)
    const text = event.system[0]!.text
    expect(text).toContain("EXTREMELY_IMPORTANT")
    expect(text).toContain(CONTEXT_MARKER)
  })

  it("指向普通非 Flow 会话时不注入", async () => {
    await writeFile(path.join(tmpDir, "CONTEXT.md"), "## Terms\n- fixed\n", "utf8")
    harness.sessions.set("plain-fixed-session", { agent: "build", metadata: {}, messages: [] })
    const event = makeSystemEvent("plain-fixed-session", "build")
    await harness.sessionHooks.get("context")!(event)
    expect(event.system).toHaveLength(0)
  })
})

describe("context hook — session.get 拒绝降级", () => {
  it("webhook 来源与普通会话均不注入，且每个 sessionID 仅告警一次", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    try {
      harness.sessionApi.get.mockRejectedValue(new Error("boom"))
      for (const [index, sessionID] of ["sess-webhook", "sess-plain"].entries()) {
        for (let attempt = 0; attempt < 2; attempt++) {
          const event = makeSystemEvent(sessionID, "build")
          await harness.sessionHooks.get("context")!(event)
          expect(event.system, sessionID).toHaveLength(0)
        }
        expect(warnSpy, sessionID).toHaveBeenCalledTimes(index + 1)
      }
      const warns = warnSpy.mock.calls.map((call) => call.map(String).join(" "))
      expect(warns.every((message) => message.includes("session.get 失败"))).toBe(true)
    } finally {
      warnSpy.mockRestore()
    }
  })
})
