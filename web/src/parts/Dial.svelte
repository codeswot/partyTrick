<script lang="ts" generics="T extends string">
  interface Props {
    label: string
    options?: { id: T; label: string }[]
    value?: T
    level?: number
    disabled?: boolean
  }
  let { label, options, value = $bindable(), level = 0, disabled = false }: Props = $props()

  const MARKS = [0, 20, 40, 60, 80, 100]

  let position = $derived(
    options ? (Math.max(0, options.findIndex((o) => o.id === value)) + 0.5) / options.length : 0.04 + 0.92 * level,
  )
</script>

<div class="dial" class:meter={!options}>
  <div class="scale" role={options ? 'radiogroup' : 'meter'} aria-label={label} aria-valuenow={options ? undefined : Math.round(level * 100)}>
    {#if options}
      {#each options as o (o.id)}
        <button type="button" role="radio" aria-checked={o.id === value} {disabled} onclick={() => (value = o.id)}>
          {o.label}
        </button>
      {/each}
    {:else}
      {#each MARKS as mark (mark)}
        <span>{mark}</span>
      {/each}
    {/if}
  </div>
  <span class="needle" style:left="{position * 100}%" aria-hidden="true"></span>
  <span class="name" aria-hidden="true">{label}</span>
</div>

<style>
  .dial {
    position: relative;
    height: 52px;
    border-radius: 10px;
    background:
      repeating-linear-gradient(90deg, rgba(232, 234, 230, 0.32) 0 1px, transparent 1px 10px) 6px 100% / calc(100% - 12px) 6px
        no-repeat,
      var(--well);
    box-shadow:
      inset 0 2px 5px rgba(0, 0, 0, 0.85),
      0 1px 0 rgba(255, 255, 255, 0.07);
    overflow: hidden;
  }

  .scale {
    display: flex;
    height: 100%;
    padding-bottom: 10px;
  }

  .scale > * {
    flex: 1;
    display: grid;
    place-items: center;
    min-width: 0;
    padding: 0 2px;
    border: 0;
    background: none;
    font-size: 11px;
    line-height: 13px;
    text-align: center;
    white-space: pre-line;
    color: var(--ink-dim);
  }

  .scale button[aria-checked='true'] {
    color: var(--green);
  }

  .scale button:disabled {
    cursor: default;
  }

  .scale button:focus-visible {
    outline-offset: -3px;
    border-radius: 8px;
  }

  .needle {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: var(--green);
    box-shadow: 0 0 8px var(--green);
    transition: left 180ms cubic-bezier(0.3, 1.2, 0.6, 1);
    pointer-events: none;
  }

  .dial:not(.meter) .needle {
    top: auto;
    height: 12px;
  }

  .meter .needle {
    transition: left 60ms linear;
  }

  .name {
    display: none;
  }

  .meter .name {
    display: block;
    position: absolute;
    left: 10px;
    bottom: 12px;
    font-size: 10px;
    color: var(--ink-dim);
  }

  .meter .scale {
    padding: 0 0 26px;
  }
</style>
