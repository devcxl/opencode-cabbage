/**
 * OpenCode permission 匹配纯函数（spec §7.2）。
 *
 * 语义由 action 决定，不从 pattern 形状反推：
 * - `bash`：命令规则。`*` 全匹配、`前缀*` 前缀匹配、其余精确匹配；只接受单条命令
 * - 其他 action（`edit`/`read`/`skill`）：路径或标识规则。`**` 跨 `/`，`*` 不跨 `/`
 *
 * 最后匹配优先：后声明的规则覆盖先声明的同命中规则。
 */

export type PermissionAction = "allow" | "deny" | "ask"

/** V2 原生权限规则（宿主 `permissions: PermissionRule[]` 子集） */
export interface PermissionRuleLike {
  action: string
  resource: string
  effect: string
}

/** 非 bash 规则的 glob matcher：`**` 跨路径段，`*` 单段（对齐引擎 edit/read 语义） */
function globPatternMatches(pattern: string, value: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&")
  const regex = new RegExp(`^${escaped.replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*")}$`)
  return regex.test(value)
}

/** shell 控制语法：出现任一即代表「不只是一条命令」 */
const CONTROL_SYNTAX = /[;&|<>`\n\r]|\$\(/

/** 剥掉单/双引号包裹的片段，避免把 `-t "a; b"` 误判为命令链。是近似处理，不是完整 shell 词法 */
function stripQuoted(input: string): string {
  return input.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, "")
}

/**
 * bash 规则只匹配单条命令。
 * 前缀匹配无法区分参数与控制语法，`git status ; rm -rf /` 会命中 `git status *`；
 * 这里在匹配入口 fail-closed：除 catch-all `*` 外，含控制语法的命令不匹配任何规则。
 */
function isSingleCommand(command: string): boolean {
  return !CONTROL_SYNTAX.test(stripQuoted(command))
}

/**
 * pattern 是否命中 value。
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
