import factory, { type GGWave, type Instance, type Parameters } from 'ggwave'

export interface Modem {
  sampleRate: number
  encode(text: string, opts: { protocol: string; volume: number }): Float32Array
  feed(samples: Float32Array): string[]
  encodeBytes(bytes: Uint8Array, opts: { protocol: string; volume: number }): Float32Array
  feedBytes(samples: Float32Array): Uint8Array[]
}

export interface Protocol {
  id: string
  label: string
  ggwaveName: string
}

export const PROTOCOLS: Protocol[] = [
  { id: 'audible-normal', label: 'Audible · normal', ggwaveName: 'GGWAVE_PROTOCOL_AUDIBLE_NORMAL' },
  { id: 'audible-fast', label: 'Audible · fast', ggwaveName: 'GGWAVE_PROTOCOL_AUDIBLE_FAST' },
  { id: 'audible-fastest', label: 'Audible · fastest', ggwaveName: 'GGWAVE_PROTOCOL_AUDIBLE_FASTEST' },
  { id: 'ultrasound-normal', label: 'Ultrasound · normal', ggwaveName: 'GGWAVE_PROTOCOL_ULTRASOUND_NORMAL' },
  { id: 'ultrasound-fast', label: 'Ultrasound · fast', ggwaveName: 'GGWAVE_PROTOCOL_ULTRASOUND_FAST' },
  { id: 'ultrasound-fastest', label: 'Ultrasound · fastest', ggwaveName: 'GGWAVE_PROTOCOL_ULTRASOUND_FASTEST' },
]

export const DEFAULT_PROTOCOL = 'audible-fast'

export const MAX_PAYLOAD_BYTES = 140

const INTERNAL_SAMPLE_RATE = 48000

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export function payloadBytes(text: string): number {
  return encoder.encode(text).length
}

let ggwavePromise: Promise<GGWave> | undefined

function loadGGWave(): Promise<GGWave> {
  ggwavePromise ??= factory({ print: () => {}, printErr: () => {} })
  return ggwavePromise
}

export function preloadModem(): void {
  void loadGGWave()
}

export interface DisposableModem extends Modem {
  dispose(): void
}

export async function createModem(sampleRate: number): Promise<DisposableModem> {
  const gg = await loadGGWave()
  return new GGWaveModem(gg, sampleRate)
}

const BANDS = ['AUDIBLE', 'ULTRASOUND'] as const

class GGWaveModem implements DisposableModem {
  readonly sampleRate: number
  private params: Parameters
  private tx: Instance | undefined
  private rx: Instance[] | undefined
  private frame: Float32Array
  private filled = 0

  constructor(
    private gg: GGWave,
    sampleRate: number,
  ) {
    this.sampleRate = sampleRate
    const params = gg.getDefaultParameters()
    params.sampleRateInp = sampleRate
    params.sampleRateOut = sampleRate
    params.sampleRate = INTERNAL_SAMPLE_RATE
    params.sampleFormatInp = gg.SampleFormat.GGWAVE_SAMPLE_FORMAT_F32
    params.sampleFormatOut = gg.SampleFormat.GGWAVE_SAMPLE_FORMAT_F32
    this.params = params
    this.frame = new Float32Array(Math.ceil((params.samplesPerFrame * sampleRate) / INTERNAL_SAMPLE_RATE))
  }

  private init(): Instance {
    const instance = this.gg.init(this.params)
    if (instance < 0) throw new Error('ggwave instance limit reached; dispose of unused modems first')
    return instance
  }

  private receivers(): Instance[] {
    if (this.rx) return this.rx
    const names = Object.keys(this.gg.ProtocolId).filter((n) => n.startsWith('GGWAVE_PROTOCOL_'))
    const listenFor = (band: string | null) => {
      for (const n of names) this.gg.rxToggleProtocol(this.gg.ProtocolId[n], band === null || n.includes(`_${band}_`) ? 1 : 0)
    }
    const made: Instance[] = []
    try {
      for (const band of BANDS) {
        listenFor(band)
        made.push(this.init())
      }
    } catch (err) {
      for (const instance of made) this.gg.free(instance)
      throw err
    } finally {
      listenFor(null)
    }
    return (this.rx = made)
  }

  dispose(): void {
    if (this.tx !== undefined) this.gg.free(this.tx)
    for (const instance of this.rx ?? []) this.gg.free(instance)
    this.tx = this.rx = undefined
  }

  encode(text: string, opts: { protocol: string; volume: number }): Float32Array {
    return this.encodeBytes(encoder.encode(text), opts)
  }

  feed(samples: Float32Array): string[] {
    return this.feedBytes(samples).map((bytes) => decoder.decode(bytes))
  }

  encodeBytes(bytes: Uint8Array, opts: { protocol: string; volume: number }): Float32Array {
    const protocol = PROTOCOLS.find((p) => p.id === opts.protocol)
    if (!protocol) throw new Error(`Unknown protocol: ${opts.protocol}`)
    if (bytes.length === 0) throw new Error('Message is empty')
    if (bytes.length > MAX_PAYLOAD_BYTES) {
      throw new Error(`Message is ${bytes.length} bytes; the limit is ${MAX_PAYLOAD_BYTES}`)
    }
    const volume = Math.round(Math.min(100, Math.max(1, opts.volume)))
    this.tx ??= this.init()
    const view = this.gg.encode(this.tx, bytes, this.gg.ProtocolId[protocol.ggwaveName], volume)
    return new Float32Array(new Int8Array(view).buffer)
  }

  feedBytes(samples: Float32Array): Uint8Array[] {
    const receivers = this.receivers()
    const messages: Uint8Array[] = []
    let offset = 0
    while (offset < samples.length) {
      const n = Math.min(this.frame.length - this.filled, samples.length - offset)
      this.frame.set(samples.subarray(offset, offset + n), this.filled)
      this.filled += n
      offset += n
      if (this.filled === this.frame.length) {
        this.filled = 0
        const frame = new Int8Array(this.frame.buffer)
        for (const rx of receivers) {
          const out = this.gg.decode(rx, frame)
          if (out.length > 0) messages.push(new Uint8Array(out))
        }
      }
    }
    return messages
  }
}
