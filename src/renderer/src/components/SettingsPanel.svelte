<script lang="ts">
  import { tick } from 'svelte'
  import { fade, scale } from 'svelte/transition'
  import {
    DEFAULT_SETTINGS,
    SEARCH_ENGINES,
    type BackgroundFit,
    type DocumentMode,
    type Settings,
    type WebLinkTarget
  } from '../../../shared/settings'
  import { call, errorMessage } from '../lib/api'
  import { clearPdfPositions, clearRecentPages, SEARCH_ENGINE_LABEL } from '../lib/web'
  import { activeMarkCounts, cleanActiveAnchors, cleanWorkspaceAnchors, openHtmlDialog, openPdfDialog, openWebPicker, PLUGINS } from '../state/plugins'
  import { notes } from '../state/notes.svelte'
  import { tabs } from '../state/tabs.svelte'
  import { workspace } from '../state/workspace.svelte'
  import { motion } from '../lib/motion'
  import * as actions from '../state/actions'
  import { app } from '../state/app.svelte'
  import { ui } from '../state/ui.svelte'
  import { backgroundUrl } from '../theme/backdrop'
  import { findTheme, THEMES, type ThemeSpec } from '../theme/themes'
  import { resolveCodeStyle, resolveTableStyle, type CodeStyle, type TableStyle } from '../theme/looks'
  import { renderDocument } from '../lib/export-html'
  import type { CodeStyleSetting, TableStyleSetting } from '../../../shared/settings'
  import Icon, { type IconName } from './Icon.svelte'
  import ShortcutRecorder from './ShortcutRecorder.svelte'
  import { CUSTOMIZABLE_SHORTCUTS, defaultKeys, shortcutConflict } from '../state/commands'
  import { toAccelerator } from '../../../shared/shortcuts'
  import { CJK_FONTS, codeStack, LATIN_FONTS, MONO_FONTS, readFonts, textStack, type FontChoice, type FontPreset } from '../../../shared/fonts'
  import { isInstalled } from '../lib/font-detect'
  import { ACCENTS } from '../../../shared/accents'

  type Section = typeof ui.settingsSection

  const SECTIONS: { id: Section; label: string; icon: IconName; intro: string }[] = [
    { id: 'appearance', label: '外观', icon: 'sun', intro: '明暗模式、界面大小、配色主题和表格样式。' },
    { id: 'background', label: '背景与玻璃', icon: 'image', intro: '给窗口铺一张背景图，再调节面板的透明度和磨砂。' },
    { id: 'editor', label: '编辑器', icon: 'pencil', intro: '字体、字号与排版，以及打开文件时的默认模式。' },
    { id: 'files', label: '文件', icon: 'file', intro: '自动保存、拖入文件的处理方式和备忘录的位置。' },
    { id: 'shortcuts', label: '快捷键', icon: 'command', intro: '为常用操作设置自己的组合键。' },
    {
      id: 'plugins',
      label: '插件',
      icon: 'puzzle',
      intro: '插件随 xxpang 一起提供，完全在本机运行，不会从网络下载代码。关闭后它们的按钮和命令会隐藏。'
    },
    { id: 'advanced', label: '高级', icon: 'gear', intro: '配置文件和数据的存放位置。' }
  ]
  const section = $derived(SECTIONS.find((item) => item.id === ui.settingsSection))

  // Each page opens at its top, not where the previous page was scrolled to.
  let scroller: HTMLDivElement | undefined = $state()
  let panel: HTMLDivElement | undefined = $state()
  let previousFocus: HTMLElement | null = null
  $effect.pre(() => {
    if (ui.settingsOpen) previousFocus = document.activeElement as HTMLElement | null
  })
  $effect(() => {
    const navigation = panel?.querySelector<HTMLSelectElement>('.section-select')
    if (navigation?.offsetWidth) navigation.focus()
    else panel?.querySelector<HTMLElement>('.nav-item.on')?.focus()
  })

  $effect(() => {
    void ui.settingsSection
    if (scroller) scroller.scrollTop = 0
  })

  /** Interface scale choices; values are the setting as a string. */
  const TABLE_STYLE_OPTIONS: { id: TableStyleSetting; label: string }[] = [
    { id: 'theme', label: '跟随主题' },
    { id: 'card', label: '卡片' },
    { id: 'grid', label: '网格' },
    { id: 'minimal', label: '简约' },
    { id: 'zebra', label: '斑马纹' },
    { id: 'lined', label: '横线' }
  ]
  const TABLE_STYLE_NAMES: Record<TableStyle, string> = {
    card: '卡片',
    grid: '网格',
    minimal: '简约',
    zebra: '斑马纹',
    lined: '横线'
  }
  const CODE_STYLE_OPTIONS: { id: CodeStyleSetting; label: string }[] = [
    { id: 'theme', label: '跟随主题' },
    { id: 'card', label: '卡片' },
    { id: 'paper', label: '纸张' },
    { id: 'terminal', label: '终端' },
    { id: 'minimal', label: '简约' },
    { id: 'grid', label: '方格' }
  ]
  const CODE_STYLE_NAMES: Record<CodeStyle, string> = { card: '卡片', paper: '纸张', terminal: '终端', minimal: '简约', grid: '方格' }
  const PREVIEW_CODE = [
    '```python',
    'def route(doc, rules):',
    '    meta = agent.propose(doc)  # 语义理解',
    '    return rules.match(meta)   # 确定性归位',
    '```',
    ''
  ].join('\n')

  // The panel covers the document, so the chosen table style is previewed here,
  // drawn by the export renderer (which mirrors the editor) in the current theme.
  const PREVIEW_TABLE =
    '| 版本 | 方法 | 说明 |\n| --- | --- | --- |\n| V0 | 串行循环 | **基线** |\n| V1 | 向量化 NumPy | 用于对比 |\n'
  let tablePreview = $state('')
  let codePreview = $state('')
  $effect(() => {
    const style = {
      title: '表格样式预览',
      theme: app.theme,
      tableStyle: resolveTableStyle(s.tableStyle, app.theme),
      codeStyle: resolveCodeStyle(s.codeStyle, app.theme),
      fontFamily: s.fontFamily,
      codeFontFamily: s.codeFontFamily,
      fontSize: 14,
      lineHeight: 1.5,
      background: true,
      contentWidth: null
    }
    let current = true
    const frame = (html: string) => html.replace('</head>', '<style>body { padding: 2px 14px 4px; }</style></head>')
    void renderDocument(PREVIEW_TABLE, style).then((html) => {
      if (current) tablePreview = frame(html)
    })
    void renderDocument(PREVIEW_CODE, style).then((html) => {
      if (current) codePreview = frame(html)
    })
    return () => {
      current = false
    }
  })

  const UI_SCALES: { id: string; label: string }[] = [
    { id: 'auto', label: '自动' },
    ...[0.9, 1, 1.1, 1.25, 1.5, 1.75].map((v) => ({ id: String(v), label: `${Math.round(v * 100)}%` }))
  ]

  const ENGINES = SEARCH_ENGINES.map((id) => ({ id, label: SEARCH_ENGINE_LABEL[id] }))
  const LINK_TARGETS: { id: WebLinkTarget; label: string }[] = [
    { id: 'tab', label: '在标签页中打开' },
    { id: 'browser', label: '用浏览器打开' }
  ]
  /** Which plugin cards show their features and permissions. */
  let expanded = $state<Record<string, boolean>>({})

  function forgetPdfPositions() {
    clearPdfPositions()
    ui.toast('已清除 PDF 阅读位置。', 'success')
  }

  function forgetWebPages() {
    clearRecentPages()
    ui.toast('已清空最近打开的网页。', 'success')
  }

  function runPluginAction(action: () => void) {
    close()
    action()
  }

  let library = $state<string[]>([])
  let importing = $state(false)
  const s = $derived(app.settings)
  const lightTheme = $derived(findTheme(s.lightTheme, false))
  const darkTheme = $derived(findTheme(s.darkTheme, true))
  /** The theme's own accent, shown on the "follow the theme" swatch. */
  const accentTheme = $derived(app.isDark ? darkTheme : lightTheme)

  async function refreshLibrary() {
    try {
      library = await call('background:list')
    } catch {
      library = []
    }
  }

  $effect(() => {
    if (ui.settingsOpen) void refreshLibrary()
  })

  /** Sliders save once they settle; clicks save right away. */
  // ── Shortcuts ──────────────────────────────────────────────────────────
  /** Whether the show / hide window key is registered (another program may hold it). */
  let windowKey = $state<{ spec: string; ok: boolean; error?: string } | null>(null)

  async function refreshWindowKey() {
    try {
      windowKey = await call('app:window-shortcut')
    } catch {
      windowKey = null
    }
  }

  $effect(() => {
    if (ui.settingsOpen && ui.settingsSection === 'shortcuts') void refreshWindowKey()
  })

  function setCommandKey(id: string, spec: string) {
    const own = { ...s.shortcuts }
    // Back to the default: drop the entry, so a later default change still applies.
    if (spec === (defaultKeys(id)[0] ?? '')) delete own[id]
    else own[id] = spec
    set({ shortcuts: own })
  }

  async function setWindowKey(spec: string) {
    await app.updateSettings({ toggleWindowShortcut: spec })
    await refreshWindowKey()
  }

  const windowKeyCheck = (spec: string) => (toAccelerator(spec) ? shortcutConflict(null, spec) : '不能用作全局快捷键：需要包含 Ctrl 或 Alt')

  // Fonts (编辑器 › 字体): which presets the saved stacks use, and which are installed.
  const fonts = $derived(readFonts(s.fontFamily, s.codeFontFamily))
  const installed = new Map(
    [...CJK_FONTS, ...LATIN_FONTS, ...MONO_FONTS].map((font) => [font.family, font.id === 'system' || isInstalled(font.family)])
  )

  /** Rebuilds the stacks for a new choice; a code stack written by hand is left alone when only Chinese changes. */
  function pickFont(change: Partial<FontChoice>) {
    const cjk = change.cjk ?? fonts.cjk ?? 'system'
    const patch: Partial<Settings> = {}
    if (change.latin || change.cjk) patch.fontFamily = textStack(change.latin ?? fonts.latin ?? 'system', cjk)
    if (change.mono || (change.cjk && fonts.mono)) patch.codeFontFamily = codeStack(change.mono ?? fonts.mono ?? 'system', cjk)
    set(patch)
  }

  function set(patch: Partial<Settings>, delayMs = 0) {
    void app.updateSettings(patch, delayMs)
  }

  /** Notes then live in the chosen folder; existing notes stay where they are. */
  async function chooseNotesDir() {
    const dir = await call('dialog:open-folder')
    if (dir) await setNotesDir(dir)
  }

  async function setNotesDir(dir: string) {
    await app.updateSettings({ notesDir: dir })
    await notes.refresh()
  }

  async function importImage() {
    importing = true
    try {
      const name = await call('background:import')
      if (name) {
        set({ backgroundImage: name })
        await refreshLibrary()
      }
    } catch (error) {
      ui.toast(`无法导入图片：${errorMessage(error)}`, 'error')
    } finally {
      importing = false
    }
  }

  async function removeImage(name: string) {
    const ok = await ui.confirm({
      message: '从背景库中删除这张图片？',
      detail: '只删除 xxpang 保存的副本，原图片不受影响。',
      confirmLabel: '删除',
      danger: true
    })
    if (!ok) return
    try {
      await call('background:delete', name)
      if (s.backgroundImage === name) set({ backgroundImage: '' })
      await refreshLibrary()
    } catch (error) {
      ui.toast(`删除失败：${errorMessage(error)}`, 'error')
    }
  }

  function resetGlass() {
    set({
      backgroundFit: DEFAULT_SETTINGS.backgroundFit,
      backgroundOpacity: DEFAULT_SETTINGS.backgroundOpacity,
      backgroundBlur: DEFAULT_SETTINGS.backgroundBlur,
      glassOpacity: DEFAULT_SETTINGS.glassOpacity,
      glassBlur: DEFAULT_SETTINGS.glassBlur,
      glassContent: DEFAULT_SETTINGS.glassContent
    })
  }

  function pickTheme(theme: ThemeSpec) {
    set(theme.dark ? { darkTheme: theme.id } : { lightTheme: theme.id })
  }

  async function revealConfig() {
    try {
      const path = await call('settings:path')
      await call('shell:reveal', path)
    } catch (error) {
      ui.toast(errorMessage(error), 'error')
    }
  }

  function close() {
    ui.settingsOpen = false
    const restore = previousFocus
    void tick().then(() => {
      if (document.activeElement === document.body || panel?.contains(document.activeElement)) restore?.focus()
    })
  }

  function openSettingsFile() {
    close()
    void actions.openSettingsFile()
  }

  function onKeydown(event: KeyboardEvent) {
    if (!ui.settingsOpen || event.defaultPrevented) return
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (event.key === 'Tab') {
      const controls = [...panel!.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled)')]
        .filter((control) => control.tabIndex >= 0 && control.getClientRects().length > 0)
      const first = controls[0]
      const last = controls.at(-1)!
      const current = document.activeElement
      if (event.shiftKey ? current === first : current === last) {
        event.preventDefault()
        const next = event.shiftKey ? last : first
        next.focus()
      }
    }
  }

  const FITS: { id: BackgroundFit; label: string }[] = [
    { id: 'cover', label: '填充' },
    { id: 'contain', label: '适应' },
    { id: 'tile', label: '平铺' }
  ]
  const MODES: { id: DocumentMode; label: string }[] = [
    { id: 'edit', label: '编辑' },
    { id: 'reading', label: '阅读' },
    { id: 'source', label: '源码' }
  ]
  const percent = (value: number) => `${Math.round(value * 100)}%`
</script>

<svelte:window onkeydown={onKeydown} />

{#snippet slider(label: string, value: number, min: number, max: number, step: number, shown: string, onInput: (v: number) => void)}
  <div class="row">
    <span class="label">{label}</span>
    <div class="slider">
      <input
        type="range"
        {min}
        {max}
        {step}
        {value}
        aria-label={label}
        style:--fill="{((value - min) / (max - min)) * 100}%"
        oninput={(event) => onInput(Number((event.currentTarget as HTMLInputElement).value))}
      />
      <span class="value">{shown}</span>
    </div>
  </div>
{/snippet}

{#snippet toggle(label: string, on: boolean, onChange: (v: boolean) => void, hint?: string)}
  <div class="row">
    <span class="label">{label}{#if hint}<small>{hint}</small>{/if}</span>
    <button type="button" class="switch" class:on role="switch" aria-checked={on} aria-label={label} onclick={() => onChange(!on)}>
      <span class="knob"></span>
    </button>
  </div>
{/snippet}

{#snippet segmented<T extends string>(label: string, options: { id: T; label: string }[], value: T, onChange: (v: T) => void)}
  <div class="row">
    <span class="label">{label}</span>
    <div class="segmented" role="radiogroup" aria-label={label}>
      {#each options as option (option.id)}
        <button type="button" role="radio" aria-checked={value === option.id} class:on={value === option.id} onclick={() => onChange(option.id)}>
          {option.label}
        </button>
      {/each}
    </div>
  </div>
{/snippet}

{#snippet fontRow(label: string, list: readonly FontPreset[], value: string | null, sample: string, fallback: string, onPick: (id: string) => void)}
  <div class="font-row">
    <span class="label">{label}</span>
    <div class="font-grid" role="radiogroup" aria-label={label}>
      {#each list as font (font.id)}
        {@const ok = installed.get(font.family)}
        <button
          type="button"
          class="font-chip"
          class:on={value === font.id}
          role="radio"
          aria-checked={value === font.id}
          disabled={!ok}
          title={ok ? font.label : `${font.label}：这台电脑上没有安装`}
          style:font-family="{font.family}, {font.generic ?? fallback}"
          onclick={() => onPick(font.id)}
        >
          <span class="font-name">{font.label}</span>
          <span class="font-sample">{ok ? sample : '未安装'}</span>
        </button>
      {/each}
    </div>
  </div>
{/snippet}

{#snippet themeCard(theme: ThemeSpec)}
  {@const selected = theme === (theme.dark ? darkTheme : lightTheme)}
  <button type="button" class="theme-card" class:selected data-theme={theme.id} onclick={() => pickTheme(theme)} aria-pressed={selected}>
    <span class="theme-preview" style:background={theme.background} style:border-color={theme.border}>
      <span class="tp-side" style:background={theme.sidebar}></span>
      <span class="tp-body">
        <span class="tp-heading" style:background={theme.markdown?.heading ?? theme.bright}></span>
        <span class="tp-line" style:background={theme.text}></span>
        <span class="tp-line short" style:background={theme.markdown?.bold ?? theme.accent}></span>
        <span class="tp-line" style:background={theme.muted}></span>
      </span>
    </span>
    <span class="theme-name">{theme.name}</span>
  </button>
{/snippet}

{#if ui.settingsOpen}
  <div
    class="overlay"
    role="presentation"
    transition:fade={{ duration: motion(140) }}
    onmousedown={(event) => {
      if (event.target === event.currentTarget) close()
    }}
  >
    <div class="window material" role="dialog" aria-label="设置" aria-modal="true" bind:this={panel} transition:scale={{ start: 0.97, duration: motion(180) }}>
      <nav class="nav">
        <div class="nav-title">设置</div>
        {#each SECTIONS as section (section.id)}
          <button class="nav-item" class:on={ui.settingsSection === section.id} data-section={section.id} onclick={() => (ui.settingsSection = section.id)}>
            <span class="nav-icon"><Icon name={section.icon} size={15} /></span>
            {section.label}
          </button>
        {/each}
      </nav>

      <section class="content">
        <header>
          <div class="heading">
            <select class="section-select" aria-label="设置分类" bind:value={ui.settingsSection}>
              {#each SECTIONS as item (item.id)}
                <option value={item.id}>{item.label}</option>
              {/each}
            </select>
            <h2>{section?.label}</h2>
            {#if section?.intro}<p class="page-intro">{section.intro}</p>{/if}
          </div>
          <button class="close" aria-label="关闭" onclick={close}><Icon name="x" size={14} /></button>
        </header>

        <div class="scroll" bind:this={scroller}>
          {#if ui.settingsSection === 'appearance'}
            <div class="group">
              {@render segmented('明暗模式', [
                { id: 'auto', label: '跟随系统' },
                { id: 'light', label: '浅色' },
                { id: 'dark', label: '深色' }
              ], s.appearance, (v) => set({ appearance: v }))}
              <div class="row accent-row">
                <span class="label">强调色<small>按钮、开关、链接、选中项和光标的颜色</small></span>
                <div class="accents" role="radiogroup" aria-label="强调色">
                  <button
                    type="button"
                    class="accent-follow"
                    class:on={!s.accentColor}
                    role="radio"
                    aria-checked={!s.accentColor}
                    aria-label="跟随主题"
                    onclick={() => set({ accentColor: '' })}
                  >
                    <span class="swatch" style:background={accentTheme.accent}></span>
                    <span class="accent-theme-name"><strong>跟随主题</strong><small>{accentTheme.name}</small></span>
                    {#if !s.accentColor}<span class="accent-check"><Icon name="check" size={13} /></span>{/if}
                  </button>
                  <div class="accent-presets">
                    {#each ACCENTS as accent (accent.id)}
                      <button
                        type="button"
                        class="swatch-button"
                        class:on={s.accentColor === accent.id}
                        role="radio"
                        aria-checked={s.accentColor === accent.id}
                        aria-label={accent.label}
                        style:--swatch={app.isDark ? accent.dark : accent.light}
                        onclick={() => set({ accentColor: accent.id })}
                      >
                        <span class="swatch"></span>
                        <span>{accent.label}</span>
                        {#if s.accentColor === accent.id}<span class="accent-check"><Icon name="check" size={12} /></span>{/if}
                      </button>
                    {/each}
                  </div>
                </div>
              </div>
              {@render segmented('界面缩放', UI_SCALES, s.uiScale === 'auto' ? 'auto' : String(s.uiScale), (v) => set({ uiScale: v === 'auto' ? 'auto' : Number(v) }))}
            </div>
            <p class="note">
              调整整个界面（文字、按钮、侧栏）的大小。「自动」按当前显示器的分辨率选择：笔记本和 1080p 显示器为 100%，2K 显示器约 125%，4K 显示器（系统缩放 100% 时）约 150%；把窗口拖到另一台显示器时会自动重新适配。
              当前：{percent(app.uiScale.factor)}{app.uiScale.auto ? '（自动）' : ''}
            </p>
            <h3>浅色主题</h3>
            <div class="themes">
              {#each THEMES.filter((t) => !t.dark) as theme (theme.id)}{@render themeCard(theme)}{/each}
            </div>
            <h3>深色主题</h3>
            <div class="themes">
              {#each THEMES.filter((t) => t.dark) as theme (theme.id)}{@render themeCard(theme)}{/each}
            </div>
            <h3>侧边栏</h3>
            <div class="group">
              {@render toggle('彩色文件夹图标', s.folderIcons, (v) => set({ folderIcons: v }), '为每个文件夹分配不同的线框图标；关闭后统一使用简洁文件夹图标')}
            </div>
            <h3>表格</h3>
            <div class="group">
              {@render segmented('表格样式', TABLE_STYLE_OPTIONS, s.tableStyle, (v) => set({ tableStyle: v }))}
              <iframe class="table-preview" title="表格样式预览" sandbox="allow-same-origin" srcdoc={tablePreview} tabindex="-1"></iframe>
            </div>
            <p class="note">
              「跟随主题」时每个主题使用最适合它的样式（当前主题：{TABLE_STYLE_NAMES[resolveTableStyle('theme', app.theme)]}）。网格适合数据对比；简约是学术三线表，适合报告；斑马纹隔行着色，长表格不串行；横线最轻，第一列当作行标题。导出 HTML / PDF 时使用相同样式。
            </p>
            <h3>代码块</h3>
            <div class="group">
              {@render segmented('代码块样式', CODE_STYLE_OPTIONS, s.codeStyle, (v) => set({ codeStyle: v }))}
              <iframe class="table-preview code-preview" title="代码块样式预览" sandbox="allow-same-origin" srcdoc={codePreview} tabindex="-1"></iframe>
            </div>
            <p class="note">
              「跟随主题」时当前主题使用「{CODE_STYLE_NAMES[resolveCodeStyle('theme', app.theme)]}」。纸张与正文同色、只留细边框；终端始终是深色底；简约去掉方框，只留左侧一条竖线；方格是方格纸。导出 HTML / PDF 时使用相同样式。
            </p>
          {:else if ui.settingsSection === 'background'}
            <!-- Live miniature of the window with the current picture and glass. -->
            <div class="preview" class:empty={!s.backgroundImage}>
              {#if s.backgroundImage}
                <div
                  class="preview-image"
                  style:background-image="url('{backgroundUrl(s.backgroundImage)}')"
                  style:background-size={s.backgroundFit === 'tile' ? '120px' : s.backgroundFit}
                  style:background-repeat={s.backgroundFit === 'tile' ? 'repeat' : 'no-repeat'}
                  style:opacity={s.backgroundOpacity}
                  style:filter="blur({s.backgroundBlur / 3}px)"
                ></div>
              {/if}
              <div class="mock" style:--g={s.backgroundImage ? s.glassOpacity : 1} style:--gd={s.backgroundImage && s.glassContent ? s.glassOpacity : 1} style:--gb="{s.glassBlur / 2}px">
                <div class="mock-side"><i></i><i></i><i></i><i class="short"></i></div>
                <div class="mock-main">
                  <div class="mock-bar"><i></i><i></i></div>
                  <div class="mock-doc">
                    <b></b>
                    <i></i><i></i><i class="short"></i>
                    <i></i><i class="short"></i>
                  </div>
                </div>
              </div>
              {#if !s.backgroundImage}<span class="preview-hint">选择一张图片作为窗口背景</span>{/if}
            </div>

            <h3>背景图片</h3>
            <div class="gallery">
              <button class="tile add" onclick={importImage} disabled={importing} aria-label="导入图片">
                <Icon name="plus" size={20} />
                <span>{importing ? '导入中…' : '导入图片'}</span>
              </button>
              <button class="tile none" class:selected={!s.backgroundImage} onclick={() => set({ backgroundImage: '' })}>
                <span>无</span>
              </button>
              {#each library as name (name)}
                <div class="tile-wrap">
                  <button
                    class="tile image"
                    class:selected={s.backgroundImage === name}
                    style:background-image="url('{backgroundUrl(name)}')"
                    aria-label="使用这张背景"
                    onclick={() => set({ backgroundImage: name })}
                  ></button>
                  <button class="remove" aria-label="删除" onclick={() => removeImage(name)}><Icon name="x" size={10} /></button>
                </div>
              {/each}
            </div>

            <div class="group" class:disabled={!s.backgroundImage}>
              {@render segmented('填充方式', FITS, s.backgroundFit, (v) => set({ backgroundFit: v }))}
              {@render slider('图片可见度', s.backgroundOpacity, 0.05, 1, 0.01, percent(s.backgroundOpacity), (v) => set({ backgroundOpacity: v }, 300))}
              {@render slider('图片模糊', s.backgroundBlur, 0, 40, 1, `${s.backgroundBlur}px`, (v) => set({ backgroundBlur: v }, 300))}
            </div>
            <h3>玻璃效果</h3>
            <div class="group" class:disabled={!s.backgroundImage}>
              {@render slider('面板不透明度', s.glassOpacity, 0.3, 1, 0.01, percent(s.glassOpacity), (v) => set({ glassOpacity: v }, 300))}
              {@render slider('磨砂强度', s.glassBlur, 0, 40, 1, `${s.glassBlur}px`, (v) => set({ glassBlur: v }, 300))}
              {@render toggle('正文区也使用磨砂', s.glassContent, (v) => set({ glassContent: v }), '默认仅侧边栏与工具栏透出背景，正文保持实底以保证长文可读性')}
            </div>
            <p class="note">
              面板越透明、背景越清晰；文字难以阅读时调高「面板不透明度」或「磨砂强度」。
              <button class="link" onclick={resetGlass}>恢复默认</button>
            </p>
          {:else if ui.settingsSection === 'editor'}
            <h3>字体</h3>
            <div class="group">
              {@render fontRow('中文字体', CJK_FONTS, fonts.cjk, '永和九年', 'sans-serif', (id) => pickFont({ cjk: id }))}
              {@render fontRow('英文字体', LATIN_FONTS, fonts.latin, 'Aa Bb 123', 'sans-serif', (id) => pickFont({ latin: id }))}
              {@render fontRow('代码字体', MONO_FONTS, fonts.mono, '{ } 0O 1lI', 'monospace', (id) => pickFont({ mono: id }))}
              <div class="font-preview" style:font-family={s.fontFamily}>
                整理资料时，Agent 提出元数据候选，Router 按规则归位。
                <code style:font-family={s.codeFontFamily}>route(doc)  # 确定性归位</code>
              </div>
            </div>
            <p class="note">
              英文字母用「英文字体」，汉字用「中文字体」，代码里的中文注释也跟随中文字体。灰掉的字体这台电脑上没有安装。
              {#if !fonts.latin || !fonts.cjk || !fonts.mono}当前有一项是 settings.yaml 里手写的自定义字体，重新选择会替换它。{/if}
            </p>
            <h3>排版</h3>
            <div class="group">
              {@render slider('字号', s.fontSize, 12, 26, 1, `${s.fontSize}px`, (v) => set({ fontSize: v }, 300))}
              {@render slider('行高', s.lineHeight, 1.2, 2.2, 0.05, s.lineHeight.toFixed(2), (v) => set({ lineHeight: Math.round(v * 100) / 100 }, 300))}
              {@render slider('文本宽度', s.editorWidth, 600, 2000, 40, `${s.editorWidth}px`, (v) => set({ editorWidth: v }, 300))}
              {@render toggle('左对齐（全宽）', s.alignLeft, (v) => set({ alignLeft: v }), 'Ctrl+Alt+L')}
            </div>
            <div class="group">
              {@render segmented('打开文件时的默认模式', MODES, s.defaultMode, (v) => set({ defaultMode: v }))}
              {@render toggle('纯所见即所得', s.wysiwygStrict, (v) => set({ wysiwygStrict: v }), '编辑模式下光标处也不显示 Markdown 标记（**、#、[[ ]]）；用格式栏或快捷键排版')}
            </div>
          {:else if ui.settingsSection === 'files'}
            <div class="group">
              {@render toggle('自动保存', s.autoSave, (v) => set({ autoSave: v }), '停止输入后自动保存已有路径的普通文件。备忘录单独自动保存。')}
              {@render slider('自动保存延迟', s.autoSaveDelayMs, 500, 10000, 500, `${(s.autoSaveDelayMs / 1000).toFixed(1)} 秒`, (v) => set({ autoSaveDelayMs: v }, 300))}
              {@render toggle('拖入文件时复制到工作区', s.importOnDrop, (v) => set({ importOnDrop: v }), '打开文件夹时，从外部拖入的文件会复制进工作区再打开；关闭后只打开原文件')}
            </div>
            <div class="group">
              <div class="row">
                <span class="label">备忘录位置<small title={app.notesDir ?? ''}>{app.notesDir ?? '文档\\xxpang Notes'}</small></span>
                <span class="actions">
                  {#if s.notesDir}<button class="btn" onclick={() => void setNotesDir('')}>恢复默认</button>{/if}
                  <button class="btn" onclick={chooseNotesDir}>更改…</button>
                </span>
              </div>
            </div>
          {:else if ui.settingsSection === 'shortcuts'}
            <h3>全局</h3>
            <div class="group">
              <ShortcutRecorder
                label="显示/隐藏窗口"
                value={s.toggleWindowShortcut}
                defaultValue={DEFAULT_SETTINGS.toggleWindowShortcut}
                global
                check={windowKeyCheck}
                onChange={(spec) => void setWindowKey(spec)}
              />
            </div>
            {#if windowKey && !windowKey.ok && windowKey.spec === s.toggleWindowShortcut}
              <p class="note warn" role="alert">{windowKey.error}</p>
            {:else}
              <p class="note">在任何程序中按下都可唤出 xxpang；窗口已在最前时再按一次则最小化。</p>
            {/if}
            <h3>高亮与下划线</h3>
            <div class="group">
              {#each CUSTOMIZABLE_SHORTCUTS as item (item.id)}
                <ShortcutRecorder
                  label={item.label}
                  value={s.shortcuts[item.id] ?? defaultKeys(item.id)[0] ?? ''}
                  defaultValue={defaultKeys(item.id)[0] ?? ''}
                  check={(spec) => shortcutConflict(item.id, spec)}
                  onChange={(spec) => setCommandKey(item.id, spec)}
                />
              {/each}
            </div>
            <p class="note">点击快捷键后按下新的组合键；Esc 取消，Backspace 清除。阅读模式、编辑模式和表格单元格中都生效。</p>
          {:else if ui.settingsSection === 'plugins'}
            {@const enabledCount = PLUGINS.filter((plugin) => s[plugin.setting]).length}
            <div class="plugins-hero">
              <p class="hero-count"><strong>{enabledCount}</strong><span>/ {PLUGINS.length} 已启用</span></p>
              <span class="hero-badge"><Icon name="shield" size={15} />本机运行 · 不下载代码</span>
            </div>
            <div class="plugin-list">
            {#each PLUGINS as plugin (plugin.id)}
              {@const enabled = s[plugin.setting]}
              {@const open = expanded[plugin.id] === true}
              <article class="plugin" class:off={!enabled} data-plugin={plugin.id}>
                <div class="plugin-head">
                  <span class="plugin-icon"><Icon name={plugin.icon} size={22} /></span>
                  <div class="plugin-meta">
                    <div class="plugin-title">
                      <span class="plugin-name">{plugin.name}</span>
                      <span class="plugin-tag">内置 · v{plugin.version}</span>
                    </div>
                    <p class="plugin-summary">{plugin.summary}</p>
                  </div>
                  <button
                    type="button"
                    class="switch"
                    class:on={enabled}
                    role="switch"
                    aria-checked={enabled}
                    aria-label={`启用${plugin.name}`}
                    onclick={() => set({ [plugin.setting]: !enabled })}
                  >
                    <span class="knob"></span>
                  </button>
                </div>

                {#if enabled}
                  <div class="plugin-body">
                    {#if plugin.id === 'webview'}
                      {@render segmented('搜索引擎', ENGINES, s.webSearchEngine, (v) => set({ webSearchEngine: v }))}
                      {@render segmented('点击网页链接时', LINK_TARGETS, s.webLinkTarget, (v) => set({ webLinkTarget: v }))}
                      <p class="row-hint">编辑模式下按住 Ctrl 点击链接；按住 Shift 点击总是用浏览器打开。</p>
                      <div class="row">
                        <span class="label">最近打开的网页<small>“打开网页”列表最多记住 20 个</small></span>
                        <span class="actions">
                          <button class="btn" onclick={forgetWebPages}>清空</button>
                          <button class="btn primary" onclick={() => runPluginAction(openWebPicker)}>打开网页…</button>
                        </span>
                      </div>
                    {:else if plugin.id === 'pdf'}
                      <div class="row">
                        <span class="label">阅读位置<small>再次打开时回到上次的页面和缩放（最近 200 个 PDF）</small></span>
                        <span class="actions">
                          <button class="btn" onclick={forgetPdfPositions}>清除</button>
                          <button class="btn primary" onclick={() => runPluginAction(() => void openPdfDialog())}>打开 PDF…</button>
                        </span>
                      </div>
                    {:else if plugin.id === 'graph'}
                      <div class="row">
                        <span class="label">关系图谱<small>{workspace.root ? '显示当前文件夹里笔记之间的链接' : '先打开一个文件夹'}</small></span>
                        <span class="actions">
                          <button class="btn primary" onclick={() => runPluginAction(() => void tabs.openGraph())}>打开关系图谱</button>
                        </span>
                      </div>
                    {:else if plugin.id === 'anchor'}
                      {@const counts = activeMarkCounts()}
                      <div class="row">
                        <span class="label">
                          清理 &lt;a id="…"&gt; 锚点与 &lt;!-- … --&gt; 注释
                          <small>
                            {#if tabs.active?.markdown}
                              {counts.total > 0
                                ? `当前文档发现 ${counts.anchors} 处 <a id> 锚点、${counts.comments} 处 <!-- --> 注释，可一键清理并转换为原生标题跳转`
                                : '当前文档已无裸露的 <a id> 锚点或 <!-- --> 注释'}
                            {:else}
                              自动隐藏裸露的 &lt;a id&gt; 与 &lt;!-- --&gt;，并将目录 (#旧锚点) 转换为原生标题锚点
                            {/if}
                          </small>
                        </span>
                        <span class="actions">
                          <button class="btn" disabled={!workspace.root} onclick={() => runPluginAction(() => void cleanWorkspaceAnchors())}>批量清理文件夹</button>
                          <button class="btn primary" disabled={!tabs.active?.markdown} onclick={() => runPluginAction(() => cleanActiveAnchors())}>清理当前文档</button>
                        </span>
                      </div>
                    {:else if plugin.id === 'reading-status'}
                      <p class="row-hint">在文件侧栏右键文件，在「阅读状态」一行点选；再点一次当前状态即清除。</p>
                    {:else}
                      <div class="row">
                        <span class="label">安全沙箱<small>页面脚本只在标签页内运行，不能联网，只能读取所在文件夹里的文件</small></span>
                        <span class="actions">
                          <button class="btn primary" onclick={() => runPluginAction(() => void openHtmlDialog())}>打开 HTML 文件…</button>
                        </span>
                      </div>
                    {/if}
                  </div>
                {/if}

                <footer class="plugin-foot">
                  <div class="perm-pills" aria-label="需要的权限">
                    {#each plugin.permissions as permission (permission.label)}
                      <span class="perm-pill" title={permission.detail}>{permission.label}</span>
                    {/each}
                  </div>
                  <button
                    class="disclosure"
                    aria-expanded={open}
                    onclick={() => (expanded = { ...expanded, [plugin.id]: !open })}
                  >
                    {open ? '收起详情' : '查看详情'}
                    <span class="chevron" class:open><Icon name="chevron" size={11} /></span>
                  </button>
                </footer>
                {#if open}
                  <div class="details" transition:fade={{ duration: motion(120) }}>
                    <section>
                      <h4>能做什么</h4>
                      <ul class="features">
                        {#each plugin.features as feature (feature)}<li><Icon name="check" size={13} /><span>{feature}</span></li>{/each}
                      </ul>
                    </section>
                    <section>
                      <h4>需要的权限</h4>
                      <dl class="permissions">
                        {#each plugin.permissions as permission (permission.label)}
                          <div class="permission"><dt>{permission.label}</dt><dd>{permission.detail}</dd></div>
                        {/each}
                      </dl>
                    </section>
                  </div>
                {/if}
              </article>
            {/each}
            </div>
          {:else}
            <div class="group">
              <div class="row">
                <span class="label">配置文件<small>所有设置都保存在 settings.yaml，可直接编辑</small></span>
                <button class="btn" onclick={openSettingsFile}>打开</button>
              </div>
              <div class="row">
                <span class="label">配置文件夹<small>包括背景图片库与会话记录</small></span>
                <button class="btn" onclick={revealConfig}>在文件管理器中显示</button>
              </div>
            </div>
            <p class="note">xxpang {app.info.isDev ? '（开发版）' : ''} · 设置修改会立即生效并自动保存。</p>
          {/if}
        </div>
      </section>
    </div>
  </div>
{/if}

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 65;
    display: grid;
    place-items: center;
    /* Light dim only: the app behind shows changes live. */
    background: rgba(0, 0, 0, 0.08);
  }

  .window {
    display: flex;
    width: min(820px, calc(100vw - 48px));
    height: min(600px, calc(100vh - 80px));
    overflow: hidden;
    border-radius: 14px;
  }

  .nav {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: none;
    width: 190px;
    padding: 18px 10px;
    overflow-y: auto;
    border-right: 1px solid var(--separator);
    background: var(--bg-hover);
  }

  .nav-title {
    padding: 2px 10px 12px;
    font-size: 15px;
    font-weight: 700;
    color: var(--text-bright);
  }

  .nav-item {
    display: flex;
    align-items: center;
    gap: 9px;
    height: 30px;
    flex-shrink: 0;
    padding: 0 8px;
    border: none;
    border-radius: 7px;
    font-size: 13px;
    text-align: left;
    color: var(--text-primary);
    background: transparent;
    cursor: default;
  }

  .nav-item:hover {
    background: var(--bg-hover);
  }

  /* Each page has its own soft hue; the open page gets a tint of the accent. */
  .nav-item {
    --hue: var(--accent);
  }

  .nav-item[data-section='appearance'] { --hue: #c8922e; }
  .nav-item[data-section='background'] { --hue: #4f84c4; }
  .nav-item[data-section='editor'] { --hue: #4c9668; }
  .nav-item[data-section='files'] { --hue: #c9773f; }
  .nav-item[data-section='shortcuts'] { --hue: #bf5d83; }
  .nav-item[data-section='plugins'] { --hue: #7a67d6; }
  .nav-item[data-section='advanced'] { --hue: #6f7682; }

  .nav-item.on {
    font-weight: 600;
    color: var(--text-bright);
    background: var(--accent-soft);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 22%, transparent);
  }

  .nav-icon {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 7px;
    color: color-mix(in srgb, var(--hue) 80%, var(--text-bright));
    background: color-mix(in srgb, var(--hue) 15%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--hue) 22%, transparent);
  }

  .nav-item.on .nav-icon {
    background: color-mix(in srgb, var(--hue) 22%, var(--bg-elevated));
  }

  .content {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
  }

  /* Page title with a one-line description of what the page holds. */
  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex: none;
    min-height: 52px;
    padding: 16px 16px 14px 28px;
  }

  .heading {
    min-width: 0;
  }

  .section-select {
    display: none;
    max-width: 100%;
    min-height: 28px;
    padding: 0 8px;
    border: 1px solid var(--border-control);
    border-radius: 6px;
    color: var(--text-primary);
    background: var(--bg-elevated);
    font: inherit;
  }

  .page-intro {
    margin: 5px 0 0;
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--text-tertiary);
  }

  h2 {
    margin: 0;
    font-size: 19px;
    font-weight: 700;
    letter-spacing: 0.01em;
    line-height: 1.3;
    color: var(--text-bright);
  }

  .close {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border: none;
    border-radius: 50%;
    color: var(--text-secondary);
    background: var(--bg-active);
  }

  .scroll {
    flex: 1;
    overflow-y: auto;
    padding: 2px 28px 32px;
  }

  /* Section label, with a hairline running to the edge. */
  h3 {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 28px 2px 10px;
    font-size: 12px;
    font-weight: 650;
    letter-spacing: 0.06em;
    color: var(--text-secondary);
  }

  h3::after {
    content: '';
    flex: 1;
    height: 1px;
    background: linear-gradient(90deg, var(--separator), transparent);
  }

  .scroll > h3:first-child {
    margin-top: 8px;
  }

  /* Settings cards, raised like the plugin cards. */
  .group {
    margin-top: 12px;
    padding: 2px 18px;
    border-radius: 14px;
    background: var(--bg-elevated);
    box-shadow:
      0 0 0 1px var(--separator),
      0 1px 2px rgba(0, 0, 0, 0.04),
      0 10px 26px -20px rgba(0, 0, 0, 0.35);
    transition: opacity var(--duration-medium) var(--ease);
  }

  .scroll > .group:first-child {
    margin-top: 6px;
  }

  .group.disabled {
    opacity: 0.45;
    pointer-events: none;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 50px;
    padding: 6px 0;
  }

  .row + .row {
    border-top: 1px solid var(--separator);
  }

  .label {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 13.5px;
    color: var(--text-primary);
  }

  .label small {
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--text-tertiary);
  }

  .accent-row {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
    padding-block: 12px;
  }

  .accents {
    display: grid;
    gap: 6px;
  }

  .accent-presets {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(62px, 100%), 1fr));
    gap: 6px;
  }

  .accent-follow,
  .swatch-button {
    position: relative;
    border: 1px solid var(--border-primary);
    border-radius: 8px;
    background: var(--bg-elevated);
    color: var(--text-primary);
    cursor: pointer;
  }

  .accent-follow {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 46px;
    padding: 6px 30px 6px 10px;
    text-align: left;
  }

  .accent-theme-name {
    display: grid;
    gap: 1px;
    overflow-wrap: anywhere;
  }

  .accent-theme-name strong {
    font-size: 12.5px;
    font-weight: 650;
  }

  .accent-theme-name small {
    color: var(--text-secondary);
    font-size: 11px;
  }

  .swatch-button {
    display: grid;
    place-items: center;
    gap: 4px;
    min-height: 56px;
    padding: 6px 2px;
    font-size: 11.5px;
  }

  .swatch-button .swatch {
    background: var(--swatch);
  }

  .swatch {
    flex: none;
    width: 24px;
    height: 18px;
    border-radius: 5px;
    box-shadow: inset 0 0 0 1px var(--border-control);
  }

  .accent-follow:hover,
  .swatch-button:hover {
    background: var(--bg-hover);
  }

  .accent-follow.on,
  .swatch-button.on {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 8%, var(--bg-elevated));
  }

  .accent-check {
    position: absolute;
    inset: 4px 5px auto auto;
    display: grid;
    width: 14px;
    height: 14px;
    place-items: center;
    border-radius: 50%;
    color: var(--text-on-accent);
    background: var(--accent);
  }

  .accent-follow .accent-check {
    inset: 50% 10px auto auto;
    translate: 0 -50%;
  }

  /* Help under a card, marked with a small info glyph. */
  .note {
    position: relative;
    margin: 10px 4px 0;
    padding-left: 21px;
    font-size: 12px;
    line-height: 1.65;
    color: var(--text-tertiary);
  }

  .note::before {
    content: '';
    position: absolute;
    top: 2.5px;
    left: 2px;
    width: 14px;
    height: 14px;
    background: currentColor;
    opacity: 0.8;
    mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round'%3E%3Ccircle cx='12' cy='12' r='9'/%3E%3Cpath d='M12 11v5M12 7.5h.01'/%3E%3C/svg%3E") center / contain no-repeat;
  }

  /* Font pickers: each choice set in its own font. */
  .font-row {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 0;
  }

  .font-row + .font-row {
    border-top: 1px solid var(--separator);
  }

  .font-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
  }

  .font-chip {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    padding: 7px 10px;
    border: 1px solid var(--border-primary);
    border-radius: 8px;
    text-align: left;
    color: var(--text-primary);
    background: var(--bg-primary);
    transition: border-color var(--duration-fast) var(--ease), box-shadow var(--duration-fast) var(--ease);
  }

  .font-chip:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--accent) 50%, var(--border-primary));
  }

  .font-chip.on {
    border-color: var(--accent);
    box-shadow: 0 0 0 1px var(--accent);
  }

  .font-chip:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .font-name {
    overflow: hidden;
    font-size: 13px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .font-sample {
    overflow: hidden;
    font-size: 15px;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--text-secondary);
  }

  .font-chip:disabled .font-sample {
    font-family: system-ui, sans-serif;
    font-size: 11px;
  }

  .font-preview {
    margin: 0 0 12px;
    padding: 10px 12px;
    border-radius: 8px;
    font-size: 15px;
    line-height: 1.7;
    color: var(--text-primary);
    background: var(--bg-primary);
  }

  .font-preview code {
    display: block;
    margin-top: 4px;
    font-size: 13px;
    color: var(--text-secondary);
    white-space: pre;
  }

  .note.warn {
    color: var(--danger, #d33);
  }

  .link {
    padding: 0;
    border: none;
    font-size: 12px;
    color: var(--text-accent);
    background: none;
    cursor: pointer;
  }

  /* Slider: a thin track filled up to the thumb. */
  .slider {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .slider input {
    width: 200px;
    height: 4px;
    border-radius: 2px;
    appearance: none;
    background: linear-gradient(to right, var(--accent) var(--fill), var(--bg-active) var(--fill));
    outline: none;
  }

  .slider input::-webkit-slider-thumb {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    appearance: none;
    background: #ffffff;
    box-shadow:
      0 0 0 0.5px rgba(0, 0, 0, 0.2),
      0 1px 3px rgba(0, 0, 0, 0.3);
    cursor: grab;
  }

  .slider input:focus-visible::-webkit-slider-thumb {
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .value {
    width: 54px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    text-align: right;
    color: var(--text-secondary);
  }

  .segmented {
    display: inline-flex;
    padding: 2px;
    border-radius: 7px;
    background: var(--bg-active);
  }

  .segmented button {
    min-width: 52px;
    height: 24px;
    padding: 0 10px;
    border: none;
    border-radius: 5px;
    font-size: 12.5px;
    white-space: nowrap;
    color: var(--text-secondary);
    background: transparent;
    cursor: default;
  }

  .segmented button.on {
    font-weight: 600;
    color: var(--text-primary);
    background: var(--bg-elevated);
    box-shadow: var(--shadow-control), 0 0 0 0.5px var(--border-control);
  }

  .switch {
    position: relative;
    flex: none;
    width: 34px;
    height: 20px;
    padding: 0;
    border: none;
    border-radius: 10px;
    background: var(--bg-active);
    box-shadow: inset 0 0 0 0.5px var(--border-control);
    transition: background-color var(--duration-medium) var(--ease);
  }

  .switch.on {
    background: var(--accent);
  }

  .knob {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: #ffffff;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
    transition: transform var(--duration-medium) var(--ease);
  }

  .switch.on .knob {
    transform: translateX(14px);
  }

  /* Live preview of the table style (an isolated rendered document). */
  .table-preview {
    display: block;
    width: 100%;
    height: 150px;
    margin-top: 8px;
    border: none;
    border-radius: 8px;
    pointer-events: none;
  }

  .table-preview.code-preview {
    height: 172px;
  }

  /* Theme cards: 5 curated themes per appearance fit on one balanced row. */
  .themes {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 10px;
  }

  @media (max-width: 720px) {
    .themes {
      grid-template-columns: repeat(auto-fill, minmax(108px, 1fr));
    }
  }

  .theme-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 0;
    border: none;
    background: none;
    cursor: default;
  }

  .theme-preview {
    display: flex;
    width: 100%;
    height: 72px;
    overflow: hidden;
    border: 1px solid;
    border-radius: 8px;
    box-shadow: 0 0 0 0 transparent;
    transition: box-shadow var(--duration-fast) var(--ease);
  }

  .theme-card[data-theme='sakura-cream'] .theme-preview {
    border-radius: 18px;
  }

  .theme-card.selected .theme-preview {
    box-shadow: 0 0 0 3px var(--accent);
  }

  .tp-side {
    width: 28%;
  }

  .tp-body {
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex: 1;
    padding: 10px 8px;
  }

  .tp-heading,
  .tp-line {
    height: 4px;
    border-radius: 2px;
    opacity: 0.85;
  }

  .tp-heading {
    width: 60%;
    height: 6px;
  }

  .tp-line.short {
    width: 55%;
  }

  .theme-name {
    font-size: 12px;
    color: var(--text-secondary);
  }

  .theme-card.selected .theme-name {
    font-weight: 600;
    color: var(--text-primary);
  }

  /* Live preview of background + glass. */
  .preview {
    position: relative;
    height: 190px;
    overflow: hidden;
    border-radius: 12px;
    background: var(--backdrop-base, var(--bg-sidebar));
    box-shadow: 0 0 0 1px var(--separator);
  }

  .preview.empty {
    background: repeating-conic-gradient(var(--bg-hover) 0 25%, transparent 0 50%) 0 0 / 18px 18px;
  }

  .preview-image {
    position: absolute;
    inset: -12px;
    background-position: center;
  }

  .preview-hint {
    position: absolute;
    right: 14px;
    bottom: 12px;
    padding: 3px 9px;
    border-radius: 6px;
    font-size: 11px;
    color: var(--text-secondary);
    background: var(--bg-elevated);
  }

  .mock {
    position: absolute;
    inset: 18px 24px;
    display: flex;
    overflow: hidden;
    border-radius: 9px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
  }

  .mock-side,
  .mock-bar,
  .mock-doc {
    backdrop-filter: blur(var(--gb)) saturate(1.5);
  }

  .mock-side {
    display: flex;
    flex-direction: column;
    gap: 7px;
    width: 26%;
    padding: 26px 10px;
    background: color-mix(in srgb, var(--bg-sidebar) calc(var(--g) * 86%), transparent);
  }

  .mock-main {
    display: flex;
    flex-direction: column;
    flex: 1;
  }

  .mock-bar {
    display: flex;
    gap: 6px;
    height: 22px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--separator);
    background: color-mix(in srgb, var(--bg-toolbar) calc(var(--g) * 92%), transparent);
  }

  .mock-doc {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: 1;
    padding: 14px 18px;
    background: color-mix(in srgb, var(--bg-elevated) calc(var(--gd, 1) * 100%), transparent);
  }

  .mock i,
  .mock b {
    display: block;
    height: 5px;
    border-radius: 3px;
    background: var(--text-tertiary);
    opacity: 0.6;
  }

  .mock-bar i {
    width: 44px;
    height: 6px;
  }

  .mock b {
    width: 45%;
    height: 8px;
    background: var(--heading);
    opacity: 0.9;
  }

  .mock i.short {
    width: 60%;
  }

  /* Image gallery. */
  .gallery {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
    gap: 10px;
  }

  .tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    width: 100%;
    height: 66px;
    padding: 0;
    border: none;
    border-radius: 9px;
    font-size: 12px;
    color: var(--text-secondary);
    background: var(--bg-hover);
    background-size: cover;
    background-position: center;
    box-shadow: inset 0 0 0 1px var(--separator);
    cursor: default;
    transition: box-shadow var(--duration-fast) var(--ease);
  }

  .tile.add {
    border: 1.5px dashed var(--border-strong);
    box-shadow: none;
    background: transparent;
  }

  .tile.add:hover {
    color: var(--text-accent);
    border-color: var(--accent);
  }

  .tile.selected {
    box-shadow:
      0 0 0 3px var(--accent),
      inset 0 0 0 1px var(--separator);
  }

  .tile-wrap {
    position: relative;
  }

  .remove {
    position: absolute;
    top: -6px;
    right: -6px;
    display: none;
    place-items: center;
    width: 20px;
    height: 20px;
    padding: 0;
    border: none;
    border-radius: 50%;
    color: #ffffff;
    background: rgba(0, 0, 0, 0.65);
    box-shadow: 0 0 0 1.5px var(--bg-elevated);
  }

  .tile-wrap:hover .remove {
    display: grid;
  }

  /* Plugins. */
  .row-hint {
    margin: -6px 0 0;
    padding-bottom: 10px;
    font-size: 11px;
    color: var(--text-tertiary);
  }

  /* ---- Plugins: a header with the count, then one card per plugin. ---- */
  .plugins-hero {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 20px;
    margin: 6px 2px 16px;
  }

  .hero-count {
    display: flex;
    align-items: baseline;
    gap: 6px;
    margin: 0;
    color: var(--text-secondary);
    font-size: 13px;
  }

  .hero-count strong {
    font-size: 26px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: -0.02em;
    color: var(--text-bright);
    font-variant-numeric: tabular-nums;
  }

  .hero-badge {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 6px;
    padding: 5px 11px 5px 9px;
    border-radius: 999px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--success, var(--accent));
    background: color-mix(in srgb, var(--success, var(--accent)) 12%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--success, var(--accent)) 26%, transparent);
  }

  .plugin-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  /* Each plugin brings one hue; everything else is tinted from it. */
  .plugin {
    --plugin: var(--accent);
    --icon-col: 44px;
    position: relative;
    overflow: hidden;
    border-radius: 14px;
    background:
      radial-gradient(130% 120% at 0% 0%, color-mix(in srgb, var(--plugin) 9%, transparent), transparent 46%),
      var(--bg-elevated);
    box-shadow:
      0 0 0 1px var(--separator),
      0 1px 2px rgba(0, 0, 0, 0.04),
      0 8px 24px -16px color-mix(in srgb, var(--plugin) 45%, transparent);
    transition: box-shadow var(--duration-medium) var(--ease), opacity var(--duration-medium) var(--ease);
  }

  .plugin:hover {
    box-shadow:
      0 0 0 1px color-mix(in srgb, var(--plugin) 35%, var(--separator)),
      0 1px 2px rgba(0, 0, 0, 0.05),
      0 12px 28px -16px color-mix(in srgb, var(--plugin) 55%, transparent);
  }

  .plugin[data-plugin='webview'] { --plugin: #4f86e8; }
  .plugin[data-plugin='pdf'] { --plugin: #e0574f; }
  .plugin[data-plugin='html'] { --plugin: #e08a32; }
  .plugin[data-plugin='data'] { --plugin: #389e6c; }
  .plugin[data-plugin='graph'] { --plugin: #7b67dc; }
  .plugin[data-plugin='anchor'] { --plugin: #179a8f; }

  .plugin.off {
    background: var(--bg-elevated);
    box-shadow: 0 0 0 1px var(--separator);
  }

  .plugin-head {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 16px 18px 14px;
  }

  .plugin-icon {
    display: grid;
    flex: none;
    place-items: center;
    width: var(--icon-col);
    height: var(--icon-col);
    border-radius: 12px;
    color: var(--plugin);
    background: color-mix(in srgb, var(--plugin) 13%, var(--bg-elevated));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--plugin) 24%, transparent);
    transition: filter var(--duration-medium) var(--ease);
  }

  .plugin.off .plugin-icon {
    filter: grayscale(1);
    opacity: 0.6;
  }

  .plugin-meta {
    flex: 1;
    min-width: 0;
  }

  .plugin-title {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 4px 10px;
  }

  .plugin-name {
    font-size: 14.5px;
    font-weight: 650;
    letter-spacing: 0.01em;
    color: var(--text-bright);
  }

  .plugin.off .plugin-name {
    color: var(--text-secondary);
  }

  .plugin-tag {
    font-size: 11px;
    color: var(--text-tertiary);
    font-variant-numeric: tabular-nums;
  }

  .plugin-summary {
    display: -webkit-box;
    margin: 4px 0 0;
    overflow: hidden;
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--text-secondary);
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }

  /* Settings sit in the card, lined up under the name rather than boxed again. */
  .plugin-body {
    margin: 0 18px 0 calc(18px + var(--icon-col) + 14px);
    padding-bottom: 8px;
    border-top: 1px solid var(--separator);
  }

  .plugin-body .row {
    min-height: 46px;
  }

  .plugin-body .row-hint {
    margin: -4px 0 8px;
  }

  .actions {
    display: flex;
    gap: 8px;
    flex: none;
  }

  .plugin-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 9px 18px;
    border-top: 1px solid var(--separator);
    background: color-mix(in srgb, var(--text-primary) 2.5%, transparent);
  }

  .perm-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
  }

  .perm-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 9px;
    border-radius: 999px;
    font-size: 11px;
    line-height: 18px;
    color: var(--text-secondary);
    background: var(--bg-elevated);
    box-shadow: inset 0 0 0 1px var(--separator);
    cursor: help;
  }

  .perm-pill::before {
    content: '';
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--plugin);
  }

  .disclosure {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
    padding: 3px 4px 3px 8px;
    border: none;
    border-radius: 6px;
    font-size: 12px;
    color: var(--text-secondary);
    background: none;
    cursor: default;
  }

  .disclosure:hover {
    color: var(--text-primary);
    background: var(--bg-hover);
  }

  .chevron {
    display: grid;
    transition: transform var(--duration-fast) var(--ease);
  }

  .chevron.open {
    transform: rotate(90deg);
  }

  .details {
    display: grid;
    grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
    gap: 20px;
    padding: 14px 18px 16px;
    border-top: 1px solid var(--separator);
  }

  .details h4 {
    margin: 0 0 8px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.06em;
    color: var(--text-tertiary);
  }

  .features {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--text-primary);
  }

  .features li {
    display: flex;
    gap: 8px;
  }

  .features li :global(svg) {
    flex: none;
    margin-top: 3px;
    color: var(--plugin);
  }

  .permissions {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin: 0;
  }

  .permission dt {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-primary);
  }

  .permission dd {
    margin: 2px 0 0;
    font-size: 12px;
    line-height: 1.55;
    color: var(--text-secondary);
  }

  @media (max-width: 1000px) {
    .details {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 800px) {
    .row:has(> :is(.segmented, .slider, .actions)) {
      align-items: flex-start;
      flex-direction: column;
      gap: 6px;
      padding-block: 9px;
    }

    .segmented,
    .actions {
      flex-wrap: wrap;
      max-width: 100%;
    }

    .slider {
      width: 100%;
    }

    .slider input {
      width: min(200px, 100%);
      min-width: 0;
    }

    .value {
      flex: none;
    }

    .label small {
      overflow-wrap: anywhere;
    }
  }

  @media (max-width: 620px) {
    .window {
      width: calc(100vw - 24px);
      height: min(600px, calc(100dvh - 24px));
    }

    .nav,
    .heading h2 {
      display: none;
    }

    .section-select {
      display: block;
    }

    header {
      padding: 12px 12px 8px;
    }

    .scroll {
      padding-inline: 12px;
    }

    .group {
      padding-inline: 10px;
    }

    .font-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 520px) {
    .accent-presets {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (max-width: 620px) and (max-height: 300px) {
    .page-intro {
      display: none;
    }
  }
</style>
