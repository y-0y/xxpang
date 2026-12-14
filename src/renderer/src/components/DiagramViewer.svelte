<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { fade, scale as zoomIn } from 'svelte/transition'
  import { copyText } from '../editor/widgets'
  import { DIAGRAM_LABEL, type DiagramKind, naturalSize, svgImageSrc } from '../lib/diagrams'
  import { motion } from '../lib/motion'
  import { tooltip } from '../lib/tooltip'
  import { ui } from '../state/ui.svelte'
  import '../styles/viewer-controls.css'
  import { call } from '../lib/api'
  import Icon from './Icon.svelte'

  /**
   * Full-window viewer for diagrams too detailed to read in the page:
   * Ctrl+wheel (or a pinch) zooms around the pointer, the wheel and dragging pan, and the image is resized (not
   * scaled), so text stays sharp at any zoom.
   */
  const MIN = 0.1
  const MAX = 8

  let diagram = $state<{ title: string; src: string; svg?: string; width: number; height: number } | null>(null)
  let stage: HTMLDivElement | undefined = $state()
  let zoom = $state(1)
  let x = $state(0)
  let y = $state(0)
  let dragging = $state(false)
  let drag: { id: number; x: number; y: number } | null = null
  let previousFocus: HTMLElement | null = null

  $effect(() => {
    ui.imagePreviewOpen = !!diagram && !diagram.svg
  })

  onMount(() => {
    const open = (event: Event) => {
      const { kind, svg } = (event as CustomEvent<{ kind: DiagramKind; svg: string }>).detail
      const size = naturalSize(kind, svg) ?? { width: 800, height: 600 }
      diagram = { title: `${DIAGRAM_LABEL[kind]} 图`, src: svgImageSrc(svg), svg, ...size }
      void tick().then(fit)
    }
    const openImage = (event: Event) => {
      previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
      const img = (event as CustomEvent<HTMLImageElement>).detail
      diagram = { title: img.alt || '图片', src: img.currentSrc, width: img.naturalWidth, height: img.naturalHeight }
      void tick().then(fit)
    }
    window.addEventListener('xxpang:image-view', openImage)
    window.addEventListener('xxpang:diagram-view', open)
    return () => {
      window.removeEventListener('xxpang:image-view', openImage)
      window.removeEventListener('xxpang:diagram-view', open)
    }
  })

  function fit() {
    if (!diagram || !stage) return
    const pad = 48
    const fitted = Math.min((stage.clientWidth - pad) / diagram.width, (stage.clientHeight - pad) / diagram.height)
    zoom = diagram.svg ? Math.min(MAX, Math.max(MIN, fitted)) : Math.min(1, fitted)
    x = (stage.clientWidth - diagram.width * zoom) / 2
    y = (stage.clientHeight - diagram.height * zoom) / 2
  }

  /** Changes the zoom keeping the point under (cx, cy) fixed. */
  function zoomAt(factor: number, cx?: number, cy?: number) {
    if (!stage) return
    const px = cx ?? stage.clientWidth / 2
    const py = cy ?? stage.clientHeight / 2
    const next = Math.min(MAX, Math.max(diagram?.svg ? MIN : 0.001, zoom * factor))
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
    if (!diagram?.svg || event.ctrlKey || event.metaKey) {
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
    if (!diagram?.svg) return
    const copied = await copyText(diagram.svg)
    ui.toast(copied ? '已复制 SVG。' : '复制失败。', copied ? 'success' : 'error')
  }

  async function pictureAction(save: boolean) {
    const { src, title } = diagram!
    const local = src.startsWith('xxpang-img:')
    const link = document.createElement('a')
    link.download = title
    let url = src
    try {
      if (save && /^https?:\/\//i.test(src)) {
        await call('image:download', src)
        return
      }
      if (local) {
        const path = decodeURIComponent(new URL(src).pathname.slice(1))
        const { data, type } = await call('image:read', path)
        url = URL.createObjectURL(new Blob([data as BlobPart], { type }))
        link.download = path.split(/[\\/]/).pop()!
      }
      if (save) {
        link.href = url
        link.click()
        return
      }
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.src = url
      await img.decode()
      const canvas = new OffscreenCanvas(img.naturalWidth, img.naturalHeight)
      canvas.getContext('2d')!.drawImage(img, 0, 0)
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': await canvas.convertToBlob() })])
      ui.toast('已复制图片', 'success')
    } catch {
      ui.toast(save ? '下载图片失败' : '复制图片失败', 'error')
    } finally {
      if (local) URL.revokeObjectURL(url)
    }
  }

  function close() {
    onPointerUp()
    diagram = null
    const target = previousFocus
    previousFocus = null
    if (target) void tick().then(() => target.focus({ preventScroll: true }))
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

{#snippet zoomControls()}
  <button class="tool" aria-label="缩小" use:tooltip={{ text: '缩小', keys: '-' }} onclick={() => zoomAt(0.8)}>
    <Icon name="minus" size={15} />
  </button>
  <button class="zoom" aria-label="实际大小" use:tooltip={{ text: '实际大小（1:1）', keys: '1' }} onclick={() => actualSize()}>
    {Math.round(zoom * 100)}%
  </button>
  <button class="tool" aria-label="放大" use:tooltip={{ text: '放大', keys: '+' }} onclick={() => zoomAt(1.25)}>
    <Icon name="plus" size={15} />
  </button>
{/snippet}

{#if diagram}
  <div class="overlay" class:picture={!diagram.svg} transition:fade={{ duration: motion(140) }}>
    <div class="viewer material" class:viewer-instruments={!!diagram.svg} role="dialog" aria-label={diagram.svg ? '查看图表' : '查看图片'} transition:zoomIn={{ start: 0.96, duration: motion(170) }}>
      <header>
        <span class="title">
          {#if diagram.svg}<Icon name="layers" size={17} />{/if}
          {diagram.title}
        </span>
        <span class="hint">{diagram.svg ? 'Ctrl+滚轮缩放 · 滚轮或拖动平移 · 双击切换 1:1 / 适应' : `${diagram.width} × ${diagram.height}`}</span>
        <div class="tools" class:instrument-bank={!!diagram.svg} role="group" aria-label={diagram.svg ? '图表工具' : '图片工具'}>
          {#if diagram.svg}
            {@render zoomControls()}
            <button class="tool" aria-label="适应窗口" use:tooltip={{ text: '适应窗口', keys: '0' }} onclick={fit}>
              <Icon name="fit-width" size={15} />
            </button>
          {:else}
            <button class="tool" aria-label="复制图片" use:tooltip={{ text: '复制图片' }} onclick={() => pictureAction(false)}>
              <Icon name="copy" size={17} />
            </button>
            <button class="tool" aria-label="下载图片" use:tooltip={{ text: '下载图片' }} onclick={() => pictureAction(true)}>
              <Icon name="download" size={18} />
            </button>
          {/if}
          <span class="sep"></span>
          {#if diagram.svg}<button class="text-btn" onclick={copySvg}>复制 SVG</button>{/if}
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
          src={diagram.src}
          alt={diagram.title}
          draggable="false"
          style:width="{diagram.width * (diagram.svg ? zoom : 1)}px"
          style:height="{diagram.height * (diagram.svg ? zoom : 1)}px"
          style:transform="translate({x}px, {y}px) scale({diagram.svg ? 1 : zoom})"
        />
      </div>
      {#if !diagram.svg}
        <div class="zoom-bar">{@render zoomControls()}</div>
      {/if}
    </div>
  </div>
{/if}

<style>
  .overlay {
    -webkit-app-region: no-drag;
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

  @media (max-width: 540px) {
    .viewer { width: calc(100vw - 16px); height: calc(100vh - 20px); }
    header { height: auto; min-height: 44px; padding: 6px; flex-wrap: wrap; gap: 4px; }
    .hint { display: none; }
    .tools { margin-inline-start: auto; }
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

  .picture {
    background: rgba(18, 17, 28, 0.9);
  }

  .picture .viewer {
    width: 100%;
    height: 100%;
    background: transparent;
    border-radius: 0;
    --text-primary: white;
    --text-bright: white;
    --text-secondary: #eeeef6;
    --text-tertiary: #bbbaca;
    --bg-hover: #ffffff24;
  }

  .picture header {
    border: none;
    padding-right: calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw) + 12px);
    padding-left: calc(env(titlebar-area-x, 0px) + 16px);
  }

  .picture .tool {
    -webkit-app-region: no-drag;
    width: 36px;
    height: 36px;
    cursor: pointer;
    border-radius: 9px;
  }

  .picture .tool:active {
    background: #ffffff38;
  }

  .picture .tool:last-child:hover {
    background: #b33445;
    color: white;
  }

  .picture .sep {
    background: #ffffff38;
  }

  .zoom-bar {
    display: flex;
    align-self: center;
    align-items: center;
    padding: 4px 6px;
    margin-bottom: 10px;
    background: #1c1b2bee;
    border: 1px solid #ffffff24;
    border-radius: 13px;
    box-shadow: 0 4px 16px #0003;
  }

  .picture .tools {
    flex: none;
  }

  .picture .title {
    max-width: 40vw;
    overflow: hidden;
    white-space: nowrap;
  }

  .picture .stage {
    background: transparent;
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
