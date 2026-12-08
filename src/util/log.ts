/** 同一原因在插件生命周期内只告警一次：反复降级不应刷屏 */
const warned = new Set<string>()

export function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(`[cabbage] ${message}`)
}

/** 测试用：清空去重记录，让每条降级路径可以独立断言 */
export function resetWarnOnce(): void {
  warned.clear()
}
