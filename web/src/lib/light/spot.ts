export interface Spot {
  x: number
  y: number
}

export class SpotTracker {
  spot: Spot | null = null
  private mask: { cell: number; weight: number }[] = []
  private hi: Float32Array
  private lo: Float32Array
  private started = false

  constructor(
    private size: number,
    private memoryMs = 1200,
    private minSwing = 24,
  ) {
    this.hi = new Float32Array(size * size)
    this.lo = new Float32Array(size * size)
  }

  push(lum: Uint8Array, dtMs: number): number {
    const { hi, lo } = this
    const n = hi.length
    if (!this.started) {
      hi.set(lum)
      lo.set(lum)
      this.started = true
    }
    const relax = 1 - Math.exp(-dtMs / this.memoryMs)
    let maxSwing = 0
    let total = 0
    for (let i = 0; i < n; i++) {
      const v = lum[i]
      hi[i] = v > hi[i] ? v : hi[i] - (hi[i] - v) * relax
      lo[i] = v < lo[i] ? v : lo[i] + (v - lo[i]) * relax
      const swing = hi[i] - lo[i]
      if (swing > maxSwing) maxSwing = swing
      total += v
    }
    if (maxSwing < this.minSwing) {
      this.spot = null
      return this.mask.length ? this.average(lum) : total / n
    }
    this.mask.length = 0
    const cut = maxSwing / 2
    let weight = 0
    let sum = 0
    let sx = 0
    let sy = 0
    for (let i = 0; i < n; i++) {
      const swing = hi[i] - lo[i]
      if (swing < cut) continue
      this.mask.push({ cell: i, weight: swing })
      weight += swing
      sum += swing * lum[i]
      sx += swing * (i % this.size)
      sy += swing * Math.floor(i / this.size)
    }
    this.spot = { x: (sx / weight + 0.5) / this.size, y: (sy / weight + 0.5) / this.size }
    return sum / weight
  }

  average(grid: Uint8Array): number {
    if (this.mask.length === 0) return grid.reduce((a, b) => a + b, 0) / grid.length
    let weight = 0
    let sum = 0
    for (const m of this.mask) {
      weight += m.weight
      sum += m.weight * grid[m.cell]
    }
    return sum / weight
  }
}
