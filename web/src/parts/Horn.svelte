<script lang="ts">
  let { flow = 'still' }: { flow?: 'still' | 'out' | 'in' } = $props()

  const FLUTES = 16
  const flutes = Array.from({ length: FLUTES }, (_, i) => {
    const a = (i / FLUTES) * 2 * Math.PI
    return { x1: 50 + 9 * Math.cos(a), y1: 50 + 9 * Math.sin(a), x2: 50 + 50 * Math.cos(a), y2: 50 + 50 * Math.sin(a) }
  })
</script>

<svg viewBox="0 0 100 100" class={flow} role="img" aria-label="Gramophone horn">
  <defs>
    <radialGradient id="horn-bell">
      <stop offset="0.08" stop-color="#000" />
      <stop offset="0.45" stop-color="#121213" />
      <stop offset="0.85" stop-color="#2c2c2f" />
      <stop offset="1" stop-color="#47474c" />
    </radialGradient>
  </defs>
  <circle cx="50" cy="50" r="50" fill="url(#horn-bell)" />
  <g stroke="#000" stroke-opacity="0.5" stroke-width="0.8">
    {#each flutes as f, i (i)}
      <line {...f} />
    {/each}
  </g>
  <g fill="none" stroke="var(--green)" stroke-opacity="0.22" stroke-width="0.5">
    <circle cx="50" cy="50" r="20" />
    <circle cx="50" cy="50" r="32" />
    <circle cx="50" cy="50" r="44" />
  </g>
  <g class="waves" fill="none" stroke="var(--green)" stroke-width="1.6">
    {#each [0, 1, 2] as i (i)}
      <circle cx="50" cy="50" r="48" style:--i={i} />
    {/each}
  </g>
  <circle class="throat" cx="50" cy="50" r="8.5" />
</svg>

<style>
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }

  .throat {
    fill: #000;
    stroke: #2c2c2f;
    stroke-width: 0.8;
    transition: fill 200ms;
  }

  .out .throat,
  .in .throat {
    fill: #17400f;
    stroke: var(--green);
  }

  .waves circle {
    transform-box: fill-box;
    transform-origin: center;
    opacity: 0;
  }

  .out .waves circle {
    animation: leave 1.2s calc(var(--i) * 0.4s) infinite linear;
  }

  .in .waves circle {
    animation: arrive 1.5s calc(var(--i) * 0.5s) infinite linear;
  }

  @keyframes leave {
    0% {
      transform: scale(0.18);
      opacity: 0.95;
    }
    100% {
      transform: scale(1);
      opacity: 0;
    }
  }

  @keyframes arrive {
    0% {
      transform: scale(1);
      opacity: 0;
    }
    25% {
      opacity: 0.9;
    }
    100% {
      transform: scale(0.18);
      opacity: 0.5;
    }
  }
</style>
