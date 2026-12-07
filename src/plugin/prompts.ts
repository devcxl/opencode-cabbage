import { readFile } from "node:fs/promises"
import path from "node:path"

import { pathExists } from "../util/fs.js"
import { PLUGIN_ID } from "../util/paths.js"

/**
 * 实例级 prompt 加载（项目覆盖 > 插件内置），无模块级可变单例（多项目隔离）。
 */
export async function loadPrompt(packageRoot: string, projectDir: string, name: string): Promise<string> {
  const projectPath = path.join(projectDir, ".opencode", PLUGIN_ID, "prompts", `${name}.md`)
  if (await pathExists(projectPath)) {
    return await readFile(projectPath, "utf8")
  }

  const builtinPath = path.join(packageRoot, "assets", "prompts", `${name}.md`)
  if (await pathExists(builtinPath)) {
    return await readFile(builtinPath, "utf8")
  }

  return ""
}

export async function loadBootstrap(packageRoot: string, projectDir: string): Promise<string> {
  return loadPrompt(packageRoot, projectDir, "bootstrap")
}
