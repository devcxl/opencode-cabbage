import { Rpc } from "@opencode/plugin"
import type { Plugin } from "@opencode/plugin"

import { warnOnce } from "../util/log.js"

export interface BuiltinGoalState {
  id: string
  objective: string
  status: "active" | "paused" | "complete"
  reason?: string
  rounds: number
  maxRounds: number
  stalls?: number
  boot: string
  updatedAt: number
}

/**
 * OpenCode v2.3+ 内置 `/goal` 插件 RPC 契约（与 @opencode/schema/goal `opencode.goal` 对齐）。
 * 只读读取会话内置 goal 状态与变更事件，不自建第二套状态存储或续接循环。
 */
export const OPENCODE_GOAL_RPC = Rpc.define({
  id: "opencode.goal",
  methods: {
    get: {
      input: {
        type: "object",
        properties: { sessionID: { type: "string" } },
        required: ["sessionID"],
        additionalProperties: false,
      },
      output: {
        anyOf: [{ type: "object" }, { type: "null" }],
      },
    },
  },
  events: {
    changed: {
      schema: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          goal: { anyOf: [{ type: "object" }, { type: "null" }] },
        },
        required: ["sessionID", "goal"],
      },
    },
  },
})

export interface BuiltinGoalReader {
  isGoalActive(sessionID: string): Promise<boolean>
  watchEvents(signal: AbortSignal): Promise<void>
  /** 首次降级的原因；null 表示 goal 通道当前正常 */
  degradedReason(): string | null
}

type RpcCapableContext = Pick<Plugin.Context, "rpc">

export function createBuiltinGoalReader(ctx: Partial<RpcCapableContext>): BuiltinGoalReader {
  const cache = new Map<string, BuiltinGoalState | null>()
  let degraded: string | null = null

  /** 降级一律可见：静默吞掉会让「bootstrap 没注入」变成无从诊断的现象 */
  function degrade(reason: string, message: string): void {
    degraded ??= reason
    warnOnce(`goal:${reason}`, message)
  }

  function getClient() {
    if (typeof ctx.rpc !== "function") {
      degrade("rpc-unavailable", "opencode.goal RPC 不可用：/goal 状态无法读取，bootstrap 与 Project Context 不会注入")
      return null
    }
    try {
      return ctx.rpc(OPENCODE_GOAL_RPC)
    } catch (err) {
      degrade("rpc-unavailable", `opencode.goal RPC 注册失败：${(err as Error | null)?.message ?? err}`)
      return null
    }
  }

  return {
    degradedReason: () => degraded,

    async isGoalActive(sessionID: string): Promise<boolean> {
      if (cache.has(sessionID)) {
        return cache.get(sessionID)?.status === "active"
      }
      const client = getClient()
      if (!client) return false
      try {
        const goal = (await client.get({ sessionID })) as BuiltinGoalState | null
        cache.set(sessionID, goal ?? null)
        return goal?.status === "active"
      } catch (err) {
        degrade("get-failed", `opencode.goal.get 调用失败：${(err as Error | null)?.message ?? err}；按未激活处理`)
        return false
      }
    },

    async watchEvents(signal: AbortSignal): Promise<void> {
      const client = getClient()
      if (!client?.events?.subscribe) {
        degrade("events-unavailable", "opencode.goal 无 changed 事件流：goal 状态缓存不会刷新")
        return
      }
      try {
        for await (const evt of client.events.subscribe("changed", { signal })) {
          const data = evt?.data as { sessionID?: unknown; goal?: BuiltinGoalState | null } | undefined
          if (typeof data?.sessionID === "string") {
            cache.set(data.sessionID, data.goal ?? null)
          }
        }
      } catch (err) {
        // 主动 abort 是正常收尾，不算降级
        if (signal.aborted) return
        degrade("events-unavailable", `opencode.goal 事件流中断：${(err as Error | null)?.message ?? err}`)
      }
    },
  }
}
