import { describe, it, expect, beforeEach, afterEach } from "vitest"
import fs from "node:fs"
import path from "node:path"
import os from "node:os"
import { loadSkillEntries } from "../src/plugin/skills.js"

const PROJECT_ROOT = path.resolve(import.meta.dirname || __dirname, "..")
const ASSETS_SKILLS_DIR = path.join(PROJECT_ROOT, "assets", "skills")

let tmpDir: string

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cabbage-skill-test-"))
})

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe("loadSkillEntries", () => {
  it("loads skills directly from source dir in sorted order and skips underscore/incomplete dirs", async () => {
    for (const [dir, body] of [
      ["flow-beta", "---\nname: flow-beta\ndescription: Beta skill\n---\n# beta"],
      ["flow-alpha", "---\nname: flow-alpha\ndescription: Alpha skill\n---\n# alpha"],
      ["_internal", "---\nname: internal\n---\nignored"],
    ]) {
      const full = path.join(tmpDir, dir)
      fs.mkdirSync(full, { recursive: true })
      fs.writeFileSync(path.join(full, "SKILL.md"), body, "utf8")
    }
    fs.mkdirSync(path.join(tmpDir, "empty-dir"), { recursive: true })

    const entries = await loadSkillEntries(tmpDir)
    expect(entries.map((e) => e.id)).toEqual(["flow-alpha", "flow-beta"])
    expect(entries[0]).toMatchObject({
      id: "flow-alpha",
      name: "flow-alpha",
      description: "Alpha skill",
      path: path.join(tmpDir, "flow-alpha"),
    })
    expect(entries[0]!.content).toContain("# alpha")
  })

  it("returns empty array for non-existent dir", async () => {
    expect(await loadSkillEntries(path.join(tmpDir, "missing"))).toEqual([])
  })
})

describe("skills convergence（8 核心 skill，GitHub 单账本 + docs/specs/ 活规格）", () => {
  const EXPECTED_SKILLS = [
    "flow-setup",
    "flow-requirements",
    "flow-design",
    "flow-tasks",
    "flow-code",
    "flow-review",
    "flow-release",
    "flow-research",
  ]

  const REMOVED_TOOLS = [
    "setup_control",
    "flow_control",
    "task_control",
    "release_control",
    "tdd_checkpoint",
    "cabbage({op:",
    "goal({op:",
  ]

  it("exactly 8 core skills exist", () => {
    const dirs = fs
      .readdirSync(ASSETS_SKILLS_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort()
    expect(dirs).toEqual([...EXPECTED_SKILLS].sort())
  })

  it("each skill is a compact single-layer prompt flow with anti-boundary description and runnable block", () => {
    for (const skill of EXPECTED_SKILLS) {
      const content = fs.readFileSync(path.join(ASSETS_SKILLS_DIR, skill, "SKILL.md"), "utf8")
      for (const tool of REMOVED_TOOLS) {
        expect(content, `${skill} must not reference ${tool}`).not.toContain(tool)
      }
      expect(content, `${skill} missing code block`).toMatch(/```/)
      expect(content, `${skill} should not duplicate ## Contract`).not.toMatch(/^## Contract$/m)
      expect(content, `${skill} description should include negative boundary`).toMatch(/^description:.*不要/m)
    }
  })

  it("flow-code embeds unified behavior TDD protocol keywords", () => {
    const content = fs.readFileSync(path.join(ASSETS_SKILLS_DIR, "flow-code", "SKILL.md"), "utf8")
    for (const kw of ["cycle-start", "red", "green", "abandon-cycle", "final-regression", "final-verification"]) {
      expect(content).toContain(kw)
    }
  })

  it("flow-review covers both dual-axis PR review and Flow acceptance verification modes", () => {
    const content = fs.readFileSync(path.join(ASSETS_SKILLS_DIR, "flow-review", "SKILL.md"), "utf8")
    expect(content).toContain("规格轴")
    expect(content).toContain("规范轴")
    expect(content).toContain("SATISFIED")
    expect(content).toContain("references/smell-baseline.md")
  })

  it("enforces single task ledger (GitHub Sub Issues) & living specs (docs/specs/)", () => {
    const flowTasks = fs.readFileSync(path.join(ASSETS_SKILLS_DIR, "flow-tasks", "SKILL.md"), "utf8")
    expect(flowTasks).not.toContain("docs/dev/tasks/")
    expect(flowTasks).toContain("Sub Issue")

    const flowDesign = fs.readFileSync(path.join(ASSETS_SKILLS_DIR, "flow-design", "SKILL.md"), "utf8")
    expect(flowDesign).toContain("docs/specs/")
    expect(flowDesign).not.toContain("docs/dev/specs/")
  })
})
