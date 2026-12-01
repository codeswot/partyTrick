<script lang="ts">
  import { onDestroy } from 'svelte'
  import { getAudioContext } from './lib/audio'
  import { countCameras, createSampler, startCamera, watchFrames, type Camera, type Facing } from './lib/light/camera'
  import { LightDecoder, type LightPart } from './lib/light/codec'
  import { keepAwake } from './lib/light/emitter'
  import { explainPart } from './lib/light/explain'
  import { SpotTracker } from './lib/light/spot'
  import { messageLog } from './lib/log.svelte'
  import type { Payload } from './lib/payload'
  import { listenForChimes, reply } from './lib/replies'
  import { settings } from './lib/settings.svelte'
  import { IDLE_STOP_MS } from './lib/standby'
  import { ui } from './lib/ui.svelte'
  import { Inbox } from './lib/wire'
  import BitTape from './parts/BitTape.svelte'
  import Dial from './parts/Dial.svelte'
  import Frame from './parts/Frame.svelte'
  import Grille from './parts/Grille.svelte'
  import ReceivedBox from './parts/ReceivedBox.svelte'
  import Socket from './parts/Socket.svelte'
  import Trace from './parts/Trace.svelte'

  const GRID = 32
  const MIN_CONTRAST = 30

  let video = $state<HTMLVideoElement>()
  let trace = $state<Trace>()
  let status = $state<'idle' | 'starting' | 'watching'>('idle')
  let facing = $state<Facing>('environment')
  let cameras = $state(1)
  let cameraLabel = $state('')
  let error = $state('')

  let phase = $state<'idle' | 'receiving'>('idle')
  let progress = $state(0)
  let brightness = $state(0)
  let parts = $state<LightPart[]>([])
  let spot = $state<{ x: number; y: number } | null>(null)
  let outcome = $state<'ok' | 'lost' | 'locked' | null>(null)
  let last = $state<Payload | null>(null)
  let selected = $state<number | null>(null)

  let sealed = $state.raw<{ bytes: Uint8Array; via: string } | null>(null)
  let inbox = new Inbox()

  let camera: Camera | null = null
  let stopFrames = () => {}
  let release = () => {}

  let auto = $state(false)
  let idle = 0
  let stopEndListener = () => {}

  function stillActive() {
    if (!auto) return
    clearTimeout(idle)
    idle = window.setTimeout(stop, IDLE_STOP_MS)
  }

  async function start(next: Facing = facing, woken = false) {
    if (!video) return
    error = ''
    status = 'starting'
    auto = woken
    const ctx = getAudioContext()
    if (woken) {
      stopEndListener = await listenForChimes(ctx, ['end'], () => setTimeout(stop, 600))
      stillActive()
    }
    try {
      camera = await startCamera(video, next)
      facing = camera.facing
      cameraLabel = camera.label
      cameras = await countCameras()
    } catch (err) {
      status = 'idle'
      error = describe(err)
      return
    }
    release = await keepAwake()
    status = 'watching'
    watch(video, ctx)
  }

  function watch(source: HTMLVideoElement, ctx: AudioContext) {
    const sample = createSampler(GRID)
    const tracker = new SpotTracker(GRID)
    const decoder = new LightDecoder(MIN_CONTRAST)
    let lastFrame = Number.NaN
    let failures = 0
    let shownBits = -1
    parts = []
    outcome = null
    trace?.clear()

    stopFrames = watchFrames(source, (t) => {
      const grids = sample(source)
      if (!grids) return
      const level = tracker.push(grids.lum, Number.isNaN(lastFrame) ? 33 : t - lastFrame)
      lastFrame = t
      const rgb: [number, number, number] = [tracker.average(grids.red), tracker.average(grids.green), tracker.average(grids.blue)]
      const bytes = decoder.push(t, level, rgb)
      trace?.plot(level, decoder.contrast >= MIN_CONTRAST ? decoder.threshold : null, decoder.level === 1)

      brightness = level / 255
      spot = tracker.spot
      phase = decoder.phase
      progress = decoder.progress
      const bits = decoder.parts().reduce((n, p) => n + p.bits.length, 0)
      if (bits !== shownBits) {
        shownBits = bits
        parts = decoder.parts()
        if (decoder.phase === 'receiving') {
          outcome = null
          selected = null
        }
      }
      if (bytes !== null) {
        const via = `Light · ${decoder.colour ? 'colour, ' : ''}${decoder.speed?.label.toLowerCase() ?? ''}`
        void arrive(ctx, bytes, via)
      } else if (decoder.failures !== failures) {
        failures = decoder.failures
        outcome = 'lost'
      }
    })
  }

  async function arrive(ctx: AudioContext, bytes: Uint8Array, via: string) {
    stillActive()
    const arrival = await inbox.add(bytes, settings.pin)
    if (!arrival || arrival.state === 'partial') return
    reply(ctx)
    if (arrival.state === 'locked') {
      sealed = { bytes: arrival.sealed, via }
      outcome = 'locked'
      return
    }
    sealed = null
    outcome = 'ok'
    last = arrival.payload
    messageLog.addReceived(arrival.payload, via)
  }

  async function unlock(pin: string): Promise<boolean> {
    if (!sealed) return false
    const { bytes, via } = sealed
    const payload = await inbox.unlock(bytes, pin)
    if (!payload) return false
    sealed = null
    outcome = 'ok'
    last = payload
    messageLog.addReceived(payload, via)
    return true
  }

  function stop() {
    clearTimeout(idle)
    auto = false
    stopEndListener()
    stopEndListener = () => {}
    stopFrames()
    stopFrames = () => {}
    camera?.stop()
    camera = null
    release()
    status = 'idle'
    phase = 'idle'
    spot = null
    brightness = 0
  }

  async function flip() {
    const next: Facing = facing === 'environment' ? 'user' : 'environment'
    stop()
    await start(next)
  }

  function describe(err: unknown): string {
    if (err instanceof DOMException && err.name === 'NotAllowedError') {
      return 'Camera permission was denied. Allow it in the browser’s site settings and try again.'
    }
    if (err instanceof DOMException && err.name === 'NotFoundError') return 'No camera found.'
    return err instanceof Error ? err.message : String(err)
  }

  let mirrored = $derived(facing === 'user')

  let statusWord = $derived(
    status !== 'watching'
      ? status === 'starting'
        ? 'Waking'
        : 'Off'
      : phase === 'receiving'
        ? `Reading ${Math.round(progress * 100)}%`
        : outcome === 'ok'
          ? 'Received'
          : outcome === 'locked'
            ? 'Locked'
            : outcome === 'lost'
              ? 'Lost, resend'
              : 'Searching',
  )

  $effect(() => {
    if (phase === 'receiving') stillActive()
  })

  $effect(() => {
    ui.receiving = status !== 'idle'
  })

  $effect(() => {
    const woken = ui.woken
    if (woken?.mode !== 'light-receive' || status !== 'idle' || !video) return
    ui.woken = null
    void start(facing, true)
  })

  onDestroy(() => {
    stop()
    ui.receiving = false
  })
</script>

<Frame
  status={statusWord}
  tone={phase === 'receiving' || outcome === 'ok' ? 'live' : outcome && status === 'watching' ? 'bad' : 'idle'}
  tag={auto ? 'Auto' : ''}
  readout={status === 'watching' ? cameraLabel : ''}
>
  {#snippet screen()}
    <ReceivedBox payload={outcome === 'locked' ? null : last} fresh={outcome === 'ok'} locked={outcome === 'locked'} {unlock} />
    <Trace bind:this={trace} />
    <BitTape {parts} bind:selected empty="" />
    {#if error}
      <p class="caption alarm" role="alert">{error}</p>
    {:else if selected !== null && parts[selected]}
      <p class="caption">{explainPart(parts[selected])}</p>
    {/if}
  {/snippet}

  {#snippet controls()}
    <Dial label="Brightness" level={brightness} />
    <div class="deck">
      <Grille />
      <div class="eye" class:watching={status === 'watching'} class:reading={phase === 'receiving' || outcome === 'ok'}>
        <Socket>
          <!-- svelte-ignore a11y_media_has_caption -->
          <video bind:this={video} class:mirrored playsinline muted aria-label="Camera view"></video>
          <div class="reticle"></div>
          {#if spot && status === 'watching'}
            <span class="spot" style:left="{(mirrored ? 1 - spot.x : spot.x) * 100}%" style:top="{spot.y * 100}%"></span>
          {/if}
          <svg class="ring" viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="47.5" pathLength="100" style:stroke-dashoffset={100 - progress * 100} />
          </svg>
        </Socket>
      </div>
      {#if status === 'watching' && cameras > 1}
        <button class="flip" onclick={flip} aria-label="Flip camera" title="Flip camera">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 9a8 8 0 0 1 14-3.5L20 8M20 4v4h-4M20 15a8 8 0 0 1-14 3.5L4 16M4 20v-4h4" />
          </svg>
        </button>
      {:else}
        <Grille />
      {/if}
    </div>
    {#if status === 'watching'}
      <button class="key" onclick={stop}><span class="led on"></span>Stop watching</button>
    {:else}
      <button class="key" onclick={() => start()} disabled={status === 'starting'}>
        <span class="led"></span>{status === 'starting' ? 'Starting…' : 'Start watching'}
      </button>
    {/if}
  {/snippet}
</Frame>

<style>
  video {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0;
  }

  .watching video {
    opacity: 1;
  }

  video.mirrored {
    transform: scaleX(-1);
  }

  .reticle {
    position: absolute;
    inset: 0;
    background:
      linear-gradient(rgba(134, 245, 107, 0.45), rgba(134, 245, 107, 0.45)) 50% 0 / 1px 100% no-repeat,
      linear-gradient(rgba(134, 245, 107, 0.45), rgba(134, 245, 107, 0.45)) 0 50% / 100% 1px no-repeat,
      repeating-radial-gradient(circle, transparent 0 15px, rgba(134, 245, 107, 0.4) 15px 16px);
  }

  .spot {
    position: absolute;
    width: 28px;
    height: 28px;
    margin: -14px 0 0 -14px;
    border: 2px solid var(--white);
    border-radius: 50%;
    box-shadow: 0 0 8px var(--green);
    transition:
      left 120ms,
      top 120ms;
  }

  .ring {
    position: absolute;
    inset: 0;
    transform: rotate(-90deg);
    pointer-events: none;
  }

  .ring circle {
    fill: none;
    stroke: var(--green);
    stroke-width: 4;
    stroke-dasharray: 100;
    opacity: 0;
    transition: stroke-dashoffset 120ms linear;
  }

  .reading .ring circle {
    opacity: 1;
  }

  .flip {
    display: grid;
    place-items: center;
    width: 52px;
    height: 52px;
    margin-right: 9px;
    border: 0;
    border-radius: 50%;
    background: radial-gradient(circle at 50% 30%, var(--shell-hi), var(--shell-lo) 75%);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.1),
      0 0 0 1px #0c0c0d,
      0 3px 6px rgba(0, 0, 0, 0.6);
    color: var(--ink);
  }

  .flip svg {
    width: 24px;
    height: 24px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
