import { crc8 } from './light/codec'

const MARK = 0xfd
const HEADER_BYTES = 4

export function split(data: Uint8Array, maxBytes: number): Uint8Array[] {
  const room = maxBytes - HEADER_BYTES
  const count = Math.ceil(data.length / room)
  if (count === 0) throw new Error('Nothing to send')
  if (count > 255) throw new Error('Too big to send')
  const id = crc8(data)
  return Array.from({ length: count }, (_, index) => {
    const body = data.subarray(index * room, (index + 1) * room)
    const piece = new Uint8Array(HEADER_BYTES + body.length)
    piece.set([MARK, id, index, count])
    piece.set(body, HEADER_BYTES)
    return piece
  })
}

export function isPiece(bytes: Uint8Array): boolean {
  return bytes.length > HEADER_BYTES && bytes[0] === MARK && bytes[3] > 0 && bytes[2] < bytes[3]
}

export interface Assembly {
  have: boolean[]
  data: Uint8Array | null
}

export class Assembler {
  private id = -1
  private pieces: (Uint8Array | undefined)[] = []
  private finished = -1

  add(piece: Uint8Array): Assembly | null {
    const [, id, index, count] = piece
    if (id === this.finished) return null
    if (id !== this.id || count !== this.pieces.length) {
      this.id = id
      this.pieces = new Array(count)
      this.finished = -1
    }
    this.pieces[index] = piece.slice(HEADER_BYTES)
    const have = Array.from(this.pieces, (p) => p !== undefined)
    if (have.includes(false)) return { have, data: null }

    const data = new Uint8Array(this.pieces.reduce((n, p) => n + p!.length, 0))
    let offset = 0
    for (const p of this.pieces) {
      data.set(p!, offset)
      offset += p!.length
    }
    this.id = -1
    this.pieces = []
    if (crc8(data) !== id) return { have: have.map(() => false), data: null }
    this.finished = id
    return { have, data }
  }
}
