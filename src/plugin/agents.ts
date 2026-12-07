import { readFileSync, readdirSync, existsSync } from "node:fs"
import path from "node:path"
import { parse as parseYaml } from "yaml"

/** V2 permission 规则（@opencode/schema PermissionRule 子集） */
export interface AgentRule {
  action: string
  resource: string
  effect: "allow" | "deny" | "ask"
}

/** Agent frontmatter 解析结果（V2 原生 `permissions: PermissionRule[]` 结构） */
export interface AgentEntry {
  key: string
  description?: string
  mode?: "subagent" | "primary" | "all"
  color?: string
  /** V2 原生权限规则数组（顺序即优先级：最后匹配优先） */
  permissions?: AgentRule[]
  prompt: string
}

const VALID_EFFECTS = new Set<string>(["allow", "deny", "ask"])

/** 规则 resource 中的 Profile 测试命令占位符（注册时按 Profile 渲染） */
const TEST_COMMAND_PLACEHOLDER = "<profile-test-command>"

/** 禁止作为裸单 token 放行的通用 shell / 解释器 / 包管理器（防止权限放大为完整 shell） */
const UNSAFE_BARE_COMMANDS = new Set([
  "sh", "bash", "zsh", "fish", "dash", "ksh", "ash", "pwsh", "powershell", "cmd",
  "sudo", "su", "doas", "env", "eval", "exec", "xargs", "nohup", "timeout",
  "node", "deno", "python", "python3", "ruby", "perl", "php", "java",
  "npm", "pnpm", "yarn", "bun", "npx", "pnpx", "uv", "pip", "pip3", "poetry", "cargo", "go", "dotnet", "mvn", "gradle", "make", "docker", "git", "gh",
])

/** 拒绝含 shell 链式/重定向/命令替换元字符的 Profile 命令 */
const SHELL_META_RE = /[;&|`$><\r\n]/

function isSafeCommandPrefix(prefix: string): boolean {
  const trimmed = prefix.trim()
  if (trimmed === "" || SHELL_META_RE.test(trimmed)) return false
  const tokens = trimmed.split(/\s+/)
  if (tokens.length === 1) {
    const bin = path.basename(tokens[0]!).toLowerCase()
    if (UNSAFE_BARE_COMMANDS.has(bin)) return false
  }
  return true
}

/**
 * 渲染规则数组中的 `<profile-test-command>` 占位符（#137 权限安全收敛）：
 * - 含 `{testPaths}` → 取占位符前固定前缀 + 空格 + `*`（`"npm test -- {testPaths}"` → `"npm test -- *"`）
 * - 不含 `{testPaths}` → 拆为精确匹配与空格边界前缀（`"npm test"` → `"npm test"` + `"npm test *"`，阻断 `"npm test-evil"`）
 * - 裸单 token 通用 shell/包管理器（如 `"npm"`、`"bash"`）、含 shell 元字符、或空命令 → 丢弃规则
 * - 可选 `regressionCommand` 若安全且未重复 → 额外放行精确匹配（支持 `final-regression`）
 */
function renderRules(rules: AgentRule[], testCommand: string, regressionCommand = ""): AgentRule[] {
  const command = testCommand.trim()
  const testPathsIdx = command.indexOf("{testPaths}")
  const hasPlaceholder = testPathsIdx >= 0
  const basePrefix = hasPlaceholder ? command.slice(0, testPathsIdx).trimEnd() : command
  const safeBase = isSafeCommandPrefix(basePrefix) ? basePrefix : null

  const reg = regressionCommand.trim()
  const safeRegression = !reg.includes("{") && isSafeCommandPrefix(reg) ? reg : null

  const rendered: AgentRule[] = []
  for (const rule of rules) {
    if (!rule.resource.includes(TEST_COMMAND_PLACEHOLDER)) {
      rendered.push(rule)
      continue
    }

    if (rule.resource === `${TEST_COMMAND_PLACEHOLDER}*` && rule.effect === "allow") {
      if (safeBase) {
        if (hasPlaceholder) {
          rendered.push({ ...rule, resource: `${safeBase} *` })
        } else {
          rendered.push({ ...rule, resource: safeBase })
          rendered.push({ ...rule, resource: `${safeBase} *` })
        }
      }
      if (safeRegression && safeRegression !== safeBase) {
        rendered.push({ ...rule, resource: safeRegression })
      }
      continue
    }

    if (!safeBase) continue
    rendered.push({
      ...rule,
      resource: rule.resource.replaceAll(TEST_COMMAND_PLACEHOLDER, safeBase),
    })
  }
  return rendered
}

/** V2 agent 注册载荷：缺失时新增，已存在则保留用户版本（skip-if-exists 语义） */
export interface AgentPayload {
  key: string
  fields: Record<string, unknown>
}

export function buildAgentPayloads(
  agentsDir: string,
  testCommand: string,
  regressionCommand = "",
): AgentPayload[] {
  return loadAgents(agentsDir).map((entry) => ({
    key: entry.key,
    fields: {
      name: entry.key,
      ...(entry.description ? { description: entry.description } : {}),
      ...(entry.mode ? { mode: entry.mode } : {}),
      ...(entry.color ? { color: entry.color } : {}),
      system: entry.prompt,
      permissions: renderRules(entry.permissions ?? [], testCommand, regressionCommand),
    },
  }))
}

/** 解析 V2 原生 permissions 数组；非数组返回 undefined，结构不完整的规则被跳过 */
function parsePermissions(raw: unknown): AgentRule[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const rules: AgentRule[] = []
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue
    const { action, resource, effect } = item as Record<string, unknown>
    if (typeof action !== "string" || typeof resource !== "string") continue
    if (typeof effect !== "string" || !VALID_EFFECTS.has(effect)) continue
    rules.push({ action, resource, effect: effect as AgentRule["effect"] })
  }
  return rules
}

function parseAgentFile(filePath: string): AgentEntry | null {
  const content = readFileSync(filePath, "utf8")
  const match = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/)
  if (!match) return null

  const frontmatterStr = match[1]
  const body = match[2].trim()

  let parsed: Record<string, unknown>
  try {
    parsed = parseYaml(frontmatterStr) as Record<string, unknown>
  } catch {
    return null
  }

  if (!parsed || typeof parsed !== "object") return null
  const name = String(parsed.name ?? "")
  if (!name) return null

  return {
    key: name,
    description: parsed.description as string | undefined,
    mode: parsed.mode as AgentEntry["mode"],
    color: parsed.color as string | undefined,
    permissions: parsePermissions(parsed.permissions),
    prompt: body,
  }
}

function loadAgentsFromDir(dir: string): AgentEntry[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => parseAgentFile(path.join(dir, entry.name)))
    .filter((agent): agent is AgentEntry => agent !== null)
}

export function loadAgents(agentsDir: string): AgentEntry[] {
  return [
    ...loadAgentsFromDir(agentsDir),
    ...loadAgentsFromDir(path.join(agentsDir, "team")),
  ]
}
