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
  import { activeMarkCounts, cleanActiveAnchors, cleanWorkspaceAnchors, openDataDialog, openHtmlDialog, openPdfDialog, openWebPicker, PLUGINS } from '../state/plugins'
  import { openDocumentTasks } from '../state/document-tasks.svelte'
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
  import PluginGlyph from './PluginGlyph.svelte'
  import Icon, { type IconName } from './Icon.svelte'
  import ShortcutRecorder from './ShortcutRecorder.svelte'
  import { CUSTOMIZABLE_SHORTCUTS, defaultKeys, shortcutConflict } from '../state/commands'
  import { toAccelerator } from '../../../shared/shortcuts'
  import { CJK_FONTS, codeStack, LATIN_FONTS, MONO_FONTS, readFonts, textStack, type FontChoice, type FontPreset } from '../../../shared/fonts'
  import { isInstalled } from '../lib/font-detect'
  import { SETTINGS_CATALOG } from '../lib/settings-catalog'
  import { searchSettings } from '../lib/settings-search'
  import { ACCENTS } from '../../../shared/accents'

  type Section = typeof ui.settingsSection

  const SECTIONS: { id: Section; label: string; icon: IconName; group: string; intro: string }[] = [
    { id: 'appearance', label: '界面外观', icon: 'sun', group: '工作台', intro: '主题和缩放应用于整个窗口。' },
    { id: 'background', label: '窗口材质', icon: 'image', group: '工作台', intro: '先选背景，再调图片和面板的透光程度。' },
    { id: 'typography', label: '文档排版', icon: 'book', group: '文档', intro: '调整正文与代码的显示，不修改文件内容。' },
    { id: 'editor', label: '阅读与编辑', icon: 'pencil', group: '文档', intro: '选择打开文档的方式和编辑时显示的标记。' },
    { id: 'files', label: '文件与存储', icon: 'file', group: '文档', intro: '区分原文件、恢复副本和备忘录的存放方式。' },
    { id: 'shortcuts', label: '快捷键', icon: 'command', group: '工具', intro: '点按右侧按键，录入新的组合键。' },
    { id: 'plugins', label: '插件', icon: 'puzzle', group: '工具', intro: '开关控制入口，展开可调整选项、查看权限。' },
    { id: 'advanced', label: '高级', icon: 'gear', group: '工具', intro: '设置会自动保存到这台电脑。' }
  ]
  const section = $derived(SECTIONS.find(item => item.id === ui.settingsSection))
  let query = $state('')
  let searchInput: HTMLInputElement | undefined = $state()
  const matches = $derived(searchSettings(query, SETTINGS_CATALOG))

  // Keep the current palette in view unless the user asks to compare both.
  let comparePalettes = $state(false)
  const typeLinks = [
    ['spacing', '版心'], ['fonts', '字体'], ['tables', '表格'], ['code', '代码块']
  ] as const

  function navigate(id: Section) {
    query = ''
    ui.settingsSection = id
  }

  async function locate(id: Section, anchor: string) {
    navigate(id)
    if (id === 'appearance' && anchor === 'theme') comparePalettes = true
    if (id === 'plugins' && anchor.startsWith('plugin-')) {
      expanded[anchor.slice('plugin-'.length)] = true
    }
    await tick()
    const target = scroller?.querySelector<HTMLElement>(`#pref-${anchor}`)
    if (target) {
      target.focus({ preventScroll: true })
      target.scrollIntoView({ block: 'start', behavior: 'instant' })
    }
  }

  function searchKey(event: KeyboardEvent) {
    if (event.isComposing || !query.trim() || !matches.length) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      scroller?.querySelector<HTMLButtonElement>('.result')?.focus()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      void locate(matches[0].section, matches[0].anchor)
    }
  }

  // One Tab stop per segmented group. Arrow keys select without leaving it.
  function moveRadio(event: KeyboardEvent) {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
    const el = event.currentTarget as HTMLButtonElement
    const buttons = Array.from(el.parentElement!.querySelectorAll<HTMLButtonElement>('button[role="radio"]:enabled'))
    const index = buttons.indexOf(el)
    if (index < 0) return
    const delta = ['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : ['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : 0
    if (!delta && event.key !== 'Home' && event.key !== 'End') return
    event.preventDefault()
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + delta + buttons.length) % buttons.length
    buttons[next].focus()
    buttons[next].click()
  }

  function moveResult(event: KeyboardEvent) {
    if (event.isComposing) return
    const el = event.currentTarget as HTMLButtonElement
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (event.key === 'ArrowDown') (el.nextElementSibling as HTMLElement | null)?.focus()
      else if (el.previousElementSibling?.matches('.result')) (el.previousElementSibling as HTMLElement).focus()
      else searchInput?.focus()
    }
  }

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
    void query
    if (scroller) scroller.scrollTop = 0
  })

  // Names of the choices and the effective style of each theme.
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
    if (!ui.settingsOpen || ui.settingsSection !== 'typography') return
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

  $effect(() => {
    if (!ui.settingsOpen || ui.settingsSection !== 'plugins' || !ui.settingsPlugin || !scroller) return
    const requested = ui.settingsPlugin
    ui.settingsPlugin = null
    void locate('plugins', 'plugin-' + requested)
  })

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
    // A theme card is an apply action, not a hidden preset edit. Keep
    // "follow system" intact unless the user deliberately crosses appearances.
    set({
      ...(theme.dark ? { darkTheme: theme.id } : { lightTheme: theme.id }),
      ...(theme.dark === app.isDark ? {} : { appearance: theme.dark ? 'dark' : 'light' })
    })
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
    query = ''
    comparePalettes = false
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
    if (event.isComposing) return
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') {
      event.preventDefault()
      searchInput?.focus()
      searchInput?.select()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      if (query) {
        query = ''
        searchInput?.focus()
      } else close()
    } else if (event.key === 'Tab') {
      if (!panel) return
      const controls = [...panel.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled)')]
        .filter((control) => control.tabIndex >= 0 && !control.closest('[inert]') && control.getClientRects().length > 0)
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
        aria-valuetext={shown}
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

{#snippet segmented<T extends string>(label: string, options: { id: T; label: string }[], value: T, onChange: (v: T) => void, hint?: string)}
  <div class="row">
    <span class="label">{label}{#if hint}<small>{hint}</small>{/if}</span>
    <div class="segmented" role="radiogroup" aria-label={label}>
      {#each options as option (option.id)}
        <button type="button" role="radio" tabindex={value === option.id || (!options.some(o => o.id === value) && option === options[0]) ? 0 : -1} onkeydown={moveRadio} aria-checked={value === option.id} class:on={value === option.id} onclick={() => onChange(option.id)}>
          {option.label}
        </button>
      {/each}
    </div>
  </div>
{/snippet}

{#snippet fontRow(label: string, list: readonly FontPreset[], value: string | null, sample: string, fallback: string, onPick: (id: string) => void)}
  {@const firstEnabled = list.find(font => installed.get(font.family))}
  {@const focusId = list.find(font => value === font.id && installed.get(font.family))?.id ?? firstEnabled?.id}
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
          tabindex={focusId === font.id ? 0 : -1}
          onkeydown={moveRadio}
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
  {@const active = selected && theme.dark === app.isDark}
  <button type="button" class="theme-card" title={theme.name} class:active data-theme={theme.id} onclick={() => pickTheme(theme)}
    aria-pressed={active} aria-label={`${theme.name} · ${theme.dark ? '深色' : '浅色'}${active ? '，当前使用' : ''}`}>
    <span class="theme-preview" aria-hidden="true" style:background={theme.background} style:color={theme.text}
      style:--paper-ink={theme.accent} style:--book-cloth={theme.sidebar} style:--page-edge={theme.border}>
      <span class="specimen" style:color={theme.markdown?.heading ?? theme.bright}>Aa</span>
      <span class="pigments"><i style:background={theme.accent}></i><i style:background={theme.markdown?.bold ?? theme.text}></i><i style:background={theme.muted}></i></span>
      {#if active}<span class="tp-current"><Icon name="check" size={11} /></span>{/if}
    </span>
    <span class="theme-name">{theme.name.split(' ')[0]}</span>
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
      <nav class="nav" aria-label="设置分类">
        <div class="nav-title">设置</div>
        {#each SECTIONS as section, i (section.id)}
          {#if i === 0 || SECTIONS[i-1].group !== section.group}
            <span class="nav-group">{section.group}</span>
          {/if}
          <button class="nav-item" class:on={ui.settingsSection === section.id} data-section={section.id} aria-current={ui.settingsSection === section.id ? "page" : undefined} onclick={() => navigate(section.id)}>
            <span class="nav-icon"><Icon name={section.icon} size={15} /></span>
            {section.label}
          </button>
        {/each}
      </nav>

      <section class="content">
        <header>
          <div class="heading">
            <select class="section-select" aria-label="设置分类" value={ui.settingsSection} onchange={(event) => navigate(event.currentTarget.value as Section)}>
              {#each SECTIONS as item (item.id)}
                <option value={item.id}>{item.label}</option>
              {/each}
            </select>
            <h2>{query.trim() ? '查找设置' : section?.label}</h2>
            {#if section?.intro && !query.trim()}<p class="page-intro">{section.intro}</p>{/if}
          </div>
          <label class="settings-search">
            <Icon name="search" size={15} />
            <input bind:this={searchInput} title="查找设置 (Ctrl+F)" bind:value={query} type="search" placeholder="查找设置" aria-label="查找设置" onkeydown={searchKey} />
            {#if !query}<kbd>{app.isMac ? '⌘F' : 'Ctrl F'}</kbd>{/if}
          </label>
          <button class="close" aria-label="关闭" onclick={close}><Icon name="x" size={14} /></button>
        </header>

        {#if !query.trim() && ui.settingsSection === 'typography'}
          <nav class="jump" aria-label="跳到排版选项">
            {#each typeLinks as [anchor, name]}
              <button type="button" onclick={() => void locate('typography', anchor)}>{name}</button>
            {/each}
          </nav>
        {/if}
        <div class="scroll" bind:this={scroller}>
          {#if query.trim()}
            <div class="search-caption" role="status">{matches.length ? '匹配的设置' : '没有找到相关设置'}</div>
            {#each matches as match (match.section + ':' + match.anchor + ':' + match.label)}
              <button type="button" class="result" onkeydown={moveResult} onclick={() => void locate(match.section, match.anchor)}>
                <span>{match.label}</span><small>{SECTIONS.find(item => item.id === match.section)?.label}</small><Icon name="arrow-right" size={13} />
              </button>
            {:else}
              <p class="note">试试「字体」「续读」或「自动保存」。按 Esc 返回当前分类。</p>
            {/each}
          {:else if ui.settingsSection === 'appearance'}
            <div class="group display-options">
              <div id="pref-mode" tabindex="-1">
                {@render segmented('明暗模式', [
                  { id: 'auto', label: '跟随系统' },
                  { id: 'light', label: '浅色' },
                  { id: 'dark', label: '深色' }
                ], s.appearance, (v) => set({ appearance: v }))}
              </div>
              <div id="pref-scale" tabindex="-1">
                {@render segmented('界面缩放', UI_SCALES, s.uiScale === 'auto' ? 'auto' : String(s.uiScale), (v) => set({ uiScale: v === 'auto' ? 'auto' : Number(v) }), app.uiScale.auto ? '自动 · 当前 ' + percent(app.uiScale.factor) : '自动时随显示器调整')}
              </div>
            </div>
            <div class="section-title">
              <h3 id="pref-theme" tabindex="-1">配色主题 <span>{accentTheme.name}</span></h3>
              <button type="button" class="compare" aria-expanded={comparePalettes} onclick={() => comparePalettes = !comparePalettes}>
                {comparePalettes ? '收起对比' : '对比全部主题'}
                <Icon name={comparePalettes ? 'chevron-up' : 'chevron'} size={12} />
              </button>
            </div>
            {#each (comparePalettes ? [false, true] : [app.isDark]) as dark (dark)}
              {#if comparePalettes}<h4 class="family">{dark ? '深色' : '浅色'}</h4>{/if}
              <div class="themes">
                {#each THEMES.filter((t) => t.dark === dark) as theme (theme.id)}{@render themeCard(theme)}{/each}
              </div>
            {/each}
            <h3 id="pref-accent" tabindex="-1">强调色 <span>链接、按钮与选中项</span></h3>
            <div class="accents" role="radiogroup" aria-label="强调色">
              <label class="accent-follow" class:on={!s.accentColor} style:--swatch={accentTheme.accent}>
                <input type="radio" name="workbench-accent" value="" checked={!s.accentColor} aria-label="跟随主题" onchange={() => set({ accentColor: '' })} />
                <span class="swatch" aria-hidden="true"></span>
                <span class="accent-theme-name"><strong>跟随主题</strong><small>{accentTheme.name}</small></span>
                {#if !s.accentColor}<span class="accent-check" aria-hidden="true"><Icon name="check" size={13} /></span>{/if}
              </label>
              <div class="accent-presets">
                {#each ACCENTS as accent (accent.id)}
                  <label class="swatch-button" class:on={s.accentColor === accent.id} style:--swatch={app.isDark ? accent.dark : accent.light}>
                    <input type="radio" name="workbench-accent" value={accent.id} checked={s.accentColor === accent.id} aria-label={accent.label} onchange={() => set({ accentColor: accent.id })} />
                    <span class="swatch" aria-hidden="true"></span>
                    <span>{accent.label}</span>
                    {#if s.accentColor === accent.id}<span class="accent-check" aria-hidden="true"><Icon name="check" size={12} /></span>{/if}
                  </label>
                {/each}
              </div>
            </div>
            <h3 id="pref-tree" tabindex="-1">侧边栏</h3>
            <div class="group">
              {@render toggle('彩色文件夹图标', s.folderIcons, (v) => set({ folderIcons: v }), '右键文件夹即可更换图案。关闭后保留选择，统一显示文件夹。')}
            </div>
            <div class="related">
              <button onclick={() => void locate('background', 'wallpaper')}><Icon name="image" size={15} />背景与磨砂<Icon name="chevron" size={13} /></button>
              <button onclick={() => void locate('typography', 'spacing')}><Icon name="book" size={15} />正文字号与宽度<Icon name="chevron" size={13} /></button>
            </div>
          {:else if ui.settingsSection === 'background'}
            <!-- Live miniature of the window with the current picture and glass. -->
            <div class="backdrop-layout">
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

              <div class="wallpapers">
                <h3 id="pref-wallpaper" tabindex="-1">图片库</h3>
                <div class="gallery">
                  <button class="tile add" onclick={importImage} disabled={importing} aria-label="导入图片">
                    <Icon name="plus" size={20} />
                    <span>{importing ? '导入中…' : '导入图片'}</span>
                  </button>
                  <button class="tile none" class:selected={!s.backgroundImage} onclick={() => set({ backgroundImage: '' })}>
                    <span>无背景</span>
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
              </div>
            </div>
            <h3>图片显示</h3>
            <div class="group" class:disabled={!s.backgroundImage} inert={!s.backgroundImage}>
              {@render segmented('填充方式', FITS, s.backgroundFit, (v) => set({ backgroundFit: v }))}
              {@render slider('图片可见度', s.backgroundOpacity, 0.05, 1, 0.01, percent(s.backgroundOpacity), (v) => set({ backgroundOpacity: v }, 300))}
              {@render slider('图片模糊', s.backgroundBlur, 0, 40, 1, `${s.backgroundBlur}px`, (v) => set({ backgroundBlur: v }, 300))}
            </div>
            <h3 id="pref-glass" tabindex="-1">面板材质</h3>
            <div class="group" class:disabled={!s.backgroundImage} inert={!s.backgroundImage}>
              {@render slider('面板不透明度', s.glassOpacity, 0.3, 1, 0.01, percent(s.glassOpacity), (v) => set({ glassOpacity: v }, 300))}
              {@render slider('磨砂强度', s.glassBlur, 0, 40, 1, `${s.glassBlur}px`, (v) => set({ glassBlur: v }, 300))}
              {@render toggle('正文区也使用磨砂', s.glassContent, (v) => set({ glassContent: v }), '默认仅侧边栏与工具栏透出背景，正文保持实底以保证长文可读性')}
            </div>
            <p class="note">
              调高不透明度或磨砂强度，可让文字更清晰。
              <button class="link" onclick={resetGlass}>恢复图片与面板默认值</button>
            </p>
          {:else if ui.settingsSection === 'typography'}
            <h3 id="pref-spacing" tabindex="-1">字号与版心</h3>
            <div class="group">
              {@render slider('字号', s.fontSize, 12, 26, 1, `${s.fontSize}px`, (v) => set({ fontSize: v }, 300))}
              {@render slider('行高', s.lineHeight, 1.2, 2.2, 0.05, s.lineHeight.toFixed(2), (v) => set({ lineHeight: Math.round(v * 100) / 100 }, 300))}
              {@render toggle('左对齐（全宽）', s.alignLeft, (v) => set({ alignLeft: v }), 'Ctrl+Alt+L · 关闭后可自定义文本宽度')}
              <div class="dependent" inert={s.alignLeft} class:muted={s.alignLeft}>
                {@render slider('文本宽度', s.editorWidth, 600, 2000, 40, `${s.editorWidth}px`, (v) => set({ editorWidth: v }, 300))}
              </div>
            </div>
            <div class="font-preview" style:font-family={s.fontFamily} style:font-size={s.fontSize + 'px'} style:line-height={s.lineHeight}>
              纸上有山水，字里见日常。 A page of notes.
              <code style:font-family={s.codeFontFamily}>notes.today()  # 今日笔记</code>
            </div>
            <h3 id="pref-fonts" tabindex="-1">字体</h3>
            <div class="group">
              {@render fontRow('中文字体', CJK_FONTS, fonts.cjk, '永和九年', 'sans-serif', (id) => pickFont({ cjk: id }))}
              {@render fontRow('英文字体', LATIN_FONTS, fonts.latin, 'Aa Bb 123', 'sans-serif', (id) => pickFont({ latin: id }))}
              {@render fontRow('代码字体', MONO_FONTS, fonts.mono, '{ } 0O 1lI', 'monospace', (id) => pickFont({ mono: id }))}
            </div>
            <p class="note">
              代码里的中文注释也使用中文字体。灰色选项表示本机未安装。
              {#if !fonts.latin || !fonts.cjk || !fonts.mono}当前有一项是 settings.yaml 里手写的自定义字体，重新选择会替换它。{/if}
            </p>
            <h3 id="pref-tables" tabindex="-1">表格样式</h3>
            <div class="group">
              {@render segmented('表格样式', TABLE_STYLE_OPTIONS, s.tableStyle, (v) => set({ tableStyle: v }))}
              <iframe class="table-preview" title="表格样式预览" sandbox="allow-same-origin" srcdoc={tablePreview} tabindex="-1"></iframe>
            </div>
            <p class="note">
              主题默认：{TABLE_STYLE_NAMES[resolveTableStyle('theme', app.theme)]}。报告可选「简约」三线表，长表可选「斑马纹」。导出时沿用所选样式。
            </p>
            <h3 id="pref-code" tabindex="-1">代码块样式</h3>
            <div class="group">
              {@render segmented('代码块样式', CODE_STYLE_OPTIONS, s.codeStyle, (v) => set({ codeStyle: v }))}
              <iframe class="table-preview code-preview" title="代码块样式预览" sandbox="allow-same-origin" srcdoc={codePreview} tabindex="-1"></iframe>
            </div>
            <p class="note">
              主题默认：{CODE_STYLE_NAMES[resolveCodeStyle('theme', app.theme)]}。「纸张」和正文同色，「终端」始终为深色。导出时沿用所选样式。
            </p>
          {:else if ui.settingsSection === 'editor'}
            <h3 id="pref-opening" tabindex="-1">打开文档</h3>
            <div class="group">
              {@render segmented('打开文件时的默认模式', MODES, s.defaultMode, (v) => set({ defaultMode: v }))}
              <div class="mode-sample">
                {#if s.defaultMode === 'source'}
                  <code>## 读书笔记</code><code>记录 **关键结论** 和出处。</code>
                {:else}
                  <strong>读书笔记</strong><span>记录 <b>关键结论</b> 和出处。{#if s.defaultMode === 'edit'}<i></i>{/if}</span>
                {/if}
                <small>{s.defaultMode === 'source' ? '直接编写 Markdown' : s.defaultMode === 'reading' ? '只读预览' : '边写边排版'}</small>
              </div>
              {@render toggle('重新打开时续读', s.rememberReadingPosition, (v) => set({ rememberReadingPosition: v }), '在阅读模式打开未变更的 Markdown 时，回到上次阅读的行。本机最多记住 150 份已保存文件的位置，不存正文；关闭即清除。')}
            </div>
            <h3 id="pref-writing" tabindex="-1">编辑行为</h3>
            <div class="group">
              {@render toggle('纯所见即所得', s.wysiwygStrict, (v) => set({ wysiwygStrict: v }), '编辑模式下光标处也不显示 Markdown 标记（**、#、[[ ]]）；用格式栏或快捷键排版')}
            </div>
            <div class="related">
              <button onclick={() => void locate('typography', 'fonts')}><Icon name="book" size={15} />文档字体<Icon name="chevron" size={13} /></button>
              <button onclick={() => void locate('files', 'saving')}><Icon name="file" size={15} />自动保存<Icon name="chevron" size={13} /></button>
            </div>
          {:else if ui.settingsSection === 'files'}
            <h3 id="pref-saving" tabindex="-1">写入原文件</h3>
            <div class="group">
              {@render toggle('自动保存', s.autoSave, (v) => set({ autoSave: v }), '停止输入后自动保存已有路径的普通文件。备忘录单独自动保存。')}
              <div class="dependent" inert={!s.autoSave} class:muted={!s.autoSave}>
                {@render slider('自动保存延迟', s.autoSaveDelayMs, 500, 10000, 500, `${(s.autoSaveDelayMs / 1000).toFixed(1)} 秒`, (v) => set({ autoSaveDelayMs: v }, 300))}
              </div>
            </div>
            <h3 id="pref-recovery" tabindex="-1">意外关闭后的恢复</h3>
            <div class="group">
              {@render toggle('本地草稿恢复', s.draftRecovery, (v) => set({ draftRecovery: v }), '为未保存的文本创建本地明文恢复副本，不修改原文件。关闭后不再创建或更新副本；已保留的草稿可手动处理。')}
            </div>
            <h3 id="pref-folders" tabindex="-1">工作区与备忘录</h3>
            <div class="group">
              {@render toggle('拖入文件时复制到工作区', s.importOnDrop, (v) => set({ importOnDrop: v }), '打开文件夹时，从外部拖入的文件会复制进工作区再打开；关闭后只打开原文件')}
              <div class="row">
                <span class="label">备忘录位置<small title={app.notesDir ?? ''}>{app.notesDir ?? '文档\\xxpang Notes'}</small></span>
                <span class="actions">
                  {#if s.notesDir}<button class="btn" onclick={() => void setNotesDir('')}>恢复默认</button>{/if}
                  <button class="btn" onclick={chooseNotesDir}>更改…</button>
                </span>
              </div>
            </div>
          {:else if ui.settingsSection === 'shortcuts'}
            <h3 id="pref-global-keys" tabindex="-1">全局唤起</h3>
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
            <h3 id="pref-markup-keys" tabindex="-1">正文标记</h3>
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
            <p class="note"><kbd>Esc</kbd> 取消录入　<kbd>Backspace</kbd> 清除快捷键。正文标记也可用于阅读模式和表格。</p>
          {:else if ui.settingsSection === 'plugins'}
            {@const enabledCount = PLUGINS.filter((plugin) => s[plugin.setting]).length}
            <div class="plugins-hero" id="pref-plugins" tabindex="-1">
              <p class="hero-count"><strong>{enabledCount}</strong><span>/ {PLUGINS.length} 已启用</span></p>
              <span class="hero-badge"><Icon name="shield" size={15} />本机运行 · 不下载代码</span>
            </div>
            <div class="plugin-list">
              {#each PLUGINS as plugin (plugin.id)}
                {@const enabled = s[plugin.setting]}
                {@const open = expanded[plugin.id] === true}
                <article class="plugin" id={'pref-plugin-' + plugin.id} tabindex="-1" class:off={!enabled} data-plugin={plugin.id}>
                  <div class="plugin-head">
                    <span class="plugin-icon"><PluginGlyph id={plugin.id} size={33} /></span>
                    <button type="button" class="plugin-meta" aria-expanded={open} aria-controls={'extras-' + plugin.id}
                      onclick={() => expanded[plugin.id] = !open}>
                      <span class="plugin-title">
                        <span class="plugin-name">{plugin.name}</span>
                      </span>
                      <span class="plugin-summary">{plugin.summary}</span>
                    </button>
                    <button type="button" class="disclosure" aria-expanded={open} aria-controls={'extras-' + plugin.id}
                      onclick={() => expanded[plugin.id] = !open}>
                      <span>{open ? '收起详情' : '查看详情'}</span>
                      <span class="chevron" class:open><Icon name="chevron" size={13} /></span>
                    </button>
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

                  <div class="plugin-extras" id={'extras-' + plugin.id} hidden={!open}>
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
                        {:else if plugin.id === 'data'}
                          <div class="row">
                            <span class="label">表格与数据树<small>只读查看 CSV、TSV 和 JSON，编辑时切换到源码。</small></span>
                            <button class="btn" onclick={() => runPluginAction(() => void openDataDialog())}>打开数据文件…</button>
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
                        {:else if plugin.id === 'document-tasks'}
                          <div class="row">
                            <span class="label">章节清单<small>在大纲里查看当前 Markdown 的待办事项，不扫描其他文件</small></span>
                            <button class="btn" disabled={!tabs.active?.markdown} onclick={() => runPluginAction(openDocumentTasks)}>查看本文待办</button>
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
                      <span class="plugin-tag">内置 · v{plugin.version}</span>
                      <div class="perm-pills" aria-label="需要的权限">
                        {#each plugin.permissions as permission (permission.label)}
                          <span class="perm-pill" title={permission.detail}>{permission.label}</span>
                        {/each}
                      </div>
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
                  </div>
                </article>
              {/each}
            </div>
          {:else}
            <h3 id="pref-config" tabindex="-1">本机配置</h3>
            <div class="group">
              <div class="row">
                <span class="label">配置文件<small>所有设置都保存在 settings.yaml，可直接编辑</small></span>
                <button class="btn" onclick={openSettingsFile}>打开</button>
              </div>
              <div class="row">
                <span class="label">配置文件夹<small>包括背景图片库与会话记录</small></span>
                <button class="btn" onclick={revealConfig}>在文件资源管理器中显示</button>
              </div>
            </div>
            <div class="related">
              <button onclick={() => void locate('files', 'recovery')}><Icon name="shield" size={15} />本地草稿恢复<Icon name="chevron" size={13} /></button>
              <button onclick={() => void locate('files', 'folders')}><Icon name="folder" size={15} />备忘录位置<Icon name="chevron" size={13} /></button>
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
    background: color-mix(in srgb, var(--overlay) 60%, transparent);
  }

  /* A bookcloth index, a quiet page, and opaque control surfaces. Keep the
     material colors independent of any wallpaper under the dialog. */
  .window {
    --sheet: color-mix(in srgb, var(--bg-primary-solid) 75%, var(--bg-sidebar-solid));
    --index: color-mix(in srgb, var(--bg-sidebar-solid) 97%, var(--text-primary));
    --card: color-mix(in srgb, var(--bg-elevated) 86%, var(--sheet));
    --rule: color-mix(in srgb, var(--text-primary) 11%, var(--sheet));
    --on: color-mix(in srgb, var(--accent) 10%, var(--card));
    --mid: color-mix(in srgb, var(--text-secondary) 83%, var(--text-primary));
    --gutter: clamp(17px, 2.6vw, 30px);
    display: flex;
    width: min(930px, calc(100vw - 44px));
    height: min(668px, calc(100dvh - 52px));
    overflow: hidden;
    border: 1px solid var(--paper-control-edge);
    border-radius: 16px;
    background: var(--sheet);
    backdrop-filter: none;
  }
  .nav {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 3px;
    width: clamp(154px, 19vw, 184px);
    padding: 21px 12px;
    overflow-y: auto;
    background: var(--index);
    border-right: 1px solid var(--rule);
  }
  .nav-title { margin: 0 12px 8px; color: var(--text-bright); font-size: 19px; font-weight: 650; }
  .nav-group { margin: 18px 12px 4px; font-size: 11px; letter-spacing: .08em; font-weight: 550; color: var(--mid); }
  .nav-item {
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 0 12px;
    min-height: 35px;
    flex-shrink: 0;
    border: none;
    border-radius: 8px;
    color: var(--mid);
    background: transparent;
    text-align: left;
  }
  .nav-item:hover, .close:hover, .compare:hover, .jump button:hover, .related button:hover { background: var(--bg-hover); }
  .nav-icon { display: grid; place-items: center; }
  .nav-item.on {
    color: var(--text-bright);
    background: var(--card);
    box-shadow: 0 1px 3px color-mix(in srgb, var(--text-primary) 8%, transparent), 0 0 0 1px var(--rule);
    font-weight: 600;
  }
  .nav-item.on .nav-icon { color: var(--text-accent); }
  .nav-item.on::after { content: ''; margin-left: auto; width: 5px; height: 5px; border-radius: 50%; background: var(--accent); }
  .content { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }
  header {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(120px, 185px) 28px;
    align-items: center;
    gap: 12px;
    padding: 19px var(--gutter) 14px;
    border-bottom: 1px solid var(--rule);
  }
  .heading { min-width: 0; }
  .scroll button:not(:disabled), .nav-item, .close, .jump button { cursor: pointer; }
  .section-select {
    display: none;
    max-width: 100%;
    min-height: 30px;
    padding-inline: 6px;
    border: 1px solid var(--border-control);
    border-radius: 7px;
    color: var(--text-primary);
    background: var(--card);
    font: inherit;
  }
  h2 { margin: 0; font-size: 20px; font-weight: 650; line-height: 1.35; color: var(--text-bright); letter-spacing: -.02em; }
  .page-intro { margin: 4px 0 0; font-size: 12px; line-height: 1.5; color: var(--mid); }
  .close { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 7px; background: none; color: var(--mid); }
  .settings-search { display: flex; align-items: center; gap: 6px; padding: 0 8px; min-width: 0; background: var(--card); color: var(--mid); border: 1px solid var(--rule); border-radius: 8px; }
  .settings-search input { flex: 1; min-width: 0; height: 29px; border: 0; font: inherit; font-size: 12.5px; background: none; color: var(--text-primary); outline: none; }
  .settings-search input::placeholder { color: var(--mid); }
  .settings-search:focus-within { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
  kbd { padding: 1px 4px; background: var(--sheet); color: var(--mid); border: 1px solid var(--rule); border-radius: 4px; font-size: 10.5px; }
  .search-caption { font-size: 12px; color: var(--mid); margin-bottom: 10px; }
  .result { display: flex; align-items: center; gap: 12px; padding: 12px; width: 100%; text-align: left; border: 0; border-radius: 7px; background: none; }
  .result small { color: var(--mid); margin-left: auto; }
  .result:hover, .result:focus-visible { background: var(--on); }
  .scroll {
    container-type: inline-size;
    flex: 1;
    overflow-y: auto;
    min-height: 0;
    padding: 16px var(--gutter) 21px;
    scroll-padding-block: 16px;
  }
  .scroll [id^='pref-']:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 3px; border-radius: 5px; }
  h3 { margin: 18px 0 8px; font-size: 13.5px; line-height: 1.5; font-weight: 630; color: var(--text-bright); }
  .scroll > h3:first-child, .section-title h3, .wallpapers h3 { margin-top: 0; }
  .section-title { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; margin: 17px 0 8px; }
  .section-title h3 { margin-bottom: 0; }
  h3 span { margin-inline-start: 7px; color: var(--mid); font-size: 11.5px; font-weight: 400; }
  .compare, .jump button, .related button {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 8px;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: var(--mid);
    font-size: 12px;
  }
  .compare { margin-right: -5px; }
  .jump { display: flex; gap: 4px; padding: 9px var(--gutter); background: var(--card); border-bottom: 1px solid var(--rule); }
  .jump button { padding: 4px 11px; color: var(--text-primary); background: var(--sheet); }
  .related { display: flex; flex-wrap: wrap; gap: 6px 14px; margin: 10px -6px 0; }
  .related button { gap: 7px; color: var(--mid); padding: 7px; }
  .group {
    padding-inline: 16px;
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 11px;
  }
  .group.disabled, .muted { opacity: .68; }
  .group:has(> iframe) .row { justify-content: flex-start; }
  .group:has(> iframe) .row > .label { display: none; }
  .row { display: flex; gap: 14px; justify-content: space-between; align-items: center; min-height: 48px; padding: 9px 0; }
  .row + .row, .dependent, #pref-scale { border-top: 1px solid var(--rule); }
  .label { display: flex; flex-direction: column; gap: 3px; font-size: 13px; line-height: 1.5; font-weight: 530; }
  .label small { font-size: 11.5px; line-height: 1.6; font-weight: 400; color: var(--mid); overflow-wrap: anywhere; }
  .note { margin: 8px 2px 0; font-size: 11.5px; line-height: 1.7; color: var(--mid); }
  .mode-sample, .font-preview {
    position: relative;
    padding: 14px 18px;
    background: var(--sheet);
    border-left: 2px solid var(--accent);
    border-radius: 0 8px 8px 0;
    overflow-wrap: anywhere;
  }
  .mode-sample { display: flex; flex-direction: column; gap: 6px; color: var(--text-primary); font-family: var(--font-editor); }
  .mode-sample strong { font-size: 17px; color: var(--heading); }
  .mode-sample small { align-self: flex-end; color: var(--mid); font: 11px var(--font-ui); }
  .mode-sample i { display: inline-block; height: 1.1em; margin-inline-start: 3px; vertical-align: middle; border-left: 1.5px solid var(--accent); }

  /* Native radios give the palette one Tab stop and directional keys. */
  .accents { display: flex; flex-wrap: wrap; gap: 5px; }
  .accent-presets { display: contents; }
  .accents label {
    display: flex;
    gap: 6px;
    align-items: center;
    position: relative;
    border: 1px solid transparent;
    border-radius: 8px;
    min-height: 34px;
    padding: 3px 8px;
    color: var(--text-primary);
    font-size: 12px;
    cursor: pointer;
  }
  .accents input { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; }
  .accent-theme-name strong { font-weight: 500; }
  .accent-theme-name small { display: none; }
  .swatch { width: 17px; height: 17px; border-radius: 50%; background: var(--swatch); box-shadow: inset 0 0 0 1px var(--border-control); }
  .accents label:hover { background: var(--bg-hover); }
  .accents label.on { background: var(--card); border-color: color-mix(in srgb, var(--swatch) 46%, var(--rule)); }
  .accents label:has(input:focus-visible) { outline: 2px solid var(--focus-ring); outline-offset: 1px; }
  .accent-check { display: grid; place-items: center; color: var(--text-primary); }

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

  .font-preview { margin: 12px 0; background: var(--card); }
  .font-preview code {
    display: block;
    margin-top: 4px;
    font-size: 13px;
    color: var(--text-secondary);
    white-space: pre-wrap;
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
    width: min(312px, 62%);
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .slider input {
    width: 100%;
    min-width: 0;
    height: 20px;
    border-radius: 2px;
    appearance: none;
    background: linear-gradient(to right, var(--accent) var(--fill), var(--bg-active) var(--fill)) center / 100% 4px no-repeat;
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
    flex: none;
    width: 54px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    text-align: right;
    color: var(--text-secondary);
  }

  .segmented {
    display: inline-flex;
    flex-wrap: wrap;
    max-width: 100%;
    padding: 3px;
    border-radius: 7px;
    background: var(--bg-active);
  }

  .segmented button {
    min-width: 42px;
    min-height: 25px;
    padding: 0 9px;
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

  /* Book proofs show the theme's actual spine, paper, heading and ink. */
  .themes { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
  .family { margin: 8px 0 5px; font-weight: 500; font-size: 11.5px; color: var(--mid); }
  .theme-card { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 0; border: none; background: none; border-radius: 8px; cursor: pointer; }
  .theme-preview {
    position: relative;
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    min-height: 70px;
    padding-right: 10px;
    overflow: hidden;
    border: 1px solid var(--page-edge);
    border-radius: 5px 10px 10px 5px;
    box-shadow: 0 2px 2px color-mix(in srgb, var(--text-primary) 4%, transparent);
    transition: box-shadow var(--duration-fast) var(--ease);
  }
  .theme-preview::before {
    content: '';
    align-self: stretch;
    flex: 0 0 13%;
    border-left: 4px solid var(--paper-ink);
    border-right: 1px solid var(--page-edge);
    background: var(--book-cloth);
  }
  .specimen { font: 28px/1.1 Georgia, 'Times New Roman', serif; letter-spacing: -.045em; }
  .pigments { display: flex; gap: 3px; position: absolute; right: 9px; bottom: 9px; }
  .pigments i { width: 8px; height: 9px; border-radius: 2px; }
  .theme-card:hover .theme-preview { box-shadow: 0 0 0 1px var(--border-strong); }
  .theme-card.active .theme-preview { box-shadow: 0 0 0 2px var(--sheet), 0 0 0 3.5px var(--accent); }
  .tp-current {
    display: grid;
    place-items: center;
    position: absolute;
    right: 6px;
    top: 6px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    color: var(--text-on-accent);
    background: var(--accent);
  }
  .theme-name { color: var(--mid); font-size: 12px; }
  .theme-card.active .theme-name { color: var(--text-bright); font-weight: 600; }
  .backdrop-layout { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; align-items: start; }
  .wallpapers { min-width: 0; max-height: 180px; overflow-y: auto; padding: 3px 6px 6px; }

  /* Live preview of background + glass. */
  .preview {
    position: relative;
    height: 160px;
    overflow: hidden;
    border-radius: 12px;
    background: var(--backdrop-base, var(--bg-sidebar));
    box-shadow: 0 0 0 1px var(--separator);
  }

  .preview.empty {
    background: var(--index);
  }

  .preview-image {
    position: absolute;
    inset: -12px;
    background-position: center;
  }

  .preview-hint {
    position: absolute;
    right: 14px;
    bottom: 7px;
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
    box-shadow: 0 5px 15px color-mix(in srgb, var(--text-primary) 13%, transparent);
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
    gap: 6px;
    flex: 1;
    padding: 10px 14px;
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

  .tile-wrap:hover .remove,
  .tile-wrap:focus-within .remove {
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
    gap: 9px;
    flex-wrap: wrap;
    margin: 0 2px 14px;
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
    font-size: 19px;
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
    color: var(--mid);
    font-size: 11.5px;
  }

  .plugin-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  /* Keep the cards quiet: the plugin artwork, not the entire panel, has color. */
  .plugin {
    --plugin: var(--accent);
    --icon-col: 34px;
    position: relative;
    overflow: hidden;
    border-radius: 12px;
    background: var(--bg-elevated);
    box-shadow: 0 0 0 1px var(--separator);
    transition: box-shadow var(--duration-fast) var(--ease);
  }

  .plugin:focus-within, .plugin:hover {
    box-shadow: 0 0 0 1px var(--border-control);
  }

  .plugin-head {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 12px 16px;
  }

  .plugin-icon {
    display: grid;
    flex: none;
    place-items: center;
    width: var(--icon-col);
    height: var(--icon-col);
    transition: opacity var(--duration-fast) var(--ease);
  }

  .plugin.off .plugin-icon {
    opacity: 0.58;
  }

  .plugin-meta {
    appearance: none;
    text-align: left;
    background: transparent;
    padding: 0;
    border: 0;
    cursor: pointer;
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
    margin: 2px 0 0;
    overflow: hidden;
    font-size: 12px;
    line-height: 1.6;
    color: var(--text-secondary);
    -webkit-line-clamp: 1;
    line-clamp: 1;
    -webkit-box-orient: vertical;
  }

  .plugin-meta[aria-expanded="true"] .plugin-summary { display: block; }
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
    margin: 4px 0 8px;
  }

  .actions {
    max-width: 100%;
    flex-wrap: wrap;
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

  @container (max-width: 565px) {
    .row:has(> :is(.segmented, .actions)) { align-items: flex-start; flex-direction: column; gap: 6px; }
    .font-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .backdrop-layout, .details { grid-template-columns: 1fr; }
    .plugin-head { padding: 12px; gap: 9px; }
    .plugin-foot { flex-wrap: wrap; }
    .plugin-body { margin-inline: 12px; }
    .plugin-meta { min-width: 0; }
    .disclosure > span:first-child { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; }
    .disclosure { padding: 8px; }
    .theme-preview { gap: 6px; min-height: 62px; }
    .specimen { font-size: 22px; }
    .pigments { bottom: 6px; right: 6px; }
    .pigments i { width: 5px; height: 5px; }
  }
  @container (max-width: 420px) {
    .group { padding-inline: 12px; }
    .themes { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .font-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .row:has(> .slider) { flex-direction: column; align-items: flex-start; gap: 9px; }
    .slider { width: 100%; }
    .plugin-icon { width: 30px; }
    .plugin-head { padding: 10px; gap: 6px; }
    .plugin-summary { -webkit-line-clamp: 2; line-clamp: 2; }
  }
  @media (max-width: 850px) {
    header { grid-template-columns: minmax(0, 1fr) minmax(105px, 144px) 28px; gap: 8px; padding-block: 15px; }
    .settings-search kbd { display: none; }
    .nav { padding: 16px 9px; }
    .nav-group { margin-top: 8px; }
    .nav-item { min-height: 32px; }
  }
  @media (max-height: 535px) {
    .nav { gap: 2px; padding-block: 11px; }
    .nav-title { margin-bottom: 4px; font-size: 17px; }
    .nav-group { margin-block: 7px 2px; }
    .nav-item { min-height: 31px; }
    header { padding-block: 11px; }
  }
  @media (max-width: 680px), (max-height: 435px) {
    .window { --gutter: 13px; width: calc(100vw - 20px); height: min(700px, calc(100dvh - 18px)); border-radius: 12px; }
    .nav, .heading h2, .page-intro { display: none; }
    .section-select { display: block; }
    header { grid-template-columns: minmax(0, 1fr) minmax(80px, 38%) 26px; gap: 7px; padding-block: 10px; }
    .jump { padding-block: 6px; }
    .jump button { padding-inline: 7px; }
    .scroll { padding-block: 13px 24px; }
  }
  @media (forced-colors: active) {
    .accents label.on, .switch, .theme-card.active .theme-preview, .nav-item.on, .segmented button.on { outline: 1px solid Highlight; }
    .knob { background: ButtonText; }
  }
</style>
