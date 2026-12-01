<script lang="ts">
  let canvas = $state<HTMLCanvasElement>()
  let g: CanvasRenderingContext2D | null = null
  let lastY = -1
  let tick = 0

  const STEP = 3
  const PAD = 14

  $effect(() => {
    if (!canvas) return
    canvas.width = Math.round(canvas.clientWidth)
    canvas.height = Math.round(canvas.clientHeight)
    g = canvas.getContext('2d')
    lastY = -1
  })

  export function plot(brightness: number, threshold: number | null, lit: boolean) {
    if (!g || !canvas) return
    const w = canvas.width
    const h = canvas.height
    const toY = (v: number) => h - PAD - (v / 255) * (h - 2 * PAD)
    g.globalCompositeOperation = 'copy'
    g.drawImage(canvas, -STEP, 0)
    g.globalCompositeOperation = 'source-over'
    g.clearRect(w - STEP, 0, STEP, h)
    const y = toY(brightness)
    if (lit) {
      g.fillStyle = 'rgba(134, 245, 107, 0.16)'
      g.fillRect(w - STEP, y, STEP, h - y)
    }
    if (threshold !== null && tick++ % 3 !== 2) {
      g.fillStyle = '#f3f6f1'
      g.fillRect(w - STEP, Math.round(toY(threshold)), STEP, 1)
    }
    g.strokeStyle = '#86f56b'
    g.lineWidth = 2
    g.lineJoin = 'round'
    g.beginPath()
    g.moveTo(w - STEP - 1, lastY < 0 ? y : lastY)
    g.lineTo(w - 1, y)
    g.stroke()
    lastY = y
  }

  export function clear() {
    if (g && canvas) g.clearRect(0, 0, canvas.width, canvas.height)
    lastY = -1
  }
</script>

<div class="trace">
  <canvas bind:this={canvas} aria-label="Brightness the camera measures, scrolling over time"></canvas>
  <span class="axis top">bright</span>
  <span class="axis bottom">dark</span>
</div>

<style>
  .trace {
    position: relative;
    flex: 1;
    min-height: 72px;
  }

  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .axis {
    position: absolute;
    left: 0;
    font-size: 10px;
    line-height: 12px;
    color: var(--green-dim);
  }

  .axis.top {
    top: 0;
  }

  .axis.bottom {
    bottom: 0;
  }
</style>
