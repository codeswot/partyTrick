import { describe, expect, it } from 'vitest'
import { colourFrame, encodeLight, LIGHT_SPEEDS, LightDecoder, lightFrame, MAX_LIGHT_BYTES } from './codec'

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

interface Channel {
  fps?: number
  riseLag?: number
  fallLag?: number
  switchJitter?: number
  frameJitter?: number
  dark?: number
  bright?: number
  noise?: number
  lead?: number
  seed?: number
}

function film(symbols: Uint8Array, symbolMs: number, c: Channel = {}): { t: number; v: number }[] {
  const { fps = 30, riseLag = 0, fallLag = 0, switchJitter = 0, frameJitter = 2, noise = 4, lead = 700 } = c
  const { dark = 40, bright = 230 } = c
  const rand = rng(c.seed ?? 7)
  const switches: { t: number; on: boolean }[] = []
  let state = 0
  for (let i = 0; i <= symbols.length; i++) {
    const want = i < symbols.length ? symbols[i] : 0
    if (want !== state) {
      state = want
      switches.push({ t: lead + i * symbolMs + (want ? riseLag : fallLag) + rand() * switchJitter, on: want === 1 })
    }
  }
  const end = lead + symbols.length * symbolMs + 1200
  const period = 1000 / fps
  const out: { t: number; v: number }[] = []
  for (let t = rand() * period; t < end; t += period) {
    const at = t + (rand() - 0.5) * frameJitter
    let on = false
    for (const s of switches) {
      if (s.t > at) break
      on = s.on
    }
    out.push({ t: at, v: (on ? bright : dark) + (rand() - 0.5) * 2 * noise })
  }
  return out
}

function watch(decoder: LightDecoder, samples: { t: number; v: number }[], offset = 0): string[] {
  const got: string[] = []
  for (const s of samples) {
    const bytes = decoder.push(s.t + offset, s.v)
    if (bytes !== null) got.push(new TextDecoder().decode(bytes))
  }
  return got
}

describe('light codec', () => {
  it.each(LIGHT_SPEEDS.map((s) => [s.id, s.symbolMs] as const))('decodes "hello" at %s on a 30 fps camera', (id, T) => {
    for (let seed = 1; seed <= 20; seed++) {
      const decoder = new LightDecoder()
      expect(watch(decoder, film(encodeLight('hello'), T, { seed })), `seed ${seed}`).toEqual(['hello'])
      expect(decoder.failures).toBe(0)
    }
    const decoder = new LightDecoder()
    watch(decoder, film(encodeLight('hello'), T).slice(0, 60))
    if (decoder.speed) expect(decoder.speed.id).toBe(id)
  })

  it('decodes at 60 fps and, at the slow speed, at 15 fps', () => {
    for (let seed = 1; seed <= 10; seed++) {
      expect(watch(new LightDecoder(), film(encodeLight('hello'), 70, { fps: 60, seed }))).toEqual(['hello'])
      expect(watch(new LightDecoder(), film(encodeLight('hello'), 180, { fps: 15, seed }))).toEqual(['hello'])
    }
  })

  it('tolerates a flashlight that is slow to switch on and jittery', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const samples = film(encodeLight('torch!'), 180, { riseLag: 70, fallLag: 15, switchJitter: 25, seed })
      expect(watch(new LightDecoder(), samples), `seed ${seed}`).toEqual(['torch!'])
    }
  })

  it('works with low contrast and a bright background', () => {
    const samples = film(encodeLight('dim'), 100, { dark: 150, bright: 205, noise: 5 })
    expect(watch(new LightDecoder(), samples)).toEqual(['dim'])
  })

  it('round-trips UTF-8 and a full-length message', () => {
    expect(watch(new LightDecoder(), film(encodeLight('héllo ⚡'), 100))).toEqual(['héllo ⚡'])
    const long = 'x'.repeat(MAX_LIGHT_BYTES)
    expect(watch(new LightDecoder(), film(encodeLight(long), 70, { fps: 60 }))).toEqual([long])
    expect(watch(new LightDecoder(), film(encodeLight('\0\0\xff\xff  '), 100))).toEqual(['\0\0\xff\xff  '])
  })

  it('reports progress while receiving', () => {
    const decoder = new LightDecoder()
    const seen: number[] = []
    for (const s of film(encodeLight('progress'), 100)) {
      decoder.push(s.t, s.v)
      if (decoder.phase === 'receiving') seen.push(decoder.progress)
    }
    expect(Math.max(...seen)).toBeGreaterThan(0.9)
    expect(seen).toEqual([...seen].sort((a, b) => a - b))
  })

  it('stays quiet on flicker-free light and on random flicker', () => {
    const steady = Array.from({ length: 300 }, (_, i) => ({ t: i * 33, v: 120 + (i % 3) }))
    expect(watch(new LightDecoder(), steady)).toEqual([])
    const rand = rng(3)
    const flicker = Array.from({ length: 3000 }, (_, i) => ({ t: i * 33, v: rand() > 0.5 ? 230 : 40 }))
    expect(watch(new LightDecoder(), flicker)).toEqual([])
  })

  it('drops a message cut off midway, then decodes the next one', () => {
    const decoder = new LightDecoder()
    const first = film(encodeLight('interrupted'), 100)
    const cut = first.slice(0, Math.floor(first.length / 2))
    expect(watch(decoder, cut)).toEqual([])
    const gapStart = cut[cut.length - 1].t
    const gap = Array.from({ length: 60 }, (_, i) => ({ t: gapStart + (i + 1) * 33, v: 40 }))
    expect(watch(decoder, gap)).toEqual([])
    expect(watch(decoder, film(encodeLight('again'), 100), gapStart + 2100)).toEqual(['again'])
  })

  it('rejects a corrupted message instead of showing garbage', () => {
    const samples = film(encodeLight('checksum'), 100, { noise: 0 })
    for (const s of samples) if (s.t > 3000 && s.t < 3300) s.v = 40 + 230 - s.v
    const decoder = new LightDecoder()
    expect(watch(decoder, samples)).toEqual([])
    expect(decoder.failures).toBeGreaterThan(0)
  })

  it('carries raw bytes, not just text', () => {
    const bytes = Uint8Array.from({ length: MAX_LIGHT_BYTES }, (_, i) => (i * 37 + 200) & 0xff)
    const decoder = new LightDecoder()
    let got: Uint8Array | null = null
    for (const s of film(encodeLight(bytes), 70, { fps: 60 })) got = decoder.push(s.t, s.v) ?? got
    expect(got).toEqual(bytes)
  })

  it('rejects empty and oversized input', () => {
    expect(() => encodeLight('')).toThrow(/empty/)
    expect(() => encodeLight('x'.repeat(MAX_LIGHT_BYTES + 1))).toThrow(/limit/)
  })

  it('sends "hello" in under 7 seconds at normal speed', () => {
    expect(encodeLight('hello').length * 100).toBeLessThan(7000)
  })
})

describe('light frame parts', () => {
  it('labels the sender’s frame and maps bits to wire positions', () => {
    const { symbols, parts } = lightFrame('hi')
    expect(parts.map((p) => p.label)).toEqual(['wake', 'start', 'length', 'h', 'i', 'check'])
    for (const part of parts) part.bits.forEach((bit, i) => expect(symbols[part.symbols[i]]).toBe(bit))
  })

  it('shows the receiver’s frame filling in, matching the sender’s', () => {
    const { symbols, parts: sent } = lightFrame('hi')
    const decoder = new LightDecoder()
    expect(decoder.parts()).toEqual([])
    const partial: string[][] = []
    for (const s of film(symbols, 100)) {
      decoder.push(s.t, s.v)
      if (decoder.phase === 'receiving') partial.push(decoder.parts().map((p) => p.label))
    }
    expect(partial).toContainEqual(['wake', 'start', 'length', 'h', '?', 'check'])
    const read = decoder.parts()
    expect(read.map((p) => [p.label, p.bits])).toEqual(sent.map((p) => [p.label, p.bits]))
  })
})

function filmColour(symbols: Uint8Array, symbolMs: number, fps: number, seed = 3): { t: number; v: number; rgb: [number, number, number] }[] {
  const rand = rng(seed)
  const lead = 700
  const period = 1000 / fps
  const out: { t: number; v: number; rgb: [number, number, number] }[] = []
  for (let t = rand() * period; t < lead + symbols.length * symbolMs + 1200; t += period) {
    const index = Math.floor((t - lead) / symbolMs)
    const s = index >= 0 && index < symbols.length ? symbols[index] : 0
    const [r, g, b] = [(s >> 2) & 1, (s >> 1) & 1, s & 1]
    const noise = () => (rand() - 0.5) * 12
    const rgb: [number, number, number] = [
      30 + 170 * r + 45 * g + 10 * b + noise(),
      30 + 30 * r + 170 * g + 40 * b + noise(),
      30 + 10 * r + 35 * g + 170 * b + noise(),
    ]
    out.push({ t, v: 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2], rgb })
  }
  return out
}

describe('colour light', () => {
  it('is about three times shorter than black and white', () => {
    const ratio = lightFrame('hello world').symbols.length / colourFrame('hello world').symbols.length
    expect(ratio).toBeGreaterThan(2.3)
  })

  it.each([
    [100, 30],
    [70, 60],
    [180, 30],
  ])('decodes at %i ms per symbol on a %i fps camera with colour bleed', (symbolMs, fps) => {
    for (let seed = 1; seed <= 15; seed++) {
      const decoder = new LightDecoder()
      let got: Uint8Array | null = null
      for (const s of filmColour(colourFrame('héllo ⚡ colour').symbols, symbolMs, fps, seed)) got = decoder.push(s.t, s.v, s.rgb) ?? got
      expect(got && new TextDecoder().decode(got), `seed ${seed}`).toBe('héllo ⚡ colour')
      expect(decoder.colour).toBe(true)
    }
  })

  it('carries a full-length message, and long runs of identical bytes', () => {
    for (const bytes of [new Uint8Array(MAX_LIGHT_BYTES).fill(0), Uint8Array.from({ length: MAX_LIGHT_BYTES }, (_, i) => i * 5)]) {
      const decoder = new LightDecoder()
      let got: Uint8Array | null = null
      for (const s of filmColour(colourFrame(bytes).symbols, 100, 30)) got = decoder.push(s.t, s.v, s.rgb) ?? got
      expect(got).toEqual(bytes)
    }
  })

  it('labels the tape with which colour carries each bit', () => {
    const { symbols, parts } = colourFrame('hi')
    expect(parts.map((p) => p.label)).toEqual(['wake', 'start', 'length', 'h', 'i', 'check'])
    expect(parts[2].channels).toEqual([0, 1, 2, 0, 1, 2])
    expect(symbols[symbols.length - 1]).toBe(0)
  })

  it('still reads black-and-white frames when given colour samples', () => {
    const decoder = new LightDecoder()
    let got: Uint8Array | null = null
    for (const s of film(encodeLight('plain'), 100)) got = decoder.push(s.t, s.v, [s.v, s.v, s.v]) ?? got
    expect(got && new TextDecoder().decode(got)).toBe('plain')
    expect(decoder.colour).toBe(false)
  })
})
