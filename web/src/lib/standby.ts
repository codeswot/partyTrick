import { getAudioContext, startCapture } from './audio'
import { ChimeDetector } from './chimes'
import type { Mode } from './ui.svelte'

export const WAKE_GAP_MS = { sound: 1300, light: 1800 }
export const IDLE_STOP_MS = 25_000

export interface Standby {
  stop(): void
}

export function startStandby(onState: (state: 'waiting' | 'armed') => void, onWake: (mode: Mode) => void): Standby {
  let stopped = false
  let release = () => {}

  const arm = async () => {
    if (stopped) return
    const ctx = getAudioContext()
    await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 400))])
    if (stopped) return
    if (ctx.state !== 'running') {
      onState('waiting')
      const retry = () => void arm()
      addEventListener('pointerdown', retry, { once: true, capture: true })
      release = () => removeEventListener('pointerdown', retry, { capture: true })
      return
    }
    try {
      const detector = new ChimeDetector(ctx.sampleRate, ['wake-sound', 'wake-light'])
      const capture = await startCapture(ctx, (samples) => {
        for (const chime of detector.push(samples)) onWake(chime === 'wake-light' ? 'light-receive' : 'sound-receive')
      })
      if (stopped) return capture.stop()
      release = () => capture.stop()
      onState('armed')
    } catch {
      onState('waiting')
    }
  }

  void arm()
  return {
    stop() {
      stopped = true
      release()
    },
  }
}
