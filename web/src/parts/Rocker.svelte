<script lang="ts" generics="T extends string">
  interface Props {
    label: string
    options: { id: T; label: string }[]
    value: T
    disabled?: boolean
    onchange?: (value: T) => void
  }
  let { label, options, value = $bindable(), disabled = false, onchange }: Props = $props()

  function pick(id: T) {
    if (id === value || disabled) return
    value = id
    onchange?.(id)
  }
</script>

<div class="rocker" role="radiogroup" aria-label={label}>
  {#each options as o (o.id)}
    <button type="button" role="radio" aria-checked={o.id === value} onclick={() => pick(o.id)}>{o.label}</button>
  {/each}
</div>

<style>
  .rocker {
    display: grid;
    gap: 2px;
    width: 78px;
    padding: var(--s1);
    border-radius: 12px;
    background: var(--well);
    box-shadow:
      inset 0 2px 4px rgba(0, 0, 0, 0.8),
      0 1px 0 rgba(255, 255, 255, 0.06);
  }

  button {
    height: 44px;
    padding: 0;
    border: 0;
    border-radius: 8px;
    background: none;
    font-size: 11px;
    color: var(--ink-dim);
  }

  button[aria-checked='true'] {
    background: linear-gradient(180deg, var(--shell-hi), var(--shell));
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.09),
      0 2px 4px rgba(0, 0, 0, 0.6);
    color: var(--green);
  }
</style>
