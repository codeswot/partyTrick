import { getAudioContext } from './audio'

const SOUNDS = {
  key: { seconds: 0.012, hz: 2600, q: 1.4, gain: 0.35, buzz: 8 },
  detent: { seconds: 0.006, hz: 4200, q: 2.5, gain: 0.18, buzz: 3 },
}

const noise = new Map<string, AudioBuffer>()

export function click(kind: keyof typeof SOUNDS = 'key'): void {
  const sound = SOUNDS[kind]
  const ctx = getAudioContext()
  const id = `${kind}@${ctx.sampleRate}`
  let buffer = noise.get(id)
  if (!buffer) {
    const length = Math.round(ctx.sampleRate * sound.seconds)
    buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3
    noise.set(id, buffer)
  }
  const source = ctx.createBufferSource()
  source.buffer = buffer
  const filter = ctx.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.value = sound.hz
  filter.Q.value = sound.q
  const gain = ctx.createGain()
  gain.gain.value = sound.gain
  source.connect(filter).connect(gain).connect(ctx.destination)
  source.start()
  navigator.vibrate?.(sound.buzz)
}
