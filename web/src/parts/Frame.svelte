<script lang="ts">
  import type { Snippet } from 'svelte'
  import Log from '../Log.svelte'
  import Settings from './Settings.svelte'
  import { messageLog } from '../lib/log.svelte'
  import { settings } from '../lib/settings.svelte'
  import { MODES, ui } from '../lib/ui.svelte'

  interface Props {
    status: string
    tone?: 'idle' | 'live' | 'bad'
    readout?: string
    tag?: string
    screen: Snippet
    controls: Snippet
  }
  let { status, tone = 'idle', readout = '', tag = '', screen, controls }: Props = $props()

  const PANEL_TITLES = { log: 'Log', settings: 'Settings' }

  function toggle(panel: 'log' | 'settings') {
    ui.panel = ui.panel === panel ? null : panel
  }
  let modeLabel = $derived(MODES.find((m) => m.id === ui.mode)!.label)
</script>

<section class="screen" aria-label="Display">
  <header>
    <p class="status {tone}" role="status">{ui.panel ? PANEL_TITLES[ui.panel] : status}</p>
    <span class="buttons">
      {#if ui.panel}
        <button class="log" onclick={() => (ui.panel = null)}>Close</button>
      {:else}
        <button class="log icon" onclick={() => toggle('settings')} aria-label="Settings" title="Settings">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="5" y="11" width="14" height="9.5" rx="2" />
            <path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" />
            {#if settings.pin}<circle cx="12" cy="15.75" r="1.5" />{/if}
          </svg>
        </button>
        <button class="log" onclick={() => toggle('log')}>Log {messageLog.entries.length}</button>
      {/if}
    </span>
  </header>
  <div class="sub">
    <span>{modeLabel}</span>
    {#if tag}<span class="tag">{tag}</span>{/if}
    {#if ui.standby !== 'off'}
      <span class="standby" class:armed={ui.standby === 'armed'}>{ui.standby === 'armed' ? 'Auto listen' : 'Tap to arm auto'}</span>
    {/if}
    <span class="readout">{readout}</span>
  </div>
  <div class="body">
    {#if ui.panel === 'log'}
      <Log />
    {:else if ui.panel === 'settings'}
      <Settings />
    {:else}
      {@render screen()}
    {/if}
  </div>
</section>

<section class="panel" aria-label="Controls">
  {#if !ui.panel}
    {@render controls()}
  {/if}

  <div class="nav" role="tablist" aria-label="Mode">
    {#each MODES as m (m.id)}
      <button role="tab" aria-selected={ui.mode === m.id} aria-label={m.label} title={m.label} onclick={() => (ui.mode = m.id)}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {#if m.id === 'sound-send'}
            <path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z" />
            <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
          {:else if m.id === 'sound-receive'}
            <rect x="9" y="3.5" width="6" height="10.5" rx="3" />
            <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" />
          {:else if m.id === 'light-send'}
            <circle cx="12" cy="12" r="3.5" />
            <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8" />
          {:else}
            <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
            <circle cx="12" cy="12" r="3" />
          {/if}
        </svg>
      </button>
    {/each}
  </div>
</section>

<style>
  .screen {
    display: flex;
    flex-direction: column;
    gap: var(--s3);
    min-height: 0;
    padding: max(var(--s4), env(safe-area-inset-top)) var(--s4) calc(var(--s4) + 18px);
    background:
      radial-gradient(70% 55% at 50% 45%, rgba(134, 245, 107, 0.07), transparent 70%),
      linear-gradient(var(--green-faint) 1px, transparent 1px) 0 -1px / 24px 24px,
      linear-gradient(90deg, var(--green-faint) 1px, transparent 1px) -1px 0 / 24px 24px,
      var(--screen);
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s3);
    height: 32px;
  }

  .status {
    margin: 0;
    font: 400 22px/28px var(--pixel);
    text-transform: uppercase;
    color: var(--green);
    text-shadow: 0 0 12px rgba(134, 245, 107, 0.45);
    white-space: nowrap;
  }

  .status.live {
    color: var(--white);
    text-shadow: 0 0 12px rgba(243, 246, 241, 0.4);
  }

  .status.bad {
    color: var(--alarm);
    text-shadow: none;
  }

  .log {
    height: 32px;
    padding: 0 var(--s2);
    border: 1px solid var(--green-dim);
    border-radius: 4px;
    background: var(--screen);
    font-size: 11px;
    color: var(--green);
  }

  .buttons {
    display: flex;
    gap: var(--s2);
  }

  .log.icon {
    display: grid;
    place-items: center;
    width: 32px;
    padding: 0;
  }

  .log.icon svg {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .log.icon circle {
    fill: currentColor;
    stroke: none;
  }

  .sub {
    display: flex;
    align-items: center;
    gap: var(--s2);
    height: 16px;
    margin-top: calc(-1 * var(--s2));
    font-size: 11px;
    line-height: 16px;
    color: var(--green-dim);
  }

  .tag {
    padding: 0 var(--s1);
    border-radius: 2px;
    background: var(--green-dim);
    color: #041003;
  }

  .standby {
    display: inline-flex;
    align-items: center;
    gap: var(--s1);
    color: var(--green-dim);
    white-space: nowrap;
  }

  .standby::before {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
  }

  .standby.armed {
    color: var(--green);
  }

  .standby.armed::before {
    box-shadow: 0 0 6px var(--green);
    animation: breathe 2.4s ease-in-out infinite;
  }

  @keyframes breathe {
    50% {
      opacity: 0.35;
    }
  }

  .readout {
    margin-left: auto;
    color: var(--green);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--s3);
    min-height: 0;
  }

  .panel {
    display: flex;
    flex-direction: column;
    gap: var(--s3);
    padding: var(--s4) var(--s4) max(var(--s4), env(safe-area-inset-bottom));
    background: linear-gradient(180deg, var(--shell-hi), var(--shell) 18%, var(--shell-lo));
    clip-path: polygon(18px 0, calc(100% - 18px) 0, 100% 18px, 100% 100%, 0 100%, 0 18px);
    margin-top: -18px;
  }

  .nav {
    display: flex;
    justify-content: space-between;
    padding: var(--s1);
    border-radius: 32px;
    background: var(--well);
    box-shadow:
      inset 0 2px 4px rgba(0, 0, 0, 0.8),
      0 1px 0 rgba(255, 255, 255, 0.06);
  }

  .nav button {
    display: grid;
    place-items: center;
    width: 52px;
    height: 52px;
    border: 0;
    border-radius: 50%;
    background: radial-gradient(circle at 50% 30%, var(--shell-hi), var(--shell-lo) 75%);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.1),
      0 2px 4px rgba(0, 0, 0, 0.6);
    color: var(--ink);
  }

  .nav button[aria-selected='true'] {
    background: radial-gradient(circle at 50% 70%, var(--shell), #161617 80%);
    box-shadow:
      inset 0 2px 5px rgba(0, 0, 0, 0.75),
      0 1px 0 rgba(255, 255, 255, 0.05);
    color: var(--green);
  }

  .nav svg {
    width: 24px;
    height: 24px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .nav button[aria-selected='true'] svg {
    filter: drop-shadow(0 0 5px rgba(134, 245, 107, 0.7));
  }
</style>
