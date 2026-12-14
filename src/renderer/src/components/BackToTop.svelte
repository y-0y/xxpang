<script lang="ts">
  import type { StateEffect, Text } from '@codemirror/state'
  import { scale } from 'svelte/transition'
  import { motion } from '../lib/motion'
  import { tooltip } from '../lib/tooltip'
  import { tabs } from '../state/tabs.svelte'
  import Icon from './Icon.svelte'

  /**
   * Floating "back to top" button. It appears once the document has been
   * scrolled about a screen down, and its ring shows how far you have read.
   */
  let { scroller }: { scroller: HTMLElement } = $props()

  let visible = $state(false)
  let progress = $state(0)
  let atTop = $state(false)
  let returnControl: HTMLButtonElement | undefined = $state()
  let focusReturn = false
  let origin = $state.raw<{ id: string; doc: Text; snapshot: StateEffect<unknown> } | null>(null)
  const reading = $derived(Boolean(tabs.active?.markdown && tabs.active?.mode === 'reading'))
  const canReturn = $derived(atTop && reading && origin?.id === tabs.active?.id && origin !== null)

  // Ring geometry (viewBox 44, stroke 2.5).
  const RADIUS = 20
  const CIRCUMFERENCE = 2 * Math.PI * RADIUS

  function measure() {
    const range = scroller.scrollHeight - scroller.clientHeight
    const top = scroller.scrollTop
    if (atTop && top > 2) origin = null
    atTop = top <= 2
    progress = range > 0 ? Math.min(1, Math.max(0, top / range)) : 0
    visible = range > 0 && top > Math.min(scroller.clientHeight * 0.6, 600)
  }

  $effect(() => {
    let frame = 0
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => ((frame = 0), measure()))
    }
    scroller.addEventListener('scroll', schedule, { passive: true })
    const resize = new ResizeObserver(schedule)
    resize.observe(scroller)
    schedule()
    return () => {
      scroller.removeEventListener('scroll', schedule)
      resize.disconnect()
      cancelAnimationFrame(frame)
    }
  })

  let animation = 0
  // A pending animation belongs to its tab, not the next document.
  $effect(() => {
    void tabs.active?.id
    void reading
    origin = null
    focusReturn = false
    cancelAnimationFrame(animation)
    const frame = requestAnimationFrame(measure)
    return () => cancelAnimationFrame(frame)
  })

  /**
   * Eased scroll driven frame by frame. Native smooth scrolling stops short
   * when CodeMirror re-measures lines mid-flight; this always lands at 0.
   */
  $effect(() => {
    if (returnControl && focusReturn) {
      focusReturn = false
      // If the user has moved focus elsewhere during the scroll, don't steal it.
      if (document.activeElement === document.body || document.activeElement?.classList.contains('to-top')) {
        returnControl.focus({ preventScroll: true })
      }
    }
  })

  function toTop(event: MouseEvent) {
    cancelAnimationFrame(animation)
    const start = scroller.scrollTop
    const view = tabs.view
    const id = tabs.active?.id
    if (reading && id && view?.scrollDOM === scroller && start > 2) {
      origin = { id, doc: view.state.doc, snapshot: view.scrollSnapshot() }
      focusReturn = event.detail === 0 && document.activeElement === event.currentTarget
    } else {
      origin = null
      focusReturn = false
    }
    const duration = motion(Math.min(700, 260 + start / 12))
    if (duration === 0 || start <= 0) {
      scroller.scrollTop = 0
      return
    }
    const began = performance.now()
    const ease = (t: number) => 1 - Math.pow(1 - t, 3)
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / duration)
      scroller.scrollTop = start * (1 - ease(t))
      if (t < 1) animation = requestAnimationFrame(step)
    }
    animation = requestAnimationFrame(step)
  }

  function returnToReading() {
    const saved = origin
    origin = null
    const view = tabs.view
    if (view?.scrollDOM !== scroller) return
    if (saved && saved.id === tabs.active?.id && saved.doc === view.state.doc) {
      cancelAnimationFrame(animation)
      view.dispatch({ effects: saved.snapshot })
    }
    // This one-shot chip disappears. Put keyboard focus back on the reader.
    view.focus()
  }

  // Scrolling by hand (wheel, keys, drag) takes over from the animation.
  $effect(() => {
    const stop = () => {
      cancelAnimationFrame(animation)
      origin = null
      focusReturn = false
    }
    scroller.addEventListener('wheel', stop, { passive: true })
    scroller.addEventListener('mousedown', stop)
    scroller.addEventListener('keydown', stop)
    return () => {
      stop()
      scroller.removeEventListener('wheel', stop)
      scroller.removeEventListener('mousedown', stop)
      scroller.removeEventListener('keydown', stop)
    }
  })
</script>

{#if visible}
  <button
    class="to-top"
    aria-label="回到顶部"
    use:tooltip={{ text: '回到顶部' }}
    onclick={toTop}
    transition:scale={{ start: 0.6, duration: motion(180) }}
  >
    <svg class="ring" viewBox="0 0 44 44" aria-hidden="true">
      <circle class="track" cx="22" cy="22" r={RADIUS} />
      <circle
        class="bar"
        cx="22"
        cy="22"
        r={RADIUS}
        stroke-dasharray={CIRCUMFERENCE}
        stroke-dashoffset={CIRCUMFERENCE * (1 - progress)}
      />
    </svg>
    <span class="arrow"><Icon name="arrow-up" size={17} /></span>
  </button>
{:else if canReturn}
  <button
    bind:this={returnControl}
    class="return-reading"
    aria-label="返回刚才的阅读位置"
    use:tooltip={{ text: '返回刚才的阅读位置' }}
    onclick={returnToReading}
    transition:scale={{ start: 0.92, duration: motion(140) }}
  >
    <Icon name="undo" size={14} />
    <span>返回阅读位置</span>
  </button>
{/if}

<style>
  .to-top, .return-reading {
    position: absolute;
    right: clamp(9px, 1.5cqw, 20px);
    bottom: clamp(10px, 2cqh, 19px);
    z-index: 5;
  }

  .return-reading {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: calc(100% - 20px);
    min-height: 30px;
    padding: 4px 10px;
    border: 1px solid var(--paper-control-edge);
    border-radius: var(--radius-md);
    color: var(--text-secondary);
    background: var(--paper-control);
    box-shadow: var(--shadow-control);
    font-size: 12px;
    font-weight: 550;
    text-align: start;
  }

  .return-reading:hover { background: var(--bg-hover); color: var(--text-primary); }
  .return-reading :global(svg) { flex: none; color: var(--text-accent); }
  .return-reading span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .to-top {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    padding: 0;
    border: 1px solid var(--separator);
    border-radius: 50%;
    color: var(--text-secondary);
    background: var(--bg-elevated);
    box-shadow: 0 4px 12px -7px color-mix(in srgb, var(--text-primary) 40%, transparent);
    cursor: default;
    transition:
      transform var(--duration-medium) var(--ease),
      color var(--duration-fast) var(--ease),
      box-shadow var(--duration-medium) var(--ease);
  }

  .to-top:hover {
    color: var(--text-accent);
    transform: translateY(-2px);
    box-shadow: 0 6px 16px -8px color-mix(in srgb, var(--text-primary) 46%, transparent);
  }

  .to-top:active {
    transform: translateY(0) scale(0.94);
  }

  .ring {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    transform: rotate(-90deg);
    pointer-events: none;
  }

  .ring circle {
    fill: none;
    stroke-width: 2.5;
  }

  .track {
    stroke: var(--bg-active);
  }

  .bar {
    stroke: var(--accent);
    stroke-linecap: round;
  }

  .arrow {
    display: grid;
    transition: transform var(--duration-medium) var(--ease);
  }

  .to-top:hover .arrow {
    transform: translateY(-2px);
  }

</style>
