<script lang="ts">
  import { fade, scale } from 'svelte/transition'
  import { dropDirAt } from '../lib/drop'
  import { motion } from '../lib/motion'
  import { basename, relativeTo, samePath } from '../lib/paths'
  import { noteAt, importDir } from '../state/actions'
  import { app, RIBBON_WIDTH } from '../state/app.svelte'
  import { ui } from '../state/ui.svelte'
  import { workspace } from '../state/workspace.svelte'
  import TreeGlyph from './TreeGlyph.svelte'
  import type { FileMark } from '../lib/tree-glyph'

  /*
   * Shown while files are dragged over the window. App.svelte still opens
   * what is dropped; this only reflects the drag. Chromium fires
   * dragenter/dragleave for every element crossed, so a depth counter tells
   * when the pointer really leaves the window.
   *
   * With a workspace open, files from outside are copied into it. The sheet
   * then leaves the sidebar uncovered so a folder there can be the target;
   * ui.dropDir names the folder the copy would land in, and the sidebar
   * highlights it.
   */
  let depth = 0
  let visible = $state(false)
  let count = $state(0)
  let kinds = $state(new Set<string>())

  function hasFiles(event: DragEvent): boolean {
    return Boolean(event.dataTransfer?.types.includes('Files'))
  }

  /** Kinds guessed from MIME types (names are hidden until the drop). */
  function readKinds(event: DragEvent): Set<string> {
    const found = new Set<string>()
    for (const item of event.dataTransfer?.items ?? []) {
      if (item.kind !== 'file') continue
      const type = item.type.toLowerCase()
      if (type.startsWith('image/')) found.add('image')
      else if (type === 'application/pdf') found.add('pdf')
      else if (type === 'text/html') found.add('html')
      else if (type === 'text/csv' || type === 'application/json' || type === 'text/tab-separated-values') found.add('data')
      else if (type === 'text/markdown' || type === 'text/x-markdown' || type === 'text/plain') found.add('md')
    }
    return found
  }

  /*
   * Safety net: a drag that ends without a dragleave or drop (seen with
   * synthetic drags) would leave the sheet up forever. With no drag event
   * for a while, hide it; the next dragover brings it back.
   */
  const IDLE_MS = 3000
  let idleTimer: ReturnType<typeof setTimeout> | undefined

  function show(event: DragEvent) {
    clearTimeout(idleTimer)
    idleTimer = setTimeout(reset, IDLE_MS)
    if (visible) return
    visible = true
    const files = [...(event.dataTransfer?.items ?? [])].filter((item) => item.kind === 'file')
    count = files.length
    kinds = readKinds(event)
    // Decided once, when the drag enters: later dragover events may not list the files.
    imagesOnly = files.length > 0 && files.every((item) => item.type.startsWith('image/'))
  }

  function onDragEnter(event: DragEvent) {
    if (!hasFiles(event)) return
    depth += 1
    show(event)
    intoNote = imagesOnly && noteAt(event.clientX, event.clientY)
    pointer = { x: event.clientX, y: event.clientY }
  }

  function onDragLeave(event: DragEvent) {
    if (!hasFiles(event) || depth === 0) return
    depth -= 1
    if (depth === 0) reset()
  }

  /** Only pictures, over the note being edited: they will go into the note. */
  let intoNote = $state(false)
  let imagesOnly = false
  let pointer = $state({ x: 0, y: 0 })

  function onDragOver(event: DragEvent) {
    if (!hasFiles(event)) return
    if (depth === 0) depth = 1
    show(event)
    intoNote = imagesOnly && noteAt(event.clientX, event.clientY)
    pointer = { x: event.clientX, y: event.clientY }
    if (vault && !intoNote) ui.dropDir = importDir(dropDirAt(event.clientX, event.clientY))
    else if (intoNote) ui.dropDir = null
  }

  function reset() {
    clearTimeout(idleTimer)
    depth = 0
    visible = false
    intoNote = false
    imagesOnly = false
    ui.dropDir = null
  }

  const vault = $derived(Boolean(workspace.root) && app.settings.importOnDrop)
  const where = $derived.by(() => {
    const root = workspace.root
    const dir = ui.dropDir
    if (!root || !dir) return ''
    return samePath(dir, root) ? basename(root) : `${basename(root)} › ${relativeTo(root, dir).replace(/[\\/]+/g, ' › ')}`
  })

  const chips = $derived(
    [
      { id: 'md', label: '.md', hint: 'Markdown' },
      app.settings.pluginPdf && { id: 'pdf', label: '.pdf', hint: 'PDF 阅读器' },
      app.settings.pluginHtml && { id: 'html', label: '.html', hint: '网页查看器' },
      app.settings.pluginData && { id: 'data', label: '.csv .json', hint: '数据查看器' },
      { id: 'folder', label: '文件夹', hint: vault ? '切换为工作区' : '作为工作区打开' }
    ].filter((chip): chip is { id: string; label: string; hint: string } => Boolean(chip))
  )

  const markup: Record<string, FileMark | 'folder'> = { md: 'markdown', pdf: 'pdf', html: 'html', data: 'table', folder: 'folder' }

  // Folders (and .md on Windows) carry no MIME type, so they never light up.
  const lit = (id: string) => kinds.has(id)
</script>

<svelte:window
  ondragentercapture={onDragEnter}
  ondragleavecapture={onDragLeave}
  ondragovercapture={onDragOver}
  ondropcapture={reset}
  ondragend={reset}
  onblur={reset}
/>

{#if visible && intoNote}
  <!-- Pictures over the note: a small label at the pointer, the note stays visible. -->
  <div class="overlay into-note" aria-hidden="true">
    <div class="pill material" style:left="{pointer.x + 14}px" style:top="{pointer.y + 14}px">
      松开以把{count > 1 ? ` ${count} 张` : ''}图片插入笔记
    </div>
  </div>
{:else if visible}
  <div
    class="overlay"
    aria-hidden="true"
    style:left={vault ? (app.sidebarVisible ? `${RIBBON_WIDTH + Math.min(app.sidebarWidth, app.sidebarMaxWidth)}px` : `${RIBBON_WIDTH}px`) : '0'}
    transition:fade={{ duration: motion(120) }}
  >
    <div class="sheet material" transition:scale={{ start: 0.94, duration: motion(160) }}>
      <div class="zone">
        <div class="glyph">
          <svg viewBox="0 0 24 24" width="52" height="52" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
            <path d="M14 3H7.5A1.5 1.5 0 0 0 6 4.5v15A1.5 1.5 0 0 0 7.5 21h9a1.5 1.5 0 0 0 1.5-1.5V7z" />
            <path d="M14 3v4h4" />
            <path class="arrow" d="M12 10.5v6M9.5 14l2.5 2.5 2.5-2.5" />
          </svg>
        </div>
        {#if vault}
          <div class="title">松开以复制到 <span class="target">{where}</span></div>
          <div class="subtitle">
            {count > 1 ? `${count} 个项目 · ` : ''}原文件保持不变，副本在新标签页打开{app.sidebarVisible ? ' · 拖到左侧文件夹可换位置' : ''}
          </div>
        {:else}
          <div class="title">松开以打开{count > 1 ? ` ${count} 个项目` : ''}</div>
          <div class="subtitle">拖放到这里，在 xxpang 中打开文件或文件夹</div>
        {/if}
      </div>
      <div class="chips">
        {#each chips as chip (chip.id)}
          <div class="chip" class:lit={lit(chip.id)}>
            <TreeGlyph mark={markup[chip.id] ?? 'file'} />
            <span class="ext">{chip.label}</span>
            <span class="hint">{chip.hint}</span>
          </div>
        {/each}
      </div>
    </div>
  </div>
{/if}

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 95;
    display: grid;
    place-items: center;
    background: var(--overlay);
    /*
     * Catches the pointer itself, so drags reach the page even over the
     * toolbar's window-drag strip or an embedded <webview>.
     */
    -webkit-app-region: no-drag;
  }

  .sheet {
    display: flex;
    flex-direction: column;
    gap: 14px;
    width: min(520px, calc(100% - 20px));
    max-height: calc(100% - 20px);
    min-height: 0;
    overflow: auto;
    border: 1px solid var(--paper-control-edge);
    padding: 18px;
    border-radius: 14px;
  }

  .zone {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: clamp(12px, 4vh, 34px) 14px;
    border: 1.5px dashed color-mix(in srgb, var(--accent) 55%, transparent);
    border-radius: 10px;
    background: var(--accent-soft);
    text-align: center;
  }

  .glyph {
    color: var(--accent);
    margin-bottom: 14px;
  }

  .glyph svg {
    display: block;
  }

  .arrow {
    animation: bob 1.1s var(--ease) infinite alternate;
  }

  @keyframes bob {
    from {
      transform: translateY(-1.2px);
    }
    to {
      transform: translateY(1.2px);
    }
  }

  .title {
    font-size: 14px;
    font-weight: 600;
    color: var(--text-bright);
  }

  .target {
    color: var(--accent);
    overflow-wrap: anywhere;
  }

  .subtitle {
    margin-top: 6px;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .chips {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 76px), 1fr));
    gap: 10px;
  }

  .chip {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 12px 6px 10px;
    border-radius: 9px;
    text-align: center;
    background: var(--paper-control);
    box-shadow: inset 0 0 0 1px var(--paper-control-edge);
    transition:
      background-color var(--duration-fast) var(--ease),
      box-shadow var(--duration-fast) var(--ease);
  }

  .ext {
    font-size: 15px;
    font-weight: 500;
    color: var(--text-primary);
  }

  .hint {
    font-size: 11px;
    color: var(--text-secondary);
  }

  .chip.lit {
    background: var(--accent-soft);
    box-shadow: 0 0 0 1.5px var(--accent);
  }

  .chip.lit .ext {
    color: var(--accent);
  }

  .overlay.into-note {
    background: transparent;
  }

  .pill {
    position: fixed;
    padding: 6px 12px;
    border-radius: 999px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--text-primary);
    white-space: nowrap;
  }
</style>
