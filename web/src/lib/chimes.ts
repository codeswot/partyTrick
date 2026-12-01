export type Chime = 'reply' | 'wake-sound' | 'wake-light' | 'end'

const CHIMES: Record<Chime, [number, number]> = {
  reply: [8000, 10000],
  'wake-sound': [9000, 12000],
  'wake-light': [7000, 11000],
  end: [7500, 13000],
}

const ALL = [...new Set(Object.values(CHIMES).flat())]
const GUARD_HZ = [8500, 10500, 11500, 14000]
const SECONDS = 0.35
const BLOCK_SECONDS = 0.02
const BLOCKS_NEEDED = 7

export function makeChime(chime: Chime, sampleRate: number): Float32Array {
  const n = Math.round(SECONDS * sampleRate)
  const fade = Math.round(0.02 * sampleRate)
  const wave = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const envelope = Math.min(1, i / fade, (n - 1 - i) / fade)
    for (const hz of CHIMES[chime]) wave[i] += 0.3 * envelope * Math.sin((2 * Math.PI * hz * i) / sampleRate)
  }
  return wave
}

function power(block: Float32Array, hz: number, sampleRate: number): number {
  const coeff = 2 * Math.cos((2 * Math.PI * hz) / sampleRate)
  let s1 = 0
  let s2 = 0
  for (const sample of block) {
    const s0 = sample + coeff * s1 - s2
    s2 = s1
    s1 = s0
  }
  return (s1 * s1 + s2 * s2 - coeff * s1 * s2) / (block.length * block.length)
}

export class ChimeDetector {
  private block: Float32Array
  private filled = 0
  private candidate: Chime | null = null
  private streak = 0

  constructor(
    private sampleRate: number,
    private listenFor: Chime[] = Object.keys(CHIMES) as Chime[],
  ) {
    this.block = new Float32Array(Math.round(BLOCK_SECONDS * sampleRate))
  }

  push(samples: Float32Array): Chime[] {
    const heard: Chime[] = []
    let offset = 0
    while (offset < samples.length) {
      const n = Math.min(this.block.length - this.filled, samples.length - offset)
      this.block.set(samples.subarray(offset, offset + n), this.filled)
      this.filled += n
      offset += n
      if (this.filled < this.block.length) break
      this.filled = 0
      const found = this.strongest()
      this.streak = found !== null && found === this.candidate ? this.streak + 1 : found === null ? 0 : 1
      this.candidate = found
      if (found && this.streak === BLOCKS_NEEDED) heard.push(found)
    }
    return heard
  }

  private strongest(): Chime | null {
    const powers = new Map<number, number>()
    for (const hz of [...ALL, ...GUARD_HZ]) powers.set(hz, power(this.block, hz, this.sampleRate))
    for (const chime of this.listenFor) {
      const notes = CHIMES[chime]
      const level = Math.min(...notes.map((hz) => powers.get(hz)!))
      let rest = 0
      for (const [hz, p] of powers) if (!notes.includes(hz)) rest = Math.max(rest, p)
      if (level > 1e-7 && level > 20 * rest) return chime
    }
    return null
  }
}
