<script lang="ts">
  import { inked } from '../lib/doodle'
  import type { Doodle } from '../lib/payload'

  let { doodle, label }: { doodle: Doodle; label: string } = $props()

  let canvas = $state<HTMLCanvasElement>()

  $effect(() => {
    if (!canvas) return
    const { size } = doodle
    canvas.width = canvas.height = size
    const g = canvas.getContext('2d')!
    g.fillStyle = '#000'
    g.fillRect(0, 0, size, size)
    g.fillStyle = '#f3f6f1'
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (inked(doodle, x, y)) g.fillRect(x, y, 1, 1)
  })
</script>

<canvas bind:this={canvas} aria-label={label}></canvas>

<style>
  canvas {
    display: block;
    width: 72px;
    height: 72px;
    image-rendering: pixelated;
    border: 1px solid var(--green-dim);
  }
</style>
