export interface LightSpeed {
  id: string
  label: string
  symbolMs: number
}

export const LIGHT_SPEEDS: LightSpeed[] = [
  { id: 'light-slow', label: 'Slow', symbolMs: 180 },
  { id: 'light-normal', label: 'Normal', symbolMs: 100 },
  { id: 'light-fast', label: 'Fast', symbolMs: 70 },
]

export const DEFAULT_LIGHT_SPEED = 'light-normal'

export const MAX_LIGHT_BYTES = 63

const PREAMBLE = [1, 0, 1, 0, 1, 0]
const SYNC = [1, 1, 1, 0]
const SYNC_COLOUR = [1, 1, 0, 1]
export const WHITE = 7
const HEADER_SYMBOLS = PREAMBLE.length + SYNC.length
const MAX_RUN = 4
const LENGTH_BITS = 6

const encoder = new TextEncoder()

export function crc8(bytes: Uint8Array): number {
  let crc = 0
  for (const byte of bytes) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff
  }
  return crc
}

export interface LightPart {
  kind: 'wake' | 'start' | 'length' | 'byte' | 'check'
  label: string
  size: number
  bits: number[]
  symbols: number[]
  channels?: number[]
}

function byteLabel(byte: number): string {
  if (byte === 0x20) return '␣'
  if (byte > 0x20 && byte < 0x7f) return String.fromCharCode(byte)
  return byte.toString(16).padStart(2, '0')
}

function toBits(value: number, count: number): number[] {
  const bits: number[] = []
  for (let i = count - 1; i >= 0; i--) bits.push((value >> i) & 1)
  return bits
}

export function lightFrame(message: string | Uint8Array): { symbols: Uint8Array; parts: LightPart[] } {
  const payload = typeof message === 'string' ? encoder.encode(message) : message
  if (payload.length === 0) throw new Error('Message is empty')
  if (payload.length > MAX_LIGHT_BYTES) {
    throw new Error(`Message is ${payload.length} bytes; the limit for light is ${MAX_LIGHT_BYTES}`)
  }
  const checked = new Uint8Array(payload.length + 1)
  checked[0] = payload.length
  checked.set(payload, 1)

  const symbols: number[] = []
  const parts: LightPart[] = []
  const fixed = (kind: LightPart['kind'], label: string, bits: number[]) => {
    parts.push({ kind, label, size: bits.length, bits, symbols: bits.map((_, i) => symbols.length + i) })
    symbols.push(...bits)
  }
  fixed('wake', 'wake', PREAMBLE)
  fixed('start', 'start', SYNC)

  let last = -1
  let run = 0
  const stuffed = (kind: LightPart['kind'], label: string, bits: number[]) => {
    const at: number[] = []
    for (const bit of bits) {
      at.push(symbols.length)
      symbols.push(bit)
      run = bit === last ? run + 1 : 1
      last = bit
      if (run === MAX_RUN) {
        last = bit ^ 1
        run = 1
        symbols.push(last)
      }
    }
    parts.push({ kind, label, size: bits.length, bits, symbols: at })
  }
  stuffed('length', 'length', toBits(payload.length, LENGTH_BITS))
  for (const byte of payload) stuffed('byte', byteLabel(byte), toBits(byte, 8))
  stuffed('check', 'check', toBits(crc8(checked), 8))

  symbols.push(0)
  return { symbols: Uint8Array.from(symbols), parts }
}

export function encodeLight(message: string | Uint8Array): Uint8Array {
  return lightFrame(message).symbols
}

const SCRAMBLE = (() => {
  const bits = new Uint8Array(LENGTH_BITS + 8 * MAX_LIGHT_BYTES + 8)
  let state = 0xa5
  for (let i = 0; i < bits.length; i++) {
    const bit = ((state >> 7) ^ (state >> 5) ^ (state >> 4) ^ (state >> 3)) & 1
    state = ((state << 1) | bit) & 0xff
    bits[i] = bit
  }
  return bits
})()

export function colourFrame(message: string | Uint8Array): { symbols: Uint8Array; parts: LightPart[] } {
  const payload = typeof message === 'string' ? encoder.encode(message) : message
  if (payload.length === 0) throw new Error('Message is empty')
  if (payload.length > MAX_LIGHT_BYTES) {
    throw new Error(`Message is ${payload.length} bytes; the limit for light is ${MAX_LIGHT_BYTES}`)
  }
  const checked = new Uint8Array(payload.length + 1)
  checked[0] = payload.length
  checked.set(payload, 1)

  const header = [...PREAMBLE, ...SYNC_COLOUR]
  const symbols = header.map((on) => on * WHITE)
  const parts: LightPart[] = [
    { kind: 'wake', label: 'wake', size: PREAMBLE.length, bits: PREAMBLE, symbols: PREAMBLE.map((_, i) => i) },
    { kind: 'start', label: 'start', size: SYNC_COLOUR.length, bits: SYNC_COLOUR, symbols: SYNC_COLOUR.map((_, i) => PREAMBLE.length + i) },
  ]
  let count = 0
  const place = (kind: LightPart['kind'], label: string, bits: number[]) => {
    const at: number[] = []
    const channels: number[] = []
    for (const bit of bits) {
      const symbol = header.length + Math.floor(count / 3)
      const channel = count % 3
      if (channel === 0) symbols.push(0)
      symbols[symbol] |= (bit ^ SCRAMBLE[count]) << (2 - channel)
      at.push(symbol)
      channels.push(channel)
      count++
    }
    parts.push({ kind, label, size: bits.length, bits, symbols: at, channels })
  }
  place('length', 'length', toBits(payload.length, LENGTH_BITS))
  for (const byte of payload) place('byte', byteLabel(byte), toBits(byte, 8))
  place('check', 'check', toBits(crc8(checked), 8))

  symbols.push(0)
  return { symbols: Uint8Array.from(symbols), parts }
}

export function lightDurationMs(text: string, symbolMs: number): number {
  return encodeLight(text).length * symbolMs
}

interface Edge {
  t: number
  rising: boolean
}

export class LightDecoder {
  phase: 'idle' | 'receiving' = 'idle'
  progress = 0
  contrast = 0
  speed: LightSpeed | null = null
  failures = 0
  lastFailure = ''

  level = 0
  threshold = 0

  private window: { t: number; v: number }[] = []
  private prevT = Number.NaN
  private recent: Edge[] = []

  private symbolMs = 0
  private t0 = 0
  private fallLag = 0
  private next = 0
  private locked: { t: number; level: number }[] = []
  private cursor = 0
  private cursorLevel = 0
  private last = -1
  private run = 0
  private bits: number[] = []
  private totalBits = 0
  private sawFrame = false
  colour = false
  private sync: number[] = []
  private colours: { t: number; rgb: [number, number, number] }[] = []

  constructor(
    private minContrast = 30,
    private windowMs = 1500,
  ) {}

  push(t: number, v: number, rgb?: [number, number, number]): Uint8Array | null {
    if (rgb) {
      this.colours.push({ t, rgb })
      while (this.colours.length > 1 && this.colours[0].t < t - this.windowMs) this.colours.shift()
    }
    const edge = this.slice(t, v)
    if (edge) {
      if (this.phase === 'idle') {
        this.recent.push(edge)
        if (this.recent.length > 16) this.recent.shift()
        if (edge.rising) this.tryLock()
      } else {
        const corrected = edge.rising ? edge.t : edge.t - this.fallLag
        this.locked.push({ t: corrected, level: edge.rising ? 1 : 0 })
        const offset = (corrected - this.t0) / this.symbolMs
        const residual = (offset - Math.round(offset)) * this.symbolMs
        if (Math.abs(residual) < 0.45 * this.symbolMs) this.t0 += 0.08 * residual
      }
    }
    return this.phase === 'receiving' ? this.readSymbols(t) : null
  }

  reset(): void {
    this.phase = 'idle'
    this.progress = 0
    this.speed = null
    this.recent = []
    this.locked = []
  }

  private slice(t: number, v: number): Edge | null {
    const w = this.window
    w.push({ t, v })
    while (w.length > 1 && w[0].t < t - this.windowMs) w.shift()
    let lo = Infinity
    let hi = -Infinity
    for (const s of w) {
      if (s.v < lo) lo = s.v
      if (s.v > hi) hi = s.v
    }
    this.contrast = hi - lo
    const prevT = this.prevT
    this.prevT = t
    let level = this.level
    if (this.contrast < this.minContrast) {
      level = 0
    } else {
      const mid = (hi + lo) / 2
      this.threshold = mid
      const band = 0.1 * this.contrast
      if (v > mid + band) level = 1
      else if (v < mid - band) level = 0
    }
    if (level === this.level) return null
    this.level = level
    return { t: Number.isNaN(prevT) ? t : (prevT + t) / 2, rising: level === 1 }
  }

  private tryLock(): void {
    const e = this.recent
    if (e.length < 7) return
    const tail = e.slice(-7)
    const rises = [tail[0].t, tail[2].t, tail[4].t, tail[6].t]
    const falls = [tail[1].t, tail[3].t, tail[5].t]
    const estimate = (rises[3] - rises[0]) / 6
    const speed = LIGHT_SPEEDS.find((s) => Math.abs(estimate - s.symbolMs) < 0.15 * s.symbolMs)
    if (!speed) return
    const T = speed.symbolMs
    for (let i = 0; i < 3; i++) {
      if (Math.abs(rises[i + 1] - rises[i] - 2 * T) > 0.7 * T) return
      const on = falls[i] - rises[i]
      if (on < 0.25 * T || on > 1.75 * T) return
    }
    const t0 = rises.reduce((sum, r, i) => sum + (r - 2 * i * T), 0) / 4
    const fallLag = falls.reduce((sum, f, i) => sum + (f - (t0 + (2 * i + 1) * T)), 0) / 3

    this.phase = 'receiving'
    this.speed = speed
    this.symbolMs = T
    this.t0 = t0
    this.fallLag = fallLag
    this.next = PREAMBLE.length
    this.locked = [{ t: rises[3], level: 1 }]
    this.cursor = 0
    this.cursorLevel = 0
    this.last = -1
    this.run = 0
    this.bits = []
    this.totalBits = 0
    this.progress = 0
    this.sync = []
    this.colour = false
    this.sawFrame = true
  }

  parts(): LightPart[] {
    if (!this.sawFrame) return []
    const bits = this.bits
    const parts: LightPart[] = [
      { kind: 'wake', label: 'wake', size: PREAMBLE.length, bits: PREAMBLE, symbols: [] },
      { kind: 'start', label: 'start', size: SYNC.length, bits: this.colour ? SYNC_COLOUR : SYNC, symbols: [] },
      { kind: 'length', label: 'length', size: LENGTH_BITS, bits: bits.slice(0, LENGTH_BITS), symbols: [] },
    ]
    if (this.totalBits === 0) return parts
    const length = (this.totalBits - LENGTH_BITS - 8) / 8
    for (let i = 0; i <= length; i++) {
      const from = LENGTH_BITS + 8 * i
      const got = bits.slice(from, from + 8)
      const isCheck = i === length
      const label = isCheck ? 'check' : got.length === 8 ? byteLabel(this.readBits(from, 8)) : '?'
      parts.push({ kind: isCheck ? 'check' : 'byte', label, size: 8, bits: got, symbols: [] })
    }
    return parts
  }

  private readSymbols(now: number): Uint8Array | null {
    const T = this.symbolMs
    const settle = T / 2 + Math.max(0, this.fallLag)
    for (;;) {
      const centre = this.t0 + (this.next + 0.5) * T
      if (now < centre + settle) return null
      while (this.cursor < this.locked.length && this.locked[this.cursor].t <= centre) {
        this.cursorLevel = this.locked[this.cursor].level
        this.cursor++
      }
      const index = this.next++
      const result =
        this.colour && index >= HEADER_SYMBOLS ? this.colourSymbol(centre) : this.symbol(index, this.cursorLevel)
      if (result !== undefined) return result
    }
  }

  private symbol(index: number, value: number): Uint8Array | null | undefined {
    if (index < HEADER_SYMBOLS) {
      this.sync.push(value)
      if (this.sync.length < SYNC.length) return undefined
      if (this.sync.every((v, i) => v === SYNC_COLOUR[i])) {
        if (this.colours.length === 0) return this.fail('No colour from the camera')
        this.colour = true
      } else if (!this.sync.every((v, i) => v === SYNC[i])) {
        return this.fail('No start marker')
      }
      return undefined
    }
    if (this.run === MAX_RUN) {
      if (value === this.last) return this.fail('Lost the signal')
      this.last = value
      this.run = 1
      return undefined
    }
    this.run = value === this.last ? this.run + 1 : 1
    this.last = value
    return this.bit(value)
  }

  private colourSymbol(centre: number): Uint8Array | null | undefined {
    let nearest = this.colours[0]
    for (const sample of this.colours) if (Math.abs(sample.t - centre) < Math.abs(nearest.t - centre)) nearest = sample
    if (!nearest || Math.abs(nearest.t - centre) > this.symbolMs / 2) return this.fail('Lost the signal')
    for (let channel = 0; channel < 3; channel++) {
      let lo = Infinity
      let hi = -Infinity
      for (const sample of this.colours) {
        lo = Math.min(lo, sample.rgb[channel])
        hi = Math.max(hi, sample.rgb[channel])
      }
      const on = nearest.rgb[channel] > (lo + hi) / 2 ? 1 : 0
      const result = this.bit(on ^ SCRAMBLE[this.bits.length])
      if (result !== undefined) return result
    }
    return undefined
  }

  private bit(value: number): Uint8Array | null | undefined {
    this.bits.push(value)

    if (this.bits.length === LENGTH_BITS) {
      const length = this.readBits(0, LENGTH_BITS)
      if (length === 0 || length > MAX_LIGHT_BYTES) return this.fail('Bad length')
      this.totalBits = LENGTH_BITS + 8 * length + 8
    }
    if (this.totalBits === 0) return undefined
    this.progress = this.bits.length / this.totalBits
    if (this.bits.length < this.totalBits) return undefined

    const length = (this.totalBits - LENGTH_BITS - 8) / 8
    const checked = new Uint8Array(length + 1)
    checked[0] = length
    for (let i = 0; i < length; i++) checked[i + 1] = this.readBits(LENGTH_BITS + 8 * i, 8)
    if (crc8(checked) !== this.readBits(LENGTH_BITS + 8 * length, 8)) return this.fail('Checksum mismatch')
    this.reset()
    this.progress = 1
    return checked.slice(1)
  }

  private readBits(start: number, count: number): number {
    let value = 0
    for (let i = 0; i < count; i++) value = (value << 1) | this.bits[start + i]
    return value
  }

  private fail(reason: string): null {
    this.failures++
    this.lastFailure = reason
    this.reset()
    return null
  }
}
