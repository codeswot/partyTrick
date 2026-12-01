import { Assembler, isPiece, split } from './chunks'
import { packDoodle, unpackDoodle } from './doodle'
import { crc8 } from './light/codec'
import type { Payload } from './payload'
import { unpackPhoto } from './photo-wire'

const DOODLE = 0x04
const DOODLE_RAW = 0x05
const RELAYED = 0x06
const SEALED = 0xfb
const SIGNED = 0x07
export const MAX_NAME_BYTES = 16

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export function encodeBody(payload: Payload, photoWire?: Uint8Array): Uint8Array {
  if (payload.from) {
    const name = encoder.encode(payload.from).slice(0, MAX_NAME_BYTES)
    return Uint8Array.from([SIGNED, name.length, ...name, ...encodeBody({ ...payload, from: undefined }, photoWire)])
  }
  if (payload.kind === 'photo') {
    if (!photoWire) throw new Error('A photo needs its packed form to be sent')
    return photoWire
  }
  if (payload.kind === 'doodle') {
    const { size, bits } = payload.doodle
    const runs = packDoodle(payload.doodle)
    return runs.length < bits.length ? Uint8Array.from([DOODLE, size, ...runs]) : Uint8Array.from([DOODLE_RAW, size, ...bits])
  }
  const text = encoder.encode(payload.text)
  return payload.hops ? Uint8Array.from([RELAYED, Math.min(255, payload.hops), ...text]) : text
}

export function decodeBody(body: Uint8Array): Payload | null {
  if (body.length === 0) return null
  if (body[0] === SIGNED) {
    const length = body[1]
    const inner = body[1] !== undefined && body.length > 2 + length ? decodeBody(body.subarray(2 + length)) : null
    return inner && { ...inner, from: decoder.decode(body.subarray(2, 2 + length)) }
  }
  if (body[0] === 0x01 || body[0] === 0x02) {
    const photo = unpackPhoto(body)
    return photo && { kind: 'photo', photo }
  }
  if (body[0] === DOODLE || body[0] === DOODLE_RAW) {
    const size = body[1]
    if (size !== 16 && size !== 32) return null
    if (body[0] === DOODLE) return { kind: 'doodle', doodle: unpackDoodle(size, body.subarray(2)) }
    return body.length === 2 + (size * size) / 8 ? { kind: 'doodle', doodle: { size, bits: body.slice(2) } } : null
  }
  if (body[0] === RELAYED) return { kind: 'text', text: decoder.decode(body.subarray(2)), hops: body[1] }
  return { kind: 'text', text: decoder.decode(body) }
}

const keys = new Map<string, Promise<CryptoKey>>()

function keyFor(pin: string): Promise<CryptoKey> {
  let key = keys.get(pin)
  if (!key) {
    key = (async () => {
      const material = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, ['deriveKey'])
      return crypto.subtle.deriveKey(
        { name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode('party-trick'), iterations: 20000 },
        material,
        { name: 'AES-CTR', length: 128 },
        false,
        ['encrypt', 'decrypt'],
      )
    })()
    keys.set(pin, key)
  }
  return key
}

function counter(nonce: Uint8Array): Uint8Array<ArrayBuffer> {
  const block = new Uint8Array(16)
  block.set(nonce)
  return block
}

export const SEAL_OVERHEAD_BYTES = 6

export async function seal(body: Uint8Array, pin: string): Promise<Uint8Array> {
  const nonce = crypto.getRandomValues(new Uint8Array(4))
  const plain = Uint8Array.from([crc8(body), ...body])
  const cipher = await crypto.subtle.encrypt({ name: 'AES-CTR', counter: counter(nonce), length: 64 }, await keyFor(pin), plain)
  return Uint8Array.from([SEALED, ...nonce, ...new Uint8Array(cipher)])
}

export async function unseal(sealed: Uint8Array, pin: string): Promise<Uint8Array | null> {
  const nonce = sealed.subarray(1, 5)
  const cipher = sealed.slice(5)
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CTR', counter: counter(nonce), length: 64 }, await keyFor(pin), cipher))
  return plain.length > 1 && crc8(plain.subarray(1)) === plain[0] ? plain.subarray(1) : null
}

export async function toTransmissions(body: Uint8Array, pin: string, maxBytes: number): Promise<Uint8Array[]> {
  const bytes = pin ? await seal(body, pin) : body
  return bytes.length <= maxBytes ? [bytes] : split(bytes, maxBytes)
}

export type Arrival =
  | { state: 'partial'; pieces: boolean[] }
  | { state: 'locked'; sealed: Uint8Array }
  | { state: 'done'; payload: Payload; pin?: string }

export class Inbox {
  private assembler = new Assembler()
  private opened = new Map<string, { payload: Payload; pin: string }>()

  async add(bytes: Uint8Array, pin: string): Promise<Arrival | null> {
    let data = bytes
    if (isPiece(bytes)) {
      const assembly = this.assembler.add(bytes)
      if (!assembly) return null
      if (!assembly.data) return { state: 'partial', pieces: assembly.have }
      data = assembly.data
    }
    if (data[0] === SEALED) {
      const known = this.opened.get(data.join())
      if (known) return { state: 'done', ...known }
      const payload = await this.unlock(data, pin)
      return payload ? { state: 'done', payload, pin } : { state: 'locked', sealed: data }
    }
    const payload = decodeBody(data)
    return payload && { state: 'done', payload }
  }

  async unlock(sealed: Uint8Array, pin: string): Promise<Payload | null> {
    const opened = pin && sealed.length > 6 ? await unseal(sealed, pin) : null
    const payload = opened && decodeBody(opened)
    if (payload) this.opened.set(sealed.join(), { payload, pin })
    return payload
  }
}
