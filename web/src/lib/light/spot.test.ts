import { describe, expect, it } from 'vitest'
import { encodeLight, LightDecoder } from './codec'
import { SpotTracker } from './spot'

const SIZE = 16

function frame(lampOn: boolean, exposure = 1): Uint8Array {
  const lum = new Uint8Array(SIZE * SIZE)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let v = x < 5 ? 220 : 50
      if (x >= 10 && x < 13 && y >= 6 && y < 9) v = lampOn ? 250 : 35
      lum[y * SIZE + x] = Math.min(255, v * exposure)
    }
  }
  return lum
}

describe('SpotTracker', () => {
  it('follows the blinking lamp and ignores a brighter steady window', () => {
    const tracker = new SpotTracker(SIZE)
    const levels: number[] = []
    for (let i = 0; i < 40; i++) levels.push(tracker.push(frame(i % 6 < 3), 33))
    const on = levels.filter((_, i) => i > 6 && i % 6 < 3)
    const off = levels.filter((_, i) => i > 6 && i % 6 >= 3)
    expect(Math.min(...on)).toBeGreaterThan(200)
    expect(Math.max(...off)).toBeLessThan(80)
    expect(tracker.spot!.x).toBeCloseTo(11.5 / SIZE, 1)
    expect(tracker.spot!.y).toBeCloseTo(7.5 / SIZE, 1)
  })

  it('reports no spot for a still scene', () => {
    const tracker = new SpotTracker(SIZE)
    for (let i = 0; i < 20; i++) tracker.push(frame(false), 33)
    expect(tracker.spot).toBeNull()
  })

  it('feeds the decoder a clean signal even while auto-exposure pumps', () => {
    const symbols = encodeLight('lamp')
    const tracker = new SpotTracker(SIZE)
    const decoder = new LightDecoder()
    const got: string[] = []
    let exposure = 1
    for (let t = 0; t < 600 + symbols.length * 100 + 800; t += 1000 / 30) {
      const index = Math.floor((t - 600) / 100)
      const on = index >= 0 && index < symbols.length && symbols[index] === 1
      exposure += ((on ? 0.7 : 1) - exposure) * 0.15
      const bytes = decoder.push(t, tracker.push(frame(on, exposure), 1000 / 30))
      if (bytes !== null) got.push(new TextDecoder().decode(bytes))
    }
    expect(got).toEqual(['lamp'])
  })

  it('reads a second message that starts seconds after the first', () => {
    const symbols = encodeLight('again')
    const tracker = new SpotTracker(SIZE)
    const decoder = new LightDecoder()
    const got: string[] = []
    const span = 600 + symbols.length * 100 + 3500
    for (let t = 0; t < 2 * span; t += 1000 / 30) {
      const index = Math.floor(((t % span) - 600) / 100)
      const on = index >= 0 && index < symbols.length && symbols[index] === 1
      const bytes = decoder.push(t, tracker.push(frame(on), 1000 / 30))
      if (bytes !== null) got.push(new TextDecoder().decode(bytes))
    }
    expect(got).toEqual(['again', 'again'])
  })
})
