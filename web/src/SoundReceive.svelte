<script lang="ts">
  import { onDestroy } from 'svelte'
  import { play, rmsLevel, startCapture, type Capture, type MicSettings } from './lib/audio'
  import { messageLog } from './lib/log.svelte'
  import { MAX_PAYLOAD_BYTES, type Modem } from './lib/modem'
  import type { Payload } from './lib/payload'
  import { ChimeDetector } from './lib/chimes'
  import { reply } from './lib/replies'
  import { joinWaves, startAudio } from './lib/session'
  import { settings } from './lib/settings.svelte'
  import { IDLE_STOP_MS } from './lib/standby'
  import { ui } from './lib/ui.svelte'
  import { encodeBody, Inbox, toTransmissions } from './lib/wire'
  import Dial from './parts/Dial.svelte'
  import Frame from './parts/Frame.svelte'
  import Grille from './parts/Grille.svelte'
  import Horn from './parts/Horn.svelte'
  import ReceivedBox from './parts/ReceivedBox.svelte'
  import Roll from './parts/Roll.svelte'
  import Socket from './parts/Socket.svelte'

  let capture: Capture | null = null
  let status = $state<'idle' | 'starting' | 'listening'>('idle')
  let error = $state('')
  let level = $state(0)
  let analyser = $state<AnalyserNode | null>(null)
  let mic = $state<MicSettings | null>(null)
  let sampleRate = $state(0)
  let last = $state<Payload | null>(null)
  let fresh = $state(false)
  let pieces = $state<boolean[]>([])
  let sealed = $state.raw<{ bytes: Uint8Array; via: string } | null>(null)
  let inbox = new Inbox()
  let relaying = $state(false)
  let auto = $state(false)
  let idle = 0

  let frame = 0
  let ignoredFlags = $derived(
    mic
      ? (['echoCancellation', 'noiseSuppression', 'autoGainControl'] as const).filter(
          (k) => mic![k] !== undefined && mic![k] !== false,
        )
      : [],
  )

  function stillActive() {
    if (!auto) return
    clearTimeout(idle)
    idle = window.setTimeout(stop, IDLE_STOP_MS)
  }

  async function arrive(ctx: AudioContext, modem: Modem, bytes: Uint8Array, via: string) {
    stillActive()
    const arrival = await inbox.add(bytes, settings.pin)
    if (!arrival) return reply(ctx)
    if (arrival.state === 'partial') {
      pieces = arrival.pieces
      return
    }
    pieces = []
    reply(ctx)
    if (arrival.state === 'locked') {
      sealed = { bytes: arrival.sealed, via }
      return
    }
    sealed = null
    if (!messageLog.addReceived(arrival.payload, via)) return
    last = arrival.payload
    fresh = true
    if (ui.relay && arrival.payload.kind === 'text') void passOn(ctx, modem, arrival.payload, arrival.pin ?? '')
  }

  async function unlock(pin: string): Promise<boolean> {
    if (!sealed) return false
    const { bytes, via } = sealed
    const payload = await inbox.unlock(bytes, pin)
    if (!payload) return false
    sealed = null
    messageLog.addReceived(payload, via)
    last = payload
    fresh = true
    return true
  }

  async function passOn(ctx: AudioContext, modem: Modem, payload: Extract<Payload, { kind: 'text' }>, pin: string) {
    await new Promise((r) => setTimeout(r, 1500))
    if (status !== 'listening' || !ui.relay) return
    const body = encodeBody({ ...payload, hops: (payload.hops ?? 0) + 1 })
    const parts = await toTransmissions(body, pin, MAX_PAYLOAD_BYTES)
    relaying = true
    const wave = joinWaves(
      parts.map((part) => modem.encodeBytes(part, { protocol: 'audible-fast', volume: 60 })),
      modem.sampleRate,
    )
    await play(ctx, wave).done
    relaying = false
  }

  async function start(woken = false) {
    error = ''
    status = 'starting'
    auto = woken
    const { ctx, modem } = startAudio()
    try {
      const m = await modem
      const chimes = new ChimeDetector(ctx.sampleRate, ['end'])
      capture = await startCapture(ctx, (samples) => {
        for (const bytes of m.feedBytes(samples)) void arrive(ctx, m, bytes, 'Sound')
        if (auto && chimes.push(samples).length) setTimeout(stop, 600)
      })
      stillActive()
      mic = capture.settings
      sampleRate = ctx.sampleRate
      analyser = capture.analyser
      status = 'listening'
      meter(capture.analyser)
    } catch (err) {
      status = 'idle'
      error = describe(err)
    }
  }

  function stop() {
    clearTimeout(idle)
    auto = false
    cancelAnimationFrame(frame)
    capture?.stop()
    capture = null
    analyser = null
    status = 'idle'
    level = 0
    pieces = []
  }

  function describe(err: unknown): string {
    if (err instanceof DOMException && err.name === 'NotAllowedError') {
      return 'Microphone permission was denied. Allow it in the browser’s site settings and try again.'
    }
    if (err instanceof DOMException && err.name === 'NotFoundError') return 'No microphone found.'
    return err instanceof Error ? err.message : String(err)
  }

  function meter(node: AnalyserNode) {
    const wave = new Float32Array(node.fftSize)
    const loop = () => {
      const db = 20 * Math.log10(rmsLevel(node, wave) + 1e-9)
      level = Math.max(0, Math.min(1, (db + 60) / 60))
      frame = requestAnimationFrame(loop)
    }
    loop()
  }

  $effect(() => {
    if (!fresh) return
    const t = setTimeout(() => (fresh = false), 4000)
    return () => clearTimeout(t)
  })

  $effect(() => {
    ui.receiving = status !== 'idle'
  })

  $effect(() => {
    const woken = ui.woken
    if (woken?.mode !== 'sound-receive' || status !== 'idle') return
    ui.woken = null
    void start(true)
  })

  onDestroy(() => {
    stop()
    ui.receiving = false
  })
</script>

<Frame
  status={status !== 'listening'
    ? status === 'starting'
      ? 'Waking'
      : 'Off'
    : relaying
      ? 'Passing on'
      : pieces.length
        ? `Piece ${pieces.filter(Boolean).length}/${pieces.length}`
        : sealed
          ? 'Locked'
          : fresh
            ? 'Received'
            : 'Listening'}
  tone={sealed && !pieces.length ? 'bad' : fresh || pieces.length || relaying ? 'live' : 'idle'}
  tag={auto ? 'Auto' : ''}
  readout={mic ? `${sampleRate} Hz  ${mic.label || 'microphone'}` : ''}
>
  {#snippet screen()}
    <ReceivedBox payload={pieces.length || sealed ? null : last} {fresh} {pieces} locked={sealed !== null && !pieces.length} {unlock} relay />
    <Roll {analyser} />
    {#if error}
      <p class="caption alarm" role="alert">{error}</p>
    {:else if ignoredFlags.length}
      <p class="caption">This browser kept {ignoredFlags.join(', ')} on, so decoding may be less reliable.</p>
    {/if}
  {/snippet}

  {#snippet controls()}
    <Dial label="Input level" {level} />
    <div class="deck">
      <Grille />
      <Socket><Horn flow={relaying ? 'out' : status === 'listening' ? 'in' : 'still'} /></Socket>
      <Grille />
    </div>
    {#if status === 'listening'}
      <button class="key" onclick={stop}><span class="led on"></span>Stop listening</button>
    {:else}
      <button class="key" onclick={() => start()} disabled={status === 'starting'}>
        <span class="led"></span>{status === 'starting' ? 'Starting…' : 'Start listening'}
      </button>
    {/if}
  {/snippet}
</Frame>
