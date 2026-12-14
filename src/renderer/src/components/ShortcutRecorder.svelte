<script lang="ts">
  /**
   * One shortcut field: click it, press the keys. Esc cancels, Backspace /
   * Delete removes the shortcut. `check` refuses keys that are taken.
   */
  import { eventKeySpec, formatKeySpec } from '../lib/keys'
  import { app } from '../state/app.svelte'

  interface Props {
    label: string
    /** Current key spec; '' for none. */
    value: string
    defaultValue: string
    /** System-wide: keys come from their physical position (Shift+1 stays "1"). */
    global?: boolean
    /** Why a key cannot be used, or null. */
    check: (spec: string) => string | null
    onChange: (spec: string) => void
  }

  let { label, value, defaultValue, global = false, check, onChange }: Props = $props()
  let recording = $state(false)
  let error = $state<string | null>(null)

  const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'OS'])

  /** The spec of a key press; for a global key, letters and digits by their key position. */
  function specOf(event: KeyboardEvent): string {
    const spec = eventKeySpec(event, app.isMac)
    if (!global) return spec
    const code = /^Key([A-Z])$/.exec(event.code)?.[1].toLowerCase() ?? /^Digit(\d)$/.exec(event.code)?.[1]
    return code ? spec.replace(/[^-]+$|-$/, code) : spec
  }

  function onKeydown(event: KeyboardEvent) {
    if (!recording) return
    // Keys pressed here never reach the app's shortcuts or the settings window.
    event.preventDefault()
    event.stopPropagation()
    if (MODIFIER_KEYS.has(event.key)) return
    if (event.key === 'Escape' && !event.ctrlKey && !event.altKey && !event.metaKey) {
      recording = false
      return
    }
    if ((event.key === 'Backspace' || event.key === 'Delete') && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
      recording = false
      error = null
      onChange('')
      return
    }
    const spec = specOf(event)
    const hasModifier = event.ctrlKey || event.altKey || event.metaKey
    if (!hasModifier && !/^F([1-9]|1\d|2[0-4])$/.test(event.key)) {
      error = '请同时按住 Ctrl 或 Alt（或使用 F1–F24）'
      return
    }
    const problem = check(spec)
    recording = false
    if (problem) {
      error = `${formatKeySpec(spec, app.isMac)} ${problem}`
      return
    }
    error = null
    onChange(spec)
  }
</script>

<div class="row">
  <span class="label">
    {label}
    {#if error}<small class="error" role="alert">{error}</small>{/if}
  </span>
  <span class="actions">
    {#if value !== defaultValue}
      <button class="btn" onclick={() => ((error = null), onChange(defaultValue))}>恢复默认</button>
    {/if}
    <button
      class="key"
      aria-pressed={recording}
      class:recording
      class:empty={!value && !recording}
      aria-label="{label}快捷键"
      title={recording ? '按下新的快捷键；Esc 取消，Backspace 清除' : '点击后按下新的快捷键'}
      onclick={() => ((recording = !recording), (error = null))}
      onkeydown={onKeydown}
      onblur={() => (recording = false)}
    >
      {#if recording}按下快捷键…{:else if value}{#each formatKeySpec(value, app.isMac).split(/\+(?=.)/) as part, i (i)}{#if i}<span class="plus">+</span>{/if}<kbd>{part}</kbd>{/each}{:else}<span class="none">未设置</span>{/if}
    </button>
  </span>
</div>

<style>
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 49px;
    padding: 6px 0;
  }

  :global(.row) + .row {
    border-top: 1px solid var(--separator);
  }

  .label {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 13px;
    font-weight: 530;
  }

  .error {
    font-size: 11px;
    color: var(--danger, #d33);
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  /* The combination as key caps; an empty slot is a dashed outline. */
  .key {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: 3px;
    min-width: 132px;
    height: 30px;
    padding: 0 6px;
    border: 1px solid transparent;
    border-radius: 8px;
    font: inherit;
    font-size: 12.5px;
    color: var(--text-primary);
    background: transparent;
    cursor: pointer;
    transition: background var(--duration-fast) var(--ease), border-color var(--duration-fast) var(--ease);
  }

  .key:hover {
    background: var(--bg-hover);
  }

  .key.empty {
    justify-content: center;
    border: 1px dashed var(--border-primary);
  }

  .key.recording {
    justify-content: center;
    border-color: var(--accent);
    color: var(--text-accent);
    background: color-mix(in srgb, var(--accent) 6%, transparent);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 20%, transparent);
  }

  kbd {
    display: inline-grid;
    place-items: center;
    min-width: 24px;
    height: 24px;
    padding: 0 7px;
    border: 1px solid var(--border-primary);
    border-radius: 6px;
    font-family: inherit;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--text-primary);
    background: var(--sheet, var(--bg-primary-solid));
    box-shadow: 0 1px 0 var(--border-control);
  }

  .plus {
    font-size: 11px;
    color: var(--text-tertiary);
  }

  .none {
    font-size: 12px;
    color: var(--text-tertiary);
  }
  @container (max-width: 450px) {
    .row { flex-wrap: wrap; gap: 4px 10px; }
    .actions { flex-wrap: wrap; min-width: 0; margin-inline-start: auto; }
    .key { flex-wrap: wrap; min-width: 0; min-height: 30px; height: auto; }
  }
</style>
