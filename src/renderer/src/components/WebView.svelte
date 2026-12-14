<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { slide } from 'svelte/transition'
  import { call, errorMessage } from '../lib/api'
  import { motion } from '../lib/motion'
  import { tooltip } from '../lib/tooltip'
  import { rememberPage, toWebUrl } from '../lib/web'
  import { app } from '../state/app.svelte'
  import { tabs, type TabMeta } from '../state/tabs.svelte'
  import { ui } from '../state/ui.svelte'
  import '../styles/viewer-controls.css'
  import PluginGlyph from './PluginGlyph.svelte'
  import Icon from './Icon.svelte'

  /** The subset of Electron's <webview> element used here. */
  interface WebviewElement extends HTMLElement {
    src: string
    loadURL(url: string): Promise<void>
    getURL(): string
    getTitle(): string
    canGoBack(): boolean
    canGoForward(): boolean
    goBack(): void
    goForward(): void
    reload(): void
    stop(): void
  }

  let { tab, active }: { tab: TabMeta; active: boolean } = $props()

  let host: HTMLDivElement
  let view: WebviewElement | null = null
  let ready = false
  // The address the page starts at; navigation updates it from then on.
  let url = $state(untrack(() => (tab.viewer?.type === 'web' ? tab.viewer.url : '')))
  let loading = $state(true)
  let canBack = $state(false)
  let canForward = $state(false)
  let editing = $state(false)
  let draft = $state('')
  let barOpen = $state(true)
  let failure = $state<{ code: number; description: string; url: string } | null>(null)
  let input: HTMLInputElement | undefined = $state()

  const parts = $derived.by(() => {
    try {
      const parsed = new URL(url)
      return { secure: parsed.protocol === 'https:', host: parsed.host, rest: `${parsed.pathname}${parsed.search}${parsed.hash}`.replace(/^\/$/, '') }
    } catch {
      return { secure: false, host: url, rest: '' }
    }
  })

  function syncNav() {
    if (!view || !ready) return
    canBack = view.canGoBack()
    canForward = view.canGoForward()
  }

  onMount(() => {
    const element = document.createElement('webview') as WebviewElement
    element.setAttribute('partition', 'persist:xxpang-web')
    element.setAttribute('webpreferences', 'contextIsolation=yes, sandbox=yes')
    element.className = 'webview'
    element.src = url
    view = element

    const on = (name: string, handler: (event: any) => void) => element.addEventListener(name, handler)
    on('dom-ready', () => {
      ready = true
      syncNav()
    })
    on('did-start-loading', () => {
      loading = true
      failure = null
      tabs.updateViewer(tab.id, { loading: true })
    })
    on('did-stop-loading', () => {
      loading = false
      syncNav()
      tabs.updateViewer(tab.id, { loading: false })
      if (ready && !failure) rememberPage(element.getURL(), element.getTitle())
    })
    const navigated = (event: { url: string; isMainFrame?: boolean }) => {
      if (event.isMainFrame === false) return
      url = event.url
      tabs.updateViewer(tab.id, { url: event.url })
      syncNav()
    }
    on('did-navigate', navigated)
    on('did-navigate-in-page', navigated)
    on('page-title-updated', (event: { title: string }) => tabs.updateViewer(tab.id, { title: event.title }))
    on('did-fail-load', (event: { errorCode: number; errorDescription: string; validatedURL: string; isMainFrame: boolean }) => {
      // -3 is an aborted load (a new navigation replaced it): not a failure.
      if (!event.isMainFrame || event.errorCode === -3) return
      failure = { code: event.errorCode, description: event.errorDescription, url: event.validatedURL }
      loading = false
    })
    host.append(element)
    return () => element.remove()
  })

  function navigate(target: string) {
    if (!view) return
    failure = null
    url = target
    void view.loadURL(target).catch(() => undefined)
  }

  async function startEditing() {
    draft = url
    editing = true
    await tick()
    input?.select()
  }

  function submit(event: SubmitEvent) {
    event.preventDefault()
    const text = draft.trim()
    editing = false
    if (text) navigate(toWebUrl(text, app.settings.webSearchEngine))
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault()
      editing = false
    }
  }

  function openExternally() {
    call('shell:open-external', url).catch((error) => ui.toast(errorMessage(error), 'error'))
  }
</script>

<div class="web viewer-instruments" class:hidden={!active}>
  {#if barOpen}
    <div class="bar" transition:slide={{ duration: motion(160) }}>
      <div class="instrument-bank" role="group" aria-label="导航">
      <button class="tool" aria-label="后退" disabled={!canBack} use:tooltip={{ text: '后退' }} onclick={() => view?.goBack()}>
        <Icon name="arrow-left" size={15} />
      </button>
      <button class="tool" aria-label="前进" disabled={!canForward} use:tooltip={{ text: '前进' }} onclick={() => view?.goForward()}>
        <Icon name="arrow-right" size={15} />
      </button>
      <button
        class="tool"
        aria-label={loading ? '停止' : '刷新'}
        use:tooltip={{ text: loading ? '停止' : '刷新' }}
        onclick={() => (loading ? view?.stop() : view?.reload())}
      >
        <Icon name={loading ? 'x' : 'reload'} size={15} />
      </button>

      </div>
      {#if editing}
        <form class="address editing" onsubmit={submit}>
          <Icon name="search" size={13} />
          <input
            bind:this={input}
            bind:value={draft}
            aria-label="网址或搜索词"
            placeholder="输入网址或要搜索的词"
            spellcheck="false"
            autocomplete="off"
            onkeydown={onKeydown}
            onblur={() => (editing = false)}
          />
        </form>
      {:else}
        <button class="address" aria-label="地址栏：点击输入新网址" title={parts.secure ? `HTTPS · ${parts.host}` : `非 HTTPS · ${parts.host}`} onclick={startEditing}>
          <span class="lock" class:insecure={!parts.secure} title={parts.secure ? 'HTTPS 连接' : '非 HTTPS 连接'}>
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              {#if parts.secure}<rect x="3.7" y="7" width="8.6" height="6.8" rx="1.5"/><path d="M5.6 7V5a2.4 2.4 0 0 1 4.8 0v2M8 10v1"/>
              {:else}<path d="M7.1 3.1a1 1 0 0 1 1.8 0L14 12.2a1 1 0 0 1-.9 1.5H2.9a1 1 0 0 1-.9-1.5Z M8 6.6v2.9m0 1.8v.15"/>{/if}
            </svg>
          </span>
          <span class="host">{parts.host}</span><span class="rest">{parts.rest}</span>
        </button>
      {/if}

      <button class="tool" aria-label="用浏览器打开" use:tooltip={{ text: '用浏览器打开' }} onclick={openExternally}>
        <Icon name="external" size={15} />
      </button>
      <button class="tool" aria-label="收起地址栏" use:tooltip={{ text: '收起地址栏' }} onclick={() => (barOpen = false)}>
        <Icon name="chevron-up" size={15} />
      </button>
      {#if loading}<span class="progress"></span>{/if}
    </div>
  {:else}
    <button class="handle" aria-label="展开地址栏" use:tooltip={{ text: '展开地址栏' }} onclick={() => (barOpen = true)}>
      <Icon name="chevron-down" size={13} />
    </button>
  {/if}

  <div class="frame" bind:this={host}></div>

  {#if failure}
    <div class="failure" class:full={!barOpen}>
      <div class="card instrument-empty">
        <PluginGlyph id="webview" size={38} />
        <h3>无法打开这个网页</h3>
        <p>{failure.description || `错误 ${failure.code}`}</p>
        <code>{failure.url}</code>
        <div class="buttons">
          <button class="btn" onclick={openExternally}>用浏览器打开</button>
          <button class="btn primary" onclick={() => navigate(failure!.url || url)}>重试</button>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .web {
    position: absolute;
    inset: 0;
    z-index: 2;
    display: flex;
    flex-direction: column;
    background: var(--bg-primary);
  }

  /* Hidden tabs stay alive (no reload when you come back). */
  .web.hidden {
    visibility: hidden;
    pointer-events: none;
  }

  .bar {
    position: relative;
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
    height: 42px;
    padding: 0 8px;
    border-bottom: 1px solid var(--separator);
    background: var(--bg-toolbar);
  }

  .tool {
    display: grid;
    place-items: center;
    flex: none;
    width: 28px;
    height: 26px;
    padding: 0;
    border: none;
    border-radius: 6px;
    color: var(--text-secondary);
    background: transparent;
  }

  .tool:hover:not(:disabled) {
    color: var(--text-primary);
    background: var(--bg-hover);
  }

  .tool:disabled {
    opacity: 0.35;
  }

  .address {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
    min-width: 0;
    height: 29px;
    margin: 0 6px;
    padding: 0 10px;
    border: none;
    border-radius: 7px;
    font-size: 12.5px;
    text-align: left;
    color: var(--text-tertiary);
    background: var(--instrument-paper);
    border: 1px solid var(--border-control);
    overflow: hidden;
    white-space: nowrap;
    cursor: text;
  }

  .address:hover {
    background: var(--bg-active);
  }

  .address.editing {
    color: var(--text-tertiary);
    background: var(--bg-input, var(--bg-elevated));
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  .address input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    font-size: 12.5px;
    color: var(--text-primary);
    background: transparent;
  }

  .lock {
    display: grid;
    place-items: center;
    flex: none;
    font-size: 11px;
    color: var(--text-secondary);
  }

  .lock.insecure {
    color: var(--warning, var(--text-tertiary));
  }

  .host {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--text-primary);
  }

  .rest {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* Indeterminate loading line along the bar's bottom edge. */
  .progress {
    position: absolute;
    right: 0;
    bottom: -1px;
    left: 0;
    height: 2px;
    overflow: hidden;
  }

  .progress::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    width: 30%;
    border-radius: 1px;
    background: var(--accent);
    animation: web-progress 1.1s ease-in-out infinite;
  }

  @keyframes web-progress {
    from {
      left: -30%;
    }
    to {
      left: 100%;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .progress::after { animation: none; width: 100%; }
  }

  .handle {
    position: absolute;
    top: 0;
    left: 50%;
    z-index: 3;
    display: grid;
    place-items: center;
    width: 44px;
    height: 14px;
    padding: 0;
    border: none;
    border-radius: 0 0 8px 8px;
    color: var(--text-secondary);
    background: var(--bg-toolbar);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.15);
    transform: translateX(-50%);
  }

  .handle:hover {
    height: 18px;
    color: var(--text-primary);
  }

  .frame {
    position: relative;
    flex: 1;
    min-height: 0;
    background: #ffffff;
  }

  .frame :global(.webview) {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .failure {
    position: absolute;
    inset: 42px 0 0;
    z-index: 2;
    display: grid;
    place-items: center;
    background: var(--bg-primary);
  }

  .card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    max-width: 420px;
    padding: 24px;
    text-align: center;
  }

  .failure.full { inset: 0; }
  .failure.full .card { max-width: 100%; }

  h3 {
    margin: 6px 0 0;
    font-size: 15px;
    color: var(--text-bright);
  }

  p {
    margin: 0;
    font-size: 12.5px;
    color: var(--text-secondary);
  }

  code {
    max-width: 100%;
    overflow: hidden;
    font-size: 11.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-tertiary);
  }

  .buttons {
    display: flex;
    gap: 10px;
    margin-top: 12px;
  }
</style>
