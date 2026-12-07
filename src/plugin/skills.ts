import { readdir, readFile } from "node:fs/promises"
import path from "node:path"

import { extractAndStripFrontmatter } from "./commands.js"

/** V2 skill 注册条目（ctx.skill.transform add 用） */
export interface SkillEntry {
  id: string
  name: string
  description?: string
  /** skill 目录绝对路径（references 等文件按此解析） */
  path: string
  /** SKILL.md 全文（模型加载时读取） */
  content: string
}

/**
 * 直接从包内 skills 目录加载 V2 注册条目（只读、按目录名排序）。
 * 跳过以下划线开头的辅助目录；无 SKILL.md 的目录忽略。
 */
export async function loadSkillEntries(skillsDir: string): Promise<SkillEntry[]> {
  const entries: SkillEntry[] = []
  let dirs
  try {
    dirs = await readdir(skillsDir, { withFileTypes: true })
  } catch {
    return entries
  }
  const sorted = dirs
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("_"))
    .sort((a, b) => a.name.localeCompare(b.name))

  for (const entry of sorted) {
    const dirPath = path.join(skillsDir, entry.name)
    let content: string
    try {
      content = await readFile(path.join(dirPath, "SKILL.md"), "utf8")
    } catch {
      continue
    }
    const { frontmatter } = extractAndStripFrontmatter(content)
    entries.push({
      id: entry.name,
      name: frontmatter.name || entry.name,
      ...(frontmatter.description ? { description: frontmatter.description } : {}),
      path: dirPath,
      content,
    })
  }
  return entries
}
