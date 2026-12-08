import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"

import { createBuiltinGoalReader } from "../../src/plugin/builtin-goal.js"
import { resetWarnOnce } from "../../src/util/log.js"

/** 收集 console.warn，返回按出现顺序的消息 */
function captureWarn() {
  const calls: string[] = []
  const spy = vi.spyOn(console, "warn").mockImplementation((...args: unknown[]) => {
    calls.push(args.map(String).join(" "))
  })
  return { calls, restore: () => spy.mockRestore() }
}

describe("builtin goal reader 降级可见性", () => {
  let warn: ReturnType<typeof captureWarn>

  beforeEach(() => {
    resetWarnOnce()
    warn = captureWarn()
  })

  afterEach(() => warn.restore())

  it("宿主未提供 goal RPC 时，按未激活处理并留下一行可诊断告警", async () => {
    const reader = createBuiltinGoalReader({})
    expect(await reader.isGoalActive("s1")).toBe(false)
    expect(reader.degradedReason()).toBe("rpc-unavailable")
    expect(warn.calls).toHaveLength(1)
    expect(warn.calls[0]).toContain("bootstrap 与 Project Context 不会注入")
  })

  it("同一降级原因只告警一次（反复读取不刷屏）", async () => {
    const reader = createBuiltinGoalReader({})
    await reader.isGoalActive("s1")
    await reader.isGoalActive("s2")
    await reader.isGoalActive("s3")
    expect(warn.calls).toHaveLength(1)
  })

  it("goal.get 抛错时按未激活处理，并记录 get-failed", async () => {
    const rpc = vi.fn(() => ({
      get: vi.fn(async () => {
        throw new Error("boom")
      }),
      events: { subscribe: vi.fn(async function* () {}) },
    }))
    const reader = createBuiltinGoalReader({ rpc } as never)
    expect(await reader.isGoalActive("s1")).toBe(false)
    expect(reader.degradedReason()).toBe("get-failed")
    expect(warn.calls.join("\n")).toContain("按未激活处理")
  })

  it("事件流缺失时记录 events-unavailable，主动 abort 不算降级", async () => {
    const withoutEvents = createBuiltinGoalReader({ rpc: vi.fn(() => ({ get: vi.fn(async () => null) })) } as never)
    await withoutEvents.watchEvents(new AbortController().signal)
    expect(withoutEvents.degradedReason()).toBe("events-unavailable")

    resetWarnOnce()
    warn.calls.length = 0
    const controller = new AbortController()
    const aborting = createBuiltinGoalReader({
      rpc: () => ({
        get: async () => null,
        events: {
          subscribe: async function* () {
            controller.abort()
            throw new Error("aborted")
          },
        },
      }),
    } as never)
    await aborting.watchEvents(controller.signal)
    expect(aborting.degradedReason()).toBeNull()
    expect(warn.calls).toEqual([])
  })

  it("RPC 正常时不产生降级记录", async () => {
    const reader = createBuiltinGoalReader({
      rpc: vi.fn(() => ({
        get: vi.fn(async () => ({ status: "active" })),
        events: { subscribe: vi.fn(async function* () {}) },
      })),
    } as never)
    expect(await reader.isGoalActive("s1")).toBe(true)
    expect(reader.degradedReason()).toBeNull()
    expect(warn.calls).toEqual([])
  })
})
