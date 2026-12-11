<script lang="ts">
  import { EditorView } from '@codemirror/view'
  import { onMount } from 'svelte'
  import { tabs } from '../state/tabs.svelte'
  import { linkTargetAt } from '../editor/live-preview'
  import { columnWidth, imageAt, resizeImage } from '../editor/images'
  import { formulaHighlightMenu, highlightMenu } from '../state/actions'
  import { activeMarkCounts, cleanActiveAnchors, openInWebTab, pluginEnabled } from '../state/plugins'
  import { ui, type MenuEntry } from '../state/ui.svelte'
  import { fade } from 'svelte/transition'
  import { SETTINGS_LIMITS } from '../../../shared/settings'
  import { motion } from '../lib/motion'
  import { app } from '../state/app.svelte'
  import BackToTop from './BackToTop.svelte'
  import { formulaMenu, formulaOf } from '../lib/math-copy'
  import { checkFormulas, formulaIssueEntries } from '../state/math-tools'
  import { copyAsWord } from '../state/word'

  let host: HTMLDivElement
  let scroller = $state<HTMLElement | null>(null)

  /** The copy choices for a rendered formula (LaTeX, Markdown, Word, image). */
  function showFormulaMenu(event: MouseEvent): boolean {
    const hit = formulaOf(event.target)
    if (!hit) return false
    event.preventDefault()
    // Problems and the automatic fix first, then the copy choices.
    const issues = tabs.view ? formulaIssueEntries(tabs.view, hit.element, hit.formula.tex) : []
    // Formulas without problems still offer checking the whole document.
    const check: MenuEntry[] = issues.length ? [] : ['separator', { label: '检查全文公式…', run: () => checkFormulas() }]
    const highlight = formulaHighlightMenu(hit.element, hit.formula.tex)
    ui.showMenu(event.clientX, event.clientY, [
      ...issues,
      ...highlight,
      ...(highlight.length ? ['separator' as const] : []),
      ...formulaMenu(hit.formula, hit.element, (message, kind) => ui.toast(message, kind)),
      ...check
    ])
    return true
  }

  /** Reading mode: a click on a formula offers to copy it. */
  function onClick(event: MouseEvent) {
    if (event.button !== 0 || tabs.active?.mode !== 'reading' || !tabs.active.markdown) return
    if (window.getSelection()?.isCollapsed === false) return
    showFormulaMenu(event)
  }

  /** Right-click: copy, and the web view plugin's open-or-search. */
  /** Right-click on a picture: preset widths of the text column, as Typora's zoom menu. */
  function imageMenu(view: EditorView, target: EventTarget | null): MenuEntry[] {
    const wrap = target instanceof Element ? target.closest<HTMLElement>('.cm-lp-image') : null
    const img = wrap?.querySelector('img')
    if (!wrap || !img) return []
    const found = imageAt(view.state, view.posAtDOM(wrap))
    if (!found) return []
    const column = columnWidth(wrap)
    const shown = img.getBoundingClientRect().width
    const fits = (img.naturalWidth || column) >= column
    const entries: MenuEntry[] = [
      ['1/4', 0.25],
      ['1/2', 0.5],
      ['3/4', 0.75],
      ['整栏', 1]
    ].map(([name, part]) => {
      const width = Math.round(column * Number(part))
      const current = Math.abs(shown - width) <= 8
      return {
        label: `${current ? '✓ ' : ''}图片宽度：${name}${name === '整栏' ? '宽' : ' 栏宽'}`,
        // A picture that already fills the column needs no width for it.
        run: () => resizeImage(view, wrap, part === 1 && fits ? null : width)
      }
    })
    if (found.width !== null) entries.push({ label: '图片还原默认大小', run: () => resizeImage(view, wrap, null) })
    return entries
  }

  function onContextMenu(event: MouseEvent) {
    const view = tabs.view
    if (!view) return
    if (showFormulaMenu(event)) return
    const pictures = tabs.active?.markdown ? imageMenu(view, event.target) : []
    const { from, to } = view.state.selection.main
    const selected = view.state.sliceDoc(from, to).trim()
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
    const link = pos === null ? null : linkTargetAt(view.state, pos)
    const target = selected || (link && /^https?:/i.test(link) ? link : '')
    const items: MenuEntry[] = [...pictures]
    if (selected && items.length) items.push('separator')
    if (selected) items.push({ label: '复制', hint: 'Ctrl+C', run: () => document.execCommand('copy') })
    if (selected && tabs.active?.markdown) items.push({ label: '复制为 Word 格式（公式可编辑）', hint: 'Ctrl+Shift+C', run: () => void copyAsWord() })
    const highlights = highlightMenu()
    if (highlights.length) {
      if (items.length) items.push('separator')
      items.push(...highlights)
    }
    if (target && pluginEnabled('webview')) {
      const short = target.length > 24 ? `${target.slice(0, 24)}…` : target
      items.push({ label: `在标签页中打开或搜索“${short.replace(/\s+/g, ' ')}”`, run: () => openInWebTab(target) })
    }
    if (tabs.active?.markdown && pluginEnabled('anchor')) {
      const counts = activeMarkCounts()
      if (counts.total > 0) {
        if (items.length) items.push('separator')
        items.push({ label: `清理 Markdown 锚点与注释（${counts.total} 处）`, run: () => cleanActiveAnchors() })
      }
    }
    if (!items.length) return
    event.preventDefault()
    ui.showMenu(event.clientX, event.clientY, items)
  }

  // ── Ctrl/Cmd + wheel: font size ──────────────────────────────────────────
  let hud = $state<string | null>(null)
  let hudTimer: ReturnType<typeof setTimeout> | null = null
  /** Wheel distance not yet turned into a step (touchpads send small deltas). */
  let wheelRest = 0
  const WHEEL_STEP = 100

  function zoomFont(event: WheelEvent, view: EditorView) {
    event.preventDefault()
    wheelRest += event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY
    const steps = Math.trunc(wheelRest / WHEEL_STEP)
    if (!steps) return
    wheelRest -= steps * WHEEL_STEP
    const [min, max] = SETTINGS_LIMITS.fontSize
    const size = Math.min(max, Math.max(min, app.settings.fontSize - steps))
    if (size !== app.settings.fontSize) {
      // Keep the line under the pointer where it is while the text resizes.
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }, false)
      const anchor = view.lineBlockAt(pos).from
      const top = view.coordsAtPos(anchor)?.top ?? event.clientY
      const margin = top - view.scrollDOM.getBoundingClientRect().top
      void app.updateSettings({ fontSize: size }, 400)
      requestAnimationFrame(() =>
        requestAnimationFrame(() =>
          view.dispatch({ effects: EditorView.scrollIntoView(anchor, { y: 'start', yMargin: Math.max(0, margin) }) })
        )
      )
    }
    hud = `字号 ${size} px${size === min ? '（最小）' : size === max ? '（最大）' : ''}`
    if (hudTimer) clearTimeout(hudTimer)
    hudTimer = setTimeout(() => (hud = null), 900)
  }

  // Smoke tests (unpackaged builds only) inspect the editor directly.
  $effect(() => {
    if (app.info.smoke && tabs.view) (window as { __xxpangView?: EditorView }).__xxpangView = tabs.view
  })

  onMount(() => {
    const view = new EditorView({ parent: host })
    tabs.attachView(view)
    scroller = view.scrollDOM
    const onWheel = (event: WheelEvent) => {
      if ((event.ctrlKey || event.metaKey) && tabs.active && !tabs.active.viewer) zoomFont(event, view)
    }
    host.addEventListener('wheel', onWheel, { passive: false })
    host.addEventListener('click', onClick)
    // Elsewhere, Ctrl+wheel must not zoom the whole window by accident.
    const guard = (event: WheelEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.defaultPrevented) event.preventDefault()
    }
    window.addEventListener('wheel', guard, { passive: false })
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        tabs.updateTopLine()
      })
    }
    view.scrollDOM.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      host.removeEventListener('wheel', onWheel)
      host.removeEventListener('click', onClick)
      window.removeEventListener('wheel', guard)
      if (hudTimer) clearTimeout(hudTimer)
      view.scrollDOM.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(frame)
      scroller = null
      tabs.detachView()
      view.destroy()
    }
  })
  const fileAlert = $derived(
    tabs.active && !tabs.active.viewer && (tabs.active.missing || tabs.active.conflict) ? tabs.active : null
  )
</script>

{#if fileAlert}
  <div class="file-banner" role="alert">
    <span class="file-banner-text">
      {#if fileAlert.missing}
        文件已在磁盘上删除，当前内容仍保留在标签页中。
      {:else}
        磁盘上的文件已被外部更改，保存前建议先重新加载或另存。
      {/if}
    </span>
    <div class="file-banner-actions">
      {#if fileAlert.conflict}
        <button type="button" class="banner-btn primary" onclick={() => void tabs.reloadFromDisk(fileAlert.id)}>重新加载</button>
        <button type="button" class="banner-btn" onclick={() => void tabs.save(fileAlert.id)}>覆盖保存…</button>
      {:else}
        <button type="button" class="banner-btn primary" onclick={() => void tabs.save(fileAlert.id, { saveAs: true })}>另存为…</button>
      {/if}
    </div>
  </div>
{/if}

<!-- Hidden with visibility, not display, so CodeMirror can keep measuring. -->
<div class="editor-host" class:hidden={!tabs.active || tabs.active.viewer} class:with-banner={Boolean(fileAlert)} bind:this={host} oncontextmenu={onContextMenu} role="presentation"></div>
{#if scroller && tabs.active && !tabs.active.viewer}<BackToTop {scroller} />{/if}
{#if hud}<div class="font-hud" role="status" transition:fade={{ duration: motion(120) }}>{hud}</div>{/if}

<style>
  /* Size indicator while Ctrl+wheel changes the font. */
  .font-hud {
    position: absolute;
    top: 18px;
    left: 50%;
    z-index: 6;
    padding: 6px 14px;
    border-radius: 999px;
    font-size: 12.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--text-primary);
    background: var(--bg-popover);
    backdrop-filter: blur(20px) saturate(1.6);
    box-shadow:
      0 0 0 0.5px var(--border-control),
      0 6px 18px -6px color-mix(in srgb, var(--accent) 40%, rgba(0, 0, 0, 0.3));
    transform: translateX(-50%);
    pointer-events: none;
  }

  .file-banner {
    position: absolute;
    inset: 0 0 auto 0;
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 36px;
    padding: 6px 16px;
    font-size: 12.5px;
    color: var(--text-primary);
    background: color-mix(in srgb, var(--warning) 16%, var(--bg-primary));
    border-bottom: 1px solid color-mix(in srgb, var(--warning) 35%, var(--separator));
  }

  .file-banner-text {
    min-width: 0;
    line-height: 1.4;
  }

  .file-banner-actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
  }

  .banner-btn {
    height: 24px;
    padding: 0 10px;
    border: none;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-primary);
    background: var(--bg-elevated);
    box-shadow: 0 0 0 0.5px var(--border-control);
    cursor: default;
  }

  .banner-btn:hover {
    background: var(--bg-hover);
  }

  .banner-btn.primary {
    color: var(--text-on-accent);
    background: var(--accent);
    box-shadow: none;
  }

  .banner-btn.primary:hover {
    background: var(--accent-hover);
  }

  .editor-host {
    position: absolute;
    inset: 0;
  }

  .editor-host.with-banner {
    top: 36px;
  }

  .editor-host.hidden {
    visibility: hidden;
  }

  .editor-host :global(.cm-editor) {
    height: 100%;
  }
</style>
