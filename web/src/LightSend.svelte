<script lang="ts">
  import { onDestroy } from 'svelte'
  import { getAudioContext } from './lib/audio'
  import { openTorch, type Torch } from './lib/light/camera'
  import { colourFrame, DEFAULT_LIGHT_SPEED, LIGHT_SPEEDS, lightFrame, MAX_LIGHT_BYTES } from './lib/light/codec'
  import { keepAwake, transmit, type Transmission } from './lib/light/emitter'
  import { explainPart } from './lib/light/explain'
  import { messageLog } from './lib/log.svelte'
  import { chime, listenForReply } from './lib/replies'
  import { settings } from './lib/settings.svelte'
  import { WAKE_GAP_MS } from './lib/standby'
  import { draft, ui } from './lib/ui.svelte'
  import { encodeBody, seal } from './lib/wire'
  import BitTape from './parts/BitTape.svelte'
  import Dial from './parts/Dial.svelte'
  import Frame from './parts/Frame.svelte'
  import Grille from './parts/Grille.svelte'
  import MessageBox from './parts/MessageBox.svelte'
  import Rocker from './parts/Rocker.svelte'
  import Socket from './parts/Socket.svelte'

  type Source = 'screen' | 'colour' | 'torch'

  const STATIONS = LIGHT_SPEEDS.map((s) => ({ id: s.id, label: `${s.label.toLowerCase()}\n${Math.round(1000 / s.symbolMs)} blinks/s` }))
  const SOURCES: { id: Source; label: string }[] = [
    { id: 'screen', label: 'Screen' },
    { id: 'colour', label: 'Colour' },
    { id: 'torch', label: 'Flash' },
  ]
  const REPEAT_PAUSE_MS = 900

  let speedId = $state(DEFAULT_LIGHT_SPEED)
  let source = $state<Source>('screen')
  let torch: Torch | null = null
  let sending = $state<Transmission | null>(null)
  let busy = $state(false)
  let pass = $state(0)
  let delivered = $state(false)
  let playhead = $state(-1)
  let selected = $state<number | null>(null)
  let error = $state('')
  let socket = $state<HTMLDivElement>()
  let data = $state.raw<Uint8Array>(new Uint8Array(0))

  let speed = $derived(LIGHT_SPEEDS.find((s) => s.id === speedId)!)
  let payload = $derived(draft('light'))
  let tooLong = $derived(data.length > MAX_LIGHT_BYTES)
  let frame = $derived(data.length === 0 || tooLong ? null : source === 'colour' ? colourFrame(data) : lightFrame(data))
  let seconds = $derived(frame ? (frame.symbols.length * speed.symbolMs) / 1000 : 0)

  $effect(() => {
    const body = encodeBody(payload)
    const pin = ui.lock ? settings.pin : ''
    let stale = false
    void (async () => {
      const made = pin && body.length ? await seal(body, pin) : body
      if (!stale) data = made
    })()
    return () => (stale = true)
  })

  $effect(() => {
    void data
    void source
    selected = null
  })

  async function choose(next: Source) {
    error = ''
    torch?.close()
    torch = null
    if (next !== 'torch') return
    try {
      torch = await openTorch()
    } catch (err) {
      source = 'screen'
      error =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'The flashlight is reached through the camera, and camera permission was denied.'
          : err instanceof Error
            ? err.message
            : String(err)
    }
  }

  let stopRequested = false

  function stop() {
    stopRequested = true
    sending?.stop()
  }

  async function send() {
    if (!frame || !socket) return
    error = ''
    selected = null
    delivered = false
    stopRequested = false
    busy = true
    const el = socket
    const { symbols } = frame
    const colour = source === 'colour'
    let stopListening = () => {}
    const ctx = getAudioContext()
    if (ui.loop) {
      stopListening = await listenForReply(ctx, () => {
        delivered = true
        stop()
      })
    }
    const release = await keepAwake()
    const setLight = (symbol: number) => {
      el.dataset.lit = String(symbol !== 0)
      el.style.setProperty('--lamp', colour ? `rgb(${symbol & 4 ? 255 : 0}, ${symbol & 2 ? 255 : 0}, ${symbol & 1 ? 255 : 0})` : '#fff')
      torch?.set(symbol !== 0)
    }
    messageLog.addSent(payload, `Light · ${colour ? 'colour, ' : ''}${speed.label.toLowerCase()}`)
    if (settings.auto) {
      await chime(ctx, 'wake-light')
      await new Promise((r) => setTimeout(r, WAKE_GAP_MS.light))
    }
    for (pass = 0; !stopRequested; pass++) {
      const t = transmit(symbols, speed.symbolMs, setLight, {
        frames: source !== 'torch',
        onProgress: (fraction) => (playhead = Math.floor(fraction * symbols.length)),
      })
      sending = t
      await t.done
      sending = null
      playhead = -1
      if (!ui.loop || stopRequested) break
      await new Promise((r) => setTimeout(r, REPEAT_PAUSE_MS))
    }
    if (settings.auto) await chime(ctx, 'end')
    stopListening()
    release()
    busy = false
  }

  $effect(() => {
    ui.sending = busy
  })

  onDestroy(() => {
    ui.sending = false
    stop()
    torch?.close()
  })
</script>

<Frame
  status={busy
    ? pass > 0
      ? `Repeat ${pass + 1}`
      : 'Blinking'
    : delivered
      ? 'Delivered'
      : tooLong
        ? 'Too long'
        : data.length === 0
          ? 'Empty'
          : 'Ready'}
  tone={busy || delivered ? 'live' : tooLong ? 'bad' : 'idle'}
  tag={source === 'torch' ? 'Experimental' : ''}
  readout="{data.length}/{MAX_LIGHT_BYTES} bytes{frame ? `, ${seconds.toFixed(1)} s` : ''}"
>
  {#snippet screen()}
    <MessageBox invalid={tooLong} disabled={busy} photos={false} invoices={false} />
    {#if !ui.drawing}
      <div class="middle">
        <BitTape parts={frame?.parts ?? []} {playhead} bind:selected empty="" />
      </div>
      {#if error}
        <p class="caption alarm" role="alert">{error}</p>
      {:else if selected !== null && frame && !busy}
        <p class="caption">{explainPart(frame.parts[selected])}</p>
      {/if}
    {/if}
  {/snippet}

  {#snippet controls()}
    <Dial label="Speed" options={STATIONS} bind:value={speedId} disabled={busy} />
    <div class="deck">
      <Rocker label="Lamp" options={SOURCES} bind:value={source} disabled={busy} onchange={choose} />
      <div class="lamp" class:sending={busy} class:torch={source === 'torch'}>
        <Socket bind:el={socket}><div class="glass"></div></Socket>
      </div>
      <Grille />
    </div>
    {#if busy}
      <button class="key" onclick={stop}><span class="led on"></span>Stop</button>
    {:else}
      <button class="key" onclick={send} disabled={!frame}><span class="led"></span>Send</button>
    {/if}
  {/snippet}
</Frame>

<style>
  .middle {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-height: 56px;
  }

  .glass {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(circle, rgba(243, 246, 241, 0.75) 0 2.5%, rgba(134, 245, 107, 0.22) 7%, transparent 26%),
      linear-gradient(rgba(134, 245, 107, 0.3), rgba(134, 245, 107, 0.3)) 50% 0 / 1px 100% no-repeat,
      linear-gradient(rgba(134, 245, 107, 0.3), rgba(134, 245, 107, 0.3)) 0 50% / 100% 1px no-repeat,
      repeating-radial-gradient(circle, transparent 0 15px, rgba(134, 245, 107, 0.3) 15px 16px), #020302;
  }

  .sending .glass {
    background: #000;
  }

  .sending :global([data-lit='true'] .glass) {
    background: var(--lamp, #fff);
  }

  .sending.torch :global([data-lit='true'] .glass) {
    background: #4c5a49;
  }

  .sending.torch :global([data-lit='true'] .well) {
    box-shadow: 0 0 0 1px #000;
  }
</style>
