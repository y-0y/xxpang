<script lang="ts">
  import type { PluginId } from '../state/plugins'

  type Module = PluginId | 'notes'
  let { id, size = 26 }: { id: Module; size?: number } = $props()

  // Pigments used for small printed details, not for the entire face.
  const pigments: Record<Module, readonly [string, string]> = {
    notes: ['#866b44', '#d2b483'],          // brushed brass
    webview: ['#416e75', '#98bac0'],        // mineral teal
    pdf: ['#954f42', '#d4a196'],            // brick-red printer's ink
    html: ['#635878', '#b8adc9'],           // dusty violet
    data: ['#557052', '#a4bb9e'],           // reed green
    graph: ['#4e6491', '#a9b8db'],          // indigo pencil
    anchor: ['#765f50', '#c6ac99'],         // walnut
    'document-tasks': ['#566d60', '#acbcae'], // green pencil
    'reading-status': ['#845b64', '#cfacb3'] // rosewood
  }
</script>

<!-- Original xxpang "Margin marks". One face, consistent optical weight;
     the document, globe and node silhouettes carry meaning even without color. -->
<span class="module-glyph" data-plugin-glyph={id} aria-hidden="true"
  style:--glyph-size={size + 'px'} style:--pigment-light={pigments[id][0]} style:--pigment-dark={pigments[id][1]}>
  <svg viewBox="0 0 28 28" width={size} height={size} focusable="false" aria-hidden="true">
    <rect class="face" x="1.25" y="1.25" width="25.5" height="25.5" rx="7.1"/>
    <g class="drawing" data-symbol={id} transform="translate(14 14) scale(1.08) translate(-14 -14)">
      {#if id === 'notes'}
        <path class="ink" d="M9 6.9h8.9c1 0 1.7.8 1.7 1.7v12.3h-9.9c-1.5 0-2.4-.8-2.4-2.1V8.6c0-1 .7-1.7 1.7-1.7Z M7.6 18.8c0-1 .9-1.8 2.1-1.8h9.8"/>
        <path class="detail" d="M10.2 7.1v10m2.6-6.2h4.1m-4.1 2.7h2.6"/>
      {:else if id === 'webview'}
        <circle class="ink" cx="14" cy="14" r="7.2"/>
        <path class="detail" d="M14 6.8c2 2 3.2 4.5 3.2 7.2s-1.2 5.2-3.2 7.2c-2-2-3.2-4.5-3.2-7.2s1.2-5.2 3.2-7.2Z"/>
        <path class="detail" d="M7 14h14"/>
      {:else if id === 'pdf'}
        <path class="ink" d="M8.3 6.8h7.9l4 4.1v8.8c0 .8-.6 1.4-1.4 1.4h-9c-.8 0-1.5-.6-1.5-1.4V6.8Z"/>
        <path class="detail" d="M16 7v4.2h4.1 M11.1 14.4h6.1m-6.1 2.7h4.1"/>
      {:else if id === 'html'}
        <path class="ink" d="M10.2 10.6 6.8 14l3.4 3.4m7.6-6.8 3.4 3.4-3.4 3.4"/>
        <path class="detail" d="m15.7 8.5-3.4 11"/>
      {:else if id === 'data'}
        <rect class="ink" x="6.8" y="8.4" width="14.4" height="11.3" rx="1.6"/>
        <path class="detail" d="M7 12.4h14"/>
        <path class="ink" d="M12 12.4v7.1m4.8-7.1v7.1M7 16h14"/>
      {:else if id === 'graph'}
        <path class="ink" d="m9.4 13.1 7.9-4.1M9.4 14.9l7.9 4.1"/>
        <circle class="detail-fill" cx="7.4" cy="14" r="2"/>
        <circle class="ink node" cx="19.2" cy="8.1" r="2.05"/>
        <circle class="ink node" cx="19.2" cy="19.9" r="2.05"/>
      {:else if id === 'anchor'}
        <path class="ink" d="M14 10.3v11.1c-3.3 0-6-1.9-6.8-5.1m6.8 5.1c3.3 0 6-1.9 6.8-5.1 M6.1 17.9l1.1-1.9 2 1.1m9.6 0 2-1.1 1.1 1.9"/>
        <circle class="detail" cx="14" cy="8.4" r="1.8"/>
        <path class="detail" d="M11.1 13h5.8"/>
      {:else if id === 'document-tasks'}
        <path class="ink" d="M12 7h7.5v14H8V12m3 2.7h5.6m-5.6 3.2h3.7"/>
        <path class="detail" d="m6.8 9.1 1.8 1.8 3.7-4.2"/>
      {:else if id === 'reading-status'}
        <path class="ink" d="M9.1 6.6h9.8v14.8L14 18.1l-4.9 3.3V6.6Z"/>
        <path class="detail" d="m11.7 12.4 1.5 1.5 3.2-3.4"/>
      {/if}
    </g>
  </svg>
</span>

<style>
  .module-glyph {
    --pigment: var(--pigment-light);
    --mark-ink: var(--text-primary);
    --mark-detail: color-mix(in srgb, var(--pigment) 86%, var(--mark-ink));
    --mark-face: color-mix(in srgb, var(--pigment) 8%, var(--bg-elevated));
    --mark-edge: color-mix(in srgb, var(--pigment) 25%, var(--separator));
    display: inline-grid;
    flex: none;
    width: var(--glyph-size);
    height: var(--glyph-size);
    place-items: center;
  }

  :global(:root[data-appearance='dark']) .module-glyph {
    --pigment: var(--pigment-dark);
    --mark-face: color-mix(in srgb, var(--pigment) 9%, var(--bg-elevated));
  }

  svg { display: block; pointer-events: none; }
  .face { fill: var(--mark-face); stroke: var(--mark-edge); stroke-width: 1; }
  .drawing { fill: none; stroke-width: 1.48; stroke-linecap: round; stroke-linejoin: round; }
  .ink { stroke: var(--mark-ink); }
  .detail { stroke: var(--mark-detail); }
  .detail-fill { fill: var(--mark-detail); }
  .node { fill: var(--mark-face); }

  @media (prefers-contrast: more) {
    .module-glyph { --mark-detail: var(--mark-ink); --mark-edge: var(--mark-ink); }
  }
  @media (forced-colors: active) {
    .module-glyph { forced-color-adjust: none; --mark-face: Canvas; --mark-edge: CanvasText; --mark-ink: CanvasText; --mark-detail: CanvasText; }
  }
</style>
