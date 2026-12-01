<script lang="ts">
  import type { Snippet } from 'svelte'

  let { children, el = $bindable() }: { children: Snippet; el?: HTMLDivElement } = $props()
</script>

<div class="socket" bind:this={el}>
  <div class="well">
    {@render children()}
  </div>
</div>

<style>
  .socket {
    --size: clamp(148px, 44vw, 176px);
    width: var(--size);
    height: var(--size);
    padding: 9px;
    border-radius: 50%;
    background: linear-gradient(180deg, #151516, #3a3a3e);
    box-shadow:
      inset 0 2px 4px rgba(0, 0, 0, 0.7),
      0 1px 0 rgba(255, 255, 255, 0.08),
      0 0 0 1px rgba(0, 0, 0, 0.4);
  }

  .well {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: 50%;
    overflow: hidden;
    background: #000;
    box-shadow: 0 0 0 1px #000;
    isolation: isolate;
  }

  .socket:global([data-lit='true']) .well {
    box-shadow:
      0 0 0 1px #fff,
      0 0 56px 10px rgba(240, 255, 238, 0.5);
  }
</style>
