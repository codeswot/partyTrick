declare module 'ggwave' {
  interface EnumValue {
    value: number
  }

  export interface Parameters {
    payloadLength: number
    sampleRateInp: number
    sampleRateOut: number
    sampleRate: number
    samplesPerFrame: number
    soundMarkerThreshold: number
    sampleFormatInp: EnumValue
    sampleFormatOut: EnumValue
    operatingMode: number
  }

  export type Instance = number

  export interface GGWave {
    ProtocolId: Record<string, EnumValue>
    SampleFormat: Record<string, EnumValue>
    getDefaultParameters(): Parameters
    init(params: Parameters): Instance
    free(instance: Instance): void
    encode(instance: Instance, data: string | Uint8Array, protocol: EnumValue, volume: number): Int8Array
    decode(instance: Instance, data: Int8Array | Uint8Array): Int8Array
    rxToggleProtocol(protocol: EnumValue, state: number): void
    disableLog(): void
    enableLog(): void
  }

  const factory: (overrides?: { print?: (s: string) => void; printErr?: (s: string) => void }) => Promise<GGWave>
  export default factory
}
