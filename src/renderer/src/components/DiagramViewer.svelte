<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { fade, scale as zoomIn } from 'svelte/transition'
  import { copyText } from '../editor/widgets'
  import { DIAGRAM_LABEL, type DiagramKind, naturalSize, svgImageSrc } from '../lib/diagrams'
  import { motion } from '../lib/motion'
  import { tooltip } from '../lib/tooltip'
  import { ui } from '../state/ui.svelte'
  import Icon from './Icon.svelte'

  /**
   * Full-window viewer for diagrams too detailed to read in the page:
   * Ctrl+wheel (or a pinch) zooms around the pointer, the wheel and dragging pan, and the image is resized (not
   * scaled), so text stays sharp at any zoom.
   */
  const MIN = 0.1
  const MAX = 8

  let diagram = $state<{ kind: DiagramKind; svg: string; width: number; height: number } | null>(null)
  let stage: HTMLDivElement | undefined = $state()
  let zoom = $state(1)
  let x = $state(0)
  let y = $state(0)
  let dragging = $state(false)
  let drag: { id: number; x: number; y: number } | null = null

  onMount(() => {
    const open = (event: Event) => {
      const { kind, svg } = (event as CustomEvent<{ kind: DiagramKind; svg: string }>).detail
      const size = naturalSize(kind, svg) ?? { width: 800, height: 600 }
      diagram = { kind, svg, ...size }
      void tick().then(fit)
    }
    window.addEventListener('xxpang:diagram-view', open)
    return () => window.removeEventListener('xxpang:diagram-view', open)
  })

  function fit() {
    if (!diagram || !stage) return
    const pad = 48
    const fitted = Math.min((stage.clientWidth - pad) / diagram.width, (stage.clientHeight - pad) / diagram.height)
    zoom = Math.min(MAX, Math.max(MIN, fitted))
    x = (stage.clientWidth - diagram.width * zoom) / 2
    y = (stage.clientHeight - diagram.height * zoom) / 2
  }

  /** Changes the zoom keeping the point under (cx, cy) fixed. */
  function zoomAt(factor: number, cx?: number, cy?: number) {
    if (!stage) return
    const px = cx ?? stage.clientWidth / 2
    const py = cy ?? stage.clientHeight / 2
    const next = Math.min(MAX, Math.max(MIN, zoom * factor))
    x = px - (px - x) * (next / zoom)
    y = py - (py - y) * (next / zoom)
    zoom = next
  }

  function actualSize(cx?: number, cy?: number) {
    zoomAt(1 / zoom, cx, cy)
  }

  function local(event: MouseEvent) {
    const rect = stage!.getBoundingClientRect()
    return { cx: event.clientX - rect.left, cy: event.clientY - rect.top }
  }

  /** Ctrl+wheel (a touchpad pinch arrives the same way) zooms; the wheel alone pans, as everywhere else in the app. */
  function onWheel(event: WheelEvent) {
    event.preventDefault()
    const unit = event.deltaMode === 1 ? 33 : 1
    if (event.ctrlKey || event.metaKey) {
      const { cx, cy } = local(event)
      zoomAt(Math.exp(-(event.deltaY * unit) / 400), cx, cy)
      return
    }
    // Shift+wheel scrolls sideways with a plain mouse.
    const dx = event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX
    const dy = event.shiftKey && !event.deltaX ? 0 : event.deltaY
    x -= dx * unit
    y -= dy * unit
  }

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0) return
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY }
    dragging = true
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }

  function onPointerMove(event: PointerEvent) {
    if (!drag || drag.id !== event.pointerId) return
    x += event.clientX - drag.x
    y += event.clientY - drag.y
    drag = { ...drag, x: event.clientX, y: event.clientY }
  }

  function onPointerUp() {
    drag = null
    dragging = false
  }

  function onDoubleClick(event: MouseEvent) {
    const { cx, cy } = local(event)
    if (Math.abs(zoom - 1) < 0.02) fit()
    else actualSize(cx, cy)
  }

  async function copySvg() {
    if (!diagram) return
    ui.toast((await copyText(diagram.svg)) ? '已复制 SVG。' : '复制失败。', 'success')
  }

  function close() {
    diagram = null
  }

  function onKeydown(event: KeyboardEvent) {
    if (!diagram) return
    const handled = ['Escape', '+', '=', '-', '0', '1'].includes(event.key)
    if (!handled) return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') close()
    else if (event.key === '+' || event.key === '=') zoomAt(1.25)
    else if (event.key === '-') zoomAt(0.8)
    else if (event.key === '0') fit()
    else actualSize()
  }
</script>

<svelte:window onkeydowncapture={onKeydown} onresize={() => diagram && fit()} />

{#if diagram}
  <div class="overlay" transition:fade={{ duration: motion(140) }}>
    <div class="viewer material" role="dialog" aria-label="查看图表" transition:zoomIn={{ start: 0.96, duration: motion(170) }}>
      <header>
        <span class="title">
          <span class="dot"></span>
          {DIAGRAM_LABEL[diagram.kind]} 图
        </span>
        <span class="hint">Ctrl+滚轮缩放 · 滚轮或拖动平移 · 双击切换 1:1 / 适应</span>
        <div class="tools">
          <button class="tool" aria-label="缩小" use:tooltip={{ text: '缩小', keys: '-' }} onclick={() => zoomAt(0.8)}>
            <Icon name="minus" size={15} />
          </button>
          <button class="zoom" aria-label="实际大小" use:tooltip={{ text: '实际大小（1:1）', keys: '1' }} onclick={() => actualSize()}>
            {Math.round(zoom * 100)}%
          </button>
          <button class="tool" aria-label="放大" use:tooltip={{ text: '放大', keys: '+' }} onclick={() => zoomAt(1.25)}>
            <Icon name="plus" size={15} />
          </button>
          <button class="tool" aria-label="适应窗口" use:tooltip={{ text: '适应窗口', keys: '0' }} onclick={fit}>
            <Icon name="fit-width" size={15} />
          </button>
          <span class="sep"></span>
          <button class="text-btn" onclick={copySvg}>复制 SVG</button>
          <button class="tool" aria-label="关闭" use:tooltip={{ text: '关闭', keys: 'Esc' }} onclick={close}>
            <Icon name="x" size={14} />
          </button>
        </div>
      </header>
      <div
        class="stage"
        class:dragging
        bind:this={stage}
        role="presentation"
        onwheel={onWheel}
        onpointerdown={onPointerDown}
        onpointermove={onPointerMove}
        onpointerup={onPointerUp}
        onpointercancel={onPointerUp}
        ondblclick={onDoubleClick}
      >
        <img
          src={svgImageSrc(diagram.svg)}
          alt={`${DIAGRAM_LABEL[diagram.kind]} 图`}
          draggable="false"
          style:width="{diagram.width * zoom}px"
          style:height="{diagram.height * zoom}px"
          style:transform="translate({x}px, {y}px)"
        />
      </div>
    </div>
  </div>
{/if}

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 70;
    display: grid;
    place-items: center;
    background: var(--overlay);
  }

  .viewer {
    display: flex;
    flex-direction: column;
    width: calc(100vw - 48px);
    height: calc(100vh - 56px);
    overflow: hidden;
    border-radius: 14px;
  }

  header {
    display: flex;
    align-items: center;
    gap: 14px;
    flex: none;
    height: 44px;
    padding: 0 10px 0 16px;
    border-bottom: 1px solid var(--separator);
  }

  .title {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-bright);
  }

  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--accent);
  }

  .hint {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 11.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-tertiary);
  }

  .tools {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .tool {
    display: grid;
    place-items: center;
    width: 28px;
    height: 26px;
    padding: 0;
    border: none;
    border-radius: 6px;
    color: var(--text-secondary);
    background: transparent;
  }

  .tool:hover,
  .zoom:hover,
  .text-btn:hover {
    color: var(--text-primary);
    background: var(--bg-hover);
  }

  .zoom {
    min-width: 54px;
    height: 26px;
    border: none;
    border-radius: 6px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--text-primary);
    background: transparent;
  }

  .text-btn {
    height: 26px;
    padding: 0 10px;
    border: none;
    border-radius: 6px;
    font-size: 12px;
    color: var(--text-secondary);
    background: transparent;
  }

  .sep {
    width: 1px;
    height: 16px;
    margin: 0 4px;
    background: var(--separator);
  }

  /* A faint dot grid, like a drawing board. */
  .stage {
    position: relative;
    flex: 1;
    overflow: hidden;
    cursor: grab;
    background:
      radial-gradient(circle, color-mix(in srgb, var(--text-primary) 10%, transparent) 1px, transparent 1.2px) 0 0 / 22px 22px,
      var(--bg-code);
    touch-action: none;
  }

  .stage.dragging {
    cursor: grabbing;
  }

  img {
    position: absolute;
    top: 0;
    left: 0;
    max-width: none;
    transform-origin: 0 0;
    user-select: none;
    pointer-events: none;
  }
</style>
