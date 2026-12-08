/** 语义由 action 决定，不从 pattern 形状反推。 */

export type PermissionAction = "allow" | "deny" | "ask"

/** V2 原生权限规则（宿主 `permissions: PermissionRule[]` 子集） */
export interface PermissionRuleLike {
  action: string
  resource: string
  effect: string
}

/** 对齐宿主机 edit/read 引擎的 glob 语义：`**` 跨路径段，`*` 单段 */
function globPatternMatches(pattern: string, value: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&")
  const regex = new RegExp(`^${escaped.replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*")}$`)
  return regex.test(value)
}

/** 命令替换在双引号内仍会执行，只有单引号能屏蔽 */
const SUBSTITUTION = /\$\(|`/
const SINGLE_QUOTED = /'(?:[^'\\]|\\.)*'/g
const QUOTED_SPAN = /'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g
const CONTROL_OPERATOR = /[;&|<>]|\n|\r/

/**
 * bash 规则只匹配单条命令。
 * 前缀匹配无法区分参数与控制语法，`git status ; rm -rf /` 会命中 `git status *`；
 * 这里在匹配入口 fail-closed：除 catch-all `*` 外，含控制语法的命令不匹配任何规则。
 */
function isSingleCommand(command: string): boolean {
  if (SUBSTITUTION.test(command.replace(SINGLE_QUOTED, ""))) return false
  return !CONTROL_OPERATOR.test(command.replace(QUOTED_SPAN, ""))
}

/** 命令中任何位置出现都会写文件的参数：前缀匹配无法表达位置，改在这里扫 token */
const WRITE_ARGUMENT = /--output(?==|\s|$)/

/**
 * 一条 bash 命令是否超出子 agent 的只读边界。返回拒绝理由，空表示可以交给规则集判定。
 * 与规则集无关：无论单条规则怎么写，下面两类命令一律拒绝。
 */
export function bashViolationReason(command: string): string | null {
  if (!isSingleCommand(command)) {
    return "只允许单条命令：命令含 shell 控制语法（; && || | & > < 反引号 $( ）或换行"
  }
  if (WRITE_ARGUMENT.test(command)) {
    return "只读角色不得使用写文件参数 --output"
  }
  return null
}

/**
 * `action` 缺省按 `bash` 处理（V1 记录式规则集只有命令语义）。
 */
export function permissionPatternMatches(pattern: string, value: string, action = "bash"): boolean {
  if (pattern === "*") return true
  if (action !== "bash") return globPatternMatches(pattern, value)
  if (!isSingleCommand(value)) return false
  if (pattern.endsWith("*")) return value.startsWith(pattern.slice(0, -1))
  return value === pattern
}

/**
 * 按规则集解析 command 的最终动作。
 * 按声明顺序遍历，命中即记录，后命中覆盖先前 → 最后匹配优先。
 * 无任何命中返回 "ask"（默认询问，auto 模式下等效拒绝）。
 */
export function matchPermission(rules: Record<string, string>, command: string): PermissionAction {
  return matchPermissionRules(
    Object.entries(rules).map(([resource, effect]) => ({ action: "", resource, effect })),
    command,
  )
}

/**
 * 按 V2 原生规则数组解析 value 的最终动作（`permissions: PermissionRule[]`）。
 * 规则序即优先级：action 相同且 resource 命中的规则后写覆盖先写（最后匹配优先）。
 * 指定 action 时先过滤该 action 的规则（不同 action 的 `*` 规则不得互相干扰）；
 * 缺省 action 时不做过滤（V1 记录式规则集语义，见 matchPermission）。
 * 无任何命中返回 "ask"。
 */
export function matchPermissionRules(
  rules: readonly PermissionRuleLike[],
  value: string,
  action?: string,
): PermissionAction {
  const semantics = action ?? "bash"
  let result: PermissionAction = "ask"
  for (const rule of rules) {
    if (action !== undefined && rule.action !== action) continue
    if (!permissionPatternMatches(rule.resource, value, semantics)) continue
    result = rule.effect === "allow" ? "allow" : rule.effect === "deny" ? "deny" : "ask"
  }
  return result
}
