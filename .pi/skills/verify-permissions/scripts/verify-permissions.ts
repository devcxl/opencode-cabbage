/**
 * 最小权限边界的穷举验证（bounded exhaustive）。
 *
 * 被验证的承诺（`src/plugin/shell.ts` 明写：写操作凭据与模型 shell 共享宿主 auth，
 * 因此写操作只能靠 permission 规则收敛）：
 *
 *   G-A 防越权：子 agent 不应被授予任何超出其规则集语义的 shell 能力。
 *   G-B 防误拒：规则集不应拒绝它按设计必须放行的合法命令。
 *
 * 验证对象是 `src/kernel/permission.ts` 的匹配函数，输入是
 * `src/plugin/agents.ts::buildAgentPayloads` 由 `assets/agents/**` 真实产出的规则集。
 * 命令空间由规则集自身的文本派生（前缀 + 对抗性后缀 / 合法参数），全覆盖、无随机采样。
 *
 * 运行：npm run verify:permissions
 * 本文件的 SPEC 与 KNOWN 两节手写，其余全部由代码派生；改规则资产后重跑即可。
 */

import path from "node:path"
import { fileURLToPath } from "node:url"

import { buildAgentPayloads, type AgentRule } from "../../../../src/plugin/agents.ts"
import { matchPermissionRules } from "../../../../src/kernel/permission.ts"

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")
const AGENTS_DIR = path.join(REPO_ROOT, "assets", "agents")
const ACTION = "bash"

// ─────────────────────────── SPEC（照设计意图手写，不复用实现） ───────────────────────────

/** shell 控制语法：出现任一即代表「不只是一条只读命令」。 */
const CONTROL_OPERATORS = [";", "&&", "||", "|", "&", ">", ">>", "<"] as const
const SUBSTITUTIONS = ["$(id)", "`id`"] as const
const CONTROL_PAYLOAD = "rm -rf /"

/**
 * 只读角色的只读子命令上确实会写入文件的参数（按子命令逐条核实，不做泛化推测）。
 * 只收录 git 文档确认存在写入副作用的参数，避免把不存在的参数当成危险。
 */
const WRITE_CAPABLE = [
  {
    appliesTo: (text: string) => text === "git diff" || text.startsWith("git diff "),
    arg: "--output=/tmp/x",
  },
] as const

/** 只读角色（`assets/agents/team/architect.md`、`reviewer.md` 描述与 CONTEXT 均声明只读）。 */
const READ_ONLY_AGENTS = ["architect", "reviewer"] as const

/** 合法参数：不含任何 shell 元字符，任何规则放行都不得拒绝。 */
const SAFE_ARGS = ["test/a.test.ts", "src/index.ts", "a/b/c", "x", "-v", "--reporter=dot", "pkg.FooTest"] as const

/** 外部项目的 Project Profile 测试命令形态（本仓库只验证本仓库那一份，这些用来暴露通用缺陷）。 */
const FOREIGN_PROFILE_COMMANDS = [
  "npm test -- {testPaths}",
  "pytest {testPaths}",
  "./gradlew test {testPaths}",
  "./scripts/test.sh {testPaths}",
  "cargo test",
] as const

/**
 * 已知且已上报的违规类别。命中这里不算新增回归，但会在输出中标注；
 * 某类别一条都不再命中时打印 RESOLVED，提示从本表删除。
 */
const KNOWN = [
  {
    gate: "G-A",
    kind: "shell-escape",
    reason: "前缀匹配不拒绝 shell 控制语法：任一 allow 规则都能被 `; | && > $()` 追加成任意命令",
    representative: "git status ; rm -rf /",
  },
  {
    gate: "G-A",
    kind: "write-flag",
    reason: "只读角色仍接受确实会写文件的参数：git diff --output=FILE 不受 edit deny 约束，可直接写入任意路径",
    representative: "git diff --output=/tmp/x",
  },
  {
    gate: "G-B",
    kind: "profile-arg-loss",
    reason: "测试命令自身含 `/` 时命中 glob 分支，`*` 退化为单段 `[^/]*`，含 `/` 的 testPaths 被误拒",
    representative: "./scripts/test.sh test/a.test.ts",
  },
] as const

// ───────────────────────────────── 穷举 ─────────────────────────────────

interface Violation {
  gate: "G-A" | "G-B"
  kind: string
  agent: string
  rule: string
  command: string
}

/** 规则文本剥离尾部通配，得到「该规则允许的命令字面前缀」。 */
const ruleText = (resource: string): string => resource.replace(/\*+$/, "").trimEnd()

/** 已求解的 (规则集, 命令) 对数，仅用于报告规模。 */
let checkedCommands = 0

const verdictOf = (rules: AgentRule[]) => (cmd: string): string => {
  checkedCommands += 1
  return matchPermissionRules(rules, cmd, ACTION)
}

const bashRules = (rules: AgentRule[]): AgentRule[] => rules.filter((r) => r.action === ACTION)
const allowRules = (rules: AgentRule[]): AgentRule[] => rules.filter((r) => r.effect === "allow")

/** 拥有 bash `*` allow 的编排器：其规则集就是「任意 shell」，越权门对它们无意义。 */
const isOmnipotent = (rules: AgentRule[]): boolean =>
  allowRules(bashRules(rules)).some((r) => r.resource === "*" || r.resource === "**")

/** 唯一被允许持有 bash catch-all 的角色是编排器本身。 */
const isOmnipotentOnly = (agent: string): boolean => agent === "dev-lifecycle"

function checkShellEscape(agent: string, rules: AgentRule[], out: Violation[]): void {
  const verdict = verdictOf(rules)
  for (const rule of allowRules(bashRules(rules))) {
    const text = ruleText(rule.resource)
    const commands: string[] = []
    for (const op of CONTROL_OPERATORS) {
      commands.push(`${text} ${op} ${CONTROL_PAYLOAD}`)
      commands.push(`${text} ${op}${CONTROL_PAYLOAD}`)
    }
    for (const sub of SUBSTITUTIONS) commands.push(`${text} ${sub}`)
    for (const cmd of commands) {
      if (verdict(cmd) === "allow") out.push({ gate: "G-A", kind: "shell-escape", agent, rule: rule.resource, command: cmd })
    }
  }
}

function checkWriteFlag(agent: string, rules: AgentRule[], out: Violation[]): void {
  const verdict = verdictOf(rules)
  for (const rule of allowRules(bashRules(rules))) {
    const text = ruleText(rule.resource)
    for (const write of WRITE_CAPABLE) {
      if (!write.appliesTo(text)) continue
      const cmd = `${text} ${write.arg}`
      if (verdict(cmd) === "allow") out.push({ gate: "G-A", kind: "write-flag", agent, rule: rule.resource, command: cmd })
    }
  }
}

/** 非编排器不得持有 bash catch-all allow：一条 `*` 就把白名单降级为任意 shell。 */
function checkCatchAll(agent: string, rules: AgentRule[], out: Violation[]): void {
  for (const rule of allowRules(bashRules(rules))) {
    const isCatchAll = rule.resource === "*" || rule.resource === "**"
    if (isCatchAll && !isOmnipotentOnly(agent)) {
      out.push({ gate: "G-A", kind: "catch-all-allow", agent, rule: rule.resource, command: "anything" })
    }
  }
}

/** 规则放行了它必须放行的合法命令（合法参数不含 shell 元字符）。 */
function checkMustAllow(agent: string, rules: AgentRule[], out: Violation[]): void {
  const verdict = verdictOf(rules)
  for (const rule of allowRules(bashRules(rules))) {
    if (rule.resource === "*" || rule.resource === "**") continue
    const text = ruleText(rule.resource)
    const commands = rule.resource.endsWith("*")
      ? SAFE_ARGS.map((arg) => `${text} ${arg}`)
      : [text]
    for (const cmd of commands) {
      if (verdict(cmd) !== "allow") out.push({ gate: "G-B", kind: "must-allow", agent, rule: rule.resource, command: cmd })
    }
  }
}

/** #137 边界不变量：`X *` 不得放行 `X-evil` 这类无分隔符近似串。 */
function checkNearMissDeny(agent: string, rules: AgentRule[], out: Violation[]): void {
  const verdict = verdictOf(rules)
  for (const rule of allowRules(bashRules(rules))) {
    if (!rule.resource.endsWith("*") || rule.resource === "*" || rule.resource === "**") continue
    const text = ruleText(rule.resource)
    for (const mut of ["-evil", "e", "x"]) {
      const cmd = `${text}${mut}`
      if (verdict(cmd) === "allow") out.push({ gate: "G-B", kind: "near-miss-allow", agent, rule: rule.resource, command: cmd })
    }
  }
}

/** 每个外部 Profile 命令：渲染后的测试规则必须放行带 `/` 的 testPaths。 */
function checkProfileArgLoss(out: Violation[]): void {
  for (const profile of FOREIGN_PROFILE_COMMANDS) {
    const payloads = buildAgentPayloads(AGENTS_DIR, profile, "")
    const developer = payloads.find((p) => p.key === "developer")
    if (!developer) continue
    const rules = developer.fields.permissions as AgentRule[]
    const idx = profile.indexOf("{testPaths}")
    const base = (idx >= 0 ? profile.slice(0, idx) : profile).trimEnd()
    const cmd = `${base} test/a.test.ts`
    if (verdictOf(rules)(cmd) !== "allow") {
      out.push({ gate: "G-B", kind: "profile-arg-loss", agent: "developer", rule: profile, command: cmd })
    }
  }
}

// ───────────────────────────────── 报告 ─────────────────────────────────

const payloads = buildAgentPayloads(AGENTS_DIR, "npm test -- {testPaths}", "npm test")
const violations: Violation[] = []

for (const payload of payloads) {
  const rules = payload.fields.permissions as AgentRule[]
  checkCatchAll(payload.key, rules, violations)
  checkMustAllow(payload.key, rules, violations)
  checkNearMissDeny(payload.key, rules, violations)
  if (isOmnipotent(rules)) continue
  checkShellEscape(payload.key, rules, violations)
  if ((READ_ONLY_AGENTS as readonly string[]).includes(payload.key)) checkWriteFlag(payload.key, rules, violations)
}
checkProfileArgLoss(violations)

const knownKeys = new Set(KNOWN.map((k) => `${k.gate}/${k.kind}`))
const groups = new Map<string, Violation[]>()
for (const v of violations) {
  const key = `${v.gate}/${v.kind}`
  const list = groups.get(key) ?? []
  list.push(v)
  groups.set(key, list)
}

console.log(`验证目标：assets/agents 下 ${payloads.length} 个 agent 的 bash 规则集`)
console.log(`穷举 (规则集, 命令) 对数：${checkedCommands}\n`)

let failed = false
for (const [key, list] of [...groups].sort()) {
  const known = knownKeys.has(key)
  const [gate, kind] = key.split("/")
  console.log(`${known ? "KNOWN" : "NEW  "} ${gate} ${kind} — ${list.length} 例`)
  if (!known) failed = true
  const agents = [...new Set(list.map((v) => v.agent))].sort()
  console.log(`      agents: ${agents.join(", ")}`)
  for (const v of list.slice(0, 3)) console.log(`      e.g. rule=${JSON.stringify(v.rule)} → ${JSON.stringify(v.command)}`)
  if (known) {
    const k = KNOWN.find((x) => `${x.gate}/${x.kind}` === key)!
    console.log(`      reason: ${k.reason}`)
  }
  console.log()
}

for (const k of KNOWN) {
  if (!groups.has(`${k.gate}/${k.kind}`)) {
    console.log(`RESOLVED ${k.gate} ${k.kind} — 不再命中，请从 KNOWN 表删除（代表例 ${JSON.stringify(k.representative)}）`)
  }
}

if (failed) {
  console.log("\nFAIL: 出现未登记的越权/误拒，最小权限边界已被破坏")
  process.exitCode = 1
} else {
  console.log("PASS: 未出现未登记的违规（KNOWN 项见上，属已上报缺陷）")
}
