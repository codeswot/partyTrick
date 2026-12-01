export const TONE_SPACING_HZ = 46.875
export const TONES_PER_BAND = 96
export const FRAME_SECONDS = 1024 / 48000

export interface Band {
  id: 'audible' | 'ultrasound'
  lowHz: number
}

export const AUDIBLE: Band = { id: 'audible', lowHz: 40 * TONE_SPACING_HZ }
export const ULTRASOUND: Band = { id: 'ultrasound', lowHz: 320 * TONE_SPACING_HZ }

export function bandFor(protocol: string): Band {
  return protocol.startsWith('ultrasound') ? ULTRASOUND : AUDIBLE
}

export interface Score {
  columns: number
  rows: number
  cells: Uint8Array
}

export function toneScore(wave: Float32Array, sampleRate: number, band: Band): Score {
  const frame = Math.round(FRAME_SECONDS * sampleRate)
  const columns = Math.floor(wave.length / frame)
  const rows = TONES_PER_BAND
  const power = new Float32Array(columns * rows)
  let peak = 0
  for (let r = 0; r < rows; r++) {
    const coeff = 2 * Math.cos((2 * Math.PI * (band.lowHz + r * TONE_SPACING_HZ)) / sampleRate)
    for (let c = 0; c < columns; c++) {
      let s1 = 0
      let s2 = 0
      const start = c * frame
      for (let i = 0; i < frame; i++) {
        const s0 = wave[start + i] + coeff * s1 - s2
        s2 = s1
        s1 = s0
      }
      const p = s1 * s1 + s2 * s2 - coeff * s1 * s2
      power[c * rows + r] = p
      if (p > peak) peak = p
    }
  }
  const cells = new Uint8Array(power.length)
  if (peak > 0) for (let i = 0; i < power.length; i++) cells[i] = Math.round(255 * Math.sqrt(power[i] / peak))
  return { columns, rows, cells }
}

export function joinScores(scores: Score[], gap: number): Score {
  const rows = TONES_PER_BAND
  const columns = scores.reduce((n, s) => n + s.columns, 0) + gap * (scores.length - 1)
  const cells = new Uint8Array(columns * rows)
  let column = 0
  for (const s of scores) {
    cells.set(s.cells, column * rows)
    column += s.columns + gap
  }
  return { columns, rows, cells }
}
