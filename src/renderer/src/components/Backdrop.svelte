<script lang="ts">
  import { app } from '../state/app.svelte'
</script>

<!-- The picture behind the whole window; panels above it turn to frosted glass. -->
{#if app.settings.backgroundImage}
  <div class="backdrop" aria-hidden="true">
    <div class="image"></div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    background: var(--backdrop-base);
    pointer-events: none;
  }

  .image {
    position: absolute;
    /* Overscan so a blurred image keeps sharp edges at the window border. */
    inset: calc(var(--backdrop-blur) * -2);
    background-image: var(--backdrop-image);
    background-size: var(--backdrop-size);
    background-repeat: var(--backdrop-repeat);
    background-position: center;
    opacity: var(--backdrop-opacity);
    filter: blur(var(--backdrop-blur));
    transition: opacity 240ms var(--ease);
  }
  @media (prefers-reduced-motion: reduce) { .image { transition: none; } }
</style>
