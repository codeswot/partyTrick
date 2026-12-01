<script lang="ts">
  import { onDestroy } from 'svelte'
  import { play, type Playback } from './lib/audio'
  import { messageLog } from './lib/log.svelte'
  import { MAX_PAYLOAD_BYTES, type Modem } from './lib/modem'
  import { chime, listenForReply } from './lib/replies'
  import { bandFor, FRAME_SECONDS, joinScores, toneScore, type Score as ToneScore } from './lib/score'
  import { GAP_SECONDS, joinWaves, layerWaves, previewModem, startAudio } from './lib/session'
  import { settings } from './lib/settings.svelte'
  import { WAKE_GAP_MS } from './lib/standby'
  import { draft, ui } from './lib/ui.svelte'
  import { encodeBody, toTransmissions } from './lib/wire'
  import Dial from './parts/Dial.svelte'
  import Frame from './parts/Frame.svelte'
  import Horn from './parts/Horn.svelte'
  import MessageBox from './parts/MessageBox.svelte'
  import Rocker from './parts/Rocker.svelte'
  import Score from './parts/Score.svelte'
  import Socket from './parts/Socket.svelte'

  const SPEEDS = [
    { id: 'normal', label: 'normal' },
    { id: 'fast', label: 'fast' },
    { id: 'fastest', label: 'fastest' },
  ]
  const BANDS = [
    { id: 'audible', label: 'Audible' },
    { id: 'ultrasound', label: 'Ultrasonic' },
    { id: 'both', label: 'Both' },
  ]
  const REPEAT_PAUSE_MS = 900

  let speed = $state('fast')
  let band = $state('audible')
  let volume = $state(50)
  let playback = $state<Playback | null>(null)
  let playing = $state(false)
  let pass = $state(0)
  let progress = $state(0)
  let delivered = $state(false)
  let error = $state('')
  let score = $state<ToneScore | null>(null)
  let transmissions = $state.raw<Uint8Array[]>([])

  let payload = $derived(draft('sound'))
  let body = $derived(encodeBody(payload, ui.photo?.wire))
  let bytes = $derived(transmissions.reduce((n, t) => n + t.length, 0))
  let canSend = $derived(transmissions.length > 0 && !playing)
  let protocol = $derived(`${band === 'both' ? 'audible' : band}-${speed}`)
  let seconds = $derived(score ? score.columns * FRAME_SECONDS : 0)

  $effect(() => {
    const data = body
    const pin = ui.lock ? settings.pin : ''
    let stale = false
    void (async () => {
      const made = data.length === 0 ? [] : await toTransmissions(data, pin, MAX_PAYLOAD_BYTES)
      if (!stale) transmissions = made
    })()
    return () => (stale = true)
  })

  $effect(() => {
    const parts = transmissions
    const chosen = protocol
    if (parts.length === 0) {
      score = null
      return
    }
    let cancelled = false
    const timer = setTimeout(async () => {
      const modem = await previewModem()
      const scores: ToneScore[] = []
      for (const part of parts) {
        if (cancelled) return
        scores.push(toneScore(modem.encodeBytes(part, { protocol: chosen, volume: 50 }), modem.sampleRate, bandFor(chosen)))
        if (parts.length > 1) await new Promise((r) => setTimeout(r))
      }
      if (!cancelled) score = joinScores(scores, Math.round(GAP_SECONDS / FRAME_SECONDS))
    }, 120)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  })

  $effect(() => {
    ui.sending = playing
  })

  let hadPhoto = false
  $effect(() => {
    const has = ui.photo !== null
    if (has && !hadPhoto) {
      speed = 'fastest'
      band = 'both'
    }
    hadPhoto = has
  })

  function waveFor(m: Modem, at: string): Float32Array {
    const waves = (pitch: string) => transmissions.map((part) => m.encodeBytes(part, { protocol: `${pitch}-${at}`, volume }))
    return band === 'both' ? layerWaves(waves('audible'), waves('ultrasound'), m.sampleRate) : joinWaves(waves(band), m.sampleRate)
  }

  let frame = 0
  let stopRequested = false

  function stop() {
    stopRequested = true
    playback?.stop()
  }

  async function send() {
    error = ''
    delivered = false
    stopRequested = false
    const { ctx, modem } = startAudio()
    playing = true
    let stopListening = () => {}
    try {
      const m = await modem
      if (ui.loop) {
        stopListening = await listenForReply(ctx, () => {
          delivered = true
          stop()
        })
      }
      const via = `${band === 'both' ? 'Both layers' : band === 'audible' ? 'Audible' : 'Ultrasonic'} · ${speed}`
      messageLog.addSent(payload, via)
      if (settings.auto) {
        await chime(ctx, 'wake-sound')
        await new Promise((r) => setTimeout(r, WAKE_GAP_MS.sound))
      }
      const ladder = ['fastest', 'fast', 'normal'].slice(['fastest', 'fast', 'normal'].indexOf(speed))
      for (pass = 0; !stopRequested; pass++) {
        const p = play(ctx, waveFor(m, ladder[Math.min(pass, ladder.length - 1)]))
        playback = p
        const started = performance.now()
        const tick = () => {
          progress = Math.min(1, (performance.now() - started) / 1000 / p.duration)
          frame = requestAnimationFrame(tick)
        }
        tick()
        await p.done
        cancelAnimationFrame(frame)
        playback = null
        progress = 0
        if (!ui.loop || stopRequested) break
        await new Promise((r) => setTimeout(r, REPEAT_PAUSE_MS))
      }
      if (settings.auto) await chime(ctx, 'end')
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    } finally {
      cancelAnimationFrame(frame)
      stopListening()
      playback = null
      playing = false
      progress = 0
    }
  }

  onDestroy(() => {
    stop()
    cancelAnimationFrame(frame)
    ui.sending = false
  })
</script>

<Frame
  status={playing
    ? pass > 0
      ? `Repeat ${pass + 1}`
      : 'Playing'
    : delivered
      ? 'Delivered'
      : transmissions.length === 0
        ? 'Empty'
        : 'Ready'}
  tone={playing || delivered ? 'live' : 'idle'}
  tag={band === 'ultrasound' ? 'Experimental' : ''}
  readout="{transmissions.length > 1 ? `${bytes} bytes, ${transmissions.length} bursts` : `${bytes} bytes`}{score
    ? `, ${seconds.toFixed(seconds < 10 ? 1 : 0)} s`
    : ''}"
>
  {#snippet screen()}
    <MessageBox disabled={playing} />
    {#if !ui.drawing}
      <Score {score} progress={playback ? progress : -1} />
      {#if error}<p class="caption alarm" role="alert">{error}</p>{/if}
    {/if}
  {/snippet}

  {#snippet controls()}
    <Dial label="Speed" options={SPEEDS} bind:value={speed} disabled={playing} />
    <div class="deck">
      <label class="fader">
        <input type="range" min="1" max="100" bind:value={volume} aria-label="Volume" />
        <span class="legend">vol {volume}</span>
      </label>
      <Socket><Horn flow={playback ? 'out' : 'still'} /></Socket>
      <Rocker label="Pitch" options={BANDS} bind:value={band} disabled={playing} />
    </div>
    {#if playing}
      <button class="key" onclick={stop}><span class="led on"></span>Stop</button>
    {:else}
      <button class="key" onclick={send} disabled={!canSend}><span class="led"></span>Send</button>
    {/if}
  {/snippet}
</Frame>

<style>
  .fader {
    display: grid;
    justify-items: center;
    gap: var(--s2);
    width: 78px;
  }

  .fader input {
    appearance: none;
    width: 112px;
    height: 44px;
    margin: 34px -17px;
    background: none;
    transform: rotate(-90deg);
  }

  .fader input::-webkit-slider-runnable-track {
    height: 8px;
    border-radius: 4px;
    background: var(--well);
    box-shadow:
      inset 0 1px 3px rgba(0, 0, 0, 0.9),
      0 1px 0 rgba(255, 255, 255, 0.07);
  }

  .fader input::-moz-range-track {
    height: 8px;
    border-radius: 4px;
    background: var(--well);
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.9);
  }

  .fader input::-webkit-slider-thumb {
    appearance: none;
    width: 18px;
    height: 32px;
    margin-top: -12px;
    border-radius: 5px;
    background: linear-gradient(90deg, #4a4a50, var(--shell-hi) 45%, var(--shell-lo));
    box-shadow:
      inset 0 0 0 1px rgba(255, 255, 255, 0.08),
      0 0 0 1px #0c0c0d,
      0 2px 5px rgba(0, 0, 0, 0.6);
  }

  .fader input::-moz-range-thumb {
    width: 18px;
    height: 32px;
    border: 0;
    border-radius: 5px;
    background: linear-gradient(90deg, #4a4a50, var(--shell-hi) 45%, var(--shell-lo));
    box-shadow: 0 0 0 1px #0c0c0d;
  }
</style>
