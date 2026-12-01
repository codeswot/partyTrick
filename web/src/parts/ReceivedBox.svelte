<script lang="ts">
  import { useFor } from '../lib/actions'
  import { photoUrl } from '../lib/log.svelte'
  import type { Payload } from '../lib/payload'
  import { ui } from '../lib/ui.svelte'
  import { canSave, savePayload } from '../lib/share'
  import Reveal from './Reveal.svelte'
  import Sketch from './Sketch.svelte'

  interface Props {
    payload: Payload | null
    fresh?: boolean
    pieces?: boolean[]
    locked?: boolean
    relay?: boolean
    unlock?: (pin: string) => Promise<boolean>
  }
  let { payload, fresh = false, pieces = [], locked = false, relay = false, unlock }: Props = $props()

  let attempt = $state('')
  let wrong = $state(false)
  let trying = $state(false)

  $effect(() => {
    if (!locked) {
      attempt = ''
      wrong = false
    }
  })

  async function tryPin(e: SubmitEvent) {
    e.preventDefault()
    if (!unlock || !attempt) return
    trying = true
    wrong = !(await unlock(attempt))
    trying = false
  }

  let url = $state<string>()
  $effect(() => {
    const made = payload ? photoUrl(payload) : undefined
    url = made
    return () => {
      if (made) URL.revokeObjectURL(made)
    }
  })

  let text = $derived(payload?.kind === 'text' ? payload.text : '')
  let use = $derived(text ? useFor(text) : null)
  let copied = $state('')

  async function copy(what: string, label: string) {
    try {
      await navigator.clipboard.writeText(what)
      copied = label
      setTimeout(() => (copied = ''), 1500)
    } catch {
      copied = ''
    }
  }
</script>

<div class="box received" class:fresh class:invalid={locked}>
  <div class="head">
    <span>
      {locked ? 'Locked message' : payload?.from ? `From ${payload.from}` : 'Received'}{#if !locked && payload?.kind === 'text' && payload.hops}, relayed ×{payload.hops}{/if}
    </span>
    {#if pieces.length}
      <span class="pieces" role="img" aria-label="{pieces.filter(Boolean).length} of {pieces.length} pieces received">
        {#each pieces as got, i (i)}<i class:got></i>{/each}
      </span>
    {:else if payload && canSave(payload)}
      <span class="tools">
        <button type="button" onclick={() => savePayload(payload)}>Save</button>
      </span>
    {:else if text}
      <span class="tools">
        {#if use?.kind === 'link'}
          <a href={use.url} target="_blank" rel="noopener noreferrer">Open link</a>
        {:else if use?.kind === 'wifi'}
          <button type="button" onclick={() => copy(use.password, 'password')}>{copied === 'password' ? 'Copied' : 'Copy password'}</button>
        {:else if use?.kind === 'invoice'}
          <a href={use.uri}>Open in wallet</a>
        {:else if use?.kind === 'phone'}
          <a href={use.uri}>Call</a>
        {/if}
        {#if use?.kind !== 'wifi'}
          <button type="button" onclick={() => copy(text, 'text')}>{copied === 'text' ? 'Copied' : 'Copy'}</button>
        {/if}
      </span>
    {/if}
  </div>

  {#if locked}
    <form class="unlock" class:wrong onsubmit={tryPin}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="5" y="11" width="14" height="9.5" rx="2" />
        <path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" />
      </svg>
      <input
        bind:value={attempt}
        oninput={() => (wrong = false)}
        onanimationend={() => {
          if (wrong) attempt = ''
        }}
        type="password"
        maxlength="12"
        placeholder="Enter PIN"
        aria-label="PIN to unlock"
        aria-invalid={wrong}
        autocomplete="off"
        autocapitalize="off"
      />
      <button type="submit" disabled={!attempt || trying}>Unlock</button>
    </form>
  {:else if url}
    <div class="text"><img src={url} alt="Received" /></div>
  {:else if payload?.kind === 'doodle'}
    <div class="text"><Sketch doodle={payload.doodle} label="Received drawing" /></div>
  {:else if use?.kind === 'wifi'}
    <div class="text">Wi‑Fi “{use.network}”{use.password ? `, password ${use.password}` : ', no password'}</div>
  {:else if use?.kind === 'invoice'}
    <div class="text">
      Lightning invoice{use.sats === null ? ', any amount' : ` for ${use.sats.toLocaleString()} sats`}. Check it in your wallet before
      paying.
    </div>
  {:else if text}
    <div class="text"><Reveal {text} play={fresh} /></div>
  {:else}
    <div class="text none">{pieces.length ? 'Arriving in pieces' : 'Nothing yet'}</div>
  {/if}

  {#if relay}
    <div class="foot">
      <label class="check"><input type="checkbox" bind:checked={ui.relay} />Pass it on</label>
    </div>
  {/if}
</div>

<style>
  .pieces {
    display: flex;
    gap: 2px;
  }

  .pieces i {
    width: 8px;
    height: 12px;
    border: 1px solid var(--green-dim);
  }

  .unlock {
    display: flex;
    align-items: center;
    gap: var(--s2);
    min-height: 48px;
  }

  .unlock svg {
    flex: none;
    width: 28px;
    height: 28px;
    fill: none;
    stroke: var(--green);
    stroke-width: 1.7;
    stroke-linecap: round;
  }

  .unlock input {
    flex: 1;
    min-width: 0;
    height: 40px;
    padding: 0 var(--s3);
    border: 1px solid var(--green);
    border-radius: 6px;
    background: var(--screen);
    font-size: 18px;
    letter-spacing: 0.12em;
    color: var(--white);
  }

  .unlock input::placeholder {
    letter-spacing: 0;
    color: var(--green-dim);
  }

  .unlock button {
    height: 40px;
    padding: 0 var(--s3);
    border: 1px solid var(--green);
    border-radius: 6px;
    background: var(--green);
    color: #041003;
  }

  .unlock button:disabled {
    opacity: 0.4;
  }

  .unlock.wrong input {
    border-color: var(--alarm);
    animation: shake 0.3s;
  }

  .unlock.wrong input::placeholder,
  .unlock.wrong svg {
    color: var(--alarm);
    stroke: var(--alarm);
  }

  @keyframes shake {
    25% {
      transform: translateX(-4px);
    }
    75% {
      transform: translateX(4px);
    }
  }

  .pieces i.got {
    border: 0;
    background: var(--white);
  }
</style>
