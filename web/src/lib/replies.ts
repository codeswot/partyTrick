import { play, startCapture } from './audio'
import { ChimeDetector, makeChime, type Chime } from './chimes'

export async function listenForChimes(ctx: AudioContext, listenFor: Chime[], onChime: (chime: Chime) => void): Promise<() => void> {
  try {
    const detector = new ChimeDetector(ctx.sampleRate, listenFor)
    const capture = await startCapture(ctx, (samples) => {
      for (const chime of detector.push(samples)) onChime(chime)
    })
    return () => capture.stop()
  } catch {
    return () => {}
  }
}

export async function listenForReply(ctx: AudioContext, onReply: () => void): Promise<() => void> {
  let done = false
  return listenForChimes(ctx, ['reply'], () => {
    if (done) return
    done = true
    onReply()
  })
}

let lastReply = 0

export function reply(ctx: AudioContext): void {
  const now = performance.now()
  if (now - lastReply < 1000) return
  lastReply = now
  play(ctx, makeChime('reply', ctx.sampleRate))
}

export function chime(ctx: AudioContext, which: Chime): Promise<void> {
  return play(ctx, makeChime(which, ctx.sampleRate)).done
}
