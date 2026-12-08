import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { makeHarness } from "./harness.js"
import type { Harness } from "./harness.js"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

type EvaluateInput = {
  sessionID: string
  agent?: string
  action: string
  resources: string[]
  effect: string
  message?: string
}

describe("permission.evaluate 运行时命令边界", () => {
  let tmpDir: string
  let harness: Harness

  const evaluate = (input: Partial<EvaluateInput>): EvaluateInput => {
    const event: EvaluateInput = {
      sessionID: "s1",
      action: "shell",
      resources: [],
      effect: "allow",
      ...input,
    }
    const hook = harness.permissionHooks.get("evaluate")
    expect(hook, "evaluate hook 必须已注册").toBeDefined()
    void hook!(event as unknown as Record<string, unknown>)
    return event
  }

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "cabbage-perm-hook-"))
    await writeFile(
      path.join(tmpDir, "AGENTS.md"),
      "## Project Profile\n\n- test command: `npm test -- {testPaths}`\n- regression command: `npm test`\n",
      "utf8",
    )
    harness = await makeHarness(tmpDir, projectRoot)
  })

  afterEach(async () => {
    harness.cleanup()
    await rm(tmpDir, { recursive: true, force: true })
  })

  it("子 agent 的命令拼接被判为拒绝，并给出理由", () => {
    for (const agent of ["architect", "developer", "reviewer"]) {
      const event = evaluate({ agent, resources: ["git status ; rm -rf /"] })
      expect(event.effect, agent).toBe("deny")
      expect(event.message).toContain("只允许单条命令")
    }
  })

  it("换参数位置的写文件标志同样被拒（宿主的规则集按前缀匹配拦不住）", () => {
    for (const command of ["git diff --output=/tmp/x", "git diff --stat --output=/tmp/x"]) {
      const event = evaluate({ agent: "reviewer", resources: [command] })
      expect(event.effect, command).toBe("deny")
      expect(event.message).toContain("--output")
    }
  })

  it("多资源里只要有一条不合规就整体拒绝", () => {
    const event = evaluate({ agent: "developer", resources: ["git status", "git log `id`"] })
    expect(event.effect).toBe("deny")
  })

  it("编排器保留组合命令能力", () => {
    const event = evaluate({ agent: "dev-lifecycle", resources: ["git push -u origin feat/x && gh pr create"] })
    expect(event.effect).toBe("allow")
    expect(event.message).toBeUndefined()
  })

  it("非 bash 动作与合规命令不被改动", () => {
    expect(evaluate({ agent: "reviewer", action: "edit", resources: ["src/index.ts"] }).effect).toBe("allow")
    expect(evaluate({ agent: "reviewer", resources: ["git diff"] }).effect).toBe("allow")
    expect(evaluate({ agent: "developer", resources: ['npm test -- -t "a; b"'] }).effect).toBe("allow")
  })
})
