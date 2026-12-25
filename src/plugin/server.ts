import type { Plugin } from "@opencode/plugin"
import path from "node:path"

import { loadBootstrap } from "./prompts.js"
import { loadCommands } from "./commands.js"
import { loadSkillEntries } from "./skills.js"
import { buildAgentPayloads } from "./agents.js"
import { createAgentShellEnv } from "./shell.js"
import { createBuiltinGoalReader } from "./builtin-goal.js"
import { getContextBlock, CONTEXT_MARKER } from "../kernel/context.js"
import type { ContextBlock } from "../kernel/context.js"
import { readProjectProfile } from "../kernel/profile.js"
import { bashViolationReason, isCommandAction } from "../kernel/permission.js"
import { warnOnce } from "../util/log.js"

type Context = Plugin.Context

/** bootstrap 注入标记（重复注入检测用） */
const BOOTSTRAP_MARKER = "EXTREMELY_IMPORTANT"

/** webhook 插件写入的会话来源 metadata 约定（ADR 0015） */
const WEBHOOK_SESSION_SOURCE = "opencode-github-webhook"

function isWebhookNotificationSession(
  session: { metadata?: Record<string, unknown> } | null | undefined,
): boolean {
  return session?.metadata?.source === WEBHOOK_SESSION_SOURCE
}

export interface FirstUserInjectionInput {
  /** 内置 /goal 激活、@dev-lifecycle 或 webhook 通知会话 */
  isFlowSession: boolean
  isSubAgent: boolean
  contextBlock: ContextBlock | null
  bootstrap: string
}

/**
 * 决定系统上下文注入内容：
 * - Primary（处于 Flow 上下文的非子 agent）→ bootstrap + Project Context 块
 * - 子 agent → 仅 Project Context 块
 * - 其他 → 不注入
 */
export function buildFirstUserInjection(input: FirstUserInjectionInput): string | null {
  const injectPrimary = input.isFlowSession && !input.isSubAgent
  const parts: string[] = []
  if (injectPrimary && input.bootstrap) parts.push(input.bootstrap)
  if (input.contextBlock && (injectPrimary || input.isSubAgent)) {
    parts.push(input.contextBlock.block)
  }
  return parts.length > 0 ? parts.join("\n\n") : null
}

export async function setupCabbage(ctx: Context, packageRoot: string): Promise<() => void> {
  const skillsDir = path.join(packageRoot, "assets", "skills")
  const commandsDir = path.join(packageRoot, "assets", "commands")
  const agentsDir = path.join(packageRoot, "assets", "agents")
  const projectDir = ctx.location.directory

  // 预读磁盘内容：transform 回调是同步的，所有 IO 必须先完成；全部收拢在闭包内避免多项目污染
  const [skillEntries, profile, bootstrap] = await Promise.all([
    loadSkillEntries(skillsDir),
    readProjectProfile(projectDir),
    loadBootstrap(packageRoot, projectDir),
  ])
  const commands = loadCommands(commandsDir)
  const agentPayloads = buildAgentPayloads(
    agentsDir,
    profile.testCommand ?? "",
    profile.regressionCommand ?? "",
  )

  const goalReader = createBuiltinGoalReader(ctx)

  // ── skills：直接从包内只读目录注册为原生 skill（references 按 path 解析） ──
  await ctx.skill.transform((editor) => {
    for (const skill of skillEntries) {
      editor.add({
        id: skill.id,
        name: skill.name,
        ...(skill.description ? { description: skill.description } : {}),
        path: skill.path,
        content: skill.content,
      } as never)
    }
  })

  // ── commands：/flow-* 命令注册（避让 OpenCode v2.3 内置 /review、/goal、/init） ──
  await ctx.command.transform((editor) => {
    for (const cmd of commands) {
      editor.add({
        name: cmd.name,
        ...(cmd.description ? { description: cmd.description } : {}),
        execute: async ({ sessionID, prompt, delivery }) => {
          if (cmd.agent) {
            await ctx.session.switchAgent({ sessionID, agent: cmd.agent }).catch((err) => {
              console.warn(`[cabbage] command /${cmd.name}: switchAgent failed:`, (err as Error | null)?.message ?? err)
            })
          }
          const args = (prompt?.text ?? "").trim()
          const text = args ? `${cmd.template}\n\n${args}` : cmd.template
          await ctx.session.prompt({ sessionID, text, delivery })
        },
      })
    }
  })

  // ── agents：缺失则新增；用户已存在同名 agent 时保留并输出遮蔽告警 ──
  await ctx.agent.transform((editor) => {
    for (const payload of agentPayloads) {
      if (editor.get(payload.key)) {
        console.warn(`[cabbage] agent "${payload.key}" already defined by user config; skipping built-in injection`)
        continue
      }
      editor.update(payload.key, (agent) => {
        Object.assign(agent, payload.fields)
      })
    }
  })

  // ── permission：运行时的命令边界 ──
  // 宿主的规则集按前缀匹配，无法拦截 `git status ; rm -rf /` 这类拼接，也无法拦截
  // `git diff --stat --output=FILE` 这类换了参数位置的写标志。这里在判定结果上补一道。
  if (typeof ctx.permission?.hook === "function") {
    await ctx.permission.hook("evaluate", (input) => {
      if (!isCommandAction(input.action) || input.agent === "dev-lifecycle") return
      for (const command of input.resources) {
        const reason = bashViolationReason(command)
        if (!reason) continue
        input.effect = "deny"
        input.message = `${reason}（cabbage 命令边界）`
        return
      }
    })
  } else {
    warnOnce(
      "permission:evaluate",
      "宿主未提供 permission.evaluate 钩子：命令拼接与参数位置的写文件标志只能靠规则集前缀匹配兜底",
    )
  }

  // 注册校验：自有 agent 必须全部出现在宿主注册表中
  try {
    const registered = await ctx.agent.list()
    const registeredIDs = new Set((registered?.data ?? []).map((agent) => String(agent.id)))
    const missing = agentPayloads.map((payload) => payload.key).filter((key) => !registeredIDs.has(key))
    if (missing.length > 0) {
      console.warn(
        `[cabbage] agent registration incomplete (missing: ${missing.join(", ")}); ` +
        "the host may have changed the undocumented update-upsert semantics (see ADR 0010)",
      )
    }
  } catch (err) {
    console.warn("[cabbage] agent registration verification failed:", (err as Error | null)?.message ?? err)
  }

  // ── shell 环境：非交互 git、禁用凭据提示 ──
  await ctx.shell.hook("create.before", (event) => {
    Object.assign(event.env, createAgentShellEnv())
  })

  // ── 系统上下文注入：内置 /goal 激活、@dev-lifecycle 或 webhook 通知会话注入 bootstrap + Project Context；子 agent 注入 Project Context ──
  await ctx.session.hook("context", async (event) => {
    let isFlowSession = event.agent === "dev-lifecycle"
    let isSubAgent = false
    try {
      const session = await ctx.session.get({ sessionID: event.sessionID })
      isSubAgent = !!session?.parentID
      if (!isFlowSession && !isSubAgent) {
        isFlowSession =
          session?.agent === "dev-lifecycle" ||
          isWebhookNotificationSession(session) ||
          (await goalReader.isGoalActive(event.sessionID))
      }
    } catch (err) {
      warnOnce(
        `context:session-get:${event.sessionID}`,
        `session.get 失败，本会话不注入工作流上下文：${(err as Error | null)?.message ?? err}`,
      )
      return
    }
    const contextBlock = await getContextBlock(projectDir)
    const injection = buildFirstUserInjection({
      isFlowSession,
      isSubAgent,
      contextBlock,
      bootstrap,
    })
    if (!injection) return
    const alreadyInjected = event.system.some((part) =>
      typeof part.text === "string" && (part.text.includes(BOOTSTRAP_MARKER) || part.text.includes(CONTEXT_MARKER)))
    if (alreadyInjected) return
    event.system.push({ type: "text", text: injection })
  })

  // ── 订阅内置 opencode.goal 状态变更事件，实时更新缓存 ──
  const controller = new AbortController()
  void goalReader.watchEvents(controller.signal)

  console.log(
    `[cabbage] skills=${skillEntries.length} commands=${commands.length} agents=${agentPayloads.length} ` +
      `profile=${profile.testCommand ? "hit" : "miss"} goal=${goalReader.degradedReason() ?? "ok"}`,
  )

  return () => {
    controller.abort()
  }
}
