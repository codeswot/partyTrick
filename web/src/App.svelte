<script lang="ts">
  import { onMount } from 'svelte'
  import LightReceive from './LightReceive.svelte'
  import LightSend from './LightSend.svelte'
  import SoundReceive from './SoundReceive.svelte'
  import SoundSend from './SoundSend.svelte'
  import { click } from './lib/feel'
  import { preloadModem } from './lib/modem'
  import { settings } from './lib/settings.svelte'
  import { startStandby } from './lib/standby'
  import { ui } from './lib/ui.svelte'

  let booting = $state(true)

  $effect(() => history.replaceState(null, '', `#${ui.mode}`))

  $effect(() => {
    if (!settings.auto || ui.sending || ui.receiving) {
      ui.standby = 'off'
      return
    }
    const standby = startStandby(
      (state) => (ui.standby = state),
      (mode) => {
        ui.panel = null
        ui.drawing = false
        ui.mode = mode
        ui.woken = { mode, at: performance.now() }
      },
    )
    return () => {
      standby.stop()
      ui.standby = 'off'
    }
  })

  const DETENT = 5
  const detents = new WeakMap<HTMLInputElement, number>()

  function press(e: PointerEvent) {
    const slider = (e.target as Element).closest<HTMLInputElement>('input[type="range"]')
    if (slider) {
      detents.set(slider, Math.round(Number(slider.value) / DETENT))
      if (settings.feel && !ui.sending && !ui.receiving) click('detent')
      return
    }
    const target = (e.target as Element).closest('button, [role="tab"], [role="radio"], input[type="checkbox"]')
    if (!target || (target as HTMLButtonElement).disabled) return
    if (!settings.feel || ui.sending || ui.receiving) return
    click()
  }

  function slide(e: Event) {
    const input = e.target as HTMLInputElement
    if (input.type !== 'range') return
    const notch = Math.round(Number(input.value) / DETENT)
    const last = detents.get(input)
    detents.set(input, notch)
    if (last === undefined || last === notch) return
    if (!settings.feel || ui.sending || ui.receiving) return
    click('detent')
  }

  onMount(() => {
    preloadModem()
    const done = setTimeout(() => (booting = false), 900)
    return () => clearTimeout(done)
  })
</script>

<svelte:document onpointerdown={press} oninput={slide} />

<main class:boot={booting}>
  <h1 class="sr-only">Party Trick</h1>
  {#if ui.mode === 'sound-send'}
    <SoundSend />
  {:else if ui.mode === 'sound-receive'}
    <SoundReceive />
  {:else if ui.mode === 'light-send'}
    <LightSend />
  {:else}
    <LightReceive />
  {/if}
</main>

<style>
  main {
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    grid-template-columns: minmax(0, 1fr);
    width: 100%;
    max-width: 430px;
    height: 100dvh;
    min-height: 680px;
    margin: 0 auto;
    background: var(--screen);
    overflow: hidden;
  }

  @media (min-width: 480px) {
    main {
      height: min(100dvh - 48px, 900px);
      margin: 24px auto;
      border-radius: 36px;
      box-shadow:
        0 0 0 2px #2a2a2c,
        0 0 0 10px #0f0f10,
        0 30px 60px rgba(0, 0, 0, 0.6);
    }
  }
</style>
