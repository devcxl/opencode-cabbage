import { describe, it, expect, beforeEach, afterEach } from "vitest"
import fs from "node:fs"
import path from "node:path"
import os from "node:os"
import { loadBootstrap, loadPrompt } from "../src/plugin/prompts.js"
import { loadSkillEntries } from "../src/plugin/skills.js"

const PROJECT_ROOT = path.resolve(import.meta.dirname || __dirname, "..")

let tmpDir: string

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cabbage-prompt-test-"))
})

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe("loadPrompt / loadBootstrap（实例级多项目隔离，#137）", () => {
  it("优先加载各自项目目录下的覆盖文件，不互相污染", async () => {
    const projectA = path.join(tmpDir, "proj-a")
    const projectB = path.join(tmpDir, "proj-b")
    fs.mkdirSync(path.join(projectA, ".opencode", "opencode-cabbage", "prompts"), { recursive: true })
    fs.mkdirSync(projectB, { recursive: true })
    fs.writeFileSync(
      path.join(projectA, ".opencode", "opencode-cabbage", "prompts", "bootstrap.md"),
      "<EXTREMELY_IMPORTANT>custom A</EXTREMELY_IMPORTANT>",
      "utf8",
    )

    const [bootA, bootB] = await Promise.all([
      loadBootstrap(PROJECT_ROOT, projectA),
      loadBootstrap(PROJECT_ROOT, projectB),
    ])
    expect(bootA).toContain("custom A")
    expect(bootB).not.toContain("custom A")
    expect(bootB).toContain("EXTREMELY_IMPORTANT")
    expect(await loadPrompt(PROJECT_ROOT, projectB, "missing-name")).toBe("")
  })
})

describe("内置 skill 核心语义", () => {
  it("flow-design 引用根 CONTEXT.md，flow-requirements 内嵌 Decision Map 与一次一问", async () => {
    const entries = await loadSkillEntries(path.join(PROJECT_ROOT, "assets", "skills"))
    const design = entries.find((e) => e.id === "flow-design")!
    const req = entries.find((e) => e.id === "flow-requirements")!

    expect(design.content).toContain("CONTEXT.md")
    expect(design.content).not.toContain("_context/CONTEXT.md")
    expect(req.content).toContain("Decision Map")
    expect(req.content).toContain("一次只问一个问题")
    expect(req.content).toContain("Phase A")
  })
})
