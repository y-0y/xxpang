<script lang="ts">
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

  // Ring geometry (viewBox 44, stroke 2.5).
  const RADIUS = 20
  const CIRCUMFERENCE = 2 * Math.PI * RADIUS

  function measure() {
    const range = scroller.scrollHeight - scroller.clientHeight
    const top = scroller.scrollTop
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

  // Switching tabs swaps the document without necessarily scrolling.
  $effect(() => {
    void tabs.active?.id
    requestAnimationFrame(measure)
  })

  let animation = 0

  /**
   * Eased scroll driven frame by frame. Native smooth scrolling stops short
   * when CodeMirror re-measures lines mid-flight; this always lands at 0.
   */
  function toTop() {
    cancelAnimationFrame(animation)
    const start = scroller.scrollTop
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

  // Scrolling by hand (wheel, keys, drag) takes over from the animation.
  $effect(() => {
    const stop = () => cancelAnimationFrame(animation)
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
{/if}

<style>
  .to-top {
    position: absolute;
    right: 26px;
    bottom: 22px;
    z-index: 5;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    padding: 0;
    border: none;
    border-radius: 50%;
    color: var(--text-secondary);
    background: var(--bg-popover);
    backdrop-filter: blur(20px) saturate(1.6);
    box-shadow:
      0 0 0 0.5px var(--border-control),
      0 4px 14px rgba(0, 0, 0, 0.14);
    cursor: default;
    transition:
      transform var(--duration-medium) var(--ease),
      color var(--duration-fast) var(--ease),
      box-shadow var(--duration-medium) var(--ease);
  }

  .to-top:hover {
    color: var(--text-accent);
    transform: translateY(-2px);
    box-shadow:
      0 0 0 0.5px var(--border-control),
      0 8px 22px rgba(0, 0, 0, 0.2);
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
    transition: stroke-dashoffset 120ms linear;
  }

  .arrow {
    display: grid;
    transition: transform var(--duration-medium) var(--ease);
  }

  .to-top:hover .arrow {
    transform: translateY(-2px);
  }

</style>
