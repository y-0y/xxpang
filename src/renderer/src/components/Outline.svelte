<script lang="ts">
  import DocumentTasks from './DocumentTasks.svelte'
  import { documentTasks, openDocumentTasks } from '../state/document-tasks.svelte'
  import Icon from './Icon.svelte'
  import type { Backlink } from '../../../shared/ipc'
  import { renderMath } from '../editor/math'
  import { call } from '../lib/api'
  import { findInlineMath } from '../lib/math-syntax'
  import { activeHeadingIndex } from '../lib/outline'
  import { keyWidth, startPanelResize } from '../lib/panel-resize'
  import { basename, isInside } from '../lib/paths'
  import { app } from '../state/app.svelte'
  import { reveal } from '../state/search'
  import { openHeadingJump } from '../state/heading-jump'
  import { tooltip } from '../lib/tooltip'
  import { shortcutHint } from '../lib/shortcut-hints'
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

  let showBacklinks = $state(true)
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
  let snapshot = $state<{ root: string; target: string; rows: Backlink[] } | null>(null)
  const backlinks = $derived(snapshot?.root === workspace.root && snapshot?.target === path ? snapshot.rows : [])

  // Read from disk: on switching notes and whenever a note in the folder is saved.
  $effect(() => {
    const root = workspace.root
    const target = path
    void workspace.linkRevision
    if (!root || !target || !inFolder) {
      snapshot = null
      return
    }
    let stale = false
    const timer = setTimeout(() => {
      call('graph:backlinks', root, target).then(
        (list) => !stale && (snapshot = { root, target, rows: list }),
        () => !stale && (snapshot = null)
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
  {#if app.settings.pluginDocumentTasks && documentTasks.active}
    <DocumentTasks />
  {:else}
  <div class="title outline-title">
    <Icon name="list-bullet" size={14} />大纲<span class="count">{tabs.headings.length}</span>
    <button class="heading-jump" aria-label="跳转到本文标题" use:tooltip={{ text: '跳转到本文标题', keys: shortcutHint('document.jumpHeading') }} onclick={openHeadingJump}>
      <Icon name="search" size={14} />
    </button>
    {#if app.settings.pluginDocumentTasks}
      <button class="heading-jump task-entry" aria-label="查看本文待办" use:tooltip={{ text: '查看本文待办' }} onclick={openDocumentTasks}><Icon name="task-list" size={15} /></button>
    {/if}
  </div>
  <nav aria-label="文档标题" bind:this={list}>
    {#each tabs.headings as heading, index (heading.from)}
      <button
        class="item"
        class:current={index === current}
        aria-current={index === current ? 'location' : undefined}
        class:top={heading.level === minLevel}
        data-index={index}
        style:padding-left="{10 + (heading.level - minLevel) * 14}px"
        title={heading.text}
        onclick={() => {
          if (app.floatingPanel === 'outline') app.floatingPanel = null
          tabs.revealOffset(heading.from)
        }}
      >
        <span class="heading-index" aria-hidden="true">H{heading.level}</span>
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
      <p class="empty">还没有标题。<br />在行首输入 <code>#</code> 和空格即可添加。</p>
    {/each}
  </nav>
  <section class="backlinks" aria-label="反向链接">
    <button class="title backlink-toggle" aria-expanded={showBacklinks} aria-controls="backlink-results" onclick={() => (showBacklinks = !showBacklinks)}>
      <Icon name="link" size={14} />反向链接{#if backlinks.length}<span class="count">{backlinks.length}</span>{/if}
      <span class="fold-icon"><Icon name={showBacklinks ? 'chevron-down' : 'chevron'} size={12} /></span>
    </button>
    <div class="links" id="backlink-results" hidden={!showBacklinks}>
      {#each sources as source (source.path)}
        <div class="source" title={source.path}><Icon name="file" size={13} /><span>{source.name}</span></div>
        {#each source.lines as link (link.line)}
          <button class="link" title={`${source.name}：第 ${link.line} 行`} onclick={() => openBacklink(link)}><span class="line-number">L{link.line}</span>{link.text}</button>
        {/each}
      {:else}
        <p class="empty">
          {#if !inFolder}打开这篇笔记所在的文件夹后，这里会列出链接到它的笔记。{:else}还没有笔记链接到这里。在别的笔记里写 [[{path ? noteName(path) : ''}]] 就会出现在这里。{/if}
        </p>
      {/each}
    </div>
  </section>
  {/if}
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
    background: color-mix(in srgb, var(--bg-sidebar) 45%, var(--bg-primary));
    border-left: 1px solid var(--separator);
    user-select: none;
  }

  .title {
    flex: none;
    display: flex; align-items: center; gap: 6px;
    padding: 8px 12px;
    font-size: 12px; line-height: 16px; letter-spacing: .025em;
    font-weight: 600; color: var(--text-secondary);
  }

  .outline-title { padding-block: 4px; }
  .heading-jump {
    display: grid; place-items: center; width: 24px; height: 24px; margin-inline-start: auto;
    padding: 0; flex: none; border: none; border-radius: var(--radius-sm);
    color: var(--text-secondary); background: transparent;
  }
  .task-entry { margin-inline-start: -3px; }
  .heading-jump:hover { color: var(--text-accent); background: var(--bg-hover); }
  .backlink-toggle {
    width: 100%; border: 0; text-align: left; background: transparent;
  }
  .backlink-toggle:hover { background: var(--bg-hover); }
  .fold-icon { display: grid; margin-left: auto; }
  .outline button:not(.resizer):focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }

  nav {
    /* Allocate leftover space, not the sum of all heading heights. */
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
    padding: 0 8px 16px;
  }

  /* Below the headings; takes at most half the panel and scrolls on its own. */
  .backlinks {
    display: flex;
    flex-direction: column;
    /* Long outlines must not shrink this section below its own title. */
    flex: 0 0 auto;
    max-height: 50%;
    min-height: 0;
    border-top: 1px solid var(--separator);
  }

  .count {
    border-radius: 5px; background: var(--bg-hover); padding-inline: 5px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }

  .links {
    min-height: 0;
    overflow-y: auto;
    padding: 0 8px 14px;
  }

  .source {
    display: flex; align-items: center; gap: 5px;
    padding: 6px 10px 2px;
    overflow: hidden;
    font-size: 12.5px;
    font-weight: 600;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--text-primary);
  }

  .source span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .source :global(svg) { flex: none; color: var(--text-secondary); }
  .line-number,.heading-index {
    font-family: var(--font-code); font-size: 10px; font-weight: 500;
    font-variant-numeric: tabular-nums; color: var(--text-secondary);
  }
  .line-number { margin-inline-end: 6px; }
  .heading-index { display: inline-block; width: 2.3ch; margin-inline-end: 6px; }
  .item.current::before {
    content: ''; position: absolute; inset: 6px auto 6px 1px;
    border-left: 2px solid currentColor; border-radius: 1px;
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
    margin: 8px 10px; font-size: 12px; line-height: 1.55; overflow-wrap: anywhere;
    color: var(--text-secondary);
  }

  /* Formulas in headings, sized to the outline's text. */
  .math :global(.katex) {
    font-size: 1em;
  }
</style>
