<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { sidebarFor } from './lib/sidebar-follow'
  import { notes } from './state/notes.svelte'
  import { TAB_DRAG_TYPE } from '../../shared/ipc'
  import ContextMenu from './components/ContextMenu.svelte'
  import DataView from './components/DataView.svelte'
  import FormatPanel from './components/FormatPanel.svelte'
  import EditorHost from './components/EditorHost.svelte'
  import AlertDialog from './components/AlertDialog.svelte'
  import DiagramViewer from './components/DiagramViewer.svelte'
  import CompareView from './components/CompareView.svelte'
  import ExportDialog from './components/ExportDialog.svelte'
  import Outline from './components/Outline.svelte'
  import Picker from './components/Picker.svelte'
  import Prompt from './components/Prompt.svelte'
  import Sidebar from './components/Sidebar.svelte'
  import NotesPanel from './components/NotesPanel.svelte'
  import Ribbon from './components/Ribbon.svelte'
  import StatusBar from './components/StatusBar.svelte'
  import Toasts from './components/Toasts.svelte'
  import Toolbar from './components/Toolbar.svelte'
  import Tooltip from './components/Tooltip.svelte'
  import Welcome from './components/Welcome.svelte'
  import DropOverlay from './components/DropOverlay.svelte'
  import { send } from './lib/api'
  import { dropImagesIntoNote, imageFiles, initialize, noteAt, openDropped } from './state/actions'
  import { openPluginSettings } from './state/plugins'
  import { dropDirAt } from './lib/drop'
  import { app, RIBBON_WIDTH } from './state/app.svelte'
  import { editorKeymap, installGlobalShortcuts, runCommandById } from './state/commands'
  import { setHideHtmlAnchors, setStrictWysiwyg } from './editor/setup'
  import { refreshPreview } from './editor/live-preview'
  import { scheduleSessionSave, sessionSnapshot } from './state/session'
  import { tabs } from './state/tabs.svelte'
  import { applyBackdrop } from './theme/backdrop'
  import { refreshDiagrams, setDiagramStyle } from './editor/diagrams'
  import { refreshWikiLinks, setWikiIndex } from './editor/wikilinks'
  import { workspace } from './state/workspace.svelte'
  import { ui } from './state/ui.svelte'
  import { applyTokens, deriveTokens } from './theme/tokens'
  import { resolveCodeStyle, resolveTableStyle } from './theme/looks'
  import { switchTheme } from './theme/transition'
  import Backdrop from './components/Backdrop.svelte'
  import SettingsPanel from './components/SettingsPanel.svelte'
  import PdfView from './components/PdfView.svelte'
  import HtmlView from './components/HtmlView.svelte'
  import WebView from './components/WebView.svelte'
  import GraphView from './components/GraphView.svelte'

  let themeApplied = false

  $effect(() => {
    document.title = tabs.active ? tabs.active.title + ' · xxpang' : 'xxpang'
  })

  $effect(() => {
    const theme = app.theme
    const tokens = deriveTokens(theme)
    const tableStyle = resolveTableStyle(app.settings.tableStyle, theme)
    const codeStyle = resolveCodeStyle(app.settings.codeStyle, theme)
    const settings = app.settings
    // One update for everything the theme touches, cross-faded as a whole.
    switchTheme(() => {
      applyTokens(theme, tokens)
      applyBackdrop(theme, settings)
      // Tables follow the theme's style unless the user picked one.
      document.documentElement.dataset.table = tableStyle
      document.documentElement.dataset.code = codeStyle
    }, themeApplied && (!app.info.smoke || app.info.smokeAnimate === true))
    themeApplied = true
    // The frame token is the painted toolbar color, including flat themes.
    // With glass enabled, let the toolbar show through the native buttons.
    send('window:title-bar', {
      color: settings.backgroundImage ? '#00000000' : tokens['--retro-frame'],
      symbolColor: theme.text
    })
  })

  $effect(() => {
    const { fontFamily, codeFontFamily, fontSize, lineHeight, editorWidth, alignLeft } = app.settings
    const style = document.documentElement.style
    // Diagrams bake in theme colors and the font: redraw them on change.
    if (setDiagramStyle({ theme: app.theme, fontFamily })) {
      tabs.view?.dispatch({ effects: refreshDiagrams.of(null) })
    }
    style.setProperty('--font-editor', fontFamily)
    style.setProperty('--font-code', codeFontFamily)
    style.setProperty('--editor-font-size', `${fontSize}px`)
    style.setProperty('--editor-line-height', String(lineHeight))
    style.setProperty('--editor-width', `${editorWidth}px`)
    document.documentElement.classList.toggle('align-left', alignLeft)
    tabs.view?.requestMeasure()
  })

  // The sidebar follows the document in front: a note shows the notes list,
  // a workspace file the file tree. Only a tab change switches it, so the
  // ribbon's 备忘录 button can still browse notes beside a file.
  $effect(() => {
    const path = tabs.fileOf(tabs.active)
    void workspace.opened
    untrack(() => {
      const { view } = sidebarFor(path, { root: workspace.root, notesDir: app.notesDir })
      if (!view || view === app.sidebarView) return
      app.sidebarView = view
      if (view === 'notes' && !notes.loaded) void notes.refresh()
    })
  })

  // Pure WYSIWYG (Settings › 编辑器): hide Markdown marks even at the cursor.
  $effect(() => {
    if (setStrictWysiwyg(app.settings.wysiwygStrict)) tabs.view?.dispatch({ effects: refreshPreview.of(null) })
  })

  // Anchor cleaner plugin (Settings › 插件): hide <a id="…"></a> tags in reading/edit preview.
  $effect(() => {
    if (setHideHtmlAnchors(app.settings.pluginAnchor)) tabs.view?.dispatch({ effects: refreshPreview.of(null) })
  })

  // Wikilinks to notes that do not exist yet are drawn fainter; redraw them
  // when files come and go.
  $effect(() => {
    setWikiIndex(workspace.root, workspace.files)
    tabs.view?.dispatch({ effects: refreshWikiLinks.of(null) })
  })

  $effect(() => {
    if (!app.ready) return
    scheduleSessionSave(sessionSnapshot())
  })

  $effect(() => {
    if ((app.floatingPanel === 'sidebar' && !app.sidebarFloating) ||
        (app.floatingPanel === 'outline' && (!app.outlineFloating || !tabs.active?.markdown))) {
      app.floatingPanel = null
    }
  })

  onMount(() => {
    const removeShortcuts = installGlobalShortcuts()
    void initialize(editorKeymap(), runCommandById)
    return removeShortcuts
  })

  function hasFiles(event: DragEvent): boolean {
    return Boolean(event.dataTransfer?.types.includes('Files'))
  }

  // Capture phase, so files dropped on the editor open instead of being
  // inserted as text.
  function onDragOver(event: DragEvent) {
    const data = event.dataTransfer
    if (app.tabDragToken && tabs.list.length > 1 && data?.types.includes(TAB_DRAG_TYPE) &&
        (event.target as HTMLElement).closest('.main')) {
      event.preventDefault()
      event.stopPropagation()
      data.dropEffect = 'move'
      return
    }
    if (!hasFiles(event)) return
    event.preventDefault()
    event.stopPropagation()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  }

  function onDrop(event: DragEvent) {
    if (app.tabDragToken && tabs.list.length > 1 && event.dataTransfer?.getData(TAB_DRAG_TYPE) === app.tabDragToken &&
        (event.target as HTMLElement).closest('.main')) {
      event.preventDefault()
      event.stopPropagation()
      send('tab:drop', { token: app.tabDragToken, before: null, detach: true })
      return
    }
    if (!hasFiles(event) || !event.dataTransfer) return
    event.preventDefault()
    event.stopPropagation()
    const files = event.dataTransfer.files
    // Pictures dropped onto the note go into the note (reading mode too).
    const images = files.length > 0 && imageFiles(files).length === files.length
    if (images && noteAt(event.clientX, event.clientY)) {
      void dropImagesIntoNote(files, event.clientX, event.clientY)
      return
    }
    void openDropped(files, dropDirAt(event.clientX, event.clientY))
  }
</script>

<svelte:window bind:innerWidth={app.viewportWidth} />

<div
  class="app"
  class:inactive={!app.windowFocused}
  style:--ribbon-width="{RIBBON_WIDTH}px"
  role="application"
  ondragovercapture={onDragOver}
  ondropcapture={onDrop}
>
  <Backdrop />
  <div class="workbench" class:sidebar-floating={app.sidebarFloating} inert={ui.settingsOpen}>
    <Ribbon />
    {#if app.sidebarVisible}
      {#if app.sidebarView === 'notes'}
        <NotesPanel />
      {:else}
        <Sidebar />
      {/if}
    {/if}
    <div class="column">
      <Toolbar />
      <div class="content" class:outline-floating={app.outlineFloating}>
        <main class="main" onfocusin={() => (app.floatingPanel = null)}>
          <EditorHost />
          {#if app.tabDragToken && tabs.list.length > 1}
            <div class="tab-detach-hint material" aria-hidden="true">松开后在新窗口打开</div>
          {/if}
          <!-- Plugin tabs stay mounted while hidden, so pages and PDFs keep their place. -->
          {#each tabs.list as tab (tab.id)}
            {#if tab.viewer?.type === 'web' && app.settings.pluginWebView}
              <WebView {tab} active={tab.id === tabs.activeId} />
            {:else if tab.viewer?.type === 'pdf' && app.settings.pluginPdf}
              {#key tab.viewer.path}<PdfView {tab} active={tab.id === tabs.activeId} />{/key}
            {:else if tab.viewer?.type === 'html' && app.settings.pluginHtml}
              {#key tab.viewer.path}<HtmlView {tab} active={tab.id === tabs.activeId} />{/key}
            {:else if tab.viewer?.type === 'data' && app.settings.pluginData}
              {#key tab.viewer.path}<DataView {tab} active={tab.id === tabs.activeId} />{/key}
            {:else if tab.viewer?.type === 'graph' && app.settings.pluginGraph}
              <GraphView {tab} active={tab.id === tabs.activeId} />
            {:else if tab.viewer && tab.id === tabs.activeId}
              <div class="plugin-disabled">
                <p>此标签页使用的插件已关闭。</p>
                <button class="btn" onclick={openPluginSettings}>打开插件设置</button>
              </div>
            {/if}
          {/each}
          {#if !tabs.active && app.ready}
            <Welcome />
          {/if}
        </main>
        {#if app.floatingPanel}
          <button class="panel-dismiss" aria-label="关闭浮动面板" tabindex="-1" onclick={() => (app.floatingPanel = null)}></button>
        {/if}
        {#if app.outlineVisible && tabs.active?.markdown}
          <Outline />
        {/if}
      </div>
      <StatusBar />
    </div>
  </div>
  <Picker />
  <Prompt />
  <ExportDialog />
  <SettingsPanel />
  <DiagramViewer />
  <CompareView />
  <AlertDialog />
  <ContextMenu />
  <FormatPanel />
  <Toasts />
  <DropOverlay />
  <Tooltip />
</div>

<style>
  .app {
    height: 100%;
    background: var(--bg-primary);
  }

  .workbench {
    position: relative;
    display: flex;
    height: 100%;
  }

  .workbench.sidebar-floating > :global(:is(.sidebar, .notes-panel)) {
    position: absolute;
    inset: 0 auto 0 var(--ribbon-width);
    z-index: 6;
    box-shadow: var(--shadow-popover);
  }

  .column {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
  }

  .content {
    position: relative;
    display: flex;
    flex: 1;
    min-height: 0;
  }

  .content.outline-floating > :global(.outline) {
    position: absolute;
    inset: 0 0 0 auto;
    z-index: 6;
    max-width: calc(100% - 48px);
    box-shadow: var(--shadow-popover);
  }

  .panel-dismiss {
    position: absolute;
    inset: 0;
    z-index: 5;
    border: 0;
    background: transparent;
  }

  .main {
    position: relative;
    flex: 1;
    min-width: 0;
    background: var(--bg-primary);
  }

  .plugin-disabled {
    display: grid;
    justify-items: center;
    align-content: center;
    height: 100%;
    gap: 10px;
    color: var(--text-secondary);
  }

  .plugin-disabled p {
    margin: 0;
  }

  .tab-detach-hint {
    position: absolute;
    top: 12px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 5;
    border-radius: 8px;
    padding: 6px 12px;
    color: var(--text-primary);
    font-size: 12px;
    white-space: nowrap;
    pointer-events: none;
  }
</style>
