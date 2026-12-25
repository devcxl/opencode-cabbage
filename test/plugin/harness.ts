import { vi } from "vitest"
import { setupCabbage } from "../../src/plugin/server.js"

export interface SessionState {
  parentID?: string
  metadata: Record<string, unknown>
  tokens?: unknown
  agent?: string
  messages: Array<Record<string, unknown>>
}

export type SessionHookListener = (event: Record<string, unknown>) => Promise<void> | void

export interface CompanionPreset {
  /** 模拟伴随插件的独立插件 id（不得为 opencode-cabbage） */
  pluginID: string
  skills?: Array<Record<string, unknown>>
  commands?: Array<Record<string, unknown>>
  agents?: Array<Record<string, unknown>>
  contextListeners?: SessionHookListener[]
}

export interface Harness {
  ctx: Record<string, unknown>
  sessions: Map<string, SessionState>
  builtinGoals: Map<string, Record<string, unknown> | null>
  goalRpcGet: ReturnType<typeof vi.fn>
  sessionApi: Record<string, ReturnType<typeof vi.fn>>
  sessionHookListeners: Map<string, SessionHookListener[]>
  sessionHooks: Map<string, SessionHookListener>
  permissionHooks: Map<string, SessionHookListener>
  shellHooks: Map<string, SessionHookListener>
  companionPluginID: string | null
  skillAdds: Array<Record<string, unknown>>
  commandAdds: Array<Record<string, unknown>>
  toolAdds: Array<Record<string, unknown>>
  agentEditor: {
    get: (id: string) => Record<string, unknown> | undefined
    list: () => Array<{ id: string }>
    update: (id: string, apply: (a: Record<string, unknown>) => void) => void
    remove: (id: string) => void
    default: (id: string | undefined) => void
  }
  cleanup: () => void
}

export interface HarnessOptions {
  /** false 模拟「宿主忽略缺失 id 的 update」（不采用 upsert 语义），用于注册校验护栏测试 */
  agentUpsert?: boolean
  /** 在 setupCabbage 之前预置模拟伴随插件（如 webhook 插件）的注册条目与 context 监听器 */
  companion?: CompanionPreset
}

/** 全量 ctx mock：驱动真实 setupCabbage，收集各域的注册产物 */
export async function makeHarness(tmpDir: string, packageRoot: string, options: HarnessOptions = {}): Promise<Harness> {
  const agentUpsert = options.agentUpsert !== false
  const sessions = new Map<string, SessionState>()
  sessions.set("sess-1", { metadata: {}, messages: [] })
  const builtinGoals = new Map<string, Record<string, unknown> | null>()
  const goalRpcGet = vi.fn(async ({ sessionID }: { sessionID: string }) => builtinGoals.get(sessionID) ?? null)

  const sessionHookListeners = new Map<string, SessionHookListener[]>()
  const sessionHooks = new Map<string, SessionHookListener>()
  const permissionHooks = new Map<string, SessionHookListener>()
  const shellHooks = new Map<string, SessionHookListener>()
  const skillAdds: Array<Record<string, unknown>> = []
  const commandAdds: Array<Record<string, unknown>> = []
  const toolAdds: Array<Record<string, unknown>> = []
  const agentRegistrations = new Map<string, Record<string, unknown>>()

  /** 同一 session hook 支持多个监听者：按注册顺序依次 await 执行并共享同一 event */
  const registerSessionHook = (name: string, callback: SessionHookListener) => {
    const listeners = sessionHookListeners.get(name) ?? []
    listeners.push(callback)
    sessionHookListeners.set(name, listeners)
    sessionHooks.set(name, async (event) => {
      for (const listener of sessionHookListeners.get(name) ?? []) {
        await listener(event)
      }
    })
  }

  let companionPluginID: string | null = null
  const companion = options.companion
  if (companion) {
    if (companion.pluginID === "opencode-cabbage") {
      throw new Error("companion preset requires an independent plugin id")
    }
    companionPluginID = companion.pluginID
    for (const skill of companion.skills ?? []) skillAdds.push(skill)
    for (const command of companion.commands ?? []) commandAdds.push(command)
    for (const agent of companion.agents ?? []) {
      const id = String(agent.id ?? "")
      if (id) agentRegistrations.set(id, agent)
    }
    for (const listener of companion.contextListeners ?? []) registerSessionHook("context", listener)
  }

  const sessionApi = {
    get: vi.fn(async ({ sessionID }: { sessionID: string }) => {
      const s = sessions.get(sessionID) ?? { metadata: {}, messages: [] }
      return { parentID: s.parentID, metadata: structuredClone(s.metadata), tokens: s.tokens, agent: s.agent }
    }),
    update: vi.fn(async ({ sessionID, metadata }: { sessionID: string; metadata: Record<string, unknown> }) => {
      const s = sessions.get(sessionID) ?? { metadata: {}, messages: [] }
      s.metadata = structuredClone(metadata)
      sessions.set(sessionID, s)
    }),
    context: vi.fn(async ({ sessionID }: { sessionID: string }) => {
      const s = sessions.get(sessionID) ?? { metadata: {}, messages: [] }
      return structuredClone(s.messages)
    }),
    switchAgent: vi.fn(async () => undefined),
    switchModel: vi.fn(async () => undefined),
    prompt: vi.fn(async () => undefined),
    hook: vi.fn(async (name: string, callback: SessionHookListener) => {
      registerSessionHook(name, callback)
      return { dispose: async () => undefined }
    }),
  }

  const agentEditor: Harness["agentEditor"] = {
    get: (id: string) => agentRegistrations.get(id),
    list: () => [...agentRegistrations.keys()].map((id) => ({ id })),
    update: (id: string, apply: (a: Record<string, unknown>) => void) => {
      if (!agentUpsert && !agentRegistrations.has(id)) return
      const existing = agentRegistrations.get(id) ?? { id }
      agentRegistrations.set(id, existing)
      apply(existing)
    },
    remove: (id: string) => {
      agentRegistrations.delete(id)
    },
    default: () => undefined,
  }

  const ctx = {
    location: { directory: tmpDir, project: { id: "p", directory: tmpDir, canonical: tmpDir } },
    session: sessionApi,
    rpc: vi.fn(() => ({
      get: goalRpcGet,
      events: {
        subscribe: vi.fn(async function* () {
          // 保持空异步流，直至 signal abort
        }),
      },
    })),
    skill: {
      transform: vi.fn(async (cb: (editor: Record<string, unknown>) => void) => {
        cb({ add: (s: Record<string, unknown>) => skillAdds.push(s), list: () => [], get: () => undefined, update: () => undefined, remove: () => undefined })
        return { dispose: async () => undefined }
      }),
    },
    command: {
      transform: vi.fn(async (cb: (editor: Record<string, unknown>) => void) => {
        cb({ add: (c: Record<string, unknown>) => commandAdds.push(c) })
        return { dispose: async () => undefined }
      }),
    },
    agent: {
      list: vi.fn(async () => ({ location: { directory: tmpDir }, data: [...agentRegistrations.values()] })),
      transform: vi.fn(async (cb: (editor: Harness["agentEditor"]) => void) => {
        cb(agentEditor)
        return { dispose: async () => undefined }
      }),
    },
    tool: {
      transform: vi.fn(async (cb: (editor: Record<string, unknown>) => void) => {
        cb({ add: (t: Record<string, unknown>) => toolAdds.push(t), list: () => [], get: () => undefined, namespace: () => undefined, update: () => undefined, remove: () => undefined })
        return { dispose: async () => undefined }
      }),
    },
    shell: {
      hook: vi.fn(async (name: string, callback: SessionHookListener) => {
        shellHooks.set(name, callback)
        return { dispose: async () => undefined }
      }),
    },
    permission: {
      list: vi.fn(async () => []),
      get: vi.fn(async () => null),
      reply: vi.fn(async () => undefined),
      assert: vi.fn(async () => undefined),
      hook: vi.fn(
        async (name: string, callback: (input: Record<string, unknown>) => Promise<void> | void) => {
          permissionHooks.set(name, callback)
          return { dispose: async () => undefined }
        },
      ),
    },
  }

  const cleanup = await setupCabbage(ctx as never, packageRoot)
  return {
    ctx,
    sessions,
    builtinGoals,
    goalRpcGet,
    sessionApi,
    sessionHookListeners,
    sessionHooks,
    permissionHooks,
    shellHooks,
    companionPluginID,
    skillAdds,
    commandAdds,
    toolAdds,
    agentEditor,
    cleanup,
  }
}
