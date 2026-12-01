import { afterEach, describe, expect, it } from 'vitest'
import { ChimeDetector, makeChime, type Chime } from './chimes'
import { createModem, type DisposableModem } from './modem'

const RATE = 48000
const CHIMES: Chime[] = ['reply', 'wake-sound', 'wake-light', 'end']
const live: DisposableModem[] = []
afterEach(() => {
  for (const m of live.splice(0)) m.dispose()
})

function heard(wave: Float32Array, rate = RATE, listenFor?: Chime[]): Chime[] {
  const detector = new ChimeDetector(rate, listenFor)
  const got: Chime[] = []
  for (let i = 0; i < wave.length; i += 128) got.push(...detector.push(wave.subarray(i, i + 128)))
  return got
}

function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
}

function inRoom(chime: Chime, rate: number, gain = 0.1): Float32Array {
  const rand = rng(5)
  const air = Float32Array.from({ length: rate }, () => (rand() - 0.5) * 0.02)
  const wave = makeChime(chime, rate)
  for (let i = 0; i < wave.length; i++) air[i + rate / 4] += wave[i] * gain
  return air
}

describe('chimes', () => {
  it.each(CHIMES)('hears %s, quietly, through noise, at both common rates, and nothing else', (chime) => {
    for (const rate of [48000, 44100]) expect(heard(inRoom(chime, rate), rate)).toEqual([chime])
  })

  it('only reports the chimes asked for', () => {
    expect(heard(inRoom('wake-sound', RATE), RATE, ['end'])).toEqual([])
    expect(heard(inRoom('end', RATE), RATE, ['end'])).toEqual(['end'])
  })

  it('is not set off by noise, a clap, or a whistle on one of its notes', () => {
    const rand = rng(11)
    expect(heard(Float32Array.from({ length: RATE * 2 }, () => (rand() - 0.5) * 0.8))).toEqual([])
    const clap = new Float32Array(RATE)
    for (let i = 0; i < 2000; i++) clap[i + 5000] = (rand() - 0.5) * 2 * Math.exp(-i / 300)
    expect(heard(clap)).toEqual([])
    expect(heard(Float32Array.from({ length: RATE }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 8000 * i) / RATE)))).toEqual([])
  })

  it('is not set off by data in either range, and is heard on top of it', async () => {
    const modem = await createModem(RATE)
    live.push(modem)
    const text = 'the quick brown fox jumps over the lazy dog'
    const low = modem.encode(text, { protocol: 'audible-fastest', volume: 50 })
    const high = modem.encode(text, { protocol: 'ultrasound-fastest', volume: 50 })
    const both = Float32Array.from(low, (v, i) => v + high[i])
    expect(heard(both)).toEqual([])
    const end = makeChime('end', RATE)
    for (let i = 0; i < end.length; i++) both[i + RATE / 2] += end[i] * 0.3
    expect(heard(both)).toEqual(['end'])
  })

  it('does not disturb a message it lands on', async () => {
    const modem = await createModem(RATE)
    live.push(modem)
    const wave = modem.encode('still here', { protocol: 'audible-fast', volume: 50 })
    const air = new Float32Array(wave.length + RATE)
    air.set(wave, RATE / 4)
    const chime = makeChime('reply', RATE)
    for (let i = 0; i < chime.length; i++) air[i + RATE / 2] += chime[i]
    const got: string[] = []
    for (let i = 0; i < air.length; i += 128) got.push(...modem.feed(air.subarray(i, i + 128)))
    expect(got).toEqual(['still here'])
  })
})
