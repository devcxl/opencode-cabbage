import { describe, it, expect } from "vitest"
import { lintAll, type LintFinding } from "../../src/plugin/prompt-lint.js"
import path from "node:path"
import fs from "node:fs"
import os from "node:os"

const PROJECT_ROOT = path.resolve(import.meta.dirname || __dirname, "..", "..")

function withTempAssets(fn: (tmp: string) => void) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cabbage-lint-"))
  try {
    fn(tmp)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

describe("prompt-lint（真实仓库资产）", () => {
  it("当前资产零 error 且零 warn", () => {
    const { passed, findings } = lintAll(PROJECT_ROOT)
    if (findings.length > 0) {
      console.error(findings.map((f: LintFinding) => `[${f.severity}][${f.rule}] ${f.file}: ${f.message}`).join("\n"))
    }
    expect(passed).toBe(true)
    expect(findings).toEqual([])
  })
})

describe("prompt-lint 规则自证（可证伪负例）", () => {
  it("拦截 developer 放行 gh pr create / git push 或正文含 gh pr create", () => {
    withTempAssets((tmp) => {
      fs.mkdirSync(path.join(tmp, "assets", "agents", "team"), { recursive: true })
      fs.writeFileSync(
        path.join(tmp, "assets", "agents", "team", "developer.md"),
        `---
name: developer
mode: subagent
permissions:
  - action: bash
    resource: "*"
    effect: deny
  - action: bash
    resource: "gh pr create*"
    effect: allow
---
run gh pr create
`,
        "utf8",
      )
      const rules = lintAll(tmp).findings.map((f) => f.rule)
      expect(rules).toContain("worker-gh-write-permission")
      expect(rules).toContain("worker-capability-conflict")
    })
  })

  it("拦截 subagent 放行 gh api* / curl* / bash *", () => {
    withTempAssets((tmp) => {
      fs.mkdirSync(path.join(tmp, "assets", "agents", "team"), { recursive: true })
      fs.writeFileSync(
        path.join(tmp, "assets", "agents", "team", "helper.md"),
        `---
name: helper
mode: subagent
permissions:
  - action: bash
    resource: "gh api*"
    effect: allow
  - action: bash
    resource: "curl*"
    effect: allow
---
body
`,
        "utf8",
      )
      const hits = lintAll(tmp).findings.filter((f) => f.rule === "subagent-overbroad-bash")
      expect(hits).toHaveLength(2)
    })
  })

  it("拦截 V1 遗留 permission frontmatter（报 missing-permission）", () => {
    withTempAssets((tmp) => {
      fs.mkdirSync(path.join(tmp, "assets", "agents", "team"), { recursive: true })
      fs.writeFileSync(
        path.join(tmp, "assets", "agents", "team", "legacy.md"),
        "---\nname: legacy\nmode: subagent\npermission:\n  bash:\n    \"*\": deny\n---\nbody\n",
        "utf8",
      )
      expect(lintAll(tmp).findings.some((f) => f.rule === "missing-permission")).toBe(true)
    })
  })

  it("拦截 reviewer 未 deny edit、architect 允许写 assets/**", () => {
    withTempAssets((tmp) => {
      fs.mkdirSync(path.join(tmp, "assets", "agents", "team"), { recursive: true })
      fs.writeFileSync(
        path.join(tmp, "assets", "agents", "team", "reviewer.md"),
        "---\nname: reviewer\nmode: subagent\npermissions:\n  - action: bash\n    resource: \"*\"\n    effect: deny\n---\nbody\n",
        "utf8",
      )
      fs.writeFileSync(
        path.join(tmp, "assets", "agents", "team", "architect.md"),
        "---\nname: architect\nmode: subagent\npermissions:\n  - action: edit\n    resource: \"assets/**\"\n    effect: allow\n---\nbody\n",
        "utf8",
      )
      const rules = lintAll(tmp).findings.map((f) => f.rule)
      expect(rules).toContain("reviewer-write-permission")
      expect(rules).toContain("architect-overbroad-edit")
    })
  })

  it("拦截 primary 未声明 bash/edit/skill 中的任一动作", () => {
    withTempAssets((tmp) => {
      fs.mkdirSync(path.join(tmp, "assets", "agents"), { recursive: true })
      fs.writeFileSync(
        path.join(tmp, "assets", "agents", "orchestrator.md"),
        "---\nname: orchestrator\nmode: primary\npermissions:\n  - action: bash\n    resource: \"*\"\n    effect: allow\n---\nbody\n",
        "utf8",
      )
      const findings = lintAll(tmp).findings.filter((f) => f.rule === "primary-missing-action")
      expect(findings.map((f) => f.message)).toEqual([
        "primary agent must declare an explicit 'edit' permission",
        "primary agent must declare an explicit 'skill' permission",
      ])
    })
  })

  it("拦截已移除资产/工具残留与断链 references", () => {
    withTempAssets((tmp) => {
      const dir = path.join(tmp, "assets", "skills", "flow-code")
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(
        path.join(dir, "SKILL.md"),
        `---
name: flow-code
description: test
---
## 步骤
调用 cabbage({op:"new"}) 并参考 \`references/missing.md\`
## 输出
ok
## 约束
ok
`,
        "utf8",
      )
      const rules = lintAll(tmp).findings.map((f) => f.rule)
      expect(rules).toContain("removed-asset-residue")
      expect(rules).toContain("broken-reference")
    })
  })
})
