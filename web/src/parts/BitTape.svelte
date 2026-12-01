<script lang="ts">
  import type { LightPart } from '../lib/light/codec'

  interface Props {
    parts: LightPart[]
    playhead?: number
    selected?: number | null
    empty: string
  }
  let { parts, playhead = -1, selected = $bindable(null), empty }: Props = $props()

  let strip = $state<HTMLDivElement>()

  let current = $derived.by(() => {
    if (playhead >= 0) {
      const i = parts.findIndex((p) => p.symbols.length > 0 && p.symbols[p.symbols.length - 1] >= playhead)
      return i < 0 ? parts.length - 1 : i
    }
    if (parts.length && parts[0].symbols.length === 0) {
      const i = parts.findIndex((p) => p.bits.length < p.size)
      return i < 0 ? parts.length - 1 : i
    }
    return -1
  })

  $effect(() => {
    const group = strip?.children[current] as HTMLElement | undefined
    if (!strip || !group) return
    strip.scrollTo({ left: group.offsetLeft - strip.clientWidth / 2 + group.clientWidth / 2, behavior: 'smooth' })
  })
</script>

<div class="tape">
  {#if parts.length === 0}
    <p class="empty">{empty}</p>
  {:else}
    <div class="strip" bind:this={strip}>
      {#each parts as part, p (p)}
        <button
          type="button"
          class="group {part.kind}"
          class:current={p === current}
          aria-pressed={selected === p}
          onclick={() => (selected = selected === p ? null : p)}
        >
          <span class="name">{part.label}</span>
          <span class="cells">
            {#each { length: part.size } as _, i (i)}
              <i
                class:lit={part.bits[i] === 1}
                class:dark={part.bits[i] === 0}
                class:now={playhead >= 0 && part.symbols[i] === playhead}
                class:ahead={playhead >= 0 && part.symbols[i] > playhead}
                data-channel={part.channels?.[i]}
              ></i>
            {/each}
          </span>
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .tape {
    height: 56px;
    margin: 0 calc(-1 * var(--s4));
  }

  .empty {
    margin: 0;
    padding: 0 var(--s4);
    line-height: 56px;
    color: var(--green-dim);
  }

  .strip {
    display: flex;
    gap: var(--s1);
    height: 100%;
    padding: 0 var(--s4);
    overflow-x: auto;
    scrollbar-width: none;
  }

  .strip::-webkit-scrollbar {
    display: none;
  }

  .group {
    flex: none;
    display: grid;
    grid-template-rows: 20px 16px;
    gap: var(--s2);
    align-content: center;
    justify-items: center;
    padding: 0 var(--s1);
    border: 0;
    border-bottom: 2px solid transparent;
    background: none;
    color: var(--white);
  }

  .group.current {
    border-bottom-color: var(--green);
  }

  .group[aria-pressed='true'] {
    background: var(--green-faint);
  }

  .name {
    font-size: 16px;
    line-height: 20px;
  }

  .group:not(.byte) .name {
    font-size: 10px;
    color: var(--green-dim);
  }

  .cells {
    display: flex;
    gap: 2px;
  }

  .cells i {
    width: 8px;
    height: 16px;
    border: 1px dotted rgba(134, 245, 107, 0.4);
  }

  .cells i.dark {
    border: 1px solid var(--green-dim);
  }

  .cells i.lit {
    border: 0;
    background: var(--white);
  }

  .cells i.lit[data-channel='0'] {
    background: #ff6b5a;
  }

  .cells i.lit[data-channel='1'] {
    background: #86f56b;
  }

  .cells i.lit[data-channel='2'] {
    background: #6ba8ff;
  }

  .cells i.ahead {
    opacity: 0.35;
  }

  .cells i.now {
    outline: 2px solid var(--green);
    outline-offset: 1px;
  }
</style>
