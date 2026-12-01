import workletUrl from './capture-worklet.ts?worker&url'

let context: AudioContext | undefined

export function getAudioContext(): AudioContext {
  context ??= new AudioContext({ latencyHint: 'interactive' })
  if (context.state !== 'running') void context.resume()
  return context
}

type AudioSessionType = 'auto' | 'playback' | 'play-and-record'
function setAudioSession(type: AudioSessionType) {
  const session = (navigator as Navigator & { audioSession?: { type: AudioSessionType } }).audioSession
  if (session) session.type = type
}

export interface Playback {
  duration: number
  done: Promise<void>
  stop(): void
}

let capturing = 0

export function play(ctx: AudioContext, samples: Float32Array): Playback {
  if (capturing === 0) setAudioSession('playback')
  const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate)
  buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0)
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.connect(ctx.destination)
  const done = new Promise<void>((resolve) => {
    source.onended = () => {
      source.disconnect()
      resolve()
    }
  })
  source.start()
  return { duration: buffer.duration, done, stop: () => source.stop() }
}

export interface MicSettings {
  echoCancellation?: boolean | string
  noiseSuppression?: boolean | string
  autoGainControl?: boolean | string
  sampleRate?: number
  label: string
}

export interface Capture {
  analyser: AnalyserNode
  settings: MicSettings
  stop(): void
}

const loadedWorklets = new WeakSet<AudioContext>()

export async function startCapture(ctx: AudioContext, onSamples: (samples: Float32Array) => void): Promise<Capture> {
  if (!window.isSecureContext) throw new Error('Microphone needs HTTPS (or localhost)')
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser has no microphone API')

  setAudioSession('play-and-record')
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
  })
  const track = stream.getAudioTracks()[0]

  try {
    if (!loadedWorklets.has(ctx)) {
      await ctx.audioWorklet.addModule(workletUrl)
      loadedWorklets.add(ctx)
    }
    if (ctx.state !== 'running') await ctx.resume()

    const source = ctx.createMediaStreamSource(stream)
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 2048
    analyser.smoothingTimeConstant = 0
    const worklet = new AudioWorkletNode(ctx, 'capture', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 })
    worklet.port.onmessage = (e: MessageEvent<Float32Array>) => onSamples(e.data)
    const mute = ctx.createGain()
    mute.gain.value = 0
    source.connect(analyser)
    source.connect(worklet)
    worklet.connect(mute)
    mute.connect(ctx.destination)

    const s = track.getSettings()
    const settings: MicSettings = {
      echoCancellation: s.echoCancellation,
      noiseSuppression: s.noiseSuppression,
      autoGainControl: s.autoGainControl,
      sampleRate: s.sampleRate,
      label: track.label,
    }

    capturing++
    let stopped = false
    return {
      analyser,
      settings,
      stop() {
        if (stopped) return
        stopped = true
        capturing--
        worklet.port.onmessage = null
        source.disconnect()
        worklet.disconnect()
        mute.disconnect()
        stream.getTracks().forEach((t) => t.stop())
        if (capturing === 0) setAudioSession('auto')
      },
    }
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop())
    throw err
  }
}

export function rmsLevel(analyser: AnalyserNode, scratch: Float32Array<ArrayBuffer>): number {
  analyser.getFloatTimeDomainData(scratch)
  let sum = 0
  for (const v of scratch) sum += v * v
  return Math.sqrt(sum / scratch.length)
}
