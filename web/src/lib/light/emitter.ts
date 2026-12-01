export interface Transmission {
  duration: number
  done: Promise<void>
  stop(): void
}

const LEAD_MS = 400

export function transmit(
  symbols: Uint8Array,
  symbolMs: number,
  setLight: (symbol: number) => void,
  opts: { frames: boolean; onProgress?: (fraction: number) => void },
): Transmission {
  const total = symbols.length * symbolMs
  const start = performance.now() + LEAD_MS
  let state = 0
  let stopped = false
  let handle = 0
  let finish!: () => void
  const done = new Promise<void>((resolve) => (finish = resolve))

  const end = () => {
    if (stopped) return
    stopped = true
    if (opts.frames) cancelAnimationFrame(handle)
    else clearTimeout(handle)
    setLight(0)
    finish()
  }

  const step = () => {
    if (stopped) return
    const elapsed = performance.now() - start
    if (elapsed >= total) return end()
    const index = Math.floor(elapsed / symbolMs)
    const want = index >= 0 ? symbols[index] : 0
    if (want !== state) {
      state = want
      setLight(want)
    }
    opts.onProgress?.(Math.max(0, elapsed) / total)
    if (opts.frames) {
      handle = requestAnimationFrame(step)
    } else {
      const next = start + (Math.max(index, -1) + 1) * symbolMs
      handle = window.setTimeout(step, Math.max(1, next - performance.now()))
    }
  }

  setLight(0)
  step()
  return { duration: (LEAD_MS + total) / 1000, done, stop: end }
}

export async function keepAwake(): Promise<() => void> {
  try {
    const lock = await (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen')
    return () => void lock?.release().catch(() => {})
  } catch {
    return () => {}
  }
}
