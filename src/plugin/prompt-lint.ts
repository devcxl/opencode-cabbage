import { globSync, readFileSync, existsSync } from "node:fs"
import path from "node:path"
import { parse as parseYaml } from "yaml"
import { matchPermissionRules, permissionPatternMatches } from "../kernel/permission.js"

export interface LintFinding {
  severity: "error" | "warn"
  file: string
  rule: string
  message: string
}

/** 精简后的单层 SKILL.md 必需章节 */
const REQUIRED_SKILL_SECTIONS = ["步骤", "输出", "约束"]

const FORBIDDEN_PATTERNS: Array<{ pattern: RegExp; rule: string; message: string }> = [
  { pattern: /\bgit push origin main\b(?!\s+--tags)/, rule: "no-hardcoded-default-branch", message: "contains hardcoded 'git push origin main'" },
  { pattern: /\bgit push origin master\b(?!\s+--tags)/, rule: "no-hardcoded-default-branch", message: "contains hardcoded 'git push origin master'" },
  { pattern: /\bgit push origin dev\b(?!\s+--tags)/, rule: "no-hardcoded-default-branch", message: "contains hardcoded 'git push origin dev'" },
  { pattern: /^\s*git add \.\s*$/m, rule: "no-blanket-git-add", message: "contains blanket 'git add .' without context" },
  { pattern: /git worktree remove.*--force/, rule: "no-default-force-cleanup", message: "contains default --force worktree cleanup" },
]

/** 已移除资产 / 旧工具的残留引用守卫 */
const REMOVED_RESIDUE_PATTERNS: Array<{ pattern: RegExp; rule: string; message: string }> = [
  { pattern: /\bflow-(handoff|test|change|incident|tdd|docs)\b/, rule: "removed-asset-residue", message: "references removed skill" },
  { pattern: /`\/(test|handoff)`|\*\*\/(test|handoff)\*\*|^\s*[-*]\s*\/(test|handoff)\b/m, rule: "removed-asset-residue", message: "references removed command /test or /handoff" },
  { pattern: /@(goal-verify|researcher)\b/, rule: "removed-asset-residue", message: "references removed agent (@goal-verify / @researcher)" },
  { pattern: /\b(goal|cabbage)\(\{op:|\bgoal complete\b/, rule: "removed-asset-residue", message: "references removed runtime tool (goal / cabbage)" },
]

interface NativePermissionRule {
  action: string
  resource: string
  effect: string
}

function findMdFiles(root: string, dirs: string[]): string[] {
  const results: string[] = []
  for (const dir of dirs) {
    const full = path.join(root, dir)
    if (!existsSync(full)) continue
    const pattern = path.join(full, "**", "*.md").replace(/\\/g, "/")
    results.push(...globSync(pattern))
  }
  return results
}

function parseFrontmatter(content: string): { raw: string; data: Record<string, unknown> | null; body: string } | null {
  const match = content.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
  if (!match) return null
  try {
    const data = parseYaml(match[1]) as Record<string, unknown>
    return { raw: match[1], data: data && typeof data === "object" ? data : null, body: match[2] }
  } catch {
    return { raw: match[1], data: null, body: match[2] }
  }
}

function checkRelativeRefs(content: string, filePath: string): LintFinding[] {
  const findings: LintFinding[] = []
  const refPattern = /`([^`]*\.md)`/g
  let match
  while ((match = refPattern.exec(content)) !== null) {
    const ref = match[1]
    if (ref.startsWith("/") || ref.startsWith("http")) continue
    if (ref.includes("<") && ref.includes(">")) continue
    if (!ref.startsWith(".") && !ref.startsWith("references/")) continue
    const resolved = path.resolve(path.dirname(filePath), ref)
    if (!existsSync(resolved)) {
      findings.push({
        severity: "error",
        file: filePath,
        rule: "broken-reference",
        message: `references non-existent file: \`${ref}\``,
      })
    }
  }
  return findings
}

function checkSkillStructure(content: string, filePath: string): LintFinding[] {
  const findings: LintFinding[] = []
  const fm = parseFrontmatter(content)
  if (!fm?.data?.name || !fm.data.description) {
    findings.push({
      severity: "error",
      file: filePath,
      rule: "missing-skill-frontmatter",
      message: "SKILL.md must declare frontmatter name and description",
    })
  }
  for (const section of REQUIRED_SKILL_SECTIONS) {
    const headingRegex = new RegExp(`^## ${section}$`, "m")
    if (!headingRegex.test(content)) {
      findings.push({
        severity: "warn",
        file: filePath,
        rule: "missing-skill-section",
        message: `missing required skill section: ## ${section}`,
      })
    }
  }
  return findings
}

function checkForbiddenPatterns(content: string, filePath: string): LintFinding[] {
  const findings: LintFinding[] = []
  for (const { pattern, rule, message } of FORBIDDEN_PATTERNS) {
    if (pattern.test(content)) {
      findings.push({ severity: "error", file: filePath, rule, message })
    }
  }
  return findings
}

function checkRemovedResidue(content: string, filePath: string): LintFinding[] {
  const findings: LintFinding[] = []
  for (const { pattern, rule, message } of REMOVED_RESIDUE_PATTERNS) {
    if (pattern.test(content)) {
      findings.push({ severity: "error", file: filePath, rule, message })
      break
    }
  }
  return findings
}

function parseNativePermissions(raw: unknown): NativePermissionRule[] | null {
  if (!Array.isArray(raw)) return null
  const rules: NativePermissionRule[] = []
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue
    const { action, resource, effect } = item as Record<string, unknown>
    if (typeof action !== "string" || typeof resource !== "string" || typeof effect !== "string") continue
    rules.push({ action, resource, effect })
  }
  return rules
}

function checkAgentAsset(content: string, filePath: string): LintFinding[] {
  const findings: LintFinding[] = []
  const fm = parseFrontmatter(content)
  if (!fm?.data) return findings

  const name = typeof fm.data.name === "string" ? fm.data.name : undefined
  const mode = typeof fm.data.mode === "string" ? fm.data.mode : undefined
  const rules = parseNativePermissions(fm.data.permissions)

  if (!rules) {
    findings.push({
      severity: "warn",
      file: filePath,
      rule: "missing-permission",
      message: "agent frontmatter is missing native 'permissions' array",
    })
    return findings
  }

  const editRules = rules.filter((r) => r.action === "edit")
  const isEditDenied = editRules.length > 0 && editRules.every((r) => r.effect === "deny")

  // Subagent 安全基线：禁止 bash "*" / gh api* / curl* 宽放行
  if (mode === "subagent") {
    for (const risky of ["*", "gh api*", "curl*"]) {
      if (rules.some((r) => r.action === "bash" && r.effect === "allow" && r.resource === risky)) {
        findings.push({
          severity: "error",
          file: filePath,
          rule: "subagent-overbroad-bash",
          message: `subagent must not allow overbroad bash rule: ${risky}`,
        })
      }
    }
  }

  // Primary 编排器：三类动作必须显式声明。未声明时依赖宿主默认，与文档矩阵的权限描述会漂移
  if (mode === "primary") {
    for (const action of ["bash", "edit", "skill"]) {
      if (!rules.some((r) => r.action === action)) {
        findings.push({
          severity: "error",
          file: filePath,
          rule: "primary-missing-action",
          message: `primary agent must declare an explicit '${action}' permission`,
        })
      }
    }
  }

  if (name === "developer") {
    for (const cmd of ["gh pr create", "gh pr merge", "git push"]) {
      if (rules.some((r) => r.action === "bash" && r.effect !== "deny" && permissionPatternMatches(r.resource, cmd, r.action))) {
        findings.push({
          severity: "error",
          file: filePath,
          rule: "worker-gh-write-permission",
          message: `developer agent allows forbidden write command: ${cmd}`,
        })
      }
    }
    if (fm.body.includes("gh pr create")) {
      findings.push({
        severity: "error",
        file: filePath,
        rule: "worker-capability-conflict",
        message: "developer prompt contains 'gh pr create' directive",
      })
    }
  }

  if (name === "reviewer" && !isEditDenied) {
    findings.push({
      severity: "error",
      file: filePath,
      rule: "reviewer-write-permission",
      message: `reviewer agent must declare edit permissions with effect "deny"`,
    })
  }

  if (name === "architect" && matchPermissionRules(editRules, "assets/foo.md", "edit") === "allow") {
    findings.push({
      severity: "error",
      file: filePath,
      rule: "architect-overbroad-edit",
      message: "architect agent must not allow editing assets/** in target repositories",
    })
  }

  return findings
}

export function lintAll(projectRoot: string): { findings: LintFinding[]; passed: boolean } {
  const assetDirs = ["assets/agents", "assets/skills", "assets/commands", "assets/prompts"]
  const files = findMdFiles(projectRoot, assetDirs)
  const allFindings: LintFinding[] = []

  for (const file of files) {
    const content = readFileSync(file, "utf8")

    if (file.endsWith("SKILL.md")) {
      allFindings.push(...checkSkillStructure(content, file))
    }
    allFindings.push(...checkForbiddenPatterns(content, file))
    allFindings.push(...checkRemovedResidue(content, file))
    allFindings.push(...checkRelativeRefs(content, file))

    if (file.includes(`${path.sep}agents${path.sep}`) || file.includes("/agents/")) {
      allFindings.push(...checkAgentAsset(content, file))
    }
  }

  return {
    findings: allFindings,
    passed: allFindings.every((f) => f.severity !== "error"),
  }
}
