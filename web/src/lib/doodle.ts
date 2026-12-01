import type { Doodle } from './payload'

export function blankDoodle(size: Doodle['size']): Doodle {
  return { size, bits: new Uint8Array((size * size) / 8) }
}

export function inked(doodle: Doodle, x: number, y: number): boolean {
  const i = y * doodle.size + x
  return (doodle.bits[i >> 3] & (0x80 >> (i & 7))) !== 0
}

export function ink(doodle: Doodle, x: number, y: number): void {
  if (x < 0 || y < 0 || x >= doodle.size || y >= doodle.size) return
  const i = y * doodle.size + x
  doodle.bits[i >> 3] |= 0x80 >> (i & 7)
}

export function isBlank(doodle: Doodle): boolean {
  return doodle.bits.every((b) => b === 0)
}

export function halve(doodle: Doodle): Doodle {
  const small = blankDoodle(16)
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if (inked(doodle, x, y)) ink(small, x >> 1, y >> 1)
  return small
}

export function packDoodle(doodle: Doodle): Uint8Array {
  const lengths: number[] = [0]
  const total = doodle.size * doodle.size
  for (let i = 0; i < total; i++) {
    const on = (doodle.bits[i >> 3] & (0x80 >> (i & 7))) !== 0
    if (on !== (lengths.length % 2 === 0)) lengths.push(0)
    lengths[lengths.length - 1]++
  }
  if (lengths.length % 2 === 1) lengths.pop()
  const runs: number[] = []
  for (let length of lengths) {
    for (; length > 255; length -= 255) runs.push(255, 0)
    runs.push(length)
  }
  return Uint8Array.from(runs)
}

export function unpackDoodle(size: Doodle['size'], runs: Uint8Array): Doodle {
  const doodle = blankDoodle(size)
  let i = 0
  let on = false
  for (const run of runs) {
    if (on) for (let k = 0; k < run && i + k < size * size; k++) doodle.bits[(i + k) >> 3] |= 0x80 >> ((i + k) & 7)
    i += run
    on = !on
  }
  return doodle
}
