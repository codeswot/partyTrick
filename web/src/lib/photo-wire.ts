import type { Photo } from './payload'

const BARE_VP8 = 0x01
const LEAN_JPEG = 0x02

const ascii = (bytes: Uint8Array, at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length))
const u32le = (bytes: Uint8Array, at: number) => (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0

export function packPhoto(file: Uint8Array): Uint8Array | null {
  if (ascii(file, 0, 4) === 'RIFF' && ascii(file, 8, 4) === 'WEBP') {
    for (let at = 12; at + 8 <= file.length; ) {
      const length = u32le(file, at + 4)
      if (ascii(file, at, 4) === 'VP8 ') return concat([BARE_VP8], file.subarray(at + 8, at + 8 + length))
      at += 8 + length + (length & 1)
    }
    return null
  }
  if (file[0] === 0xff && file[1] === 0xd8) {
    const kept: Uint8Array[] = [file.subarray(0, 2)]
    let at = 2
    while (at + 4 <= file.length && file[at] === 0xff && file[at + 1] !== 0xda) {
      const marker = file[at + 1]
      const end = at + 2 + ((file[at + 2] << 8) | file[at + 3])
      const isMetadata = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe
      if (!isMetadata) kept.push(file.subarray(at, end))
      at = end
    }
    if (file[at] !== 0xff || file[at + 1] !== 0xda) return null
    return concat([LEAN_JPEG], ...kept, file.subarray(at))
  }
  return null
}

export function unpackPhoto(wire: Uint8Array): Photo | null {
  const body = wire.subarray(1)
  if (wire[0] === BARE_VP8 && body.length > 10) {
    const padded = body.length + (body.length & 1)
    const file = new Uint8Array(20 + padded)
    const view = new DataView(file.buffer)
    file.set([0x52, 0x49, 0x46, 0x46])
    view.setUint32(4, 12 + padded, true)
    file.set([0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20], 8)
    view.setUint32(16, body.length, true)
    file.set(body, 20)
    return { bytes: file, type: 'image/webp' }
  }
  if (wire[0] === LEAN_JPEG && body[0] === 0xff && body[1] === 0xd8) {
    return { bytes: body.slice(), type: 'image/jpeg' }
  }
  return null
}

function concat(...parts: ArrayLike<number>[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}
