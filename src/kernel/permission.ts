/**
 * OpenCode permission 规则匹配的校验模型。
 *
 * 语义对齐宿主 opencode v2.4.5 的 `Ex` / `Jp` 实现：
 * - resource 是 glob：`*` 匹配任意字符（含 `/`）、`?` 匹配单字符
 * - `X *` 同时匹配 `X` 本身（宿主把它编译成 `X( .*)?`）
 * - 同一 (action, resource) 取最后一条命中规则；无命中即 `ask`
 * - `*`（含 `* *`）是全动作 catch-all，规则集靠它重置基线
 *
 * 命令类动作名为 `shell`。`bash` 作为历史别名保留，避免旧配置静默失效。
 */

export type PermissionAction = "allow" | "deny" | "ask"

/** V2 原生权限规则（宿主 `permissions: PermissionRule[]` 子集） */
export interface PermissionRuleLike {
  action: string
  resource: string
  effect: string
}

/** 承载命令行字符串的动作名 */
const COMMAND_ACTIONS = new Set(["shell", "bash"])

export function isCommandAction(action: string): boolean {
  return COMMAND_ACTIONS.has(action)
}

/** catch-all：`*` 或 `* *`，宿主用它重置整个规则集的基线 */
const CATCH_ALL = /^\*+(?: \*)?$/

function globMatches(pattern: string, value: string): boolean {
  let re = pattern
    .replaceAll("\\", "/")
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".")
  if (re.endsWith(" .*")) re = `${re.slice(0, -3)}( .*)?`
  return new RegExp(`^${re}$`).test(value.replaceAll("\\", "/"))
}

/** 命令替换在双引号内仍会执行，只有单引号能屏蔽 */
const SUBSTITUTION = /\$\(|`/
const SINGLE_QUOTED = /'(?:[^'\\]|\\.)*'/g
const QUOTED_SPAN = /'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g
const CONTROL_OPERATOR = /[;&|<>]|\n|\r/

/**
 * bash 规则只匹配单条命令。
 * glob 匹配无法区分参数与控制语法，`git status ; rm -rf /` 会命中 `git status *`；
 * 这里在匹配入口 fail-closed：除 catch-all 外，含控制语法的命令不匹配任何规则。
 */
function isSingleCommand(command: string): boolean {
  if (SUBSTITUTION.test(command.replace(SINGLE_QUOTED, ""))) return false
  return !CONTROL_OPERATOR.test(command.replace(QUOTED_SPAN, ""))
}

/** 命令中任何位置出现都会写文件的参数：glob 无法表达位置，改在这里扫 token */
const WRITE_ARGUMENT = /--output(?==|\s|$)/

/**
 * 一条命令是否超出子 agent 的只读边界。返回拒绝理由，空表示可以交给规则集判定。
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
 * pattern 是否命中 value。`action` 缺省按 `shell` 处理。
 */
export function permissionPatternMatches(pattern: string, value: string, action = "shell"): boolean {
  if (CATCH_ALL.test(pattern)) return true
  if (isCommandAction(action) && !isSingleCommand(value)) return false
  return globMatches(pattern, value)
}

/**
 * 按规则集解析 command 的最终动作。
 * 按声明顺序遍历，命中即记录，后命中覆盖先前 → 最后匹配优先。
 * 无任何命中返回 "ask"（宿主默认询问）。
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
  const semantics = action ?? "shell"
  let result: PermissionAction = "ask"
  for (const rule of rules) {
    // 规则的 action 同样是 glob：`*` catch-all 对所有动作生效（宿主内置 agent 依赖这一点）
    if (action !== undefined && !CATCH_ALL.test(rule.action) && rule.action !== action) continue
    if (!permissionPatternMatches(rule.resource, value, semantics)) continue
    result = rule.effect === "allow" ? "allow" : rule.effect === "deny" ? "deny" : "ask"
  }
  return result
}
