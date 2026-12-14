<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { call, errorMessage } from '../lib/api'
  import { tooltip } from '../lib/tooltip'
  import { nextZoomLevel, registerViewerZoom, wheelZoom, type ZoomStep } from '../lib/viewer-zoom'
  import { openLink } from '../state/actions'
  import { tabs, type TabMeta } from '../state/tabs.svelte'
  import { ui } from '../state/ui.svelte'
  import '../styles/viewer-controls.css'
  import TreeGlyph from './TreeGlyph.svelte'
  import Icon from './Icon.svelte'

  /**
   * HTML viewer plugin: an .html file shown as a page. It runs in a sandboxed
   * frame on its own `xxpang-html://` origin (no access to the app, no
   * network, files from its own folder only), so its scripts stay inside.
   */
  let { tab, active }: { tab: TabMeta; active: boolean } = $props()

  const path = untrack(() => (tab.viewer?.type === 'html' ? tab.viewer.path : ''))
  let base = $state<string | null>(null)
  let revision = $state(0)
  let failure = $state<string | null>(null)
  let loaded = $state(false)
  // Keep the live page (scroll, form input and slides) when merely switching
  // tabs. Refresh explicitly for linked resources, or automatically for a
  // changed source document.
  let lastFile: { mtimeMs: number; size: number } | null = null
  let opening = false
  let loadTicket = 0
  let wasHidden = false

  const src = $derived(base ? `${base}?v=${revision}` : null)

  async function load(checkChanges = false) {
    // A tab activation must not cancel an explicit refresh already underway.
    if (checkChanges && opening) return
    const ticket = ++loadTicket
    failure = null
    try {
      // The page may already be interactive before the iframe load event.
      // Compare the file identity, not the completion of embedded resources.
      if (checkChanges && lastFile && base) {
        const stat = await call('fs:stat', path)
        if (ticket !== loadTicket || (stat.mtimeMs === lastFile?.mtimeMs && stat.size === lastFile?.size)) return
      }
      opening = true
      loaded = false
      const page = await call('html:open', path)
      if (ticket !== loadTicket) return
      lastFile = { mtimeMs: page.mtimeMs, size: page.size }
      base = page.url
      revision++
      if (page.title) tabs.updateViewer(tab.id, { title: page.title })
    } catch (error) {
      if (ticket !== loadTicket) return
      lastFile = null
      failure = (error as { code?: string })?.code === 'ENOENT' ? '找不到这个文件，它可能已被移动或删除。' : errorMessage(error)
    } finally {
      if (ticket === loadTicket) opening = false
    }
  }

  let frame: HTMLIFrameElement | undefined = $state()

  // ── Zoom: asked for by the page (Ctrl+wheel, Ctrl+= / - / 0), the buttons
  // or the zoom commands; applied inside the page by its script. ──────────
  const ZOOM_KEY = 'xxpang.htmlZoom'
  function savedZooms(): Record<string, number> {
    try {
      return JSON.parse(localStorage.getItem(ZOOM_KEY) ?? '{}') as Record<string, number>
    } catch {
      return {}
    }
  }
  let zoom = $state(untrack(() => savedZooms()[path.toLowerCase()] ?? 1))
  const percent = $derived(`${Math.round(zoom * 100)}%`)

  function rememberZoom(value: number) {
    try {
      const all = savedZooms()
      delete all[path.toLowerCase()]
      if (Math.abs(value - 1) > 1e-3) all[path.toLowerCase()] = value
      // Keep the most recent 200 files.
      const entries = Object.entries(all).slice(-200)
      localStorage.setItem(ZOOM_KEY, JSON.stringify(Object.fromEntries(entries)))
    } catch {
      // Remembering the zoom is a convenience only.
    }
  }

  /**
   * Sets the zoom. The frame is scaled (like browser zoom), so the page only
   * sees a smaller or larger viewport; it is told where the pointer was
   * (x, y in its own coordinates) so it can keep that content in place.
   */
  function applyZoom(value: number, x?: number, y?: number) {
    const from = zoom
    zoom = Math.round(value * 1000) / 1000
    if (zoom !== from) frame?.contentWindow?.postMessage({ xxpangZoomed: { from, to: zoom, x, y } }, '*')
    rememberZoom(zoom)
  }

  function stepZoom(step: ZoomStep) {
    applyZoom(step === 'reset' ? 1 : nextZoomLevel(zoom, step))
  }

  onMount(() => {
    void load()
    // Web links clicked in the page (see LINK_SHIM in main/html-viewer.ts):
    // accepted only from this tab's own frame, and only web or mail links.
    const onMessage = (event: MessageEvent) => {
      if (!frame || event.source !== frame.contentWindow) return
      const data = event.data as { xxpangOpenLink?: unknown; xxpangZoom?: { wheel?: unknown; x?: unknown; y?: unknown; step?: unknown } } | null
      const url = data?.xxpangOpenLink
      if (typeof url === 'string' && /^(https?:\/\/|mailto:)/i.test(url)) void openLink(url)
      const ask = data?.xxpangZoom
      if (ask && typeof ask.wheel === 'number' && Number.isFinite(ask.wheel)) {
        const x = typeof ask.x === 'number' ? ask.x : undefined
        const y = typeof ask.y === 'number' ? ask.y : undefined
        applyZoom(wheelZoom(zoom, ask.wheel), x, y)
      } else if (ask && (ask.step === 'in' || ask.step === 'out' || ask.step === 'reset')) {
        stepZoom(ask.step)
      }
    }
    window.addEventListener('message', onMessage)
    const unregister = registerViewerZoom(tab.id, stepZoom)
    return () => {
      window.removeEventListener('message', onMessage)
      unregister()
    }
  })

  // Coming back to the tab (e.g. after editing the source) shows the saved file.
  $effect(() => {
    if (!active) {
      wasHidden = true
      return
    }
    if (wasHidden) {
      wasHidden = false
      untrack(() => void load(true))
    }
  })

  function editSource() {
    void tabs.openPath(path, { asText: true })
  }

  function reveal() {
    call('shell:reveal', path).catch((error) => ui.toast(errorMessage(error), 'error'))
  }
</script>

<div class="html viewer-instruments" class:hidden={!active}>
  <div class="bar">
    <span class="title-icon"><TreeGlyph mark="html" size={21} /></span>
    <span class="title" title={path}>{tab.title}</span>
    <span class="chip" use:tooltip={{ text: '只读显示，不会修改文件' }}>只读</span>
    <span class="chip safe" use:tooltip={{ text: '页面脚本只在此标签页内运行，不能联网，也碰不到其他文件' }}>沙箱</span>
    <span class="spacer"></span>
    <div class="instrument-bank zoom-group" role="group" aria-label="缩放">
      <button class="tool" aria-label="缩小" disabled={zoom <= 0.3} use:tooltip={{ text: '缩小', keys: 'Ctrl+滚轮 / Ctrl+-' }} onclick={() => stepZoom('out')}>
        <Icon name="minus" size={15} />
      </button>
      <button
        class="percent"
        class:changed={zoom !== 1}
        aria-label={zoom !== 1 ? `缩放 ${percent}，点击恢复 100%` : '缩放 100%'}
        use:tooltip={{ text: zoom !== 1 ? '恢复 100%' : '当前为 100%', keys: 'Ctrl+0' }}
        onclick={() => stepZoom('reset')}>{percent}</button
      >
      <button class="tool" aria-label="放大" disabled={zoom >= 3} use:tooltip={{ text: '放大', keys: 'Ctrl+滚轮 / Ctrl+=' }} onclick={() => stepZoom('in')}>
        <Icon name="plus" size={15} />
      </button>
    </div>
    <span class="bar-sep"></span>
    <button class="tool" aria-label="刷新" use:tooltip={{ text: '刷新（重新读取文件）' }} onclick={() => void load()}>
      <Icon name="reload" size={15} />
    </button>
    <button class="tool" aria-label="在文件夹中显示" use:tooltip={{ text: '在文件夹中显示' }} onclick={reveal}>
      <Icon name="folder" size={15} />
    </button>
    <button class="edit" aria-label="编辑源码" onclick={editSource} use:tooltip={{ text: '在 xxpang 里以文本打开这个文件' }}>
      <Icon name="code" size={14} />
      <span>编辑源码</span>
    </button>
  </div>

  <div class="stage">
    {#if failure}
      <div class="state error instrument-empty">
        <TreeGlyph mark="html" size={38} />
        <strong>无法显示这个 HTML 文件</strong>
        <span>{failure}</span>
        <button class="btn" onclick={editSource}>以文本打开</button>
      </div>
    {:else if src}
      <!-- No allow-same-origin: the page gets an opaque origin of its own. -->
      <iframe
        bind:this={frame}
        title={tab.title}
        {src}
        sandbox="allow-scripts allow-modals"
        referrerpolicy="no-referrer"
        style:width="{100 / zoom}%"
        style:height="{100 / zoom}%"
        style:transform={zoom === 1 ? null : `scale(${zoom})`}
        onload={() => (loaded = true)}
      ></iframe>
      {#if !loaded}<div class="state">正在打开…</div>{/if}
    {:else}
      <div class="state">正在打开…</div>
    {/if}
  </div>
</div>

<style>
  .html {
    container: htmlview / inline-size;
    position: absolute;
    inset: 0;
    z-index: 2;
    display: flex;
    flex-direction: column;
    contain: strict;
    background: var(--bg-primary);
  }

  .html.hidden {
    visibility: hidden;
    pointer-events: none;
  }

  .bar {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: none;
    height: 42px;
    padding: 0 8px 0 14px;
    border-bottom: 1px solid var(--separator);
    background: var(--bg-toolbar);
  }

  .title-icon {
    display: grid;
    color: var(--text-accent);
  }

  .title {
    min-width: 0;
    overflow: hidden;
    font-size: 12.5px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-primary);
  }

  .chip {
    flex: none;
    padding: 0 7px;
    border-radius: 5px;
    font-size: 10.5px;
    font-weight: 600;
    line-height: 18px;
    color: var(--text-secondary);
    background: var(--bg-active);
  }

  .chip.safe {
    color: var(--text-secondary);
    background: transparent;
    border: 1px solid var(--instrument-rule);
  }

  .spacer {
    flex: 1;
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

  .tool:hover {
    color: var(--text-primary);
    background: var(--bg-hover);
  }

  .edit {
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
    height: 26px;
    margin-left: 4px;
    padding: 0 11px;
    border: none;
    border-radius: 7px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-primary);
    background: var(--instrument-paper);
    border: 1px solid var(--border-control);
  }

  .edit:hover {
    background: var(--instrument-wash);
  }

  @container htmlview (max-width: 600px) {
    .edit {
      padding: 0 7px;
    }

    .edit span {
      display: none;
    }
  }

  @container htmlview (max-width: 420px) {
    .bar {
      gap: 4px;
      padding-inline: 6px;
    }

    .chip {
      display: none;
    }
  }

  .stage {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
    background: #ffffff;
  }

  /* Zoom scales the frame from its top-left corner (width/height 100% ÷ zoom). */
  iframe {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    border: none;
    background: #ffffff;
    transform-origin: 0 0;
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
    max-width: 440px;
    text-align: center;
    color: var(--text-secondary);
  }

  .zoom-group {
    display: flex;
    align-items: center;
    gap: 1px;
  }

  .tool:disabled {
    opacity: 0.4;
    pointer-events: none;
  }

  .percent {
    min-width: 46px;
    height: 24px;
    padding: 0 4px;
    border: none;
    border-radius: 6px;
    font: inherit;
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
    background: transparent;
  }

  .percent:hover {
    color: var(--text-primary);
    background: var(--bg-hover);
  }

  .percent.changed {
    color: var(--accent);
  }

  .bar-sep {
    width: 1px;
    height: 16px;
    margin: 0 4px;
    background: var(--border-subtle);
  }
</style>
