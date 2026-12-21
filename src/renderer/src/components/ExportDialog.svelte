<script lang="ts">
  import { renderDiagram } from '../lib/diagrams'
  import { markdownToDocx } from '../lib/docx'
  import { docxAssets } from '../lib/docx-assets'
  import Icon from './Icon.svelte'
  import TreeGlyph from './TreeGlyph.svelte'
  import type { FileMark } from '../lib/tree-glyph'
  import type { ExportFormat } from '../../../shared/ipc'
  import { call, errorMessage } from '../lib/api'
  import { folderUrl, renderDocument } from '../lib/export-html'
  import { basename, dirname, joinPath } from '../lib/paths'
  import { app } from '../state/app.svelte'
  import { tabs } from '../state/tabs.svelte'
  import { ui } from '../state/ui.svelte'
  import { workspace } from '../state/workspace.svelte'
  import { findTheme } from '../theme/themes'
  import { resolveCodeStyle, resolveTableStyle } from '../theme/looks'

  type ThemeChoice = 'current' | 'light' | 'dark'
  type Margins = 'none' | 'narrow' | 'normal' | 'wide'

  interface Options {
    format: ExportFormat
    pageSize: string
    landscape: boolean
    margins: Margins
    /** Percent, 10-200. */
    scale: number
    background: boolean
    theme: ThemeChoice
    pngWidth: number
    highResolution: boolean
  }

  const DEFAULTS: Options = {
    format: 'pdf',
    pageSize: 'A4',
    landscape: false,
    margins: 'normal',
    scale: 100,
    background: true,
    theme: 'light',
    pngWidth: 1000,
    highResolution: true
  }
  const STORAGE_KEY = 'xxpang.export'

  function loadOptions(): Options {
    try {
      return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') }
    } catch {
      return { ...DEFAULTS }
    }
  }

  let options = $state<Options>(loadOptions())
  let busy = $state(false)

  // Remember the last choices (a per-user convenience; failures are harmless).
  $effect(() => {
    const snapshot = JSON.stringify(options)
    try {
      localStorage.setItem(STORAGE_KEY, snapshot)
    } catch {
      // Storage unavailable.
    }
  })

  const FORMATS: { id: ExportFormat; label: string; mark: FileMark }[] = [
    { id: 'pdf', label: 'PDF', mark: 'pdf' },
    { id: 'html', label: 'HTML', mark: 'html' },
    { id: 'png', label: 'PNG 图片', mark: 'image' },
    { id: 'docx', label: 'Word', mark: 'word' }
  ]
  const THEME_CHOICES: { id: ThemeChoice; label: string }[] = [
    { id: 'light', label: '浅色' },
    { id: 'dark', label: '深色' },
    { id: 'current', label: '跟随当前' }
  ]
  const MARGINS: { id: Margins; label: string }[] = [
    { id: 'none', label: '无' },
    { id: 'narrow', label: '窄' },
    { id: 'normal', label: '标准' },
    { id: 'wide', label: '宽' }
  ]
  const PAGE_SIZES = ['A4', 'A3', 'A5', 'Letter', 'Legal']
  const PNG_WIDTHS = [800, 1000, 1200]

  const sourceTitle = $derived(ui.exportTabId ? tabs.meta(ui.exportTabId)?.title : undefined)
  const selectedFormat = $derived(FORMATS.find((format) => format.id === options.format) ?? FORMATS[0])

  const theme = $derived(
    options.theme === 'current'
      ? app.theme
      : findTheme(options.theme === 'dark' ? app.settings.darkTheme : app.settings.lightTheme, options.theme === 'dark')
  )

  let sheet: HTMLDialogElement | undefined = $state()
  const invalidScale = $derived(options.format === 'pdf' &&
    (!Number.isInteger(options.scale) || options.scale < 10 || options.scale > 200))

  function close() {
    if (busy) return
    sheet?.close()
    ui.exportTabId = null
  }

  async function run() {
    const id = ui.exportTabId
    if (!id || busy || invalidScale) return
    const tab = tabs.meta(id)
    if (!tab?.markdown) {
      close()
      ui.toast('要导出的文档已关闭或不再是 Markdown。', 'info')
      return
    }
    const job = $state.snapshot(options)
    const exportTheme = theme
    const settings = app.settings
    const title = tab.title.replace(/\.(md|markdown|mdx|mdown|mkd|txt)$/i, '') || 'Untitled'
    const dir = tab.path ? dirname(tab.path) : workspace.root
    const file = `${title}.${job.format}`
    busy = true
    try {
      if (job.format === 'docx') {
        // Word: built here, formulas as editable equations (lib/docx).
        const docx = await markdownToDocx(tabs.textOf(tab.id) ?? '', {
          title,
          assets: docxAssets(tab.path ? dirname(tab.path) : null, { theme: findTheme(settings.lightTheme, false), fontFamily: settings.fontFamily })
        })
        const saved = await call('export:run', { format: 'docx', html: '', docx, suggestedPath: dir ? joinPath(dir, file) : file })
        if (saved) {
          ui.exportTabId = null
          ui.toast(`已导出：${basename(saved)}（公式可在 Word 中直接编辑）`, 'success')
        }
        return
      }
      // Chromium leaves PDF page margins unpainted: light pages stay white,
      // dark pages with a background run edge to edge with inner padding.
      const edgeToEdge = job.format === 'pdf' && job.background && exportTheme.dark
      const MARGIN_INCHES = { none: 0, narrow: 0.4, normal: 0.75, wide: 1 }
      const html = await renderDocument(tabs.textOf(tab.id) ?? '', {
        title,
        theme: exportTheme,
        tableStyle: resolveTableStyle(settings.tableStyle, exportTheme),
        codeStyle: resolveCodeStyle(settings.codeStyle, exportTheme),
        fontFamily: settings.fontFamily,
        codeFontFamily: settings.codeFontFamily,
        fontSize: settings.fontSize,
        lineHeight: settings.lineHeight,
        background: job.format === 'pdf' ? edgeToEdge : true,
        pagePaddingInches: edgeToEdge ? MARGIN_INCHES[job.margins] : undefined,
        contentWidth: job.format === 'pdf' ? null : job.format === 'png' ? job.pngWidth : 900,
        // PDF/PNG render from a temp file; HTML is saved next to the document.
        baseHref: job.format !== 'html' && tab.path ? folderUrl(dirname(tab.path)) : undefined,
        // Diagrams are drawn in the export's own theme.
        renderDiagram: (kind, code) => renderDiagram(kind, code, { theme: exportTheme, fontFamily: settings.fontFamily })
      })
      const saved = await call('export:run', {
        format: job.format,
        html,
        suggestedPath: dir ? joinPath(dir, file) : file,
        pdf: {
          pageSize: job.pageSize,
          landscape: job.landscape,
          scale: job.format === 'pdf' ? job.scale / 100 : 1,
          margins: edgeToEdge ? 'none' : job.margins,
          background: job.background
        },
        png: { width: job.pngWidth, highResolution: job.highResolution }
      })
      if (saved) {
        ui.exportTabId = null
        ui.toast(`已导出：${basename(saved)}`, 'success')
      }
    } catch (error) {
      ui.toast(`导出失败：${errorMessage(error)}`, 'error')
    } finally {
      busy = false
    }
  }

  function showDialog(dialog: HTMLDialogElement) {
    dialog.showModal()
    dialog.querySelector<HTMLInputElement>('input[name="export-format"]:checked')?.focus({ preventScroll: true })
    return { destroy: () => dialog.close() }
  }
</script>

{#if ui.exportTabId}
  <dialog
    class="sheet"
    aria-labelledby="export-title"
    bind:this={sheet}
    use:showDialog
    oncancel={(event) => {
      event.preventDefault()
      close()
    }}
    onmousedown={(event) => {
      if (event.target === event.currentTarget) close()
    }}
    onkeydown={(event) => event.stopPropagation()}
  >
    <form onsubmit={(event) => {
      event.preventDefault()
      void run()
    }}>
      <header class="sheet-header">
        <h2 id="export-title">导出文档</h2>
        <p class="document-name" title={sourceTitle}>{sourceTitle}</p>
      </header>

      <div class="sheet-body">
        <fieldset>
          <legend>文件格式</legend>
          <div class="formats">
            {#each FORMATS as format (format.id)}
              <label class="format">
                <input type="radio" name="export-format" value={format.id} bind:group={options.format} />
                <TreeGlyph mark={format.mark} size={28} />
                <span>{format.label}</span>
                {#if options.format === format.id}
                  <span class="selected-mark"><Icon name="check" size={12} /></span>
                {/if}
              </label>
            {/each}
          </div>
        </fieldset>

        {#if options.format === 'pdf'}
          <section class="settings" aria-labelledby="export-layout">
            <h3 id="export-layout"><Icon name="fit-width" size={16} />页面布局</h3>
            <div class="settings-grid">
              <label class="field">
                <span>纸张大小</span>
                <select bind:value={options.pageSize}>
                  {#each PAGE_SIZES as size (size)}<option value={size}>{size}</option>{/each}
                </select>
              </label>
              <fieldset class="field">
                <legend>方向</legend>
                <div class="segmented">
                  <label><input type="radio" name="export-direction" value={false} bind:group={options.landscape} /><span>纵向</span></label>
                  <label><input type="radio" name="export-direction" value={true} bind:group={options.landscape} /><span>横向</span></label>
                </div>
              </fieldset>
              <fieldset class="field">
                <legend>页边距</legend>
                <div class="segmented">
                  {#each MARGINS as margin (margin.id)}
                    <label><input type="radio" name="export-margins" value={margin.id} bind:group={options.margins} /><span>{margin.label}</span></label>
                  {/each}
                </div>
              </fieldset>
              <label class="field">
                <span>缩放（10–200%）</span>
                <span class="number">
                  <input type="number" min="10" max="200" step="1" required aria-invalid={invalidScale} bind:value={options.scale} aria-label="缩放百分比" />
                  <span aria-hidden="true">%</span>
                </span>
              </label>
            </div>
          </section>
        {:else if options.format === 'png'}
          <section class="settings" aria-labelledby="export-image">
            <h3 id="export-image"><Icon name="image" size={16} />图片设置</h3>
            <div class="settings-grid">
              <fieldset class="field">
                <legend>图片宽度</legend>
                <div class="segmented">
                  {#each PNG_WIDTHS as width (width)}
                    <label>
                      <input type="radio" name="export-png-width" value={width} bind:group={options.pngWidth} />
                      <span>{width} px</span>
                    </label>
                  {/each}
                </div>
              </fieldset>
              <label class="field">
                <span>高清 (2×)</span>
                <input class="switch" type="checkbox" role="switch" bind:checked={options.highResolution} />
              </label>
            </div>
          </section>
        {:else if options.format === 'docx'}
          <p class="note">
            公式可在 Word 中直接编辑，公式编号和 \eqref 引用一并保留。标题使用“标题 1–6”样式，图片、表格和列表一并保留。默认宋体 / Times New Roman 小四、1.5 倍行距，可在 Word 中调整。
          </p>
        {:else}
          <p class="note">样式内嵌在 HTML 文件中，图片仍使用相对路径。建议将 HTML 保存在源文档所在的文件夹。</p>
        {/if}

        {#if options.format !== 'docx'}
          <section class="settings appearance" aria-labelledby="export-appearance">
            <h3 id="export-appearance"><Icon name="sun" size={16} />外观</h3>
            <div class="settings-grid">
              <fieldset class="field">
                <legend>配色</legend>
                <div class="segmented">
                  {#each THEME_CHOICES as choice (choice.id)}
                    <label><input type="radio" name="export-theme" value={choice.id} bind:group={options.theme} /><span>{choice.label}</span></label>
                  {/each}
                </div>
              </fieldset>
              <div class="field">
                <span>导出主题</span>
                <div class="theme-sample">
                  <span class="swatch" style:background={theme.background} style:border-color={theme.border} aria-hidden="true">
                    <span style:color={theme.markdown?.heading ?? theme.bright}>Aa</span>
                  </span>
                  <span class="theme-name">{theme.name}</span>
                </div>
              </div>
            </div>
            {#if options.format === 'pdf'}
              <label class="switch-row">
                <span>打印背景色</span>
                <input class="switch" type="checkbox" role="switch" bind:checked={options.background} />
              </label>
            {/if}
          </section>
        {/if}
      </div>

      <footer class="buttons">
        <button type="button" class="btn" onclick={close} disabled={busy}>取消</button>
        <button type="submit" class="btn primary" disabled={busy || !tabs.active || invalidScale}>
          {busy ? '正在导出…' : `导出 ${selectedFormat.label}…`}
        </button>
      </footer>
    </form>
  </dialog>
{/if}

<style>
  .sheet {
    --sheet-inset: clamp(14px, 4vw, 26px);
    --panel-radius: 12px;
    --panel-fill: color-mix(in srgb, var(--bg-sidebar-solid) 50%, var(--bg-elevated));
    --panel-line: color-mix(in srgb, var(--accent) 14%, var(--border-primary));
    --panel-ink: var(--accent);
    --control-radius: 7px;
    --control-fill: var(--bg-elevated);

    position: fixed;
    inset: calc(var(--titlebar-height) + 12px) 0 auto;
    width: min(560px, calc(100% - 24px));
    max-width: none;
    max-height: none;
    margin: 0 auto;
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--border-primary);
    border-radius: calc(var(--panel-radius) + 5px);
    color: var(--text-primary);
    background: var(--bg-elevated);
    box-shadow: var(--shadow-popover);
  }

  .sheet::backdrop {
    background: var(--overlay);
  }

  form {
    display: flex;
    flex-direction: column;
    max-height: calc(100dvh - var(--titlebar-height) - 26px);
  }

  .sheet-header {
    padding: 22px var(--sheet-inset) 18px;
    border-bottom: 1px solid var(--separator);
    background: var(--bg-elevated);
  }

  h2 {
    margin: 0;
    color: var(--text-bright);
    font-size: 22px;
    font-weight: 700;
    line-height: 1.35;
  }

  .document-name {
    margin: 4px 0 0;
    overflow: hidden;
    color: var(--text-secondary);
    line-height: 1.5;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sheet-body {
    display: grid;
    gap: 14px;
    padding: 14px var(--sheet-inset) 18px;
    overflow: auto;
    overscroll-behavior: contain;
  }

  fieldset {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  legend {
    padding: 0;
  }

  .sheet-body > fieldset > legend,
  h3 {
    margin: 0 0 8px;
    color: var(--text-bright);
    font-size: 13px;
    font-weight: 650;
  }

  .formats {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
  }

  .format {
    position: relative;
    display: flex;
    min-height: 63px;
    align-items: center;
    justify-content: center;
    flex-direction: column;
    gap: 4px;
    padding: 6px 2px;
    border: 1px solid var(--border-primary);
    border-radius: var(--panel-radius);
    color: var(--text-secondary);
    font-weight: 600;
    cursor: pointer;
  }

  .format:hover {
    background: var(--panel-fill);
  }

  .format:has(:checked) {
    border-color: var(--accent);
    color: var(--text-bright);
    background: var(--sidebar-active);
  }

  .selected-mark {
    position: absolute;
    top: 5px;
    right: 5px;
    display: grid;
    width: 16px;
    height: 16px;
    place-items: center;
    border-radius: 50%;
    color: var(--text-on-accent);
    background: var(--accent);
  }

  .settings {
    --control-track: color-mix(in srgb, var(--panel-ink) 9%, var(--panel-fill));

    min-width: 0;
    padding: 12px 14px 14px;
    border: 1px solid var(--panel-line);
    border-radius: var(--panel-radius);
    background: var(--panel-fill);
  }

  .settings h3 {
    display: flex;
    align-items: center;
    gap: 7px;
    margin-bottom: 10px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--panel-line);
  }

  .settings h3 :global(svg) {
    color: var(--panel-ink);
  }

  .appearance {
    --panel-fill: color-mix(in srgb, var(--panel-ink) 5%, var(--bg-elevated));
  }

  .settings-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px 14px;
  }

  .field {
    display: grid;
    min-width: 0;
    gap: 4px;
    color: var(--text-secondary);
    font-size: 12px;
    line-height: 1.45;
  }

  .field legend {
    margin-bottom: 4px;
  }

  .segmented {
    display: flex;
    gap: 2px;
    padding: 2px;
    border: 1px solid var(--panel-line);
    border-radius: var(--control-radius);
    background: var(--control-track);
  }

  .segmented label {
    display: grid;
    flex: 1 1 auto;
    min-width: 0;
    cursor: pointer;
  }

  input[type='radio'] {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    clip-path: inset(50%);
  }

  .segmented span {
    display: grid;
    min-height: 24px;
    align-content: center;
    padding: 2px 4px;
    border-radius: calc(var(--control-radius) - 2px);
    text-align: center;
  }

  .segmented label:hover span {
    color: var(--text-bright);
  }

  .segmented input:checked + span {
    color: var(--text-primary);
    font-weight: 650;
    background: var(--control-fill);
    box-shadow: var(--shadow-control), 0 0 0 0.5px var(--panel-line);
  }

  .format:has(:focus-visible),
  .segmented input:focus-visible + span {
    outline: 3px solid var(--focus-ring);
    outline-offset: 1px;
  }

  select,
  .number {
    width: 100%;
    height: 30px;
    padding: 0 8px;
    border: 1px solid var(--panel-line);
    border-radius: var(--control-radius);
    font: inherit;
    color: var(--text-primary);
    background: var(--control-fill);
  }

  .number {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--text-secondary);
  }

  .number input {
    min-width: 0;
    width: 100%;
    height: 100%;
    padding: 0;
    border: 0;
    outline: 0;
    color: var(--text-primary);
    background: transparent;
  }

  .number:has(input[aria-invalid="true"]) { outline: 2px solid var(--danger); }

  .number:focus-within {
    outline: 3px solid var(--focus-ring);
  }

  .switch-row {
    display: flex;
    min-height: 28px;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 10px;
    padding-top: 8px;
    border-top: 1px solid var(--panel-line);
    font-size: 12px;
  }

  .switch {
    display: grid;
    width: 36px;
    height: 20px;
    align-self: center;
    align-items: center;
    padding: 2px;
    margin: 0;
    appearance: none;
    border: 1px solid var(--panel-line);
    border-radius: 12px;
    background: var(--control-track);
    cursor: pointer;
  }

  .switch::before {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 1px 2px rgb(0 0 0 / 30%);
    content: '';
    transition: transform var(--duration-medium) var(--ease);
  }

  .switch:checked {
    background: var(--accent);
  }

  .switch:checked::before {
    transform: translateX(16px);
  }

  .theme-sample {
    display: flex;
    min-height: 30px;
    align-items: center;
    gap: 8px;
    color: var(--text-primary);
  }

  .swatch {
    display: grid;
    flex: none;
    width: 32px;
    height: 26px;
    place-items: center;
    border: 1px solid;
    border-radius: var(--control-radius);
    font-weight: 700;
  }

  .theme-name {
    overflow-wrap: anywhere;
  }

  .note {
    margin: 0;
    padding: 10px 12px;
    border-radius: 8px;
    color: var(--text-secondary);
    background: var(--panel-fill);
    line-height: 1.6;
  }

  .buttons {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 12px var(--sheet-inset);
    border-top: 1px solid var(--border-primary);
    background: var(--bg-elevated);
  }

  .buttons .btn {
    height: 32px;
  }

  .buttons .primary {
    min-width: 112px;
    font-weight: 600;
  }

  :global([data-theme='sakura-cream']) .sheet {
    --panel-radius: 17px;
    --control-radius: 10px;
    --panel-fill: var(--bg-toolbar-solid);
  }

  :global([data-theme='slate']) .sheet {
    --panel-radius: 8px;
    --panel-fill: var(--bg-sidebar-solid);
  }

  :global([data-theme^='wasp']) .sheet {
    --panel-radius: 7px;
    --control-radius: 5px;
    --panel-ink: var(--heading);
  }

  :global([data-theme^='wasp']) .settings {
    border-inline-start: 3px solid var(--panel-ink);
  }

  :global([data-look='retro']) .sheet {
    --panel-radius: 8px;
    --panel-line: var(--retro-outline);
    --control-fill: var(--retro-button);
  }

  :global([data-look='retro']) .settings {
    box-shadow: inset 0 1px var(--retro-shine), 0 2px 0 color-mix(in srgb, var(--retro-shade) 35%, transparent);
  }

  :global([data-look='retro']) .appearance {
    --panel-ink: var(--heading);
  }

  :global([data-theme^='sujian']) .settings {
    padding-inline: 0;
    border-width: 1px 0 0;
    border-radius: 0;
    background: var(--bg-elevated);
  }

  :global([data-theme^='sujian']) .settings h3 {
    padding-bottom: 0;
    border: 0;
  }

  :global([data-theme='drafting']) .sheet {
    --panel-radius: 2px;
    --control-radius: 3px;
  }

  :global([data-theme='drafting']) .settings h3 {
    border: 0;
    background: repeating-linear-gradient(90deg, var(--hr) 0 1px, transparent 1px 8px) left bottom / 100% 3px no-repeat;
  }

  @media (max-width: 420px) {
    .settings-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
