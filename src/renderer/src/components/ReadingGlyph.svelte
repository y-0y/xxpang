<script lang="ts">
  import type { ReadingStatus } from '../../../shared/reading-status'

  /*
   * A reading status as progress: an empty ring (unread), a half-filled one
   * (reading), a filled one with a check (done). The shape tells the states
   * apart without colour; the colour is the theme's link, warning and success.
   */
  let { status, size = 14 }: { status: ReadingStatus; size?: number } = $props()
</script>

<svg class="reading-glyph" data-status={status} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
  {#if status === 'done'}
    <circle cx="8" cy="8" r="6.25" fill="currentColor" />
    <path d="m5.3 8.2 1.8 1.8 3.6-3.9" fill="none" stroke="var(--glyph-on, #fff)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
  {:else}
    <circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" stroke-width="1.5" />
    {#if status === 'reading'}<path d="M8 4.6a3.4 3.4 0 0 1 0 6.8z" fill="currentColor" />{/if}
  {/if}
</svg>

<style>
  .reading-glyph {
    flex: none;
    display: block;
    color: color-mix(in srgb, var(--link) 82%, var(--text-secondary));
  }

  .reading-glyph[data-status='reading'] {
    color: color-mix(in srgb, var(--warning) 85%, var(--text-secondary));
  }

  .reading-glyph[data-status='done'] {
    --glyph-on: var(--bg-primary);
    color: color-mix(in srgb, var(--success) 85%, var(--text-secondary));
  }
</style>
