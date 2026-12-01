import { getAudioContext } from './audio'
import { createModem, type Modem } from './modem'

const PREVIEW_RATE = 48000
let preview: Promise<Modem> | undefined
let live: Promise<Modem> | undefined

export function previewModem(): Promise<Modem> {
  preview ??= createModem(PREVIEW_RATE)
  return preview
}

export function startAudio(): { ctx: AudioContext; modem: Promise<Modem> } {
  const ctx = getAudioContext()
  live ??= ctx.sampleRate === PREVIEW_RATE ? previewModem() : createModem(ctx.sampleRate)
  return { ctx, modem: live }
}

export const GAP_SECONDS = 0.12

export function joinWaves(waves: Float32Array[], sampleRate: number): Float32Array {
  const gap = Math.round(GAP_SECONDS * sampleRate)
  const out = new Float32Array(waves.reduce((n, w) => n + w.length, 0) + gap * (waves.length - 1))
  let offset = 0
  for (const w of waves) {
    out.set(w, offset)
    offset += w.length + gap
  }
  return out
}

export function layerWaves(audible: Float32Array[], ultrasonic: Float32Array[], sampleRate: number): Float32Array {
  const low = joinWaves(audible, sampleRate)
  const high = joinWaves([...ultrasonic].reverse(), sampleRate)
  const out = new Float32Array(Math.max(low.length, high.length))
  out.set(low)
  let peak = 0
  for (let i = 0; i < high.length; i++) out[i] += high[i]
  for (const v of out) peak = Math.max(peak, Math.abs(v))
  if (peak > 0.98) for (let i = 0; i < out.length; i++) out[i] *= 0.98 / peak
  return out
}
