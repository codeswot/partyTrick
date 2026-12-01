import { afterEach, describe, expect, it } from 'vitest'
import { Assembler, isPiece, split } from './chunks'
import { createModem, MAX_PAYLOAD_BYTES, type DisposableModem } from './modem'
import { joinWaves, layerWaves } from './session'

const live: DisposableModem[] = []
afterEach(() => {
  for (const m of live.splice(0)) m.dispose()
})

const data = Uint8Array.from({ length: 500 }, (_, i) => (i * 53 + 7) & 0xff)

describe('chunks', () => {
  it('splits into pieces that each fit one transmission', () => {
    const pieces = split(data, MAX_PAYLOAD_BYTES)
    expect(pieces).toHaveLength(4)
    for (const p of pieces) {
      expect(p.length).toBeLessThanOrEqual(MAX_PAYLOAD_BYTES)
      expect(isPiece(p)).toBe(true)
    }
    expect(isPiece(new TextEncoder().encode('hello'))).toBe(false)
  })

  it('reassembles pieces in any order and reports progress', () => {
    const pieces = split(data, MAX_PAYLOAD_BYTES)
    const assembler = new Assembler()
    expect(assembler.add(pieces[2])).toEqual({ have: [false, false, true, false], data: null })
    expect(assembler.add(pieces[0])!.have).toEqual([true, false, true, false])
    expect(assembler.add(pieces[3])!.data).toBeNull()
    expect(assembler.add(pieces[1])!.data).toEqual(data)
  })

  it('lets a repeat fill in a missed piece, then ignores further repeats', () => {
    const pieces = split(data, MAX_PAYLOAD_BYTES)
    const assembler = new Assembler()
    for (const i of [0, 1, 3]) assembler.add(pieces[i])
    let done: Uint8Array | null = null
    for (const p of pieces) done = assembler.add(p)?.data ?? done
    expect(done).toEqual(data)
    expect(assembler.add(pieces[0])).toBeNull()
  })

  it('starts over when a different message begins', () => {
    const other = data.map((b) => b ^ 0x55)
    const assembler = new Assembler()
    assembler.add(split(data, MAX_PAYLOAD_BYTES)[0])
    let done: Uint8Array | null = null
    for (const p of split(other, MAX_PAYLOAD_BYTES)) done = assembler.add(p)?.data ?? done
    expect(done).toEqual(other)
  })

  it.each(['audible-fastest', 'audible-fast', 'ultrasound-fastest'])('survives back-to-back transmissions over %s', async (protocol) => {
    const modem = await createModem(48000)
    live.push(modem)
    const wave = joinWaves(
      split(data, MAX_PAYLOAD_BYTES).map((p) => modem.encodeBytes(p, { protocol, volume: 50 })),
      48000,
    )
    const air = new Float32Array(wave.length + 48000)
    air.set(wave, 12000)
    const assembler = new Assembler()
    let done: Uint8Array | null = null
    for (let i = 0; i < air.length; i += 128) {
      for (const bytes of modem.feedBytes(air.subarray(i, i + 128))) done = assembler.add(bytes)?.data ?? done
    }
    expect(done).toEqual(data)
  })

  it('finishes in about half the time when both layers are heard, and still finishes with one', async () => {
    const modem = await createModem(48000)
    live.push(modem)
    const pieces = split(data, MAX_PAYLOAD_BYTES)
    const wave = layerWaves(
      pieces.map((p) => modem.encodeBytes(p, { protocol: 'audible-fastest', volume: 50 })),
      pieces.map((p) => modem.encodeBytes(p, { protocol: 'ultrasound-fastest', volume: 50 })),
      48000,
    )
    const finishedAt = (air: Float32Array) => {
      const assembler = new Assembler()
      for (let i = 0; i < air.length; i += 128) {
        for (const bytes of modem.feedBytes(air.subarray(i, i + 128))) {
          if (assembler.add(bytes)?.data) return i / air.length
        }
      }
      return Infinity
    }
    expect(finishedAt(wave)).toBeLessThan(0.62)

    const muffled = new Float32Array(wave.length)
    for (let i = 3; i < wave.length; i++) muffled[i] = (wave[i] + wave[i - 1] + wave[i - 2] + wave[i - 3]) / 4
    const late = finishedAt(muffled)
    expect(late).toBeGreaterThan(0.75)
    expect(late).toBeLessThanOrEqual(1)
  })
})
