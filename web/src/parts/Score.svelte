<script lang="ts">
  import type { Score } from '../lib/score'

  let { score, progress = -1 }: { score: Score | null; progress?: number } = $props()

  let box = $state<HTMLDivElement>()
  let canvas = $state<HTMLCanvasElement>()
  let width = $state(0)
  let height = $state(0)
  let drawn = $state(1)

  $effect(() => {
    if (!box) return
    const watch = new ResizeObserver(() => {
      width = box!.clientWidth
      height = box!.clientHeight
    })
    watch.observe(box)
    return () => watch.disconnect()
  })

  $effect(() => {
    if (!canvas || !width || !height) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = (canvas.width = Math.round(width * dpr))
    const h = (canvas.height = Math.round(height * dpr))
    const g = canvas.getContext('2d')!
    g.clearRect(0, 0, w, h)
    if (!score) return
    const colW = Math.min(w / score.columns, 6 * dpr)
    const rowH = h / score.rows
    const markH = Math.max(2 * dpr, rowH)
    drawn = (colW * score.columns) / w
    for (let c = 0; c < score.columns; c++) {
      for (let r = 0; r < score.rows; r++) {
        const v = score.cells[c * score.rows + r]
        if (v < 28) continue
        g.fillStyle = v >= 100 ? '#f3f6f1' : `rgba(134, 245, 107, ${0.35 + v / 200})`
        g.fillRect(Math.round(c * colW), Math.round(h - (r + 1) * rowH), Math.max(1, Math.ceil(colW) - dpr), markH)
      }
    }
  })
</script>

<div class="score" bind:this={box}>
  <canvas bind:this={canvas} aria-label="The message drawn as tones over time"></canvas>
  {#if score && progress >= 0}
    <span class="playhead" style:left="{progress * drawn * 100}%"></span>
  {/if}
</div>

<style>
  .score {
    position: relative;
    flex: 1;
    min-height: 96px;
  }

  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .playhead {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: var(--green);
    box-shadow: 0 0 8px var(--green);
  }
</style>
