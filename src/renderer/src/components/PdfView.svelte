<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { fly } from 'svelte/transition'
  import { call, errorMessage } from '../lib/api'
  import { motion } from '../lib/motion'
  import { tooltip } from '../lib/tooltip'
  import { registerViewerZoom } from '../lib/viewer-zoom'
  import { pdfPosition, rememberPdfPosition } from '../lib/web'
  import { neutralizeDiagonalWatermarks } from '../lib/pdf-selection'
  import { selectedPdfExcerpt, type PdfExcerpt } from '../lib/pdf-excerpt'
  import { chooseExcerptTarget } from '../state/pdf-excerpt'
  import { openLink } from '../state/actions'
  import type { TabMeta } from '../state/tabs.svelte'
  import '../styles/viewer-controls.css'
  import TreeGlyph from './TreeGlyph.svelte'
  import Icon from './Icon.svelte'

  let { tab, active }: { tab: TabMeta; active: boolean } = $props()

  // A PDF tab always shows the same file.
  const path = untrack(() => (tab.viewer?.type === 'pdf' ? tab.viewer.path : ''))
  const ASSETS = 'xxpang-asset://pdfjs/'
  const ZOOM_STEP = 1.25

  let container: HTMLDivElement
  let viewerEl: HTMLDivElement
  // pdf.js objects (typed loosely: the viewer module is loaded on demand).
  let viewer: any = null
  let eventBus: any = null
  let documentProxy: any = null
  // pdf.js 6 frees a document through its loading task (the document has no destroy()).
  let loadingTask: { destroy(): Promise<void> } | null = null

  let excerpt = $state.raw<PdfExcerpt | null>(null)
  function trackSelection() {
    excerpt = active && viewerEl ? selectedPdfExcerpt(viewerEl, window.getSelection()) : null
  }
  onMount(() => {
    document.addEventListener('selectionchange', trackSelection)
    return () => document.removeEventListener('selectionchange', trackSelection)
  })
  let status = $state<'loading' | 'ready' | 'error'>('loading')
  let failure = $state('')
  let page = $state(1)
  let pages = $state(0)
  let scale = $state(1)
  let scaleValue = $state('page-width')
  let pageDraft = $state('1')

  let findOpen = $state(false)
  let query = $state('')
  let findInput: HTMLInputElement | undefined = $state()
  let matches = $state<{ current: number; total: number } | null>(null)
  let findState = $state<'idle' | 'found' | 'missing' | 'wrapped' | 'pending'>('idle')
  let fittedWidth = 0
  let pendingResize = false
  let resizeTimer: ReturnType<typeof setTimeout> | null = null

  function refitIfNeeded() {
    if (resizeTimer) {
      clearTimeout(resizeTimer)
      resizeTimer = null
    }
    if (!viewer || status !== 'ready' || !container) return
    if (!Number.isNaN(Number(viewer.currentScaleValue))) return
    const width = container.clientWidth
    if (width <= 0 || Math.abs(width - fittedWidth) < 1) return
    fittedWidth = width
    viewer.currentScaleValue = viewer.currentScaleValue
  }

  const fitWidth = $derived(scaleValue === 'page-width')

  function describe(error: unknown): string {
    const name = (error as { name?: string })?.name
    if (name === 'PasswordException') return '这个 PDF 设有密码，暂时无法打开。'
    if (name === 'InvalidPDFException') return '文件不是有效的 PDF，或者已经损坏。'
    if (name === 'MissingPDFException' || (error as { code?: string })?.code === 'ENOENT') return '找不到这个文件，它可能已被移动或删除。'
    return errorMessage(error)
  }

  // Ctrl+= / Ctrl+- / Ctrl+Alt+0 zoom this PDF (not the editor's font) while it is in front.
  onMount(() =>
    registerViewerZoom(tab.id, (step) => {
      if (!viewer) return
      if (step === 'reset') viewer.currentScaleValue = 'page-width'
      else zoom(step === 'in' ? ZOOM_STEP : 1 / ZOOM_STEP)
    })
  )

  onMount(() => {
    let destroyed = false
    let saveTimer: ReturnType<typeof setTimeout> | null = null
    const savePosition = () => {
      if (saveTimer) clearTimeout(saveTimer)
      saveTimer = setTimeout(() => rememberPdfPosition(path, { page, scale: scaleValue }), 400)
    }

    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist')
        // pdf_viewer.mjs reads the core library from this global.
        ;(globalThis as { pdfjsLib?: unknown }).pdfjsLib = pdfjs
        const [{ default: workerUrl }, viewerModule] = await Promise.all([
          import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
          import('pdfjs-dist/web/pdf_viewer.mjs'),
          import('pdfjs-dist/web/pdf_viewer.css')
        ])
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
        if (destroyed) return

        const { EventBus, PDFLinkService, PDFFindController, PDFViewer } = viewerModule
        eventBus = new EventBus()
        const linkService = new PDFLinkService({ eventBus })
        const findController = new PDFFindController({ eventBus, linkService })
        viewer = new PDFViewer({
          container,
          viewer: viewerEl,
          eventBus,
          linkService,
          findController,
          removePageBorders: true,
          textLayerMode: 1,
          // Disable pdf.js 6's DrawLayer SVG selection boxes: range.getClientRects()
          // draws giant axis-aligned rectangles over rotated/scaled runs. Native
          // ::selection highlights follow each text run cleanly.
          enableSelectionRendering: false
        })
        linkService.setViewer(viewer)

        eventBus.on('textlayerrendered', (event: { source?: { textLayer?: { div?: HTMLElement } } }) => {
          neutralizeDiagonalWatermarks(event.source?.textLayer?.div)
        })

        const saved = pdfPosition(path)
        const wantedPage = tab.viewer?.type === 'pdf' ? tab.viewer.page : undefined
        eventBus.on('pagesinit', () => {
          fittedWidth = container?.clientWidth ?? 0
          viewer.currentScaleValue = saved?.scale ?? 'page-width'
          const target = wantedPage ?? saved?.page
          if (target && target >= 1 && target <= viewer.pagesCount) viewer.currentPageNumber = target
        })
        eventBus.on('pagechanging', (event: { pageNumber: number }) => {
          page = event.pageNumber
          pageDraft = String(event.pageNumber)
          savePosition()
        })
        eventBus.on('scalechanging', (event: { scale: number; presetValue?: string }) => {
          scale = event.scale
          scaleValue = event.presetValue ?? String(event.scale)
          if (event.presetValue && Number.isNaN(Number(event.presetValue))) {
            fittedWidth = container?.clientWidth ?? fittedWidth
          }
          savePosition()
        })
        eventBus.on('updatefindmatchescount', (event: { matchesCount: { current: number; total: number } }) => {
          matches = event.matchesCount
        })
        eventBus.on(
          'updatefindcontrolstate',
          (event: { state: number; matchesCount?: { current: number; total: number } }) => {
            findState = (['found', 'missing', 'wrapped', 'pending'] as const)[event.state] ?? 'idle'
            if (event.matchesCount) matches = event.matchesCount
          }
        )

        const data = await call('pdf:read', path)
        if (destroyed) return
        const task = pdfjs.getDocument({
          data,
          cMapUrl: `${ASSETS}cmaps/`,
          cMapPacked: true,
          standardFontDataUrl: `${ASSETS}standard_fonts/`,
          wasmUrl: `${ASSETS}wasm/`,
          iccUrl: `${ASSETS}iccs/`,
          useSystemFonts: true
        })
        loadingTask = task
        documentProxy = await task.promise
        if (destroyed) return
        pages = documentProxy.numPages
        viewer.setDocument(documentProxy)
        linkService.setDocument(documentProxy)
        status = 'ready'
      } catch (error) {
        if (destroyed) return
        failure = describe(error)
        status = 'error'
      }
    })()

    // Fit-to-width follows the window size; skip work while hidden and debounce
    // while dragging so pdf.js does not re-render pages on every resize frame.
    const resize = new ResizeObserver(([entry]) => {
      if (!viewer || status !== 'ready' || !Number.isNaN(Number(viewer.currentScaleValue))) return
      if (!active) {
        pendingResize = true
        if (resizeTimer) {
          clearTimeout(resizeTimer)
          resizeTimer = null
        }
        return
      }
      const width = entry.contentRect.width
      if (width <= 0 || Math.abs(width - fittedWidth) < 1) return
      if (resizeTimer) clearTimeout(resizeTimer)
      resizeTimer = setTimeout(refitIfNeeded, 100)
    })
    resize.observe(container)

    return () => {
      destroyed = true
      resize.disconnect()
      if (resizeTimer) {
        clearTimeout(resizeTimer)
        resizeTimer = null
      }
      if (saveTimer) clearTimeout(saveTimer)
      if (status === 'ready') rememberPdfPosition(path, { page, scale: scaleValue })
      viewer?.cleanup?.()
      // Also cancels a document still loading; the teardown never throws.
      void loadingTask?.destroy().catch(() => undefined)
    }
  })

  // Apply any deferred resize once the PDF tab comes back to the front.
  $effect(() => {
    if (active && status === 'ready' && pendingResize) {
      pendingResize = false
      untrack(() => refitIfNeeded())
    }
  })

  /** A link asked for a page of this already open PDF. */
  $effect(() => {
    const wanted = tab.viewer?.type === 'pdf' ? tab.viewer.page : undefined
    if (viewer && status === 'ready' && wanted && wanted <= pages && wanted !== untrack(() => page)) viewer.currentPageNumber = wanted
  })

  function goTo(event: SubmitEvent) {
    event.preventDefault()
    const target = Math.round(Number(pageDraft))
    if (viewer && target >= 1 && target <= pages) viewer.currentPageNumber = target
    else pageDraft = String(page)
  }

  function zoom(factor: number) {
    viewer?.updateScale({ scaleFactor: factor })
  }

  function toggleFit() {
    if (viewer) viewer.currentScaleValue = fitWidth ? 'page-actual' : 'page-width'
  }

  /** Ctrl+wheel zooms around the pointer at once; pages sharpen when it stops. */
  function onWheel(event: WheelEvent) {
    if (!viewer || !(event.ctrlKey || event.metaKey)) return
    event.preventDefault()
    const factor = Math.exp(-event.deltaY / (event.deltaMode === 1 ? 10 : 300))
    viewer.updateScale({ drawingDelay: 400, scaleFactor: factor, origin: [event.clientX, event.clientY] })
  }

  /** Web links inside the PDF open in a tab or the browser, never in the app window. */
  function onClick(event: MouseEvent) {
    const link = (event.target as HTMLElement).closest?.('a[href]') as HTMLAnchorElement | null
    if (!link) return
    const href = link.getAttribute('href') ?? ''
    if (!/^(https?:|mailto:)/i.test(href)) return
    event.preventDefault()
    event.stopPropagation()
    // PDF and Markdown links honor the same browser preference and Shift override.
    void openLink(href, event.shiftKey)
  }

  function dispatchFind(type: '' | 'again', findPrevious = false) {
    eventBus?.dispatch('find', {
      source: null,
      type,
      query,
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious,
      matchDiacritics: false
    })
  }

  async function openFind() {
    findOpen = true
    await tick()
    findInput?.select()
  }

  function closeFind() {
    findOpen = false
    matches = null
    findState = 'idle'
    eventBus?.dispatch('findbarclose', { source: null })
  }

  function onFindKey(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault()
      dispatchFind('again', event.shiftKey)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      closeFind()
    }
  }

  /** Ctrl+F while this PDF is the active tab. */
  function onWindowKey(event: KeyboardEvent) {
    if (!active || status !== 'ready') return
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'f') {
      event.preventDefault()
      event.stopPropagation()
      void openFind()
    }
  }

  const percent = $derived(`${Math.round(scale * 100)}%`)
</script>

<svelte:window onkeydowncapture={onWindowKey} />

<div class="pdf viewer-instruments" class:hidden={!active}>
  <div class="bar">
    <div class="group instrument-bank" role="group" aria-label="翻页">
      <button class="tool" aria-label="上一页" disabled={page <= 1} use:tooltip={{ text: '上一页' }} onclick={() => viewer?.previousPage()}>
        <Icon name="chevron-left" size={15} />
      </button>
      <form class="page" onsubmit={goTo}>
        <input aria-label="页码" bind:value={pageDraft} inputmode="numeric" onfocus={(e) => e.currentTarget.select()} onblur={() => (pageDraft = String(page))} />
        <span>/ {pages || '–'}</span>
      </form>
      <button class="tool" aria-label="下一页" disabled={page >= pages} use:tooltip={{ text: '下一页' }} onclick={() => viewer?.nextPage()}>
        <Icon name="chevron" size={15} />
      </button>
    </div>

    <div class="title" title={path}><TreeGlyph mark="pdf" size={21} /><span>{tab.title}</span></div>

    <div class="group instrument-bank" role="group" aria-label="文档工具">
      <button class="tool" aria-label="摘录到笔记" disabled={!excerpt} use:tooltip={{ text: '摘录到笔记：请先在同一页选中文字' }}
        onmousedown={(event) => event.preventDefault()}
        onclick={() => { if (excerpt) chooseExcerptTarget(path, excerpt) }}>
        <Icon name="quote" size={15} />
      </button>
      <button class="tool" class:on={findOpen} aria-label="查找" aria-pressed={findOpen} use:tooltip={{ text: '查找', keys: 'Ctrl+F' }} onclick={() => (findOpen ? closeFind() : openFind())}>
        <Icon name="search" size={15} />
      </button>
      <span class="sep"></span>
      <button class="tool" aria-label="缩小" use:tooltip={{ text: '缩小', keys: 'Ctrl+滚轮' }} onclick={() => zoom(1 / ZOOM_STEP)}>
        <Icon name="minus" size={15} />
      </button>
      <button class="zoom" aria-label={fitWidth ? '切换到原始大小' : '切换到适应宽度'} use:tooltip={{ text: fitWidth ? '切换到原始大小' : '切换到适应宽度' }} onclick={toggleFit}>
        {percent}
      </button>
      <button class="tool" aria-label="放大" use:tooltip={{ text: '放大', keys: 'Ctrl+滚轮' }} onclick={() => zoom(ZOOM_STEP)}>
        <Icon name="plus" size={15} />
      </button>
      <button class="tool" class:on={fitWidth} aria-label="适应宽度" aria-pressed={fitWidth} use:tooltip={{ text: '适应宽度' }} onclick={() => viewer && (viewer.currentScaleValue = 'page-width')}>
        <Icon name="fit-width" size={15} />
      </button>
    </div>

    {#if findOpen}
      <div class="find material" transition:fly={{ y: -6, duration: motion(140) }}>
        <Icon name="search" size={13} />
        <input
          bind:this={findInput}
          bind:value={query}
          aria-label="在 PDF 中查找"
          placeholder="在 PDF 中查找"
          spellcheck="false"
          oninput={() => dispatchFind('')}
          onkeydown={onFindKey}
        />
        <span class="count" class:missing={findState === 'missing' && query}>
          {#if !query}{''}{:else if findState === 'missing'}无结果{:else if matches && matches.total}{matches.current} / {matches.total}{:else}…{/if}
        </span>
        <button class="tool small" aria-label="上一处" disabled={!query} onclick={() => dispatchFind('again', true)}>
          <Icon name="chevron-up" size={13} />
        </button>
        <button class="tool small" aria-label="下一处" disabled={!query} onclick={() => dispatchFind('again')}>
          <Icon name="chevron-down" size={13} />
        </button>
        <button class="tool small" aria-label="关闭查找" onclick={closeFind}>
          <Icon name="x" size={12} />
        </button>
      </div>
    {/if}
  </div>

  <div class="stage">
    <!-- pdf.js requires an absolutely positioned scroll container. -->
    <div class="container" bind:this={container} onwheel={onWheel} onclickcapture={onClick} role="document">
      <div class="pdfViewer" bind:this={viewerEl}></div>
    </div>
    {#if status === 'loading'}
      <div class="state">正在打开 PDF…</div>
    {:else if status === 'error'}
      <div class="state error instrument-empty">
        <TreeGlyph mark="pdf" size={38} />
        <strong>无法打开这个 PDF</strong>
        <span>{failure}</span>
      </div>
    {/if}
  </div>
</div>

<style>
  .pdf {
    container: pdfview / inline-size;
    position: absolute;
    inset: 0;
    z-index: 2;
    display: flex;
    flex-direction: column;
    contain: strict;
    background: var(--bg-primary);
  }

  .pdf.hidden {
    visibility: hidden;
    pointer-events: none;
  }

  .bar {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex: none;
    height: 42px;
    padding: 0 8px;
    border-bottom: 1px solid var(--separator);
    background: var(--bg-toolbar);
  }

  .group {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
  }

  .title {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 12.5px;
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-secondary);
  }

  .title span { overflow: hidden; text-overflow: ellipsis; }

  /* React to the actual pane, not the window. Keep every command reachable
     when the file tree and outline share a small window. */
  @container pdfview (max-width: 480px) {
    .bar { flex-wrap: wrap; height: auto; min-height: 42px; justify-content: flex-start; gap: 4px; padding-block: 3px; }
    .title { display: none; }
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

  .tool.small {
    width: 22px;
    height: 22px;
  }

  .tool:hover:not(:disabled) {
    color: var(--text-primary);
    background: var(--bg-hover);
  }

  .tool.on {
    color: var(--text-accent);
    background: var(--bg-hover);
  }

  .tool:disabled {
    opacity: 0.35;
  }

  .sep {
    width: 1px;
    height: 16px;
    margin: 0 4px;
    background: var(--separator);
  }

  .page {
    display: flex;
    align-items: center;
    gap: 5px;
    margin: 0 4px;
    font-size: 12.5px;
    color: var(--text-tertiary);
    font-variant-numeric: tabular-nums;
  }

  .page input {
    width: 38px;
    height: 22px;
    padding: 0 4px;
    border: none;
    border-radius: 5px;
    font-size: 12.5px;
    text-align: center;
    color: var(--text-primary);
    background: var(--bg-hover);
    outline: none;
  }

  .page input:focus {
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .zoom {
    min-width: 50px;
    height: 24px;
    padding: 0 6px;
    border: none;
    border-radius: 6px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--text-primary);
    background: transparent;
  }

  .zoom:hover {
    background: var(--bg-hover);
  }

  .find {
    position: absolute;
    top: calc(100% + 4px);
    right: 14px;
    z-index: 5;
    display: flex;
    align-items: center;
    gap: 4px;
    width: min(320px, calc(100% - 28px));
    height: 34px;
    padding: 0 6px 0 10px;
    border-radius: 9px;
    color: var(--text-tertiary);
  }

  .find input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    font-size: 12.5px;
    color: var(--text-primary);
    background: transparent;
  }

  .count {
    flex: none;
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
  }

  .count.missing {
    color: var(--danger);
  }

  .stage {
    position: relative;
    flex: 1;
    min-height: 0;
    /* A tray behind the pages, a shade off the document background. */
    background: color-mix(in srgb, var(--text-primary) 6%, var(--bg-primary));
  }

  .container {
    position: absolute;
    inset: 0;
    overflow: auto;
    outline: none;
  }

  .container :global(.pdfViewer) {
    padding: 16px 0 28px;
    user-select: none;
  }

  .container :global(.pdfViewer .page) {
    margin: 0 auto 14px;
    border-radius: 2px;
    user-select: none;
    box-shadow: 0 0 0 1px var(--border-subtle), var(--shadow-control);
  }

  /* Keep native text selection crisp and stop diagonal watermarks from hijacking drags. */
  .container :global(.pdfViewer .textLayer ::selection) {
    background: color-mix(in srgb, var(--accent) 32%, transparent);
    color: transparent;
  }

  .container :global(.pdfViewer .textLayer span.pdf-watermark) {
    pointer-events: none !important;
    user-select: none !important;
    -webkit-user-select: none !important;
  }

  .state {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-size: 13px;
    color: var(--text-tertiary);
    background: var(--bg-primary);
  }

  .state.error strong {
    font-size: 15px;
    color: var(--text-bright);
  }

  .state.error span {
    max-width: 420px;
    text-align: center;
    color: var(--text-secondary);
  }
</style>
