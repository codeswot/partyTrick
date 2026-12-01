<script lang="ts">
  import { saveSettings, settings } from '../lib/settings.svelte'
  import { ui } from '../lib/ui.svelte'
  import { MAX_NAME_BYTES } from '../lib/wire'

  let pin = $state(settings.pin)
  let name = $state(settings.name)
  let shown = $state(false)
  let saved = $state(false)

  let changed = $derived(pin !== settings.pin || name !== settings.name)
  let nameTooLong = $derived(new TextEncoder().encode(name.trim()).length > MAX_NAME_BYTES)

  function save(e: SubmitEvent) {
    e.preventDefault()
    if (nameTooLong) return
    saveSettings({ pin: pin.trim(), name: name.trim() })
    pin = settings.pin
    name = settings.name
    if (!settings.pin) ui.lock = false
    saved = true
    setTimeout(() => (saved = false), 1500)
  }

  function removePin() {
    saveSettings({ pin: '' })
    pin = ''
    ui.lock = false
  }
</script>

<form class="settings" onsubmit={save}>
  <div class="field">
    <label for="name">Your name</label>
    <input id="name" bind:value={name} maxlength="24" placeholder="Shown to others as who it’s from" autocomplete="nickname" aria-invalid={nameTooLong} />
    {#if nameTooLong}<p class="hint alarm">Too long: it travels with every message.</p>{/if}
  </div>

  <div class="field">
    <label for="pin">Your PIN</label>
    <div class="row">
      <input
        id="pin"
        class="secret"
        bind:value={pin}
        type={shown ? 'text' : 'password'}
        maxlength="12"
        placeholder="Not set"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
      />
      <button type="button" class="ghost" onclick={() => (shown = !shown)} aria-pressed={shown}>{shown ? 'Hide' : 'Show'}</button>
      {#if settings.pin}
        <button type="button" class="ghost" onclick={removePin}>Remove</button>
      {/if}
    </div>
    <p class="hint">Locks what you send with Lock on, and opens messages locked with the same PIN.</p>
  </div>

  <button type="submit" class="go" disabled={!changed || nameTooLong}>{saved ? 'Saved' : 'Save'}</button>

  <label class="switch">
    <input type="checkbox" checked={settings.auto} onchange={(e) => saveSettings({ auto: e.currentTarget.checked })} />
    <span>
      <strong>Auto listen</strong>
      Mic stays on while the app is open; another device’s wake chime starts receiving and its end chime stops it.
    </span>
  </label>

  <label class="switch">
    <input type="checkbox" checked={settings.feel} onchange={(e) => saveSettings({ feel: e.currentTarget.checked })} />
    <span>
      <strong>Clicks and vibration</strong>
      A soft click on every key, and a buzz where supported.
    </span>
  </label>
</form>

<style>
  .settings {
    display: flex;
    flex-direction: column;
    gap: var(--s3);
    min-height: 0;
    overflow-y: auto;
  }

  .field {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: var(--s2);
  }

  label {
    font-size: 11px;
    color: var(--green);
  }

  .row {
    display: flex;
    gap: var(--s2);
  }

  input:not([type='checkbox']) {
    flex: 1 1 auto;
    min-width: 0;
    height: 44px;
    min-height: 44px;
    padding: 0 var(--s3);
    border: 1px solid var(--green);
    border-radius: 6px;
    background: #0a1a08;
    font-size: 16px;
    color: var(--white);
    caret-color: var(--green);
  }

  input.secret {
    font-size: 18px;
    letter-spacing: 0.12em;
  }

  input::placeholder {
    letter-spacing: 0;
    color: var(--green-dim);
  }

  input:focus-visible {
    outline: none;
    box-shadow:
      0 0 0 1px var(--green),
      0 0 20px rgba(134, 245, 107, 0.3);
  }

  input[aria-invalid='true'] {
    border-color: var(--alarm);
  }

  .hint {
    margin: 0;
    font-size: 11px;
    color: var(--green-dim);
  }

  .hint.alarm {
    color: var(--alarm);
  }

  button {
    height: 44px;
    padding: 0 var(--s4);
    border: 1px solid var(--green-dim);
    border-radius: 6px;
    background: var(--screen);
    color: var(--green);
  }

  button.go {
    flex: none;
    align-self: flex-start;
    border-color: var(--green);
    background: var(--green);
    color: #041003;
  }

  button:disabled {
    opacity: 0.4;
  }

  .switch {
    display: flex;
    flex: none;
    gap: var(--s3);
    align-items: flex-start;
    padding-top: var(--s3);
    border-top: 1px solid var(--green-faint);
    color: var(--green-dim);
  }

  .switch strong {
    display: block;
    margin-bottom: 2px;
    font-size: 13px;
    font-weight: 500;
    color: var(--white);
  }

  .switch input {
    flex: none;
    width: 20px;
    height: 20px;
    margin: 0;
  }
</style>
