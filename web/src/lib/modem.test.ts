import { afterEach, describe, expect, it } from 'vitest'
import { createModem as create, MAX_PAYLOAD_BYTES, PROTOCOLS, type DisposableModem, type Modem } from './modem'

const live: DisposableModem[] = []
async function createModem(sampleRate: number): Promise<Modem> {
  const m = await create(sampleRate)
  live.push(m)
  return m
}
afterEach(() => {
  for (const m of live.splice(0)) m.dispose()
})

const AUDIBLE = PROTOCOLS.filter((p) => p.id.startsWith('audible'))
const ULTRASOUND = PROTOCOLS.filter((p) => p.id.startsWith('ultrasound'))

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

function onAir(wave: Float32Array, sampleRate: number, noise = 0.02): Float32Array {
  const lead = Math.floor(sampleRate * 0.3)
  const out = new Float32Array(lead + wave.length + sampleRate)
  out.set(wave, lead)
  const rand = rng(42)
  for (let i = 0; i < out.length; i++) out[i] += (rand() * 2 - 1) * noise
  return out
}

function resample(wave: Float32Array, from: number, to: number): Float32Array {
  const out = new Float32Array(Math.round((wave.length * to) / from))
  for (let i = 0; i < out.length; i++) {
    const x = (i * from) / to
    const j = Math.floor(x)
    const t = x - j
    out[i] = (wave[j] ?? 0) * (1 - t) + (wave[j + 1] ?? 0) * t
  }
  return out
}

function receive(modem: Modem, samples: Float32Array, block = 128): string[] {
  const got: string[] = []
  for (let i = 0; i < samples.length; i += block) got.push(...modem.feed(samples.subarray(i, i + block)))
  return got
}

describe.each([48000, 44100])('loopback at %i Hz', (rate) => {
  it.each(AUDIBLE.map((p) => p.id))('decodes "hello" over %s', async (protocol) => {
    const tx = await createModem(rate)
    const rx = await createModem(rate)
    const wave = tx.encode('hello', { protocol, volume: 50 })
    expect(receive(rx, onAir(wave, rate))).toEqual(['hello'])
  })

  it.each(ULTRASOUND.map((p) => p.id))('decodes "hello" over %s', async (protocol) => {
    const tx = await createModem(rate)
    const rx = await createModem(rate)
    const wave = tx.encode('hello', { protocol, volume: 50 })
    expect(receive(rx, onAir(wave, rate))).toEqual(['hello'])
  })
})

describe('modem', () => {
  it.each([
    [48000, 44100],
    [44100, 48000],
  ])('decodes between a %i Hz sender and a %i Hz receiver', async (from, to) => {
    const tx = await createModem(from)
    const rx = await createModem(to)
    const wave = resample(tx.encode('hello', { protocol: 'audible-fast', volume: 50 }), from, to)
    expect(receive(rx, onAir(wave, to))).toEqual(['hello'])
  })

  it('decodes an audible and an ultrasonic message played on top of each other', async () => {
    const m = await createModem(48000)
    const low = m.encode('down here', { protocol: 'audible-fastest', volume: 40 })
    const high = m.encode('up there', { protocol: 'ultrasound-fastest', volume: 40 })
    const both = new Float32Array(Math.max(low.length, high.length))
    both.set(low)
    for (let i = 0; i < high.length; i++) both[i] += high[i]
    expect(receive(m, onAir(both, 48000)).sort()).toEqual(['down here', 'up there'])
  })

  it('round-trips UTF-8 text', async () => {
    const m = await createModem(48000)
    const text = 'héllo ⚡ 世界'
    expect(receive(m, onAir(m.encode(text, { protocol: 'audible-fast', volume: 50 }), 48000))).toEqual([text])
  })

  it('decodes a 50-character message', async () => {
    const m = await createModem(48000)
    const text = 'The quick brown fox jumps over the lazy dog 012345'
    expect(text).toHaveLength(50)
    expect(receive(m, onAir(m.encode(text, { protocol: 'audible-fast', volume: 50 }), 48000))).toEqual([text])
  })

  it(`decodes a ${MAX_PAYLOAD_BYTES}-byte message`, async () => {
    const m = await createModem(48000)
    const text = 'x'.repeat(MAX_PAYLOAD_BYTES)
    expect(receive(m, onAir(m.encode(text, { protocol: 'audible-fastest', volume: 50 }), 48000))).toEqual([text])
  })

  it('decodes two messages in a row from one stream', async () => {
    const m = await createModem(48000)
    const a = onAir(m.encode('one', { protocol: 'audible-fast', volume: 50 }), 48000)
    const b = onAir(m.encode('two', { protocol: 'audible-fast', volume: 50 }), 48000)
    const both = new Float32Array(a.length + b.length)
    both.set(a)
    both.set(b, a.length)
    expect(receive(m, both)).toEqual(['one', 'two'])
  })

  it('stays silent on noise alone', async () => {
    const m = await createModem(48000)
    expect(receive(m, onAir(new Float32Array(48000 * 3), 48000, 0.1))).toEqual([])
  })

  it('reports the instance limit instead of aborting', async () => {
    for (let i = 0; i < 4; i++) (await createModem(48000)).encode('x', { protocol: 'audible-fast', volume: 50 })
    const fifth = await createModem(48000)
    expect(() => fifth.encode('x', { protocol: 'audible-fast', volume: 50 })).toThrow(/instance limit/)
    expect(() => fifth.feed(new Float32Array(1024))).toThrow(/instance limit/)
  })

  it('rejects empty, oversized and unknown-protocol input', async () => {
    const m = await createModem(48000)
    expect(() => m.encode('', { protocol: 'audible-fast', volume: 50 })).toThrow(/empty/)
    expect(() => m.encode('x'.repeat(MAX_PAYLOAD_BYTES + 1), { protocol: 'audible-fast', volume: 50 })).toThrow(/limit/)
    expect(() => m.encode('€'.repeat(47), { protocol: 'audible-fast', volume: 50 })).toThrow(/141 bytes/)
    expect(() => m.encode('hi', { protocol: 'nope', volume: 50 })).toThrow(/Unknown protocol/)
  })

  it('encodes "hello" on audible fast in under 3 seconds of audio', async () => {
    const m = await createModem(48000)
    const wave = m.encode('hello', { protocol: 'audible-fast', volume: 50 })
    expect(wave.length / 48000).toBeLessThan(3)
  })
})
