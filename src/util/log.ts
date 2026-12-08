const warned = new Set<string>()

export function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(`[cabbage] ${message}`)
}

export function resetWarnOnce(): void {
  warned.clear()
}
