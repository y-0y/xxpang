<script lang="ts">
  import type { Backlink } from '../../../shared/ipc'
  import { renderMath } from '../editor/math'
  import { call } from '../lib/api'
  import { findInlineMath } from '../lib/math-syntax'
  import { activeHeadingIndex } from '../lib/outline'
  import { keyWidth, startPanelResize } from '../lib/panel-resize'
  import { basename, isInside } from '../lib/paths'
  import { app } from '../state/app.svelte'
  import { reveal } from '../state/search'
  import { tabs } from '../state/tabs.svelte'
  import { workspace } from '../state/workspace.svelte'

  /** Heading text split into plain text and formulas, which are drawn with KaTeX. */
  function headingParts(text: string): { text: string; tex?: string }[] {
    const parts: { text: string; tex?: string }[] = []
    let pos = 0
    for (const f of findInlineMath(text)) {
      if (f.from > pos) parts.push({ text: text.slice(pos, f.from) })
      parts.push({ text: text.slice(f.from, f.to), tex: f.tex })
      pos = f.to
    }
    if (pos < text.length) parts.push({ text: text.slice(pos) })
    return parts
  }

  let list: HTMLElement | undefined = $state()

  const LIMITS = { min: 180, max: 520 }

  function onResizeKey(event: KeyboardEvent) {
    const width = keyWidth(app.outlineWidth, event.key, event.shiftKey, 'left', LIMITS)
    if (width === null) return
    app.outlineWidth = width
    event.preventDefault()
  }

  const current = $derived(activeHeadingIndex(tabs.headings, tabs.topLine))
  const minLevel = $derived(tabs.headings.reduce((min, h) => Math.min(min, h.level), 6))

  // ── Backlinks: lines of other notes in the folder that link to this one ──
  const path = $derived(tabs.active?.path ?? null)
  const inFolder = $derived(workspace.root !== null && path !== null && isInside(path, workspace.root))
  let backlinks = $state<Backlink[]>([])

  // Read from disk: on switching notes and whenever a note in the folder is saved.
  $effect(() => {
    const root = workspace.root
    const target = path
    void workspace.linkRevision
    if (!root || !target || !inFolder) {
      backlinks = []
      return
    }
    let stale = false
    const timer = setTimeout(() => {
      call('graph:backlinks', root, target).then(
        (list) => !stale && (backlinks = list),
        () => !stale && (backlinks = [])
      )
    }, 150)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  })

  const noteName = (file: string) => basename(file).replace(/\.[^.]+$/, '')

  /** Backlinks grouped by the note they are in. */
  const sources = $derived.by(() => {
    const groups: { path: string; name: string; lines: Backlink[] }[] = []
    for (const link of backlinks) {
      const last = groups.at(-1)
      if (last?.path === link.path) last.lines.push(link)
      else groups.push({ path: link.path, name: noteName(link.path), lines: [link] })
    }
    return groups
  })

  const openBacklink = (link: Backlink) => {
    if (app.floatingPanel === 'outline') app.floatingPanel = null
    void reveal({ path: link.path, tabId: null, line: link.line, column: 0, length: 0 })
  }

  // Keep the current heading in view as the document scrolls.
  $effect(() => {
    const index = current
    list?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' })
  })
</script>

<aside class="outline" aria-label="大纲" style:width="{app.outlineWidth}px">
  <button
    class="resizer"
    aria-label="调整大纲宽度（方向键）"
    onpointerdown={(event) => startPanelResize(event, app.outlineWidth, 'left', LIMITS, (width) => (app.outlineWidth = width))}
    onkeydown={onResizeKey}
  ></button>
  <div class="title">大纲</div>
  <nav bind:this={list}>
    {#each tabs.headings as heading, index (heading.from)}
      <button
        class="item"
        class:current={index === current}
        class:top={heading.level === minLevel}
        data-index={index}
        style:padding-left="{10 + (heading.level - minLevel) * 14}px"
        title={heading.text}
        onclick={() => {
          if (app.floatingPanel === 'outline') app.floatingPanel = null
          tabs.revealOffset(heading.from)
        }}
      >
        {#each headingParts(heading.text) as part, i (i)}
          {#if part.tex !== undefined}
            <!-- KaTeX output (trust: false): no links, classes or styles from the source. -->
            <span class="math">{@html renderMath(part.tex, false)}</span>
          {:else}
            {part.text}
          {/if}
        {/each}
      </button>
    {:else}
      <p class="empty">还没有标题。</p>
    {/each}
  </nav>
  <section class="backlinks" aria-label="反向链接">
    <div class="title">反向链接{#if backlinks.length}<span class="count">{backlinks.length}</span>{/if}</div>
    <div class="links">
      {#each sources as source (source.path)}
        <div class="source" title={source.path}>{source.name}</div>
        {#each source.lines as link (link.line)}
          <button class="link" title={`${source.name}：第 ${link.line} 行`} onclick={() => openBacklink(link)}>{link.text}</button>
        {/each}
      {:else}
        <p class="empty">
          {#if !inFolder}打开这篇笔记所在的文件夹后，这里会列出链接到它的笔记。{:else}还没有笔记链接到这里。在别的笔记里写 [[{path ? noteName(path) : ''}]] 就会出现在这里。{/if}
        </p>
      {/each}
    </div>
  </section>
</aside>

<style>
  .resizer {
    position: absolute;
    top: 0;
    left: -3px;
    bottom: 0;
    width: 6px;
    z-index: 2;
    padding: 0;
    border: none;
    background: transparent;
    cursor: col-resize;
    outline: none;
  }

  .resizer:focus-visible {
    background: var(--focus-ring);
  }

  .outline {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: none;
    min-height: 0;
    background: var(--bg-primary);
    border-left: 1px solid var(--separator);
    user-select: none;
  }

  .title {
    flex: none;
    padding: 14px 18px 6px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-tertiary);
  }

  nav {
    flex: 1 1 auto;
    min-height: 80px;
    overflow-y: auto;
    padding: 0 8px 16px;
  }

  /* Below the headings; takes at most half the panel and scrolls on its own. */
  .backlinks {
    display: flex;
    flex-direction: column;
    flex: 0 1 auto;
    max-height: 50%;
    min-height: 0;
    border-top: 1px solid var(--separator);
  }

  .count {
    margin-left: 6px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }

  .links {
    overflow-y: auto;
    padding: 0 8px 14px;
  }

  .source {
    padding: 6px 10px 2px;
    overflow: hidden;
    font-size: 12.5px;
    font-weight: 600;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--text-primary);
  }

  /* The linking line itself, at most two lines of it. */
  .link {
    display: -webkit-box;
    width: 100%;
    padding: 3px 10px;
    overflow: hidden;
    border: none;
    border-radius: 6px;
    font-size: 12px;
    line-height: 1.45;
    text-align: left;
    word-break: break-word;
    color: var(--text-secondary);
    background: transparent;
    cursor: default;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }

  .link:hover {
    color: var(--text-primary);
    background: var(--bg-hover);
  }

  .item {
    position: relative;
    display: block;
    width: 100%;
    height: 26px;
    padding-right: 8px;
    overflow: hidden;
    border: none;
    border-radius: 6px;
    font-size: 12.5px;
    line-height: 26px;
    text-align: left;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--text-secondary);
    background: transparent;
    cursor: default;
  }

  .item.top {
    font-weight: 600;
    color: var(--text-primary);
  }

  .item:hover {
    background: var(--bg-hover);
  }

  .item.current {
    color: var(--text-accent);
    background: var(--accent-soft);
  }

  .empty {
    margin: 8px 10px;
    color: var(--text-tertiary);
  }

  /* Formulas in headings, sized to the outline's text. */
  .math :global(.katex) {
    font-size: 1em;
  }
</style>
