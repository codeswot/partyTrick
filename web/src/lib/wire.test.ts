import { describe, expect, it } from 'vitest'
import { blankDoodle, halve, ink, inked, packDoodle, unpackDoodle } from './doodle'
import type { Payload } from './payload'
import { decodeBody, encodeBody, Inbox, toTransmissions, type Arrival } from './wire'

function smiley() {
  const d = blankDoodle(32)
  for (let a = 0; a < 360; a += 3) ink(d, Math.round(16 + 13 * Math.cos((a * Math.PI) / 180)), Math.round(16 + 13 * Math.sin((a * Math.PI) / 180)))
  for (const [x, y] of [[11, 12], [21, 12], [10, 20], [12, 22], [16, 23], [20, 22], [22, 20]]) ink(d, x, y)
  return d
}

async function deliver(parts: Uint8Array[], pin: string, inbox = new Inbox()): Promise<Arrival | null> {
  let last: Arrival | null = null
  for (const part of parts) last = await inbox.add(part, pin)
  return last
}

describe('drawings', () => {
  it('round-trip through run lengths, compactly', () => {
    const d = smiley()
    const packed = packDoodle(d)
    expect(packed.length).toBeLessThan(138)
    expect(unpackDoodle(32, packed)).toEqual(d)
    expect(packDoodle(blankDoodle(32))).toHaveLength(0)
    const solid = blankDoodle(32)
    for (let y = 4; y < 28; y++) for (let x = 0; x < 32; x++) ink(solid, x, y)
    expect(unpackDoodle(32, packDoodle(solid))).toEqual(solid)
  })

  it('halve for light and stay small enough for it', () => {
    const small = halve(smiley())
    expect(small.size).toBe(16)
    expect(inked(small, 8, 1) || inked(small, 8, 2)).toBe(true)
    expect(encodeBody({ kind: 'doodle', doodle: small }).length).toBeLessThanOrEqual(34)
    expect(decodeBody(encodeBody({ kind: 'doodle', doodle: small }))).toEqual({ kind: 'doodle', doodle: small })
  })
})

describe('wire format', () => {
  it('keeps plain text as plain bytes', () => {
    expect(encodeBody({ kind: 'text', text: 'hello' })).toEqual(new TextEncoder().encode('hello'))
    expect(decodeBody(new TextEncoder().encode('héllo ⚡'))).toEqual({ kind: 'text', text: 'héllo ⚡' })
  })

  it('carries drawings and relayed text', () => {
    const doodle: Payload = { kind: 'doodle', doodle: smiley() }
    expect(decodeBody(encodeBody(doodle))).toEqual(doodle)
    const relayed: Payload = { kind: 'text', text: 'pass it on', hops: 3 }
    expect(decodeBody(encodeBody(relayed))).toEqual(relayed)
  })

  it('carries who a message is from, inside the PIN seal', async () => {
    const signed: Payload = { kind: 'text', text: 'hi', from: 'Ada' }
    expect(decodeBody(encodeBody(signed))).toEqual(signed)
    expect(encodeBody(signed).length).toBe(2 + 3 + 2)
    const doodle: Payload = { kind: 'doodle', doodle: smiley(), from: 'Ada ⚡' }
    expect(decodeBody(encodeBody(doodle))).toEqual(doodle)
    const parts = await toTransmissions(encodeBody(signed), '77', 140)
    expect(new TextDecoder().decode(parts[0])).not.toContain('Ada')
    expect(await deliver(parts, '77')).toMatchObject({ state: 'done', payload: signed })
    expect(decodeBody(Uint8Array.from([0x07, 9, 65]))).toBeNull()
  })

  it('cuts long text into pieces and puts it back together', async () => {
    const invoice = 'lnbc2500u1' + 'q'.repeat(300)
    const parts = await toTransmissions(encodeBody({ kind: 'text', text: invoice }), '', 140)
    expect(parts.length).toBe(3)
    const inbox = new Inbox()
    expect(await inbox.add(parts[0], '')).toEqual({ state: 'partial', pieces: [true, false, false] })
    expect(await deliver(parts.slice(1), '', inbox)).toEqual({ state: 'done', payload: { kind: 'text', text: invoice } })
  })

  it('seals with a PIN: right PIN opens, wrong or missing PIN is told so', async () => {
    const body = encodeBody({ kind: 'text', text: 'meet at nine' })
    const parts = await toTransmissions(body, '4821', 140)
    expect(parts).toHaveLength(1)
    expect(parts[0].length).toBe(body.length + 6)
    expect(new TextDecoder().decode(parts[0])).not.toContain('meet')
    expect(await deliver(parts, '4821')).toMatchObject({ state: 'done', payload: { kind: 'text', text: 'meet at nine' }, pin: '4821' })
    expect(await deliver(parts, '0000')).toMatchObject({ state: 'locked' })
    expect(await deliver(parts, '')).toMatchObject({ state: 'locked' })
    expect(await toTransmissions(body, '4821', 140)).not.toEqual(parts)
  })

  it('unlocks a locked message once the PIN is entered, and remembers it for repeats', async () => {
    const parts = await toTransmissions(encodeBody({ kind: 'text', text: 'surprise' }), '1234', 140)
    const inbox = new Inbox()
    const arrival = await inbox.add(parts[0], '')
    expect(arrival?.state).toBe('locked')
    const sealed = (arrival as Extract<Arrival, { state: 'locked' }>).sealed
    expect(await inbox.unlock(sealed, '9999')).toBeNull()
    expect(await inbox.unlock(sealed, '1234')).toEqual({ kind: 'text', text: 'surprise' })
    expect(await inbox.add(parts[0], '')).toMatchObject({ state: 'done', payload: { kind: 'text', text: 'surprise' } })
  })

  it('seals multi-piece messages too', async () => {
    const text = 'x'.repeat(400)
    const parts = await toTransmissions(encodeBody({ kind: 'text', text }), 'pin', 140)
    expect(parts.length).toBeGreaterThan(1)
    expect(await deliver(parts, 'pin')).toMatchObject({ state: 'done', payload: { kind: 'text', text } })
    expect(await deliver(parts, 'nope')).toMatchObject({ state: 'locked' })
  })
})
