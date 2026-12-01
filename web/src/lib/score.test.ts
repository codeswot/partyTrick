import { describe, expect, it } from 'vitest'
import { createModem } from './modem'
import { bandFor, toneScore } from './score'

function chords(score: ReturnType<typeof toneScore>, floor: number): number[] {
  const counts: number[] = []
  for (let c = 0; c < score.columns; c++) {
    let n = 0
    for (let r = 0; r < score.rows; r++) if (score.cells[c * score.rows + r] >= floor) n++
    counts.push(n)
  }
  return counts
}

describe('toneScore', () => {
  it.each([
    ['audible-fast', 48000],
    ['audible-normal', 44100],
    ['ultrasound-fast', 48000],
  ] as const)('finds the chords of %s at %i Hz inside its band', async (protocol, rate) => {
    const modem = await createModem(rate)
    const wave = modem.encode('hello', { protocol, volume: 50 })
    modem.dispose()
    const score = toneScore(wave, rate, bandFor(protocol))
    const loud = chords(score, 100)
    expect(loud.filter((n) => n === 6).length).toBeGreaterThanOrEqual(24)
    expect(loud.every((n) => n === 0 || n === 6)).toBe(true)
    const any = chords(score, 30)
    expect(any[2]).toBeGreaterThan(6)
    expect(any[any.length - 3]).toBeGreaterThan(6)
  })
})
