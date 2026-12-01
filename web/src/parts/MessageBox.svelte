<script lang="ts">
  import { invoiceText, wifiText } from '../lib/actions'
  import { compressPhoto, PHOTO_LEVELS, photoBudget, type PhotoLevel } from '../lib/photo'
  import { settings } from '../lib/settings.svelte'
  import { ui } from '../lib/ui.svelte'
  import DrawPad from './DrawPad.svelte'
  import Sketch from './Sketch.svelte'

  interface Props {
    invalid?: boolean
    disabled?: boolean
    photos?: boolean
    invoices?: boolean
  }
  let { invalid = false, disabled = false, photos = true, invoices = true }: Props = $props()

  let picker = $state<HTMLInputElement>()
  let error = $state('')
  let busy = $state(false)
  let wifi = $state<{ network: string; password: string } | null>(null)
  let invoice = $state<string | null>(null)
  let parsedInvoice = $derived(invoice === null ? null : invoiceText(invoice))
  let invoiceHint = $derived(
    parsedInvoice
      ? `Lightning invoice ${parsedInvoice.sats === null ? 'for any amount' : `for ${parsedInvoice.sats.toLocaleString()} sats`}. Only the invoice is sent; nothing is paid.`
      : invoice
        ? 'That isn’t a Lightning invoice (lnbc…).'
        : 'Paste a Lightning invoice to request a payment.',
  )

  let photo = $derived(photos ? ui.photo : null)
  let doodle = $derived(photo ? null : ui.doodle)

  async function attach(source: Blob, level: PhotoLevel) {
    error = ''
    busy = true
    try {
      const compressed = await compressPhoto(source, photoBudget(level))
      if (ui.photo) URL.revokeObjectURL(ui.photo.url)
      const blob = new Blob([compressed.photo.bytes as Uint8Array<ArrayBuffer>], { type: compressed.photo.type })
      ui.photo = { ...compressed, source, level, url: URL.createObjectURL(blob) }
      ui.doodle = null
    } catch (err) {
      error = err instanceof Error && err.message.startsWith('This photo') ? err.message : 'That file couldn’t be read as a photo.'
    } finally {
      busy = false
    }
  }

  async function choose() {
    const file = picker?.files?.[0]
    if (file) await attach(file, ui.photo?.level ?? 'medium')
    if (picker) picker.value = ''
  }

  function clear() {
    if (photo) {
      URL.revokeObjectURL(photo.url)
      ui.photo = null
    } else {
      ui.doodle = null
    }
  }

  function toggleLock() {
    if (!settings.pin) {
      ui.lock = true
      ui.panel = 'settings'
      return
    }
    ui.lock = !ui.lock
  }

  async function pasteInvoice() {
    error = ''
    try {
      invoice = (await navigator.clipboard.readText()).trim()
    } catch {
      error = 'Couldn’t read the clipboard. Paste the invoice into the box instead.'
    }
  }

  function useInvoice() {
    if (parsedInvoice) ui.text = parsedInvoice.bolt11
    invoice = null
  }

  function useWifi() {
    if (wifi?.network) ui.text = wifiText(wifi.network, wifi.password)
    wifi = null
  }
</script>

{#if ui.drawing}
  <DrawPad
    initial={ui.doodle}
    ondone={(drawn) => {
      ui.doodle = drawn
      if (drawn && ui.photo) {
        URL.revokeObjectURL(ui.photo.url)
        ui.photo = null
      }
      ui.drawing = false
    }}
    oncancel={() => (ui.drawing = false)}
  />
{:else}
  <div class="box" class:invalid>
    <div class="head">
      <label for="message">Message</label>
      <input bind:this={picker} type="file" accept="image/*" class="sr-only" tabindex="-1" aria-label="Photo file" onchange={choose} />
      <span class="tools">
        {#if photo || doodle}
          {#if doodle}<button type="button" {disabled} onclick={() => (ui.drawing = true)}>Edit</button>{/if}
          <button type="button" {disabled} onclick={clear}>Remove {photo ? 'photo' : 'drawing'}</button>
        {:else if !wifi && invoice === null}
          <button type="button" {disabled} onclick={() => (wifi = { network: '', password: '' })}>Wi‑Fi</button>
          {#if invoices}
            <button type="button" {disabled} onclick={() => (invoice = '')}>Invoice</button>
          {/if}
          <button type="button" {disabled} onclick={() => (ui.drawing = true)}>Draw</button>
          {#if photos}
            <button type="button" disabled={disabled || busy} onclick={() => picker?.click()}>{busy ? 'Compressing…' : 'Photo'}</button>
          {/if}
        {/if}
      </span>
    </div>

    {#if photo}
      <div class="media">
        <img src={photo.url} alt="Preview as it will arrive" />
        <div class="side">
          <div class="levels" role="radiogroup" aria-label="Photo quality">
            {#each PHOTO_LEVELS as l (l.id)}
              <button type="button" role="radio" aria-checked={photo.level === l.id} disabled={disabled || busy} onclick={() => attach(photo.source, l.id)}>
                {l.label}
              </button>
            {/each}
          </div>
          <span>{photo.width}×{photo.height} px</span>
        </div>
      </div>
    {:else if doodle}
      <div class="media"><Sketch {doodle} label="Drawing to send" /></div>
    {:else if wifi}
      <form class="wifi" onsubmit={(e) => (e.preventDefault(), useWifi())}>
        <input bind:value={wifi.network} placeholder="Network name" aria-label="Network name" autocomplete="off" autocapitalize="off" />
        <input bind:value={wifi.password} placeholder="Password" aria-label="Wi-Fi password" autocomplete="off" autocapitalize="off" />
        <span class="tools">
          <button type="button" onclick={() => (wifi = null)}>Cancel</button>
          <button type="submit" class="go" disabled={!wifi.network}>Use</button>
        </span>
      </form>
    {:else if invoice !== null}
      <form class="invoice" onsubmit={(e) => (e.preventDefault(), useInvoice())}>
        <input
          bind:value={invoice}
          placeholder="lnbc…"
          aria-label="Lightning invoice"
          aria-describedby="invoice-hint"
          aria-invalid={invoice !== '' && !parsedInvoice}
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
        />
        <p id="invoice-hint" class="hint" class:bad={invoice !== '' && !parsedInvoice}>{invoiceHint}</p>
        <span class="tools">
          <button type="button" onclick={pasteInvoice}>Paste</button>
          <button type="button" onclick={() => (invoice = null)}>Cancel</button>
          <button type="submit" class="go" disabled={!parsedInvoice}>Use</button>
        </span>
      </form>
    {:else}
      <textarea id="message" bind:value={ui.text} maxlength="600" autocomplete="off" placeholder="Type here" aria-invalid={invalid} {disabled}
      ></textarea>
    {/if}

    <div class="foot">
      <button type="button" class="lock" aria-pressed={ui.lock && !!settings.pin} {disabled} onclick={toggleLock}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="5" y="11" width="14" height="9.5" rx="2" />
          <path d={ui.lock && settings.pin ? 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3' : 'M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2'} />
        </svg>
        {ui.lock && settings.pin ? 'Locked' : 'Lock'}
      </button>
      <label class="check"><input type="checkbox" bind:checked={ui.loop} {disabled} />Repeat until stopped</label>
    </div>
    {#if error}<p class="error">{error}</p>{/if}
  </div>
{/if}

<style>
  .media {
    display: flex;
    align-items: center;
    gap: var(--s3);
  }

  .side {
    display: grid;
    gap: var(--s2);
    min-width: 0;
    font-size: 11px;
    color: var(--green);
  }

  .levels {
    display: flex;
    gap: var(--s1);
  }

  .levels button {
    height: 28px;
    padding: 0 var(--s2);
    border: 1px solid var(--green-dim);
    border-radius: 4px;
    background: none;
    font-size: 11px;
    color: var(--green);
  }

  .levels button[aria-checked='true'] {
    border-color: var(--green);
    background: var(--green);
    color: #041003;
  }

  .levels button:disabled:not([aria-checked='true']) {
    opacity: 0.4;
  }

  .wifi {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--s2);
  }

  .wifi input {
    min-width: 0;
    height: 32px;
    padding: 0 var(--s2);
    border: 1px solid var(--green-dim);
    border-radius: 4px;
    background: var(--screen);
    font-size: 16px;
    color: var(--white);
  }

  .invoice {
    display: grid;
    gap: var(--s2);
  }

  .invoice input {
    min-width: 0;
    height: 32px;
    padding: 0 var(--s2);
    border: 1px solid var(--green-dim);
    border-radius: 4px;
    background: var(--screen);
    font-size: 16px;
    color: var(--white);
  }

  .invoice .hint {
    margin: 0;
    font-size: 11px;
    color: var(--green);
  }

  .invoice .hint.bad {
    color: var(--alarm);
  }

  .invoice .tools {
    justify-content: flex-end;
  }

  .wifi .tools {
    grid-column: 1 / -1;
    justify-content: flex-end;
  }

  .lock {
    display: inline-flex;
    align-items: center;
    gap: var(--s1);
    height: 24px;
    padding: 0 var(--s2) 0 var(--s1);
    border: 1px solid var(--green-dim);
    border-radius: 4px;
    background: none;
    font-size: 11px;
    color: var(--green);
  }

  .lock svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
  }

  .lock[aria-pressed='true'] {
    border-color: var(--green);
    background: var(--green);
    color: #041003;
  }

  .lock:disabled {
    opacity: 0.4;
  }

  .error {
    margin: var(--s2) 0 0;
    color: var(--alarm);
  }
</style>
