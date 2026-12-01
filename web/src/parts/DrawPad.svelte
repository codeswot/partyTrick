<script lang="ts">
  import { blankDoodle, ink, inked, isBlank } from '../lib/doodle'
  import type { Doodle } from '../lib/payload'

  let { initial, ondone, oncancel }: { initial: Doodle | null; ondone: (doodle: Doodle | null) => void; oncancel: () => void } = $props()

  const SIZE = 32
  // svelte-ignore state_referenced_locally
  const doodle = initial ? { size: initial.size, bits: initial.bits.slice() } : blankDoodle(SIZE)
  let canvas = $state<HTMLCanvasElement>()
  let last: { x: number; y: number } | null = null

  function paint() {
    const g = canvas!.getContext('2d')!
    g.fillStyle = '#000'
    g.fillRect(0, 0, SIZE, SIZE)
    g.fillStyle = '#f3f6f1'
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (inked(doodle, x, y)) g.fillRect(x, y, 1, 1)
  }

  $effect(() => {
    if (canvas) paint()
  })

  function cell(e: PointerEvent) {
    const box = canvas!.getBoundingClientRect()
    return { x: Math.floor(((e.clientX - box.left) / box.width) * SIZE), y: Math.floor(((e.clientY - box.top) / box.height) * SIZE) }
  }

  function stroke(from: { x: number; y: number }, to: { x: number; y: number }) {
    const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y), 1)
    for (let i = 0; i <= steps; i++) {
      ink(doodle, Math.round(from.x + ((to.x - from.x) * i) / steps), Math.round(from.y + ((to.y - from.y) * i) / steps))
    }
    paint()
  }

  function down(e: PointerEvent) {
    canvas!.setPointerCapture(e.pointerId)
    last = cell(e)
    stroke(last, last)
  }

  function move(e: PointerEvent) {
    if (!last) return
    const next = cell(e)
    stroke(last, next)
    last = next
  }

  function clear() {
    doodle.bits.fill(0)
    paint()
  }
</script>

<div class="pad" role="dialog" aria-label="Draw a picture">
  <canvas
    bind:this={canvas}
    width={SIZE}
    height={SIZE}
    aria-label="Drawing area"
    onpointerdown={down}
    onpointermove={move}
    onpointerup={() => (last = null)}
    onpointercancel={() => (last = null)}
  ></canvas>
  <div class="keys">
    <button type="button" onclick={clear}>Clear</button>
    <button type="button" onclick={oncancel}>Cancel</button>
    <button type="button" class="done" onclick={() => ondone(isBlank(doodle) ? null : doodle)}>Use drawing</button>
  </div>
</div>

<style>
  .pad {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--s3);
    min-height: 0;
  }

  canvas {
    flex: 1;
    min-height: 0;
    max-width: 100%;
    aspect-ratio: 1;
    image-rendering: pixelated;
    border: 1px solid var(--green);
    box-shadow: 0 0 16px rgba(134, 245, 107, 0.14);
    touch-action: none;
    cursor: crosshair;
  }

  .keys {
    display: flex;
    gap: var(--s2);
  }

  button {
    height: 36px;
    padding: 0 var(--s3);
    border: 1px solid var(--green-dim);
    border-radius: 4px;
    background: var(--screen);
    color: var(--green);
  }

  button.done {
    border-color: var(--green);
    background: var(--green);
    color: #041003;
  }
</style>
