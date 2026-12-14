<script lang="ts">
  import { ICON_INFO, type FolderGlyph } from '../../../shared/folder-icons'
  import { FOLDER_SYMBOLS } from '../lib/folder-symbols'
  import { FILE_MARKS, type FileMark } from '../lib/tree-glyph'

  let { mark, emblem, pigment, open = false, size = 22 }: {
    mark: FileMark | 'folder'
    emblem?: FolderGlyph
    pigment?: string
    open?: boolean
    size?: number
  } = $props()
  const label = $derived(mark === 'folder' ? (emblem ? ICON_INFO[emblem][0] : '文件夹') : FILE_MARKS[mark][0])
</script>

<!-- The shelf: paper silhouettes sit on the same baseline, without the
     heavier frames of the plugin rail. The mark, not the pigment, names a type. -->
<svg class="tree-glyph" width={size} height={size} viewBox="0 0 24 24"
  data-tree-glyph={mark} data-open={mark === 'folder' && open ? 'true' : undefined}
  style:--mark-day={mark === 'folder' ? '#806a42' : FILE_MARKS[mark][1]}
  style:--mark-night={mark === 'folder' ? '#d0b58a' : FILE_MARKS[mark][2]}
  style:--folder-pigment={pigment || null}
  aria-hidden="true" focusable="false">
  <title>{label}</title>
  {#if mark === 'folder' && emblem}
    <g data-emblem={emblem} class="symbol" fill-rule="evenodd">
      <path class="symbol-body" d={FOLDER_SYMBOLS[emblem].body}/>
      <path class="symbol-facet" d={FOLDER_SYMBOLS[emblem].facet}/>
      <path class="symbol-inlay" d={FOLDER_SYMBOLS[emblem].inlay}/>
      <path class="symbol-cut" d={FOLDER_SYMBOLS[emblem].cut}/>
    </g>
  {:else if mark === 'folder'}
    <path class="paper folder-back" d="M3 18.8V6.8a1.5 1.5 0 0 1 1.5-1.5h4.2l2.1 2.2h8.7A1.5 1.5 0 0 1 21 9v9.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.8Z"/>
    {#if open}
      <path class="paper folder-front" d="m3.2 18.9 2-8a1.3 1.3 0 0 1 1.3-1h14.6a1.1 1.1 0 0 1 1 1.4l-2 7.8a1.5 1.5 0 0 1-1.5 1.2H4.5a1.3 1.3 0 0 1-1.3-1.4Z"/>
    {:else}
      <path class="folder-seam" d="M3.1 9.4h17.8"/>
    {/if}
  {:else}
    <path class="paper" d="M5 3.1h9.6l4.6 4.7v12.1a1.4 1.4 0 0 1-1.4 1.4H6.4A1.4 1.4 0 0 1 5 19.9V3.1Z"/>
    <path class="fold" d="M14.5 3.2v4.7h4.6"/>
    <g class="imprint" data-imprint={mark}>
      {#if mark === 'markdown'}
        <!-- Markdown uses the M and down-arrow, wide and readable instead of microtype. -->
        <path d="M7.6 17v-5.3l2.6 3.1 2.6-3.1V17m2.3-2 1.45 1.65L18 15m-1.45 1.65v-4.8"/>
      {:else if mark === 'pdf'}
        <rect class="ribbon" x="3.2" y="11.2" width="17.35" height="7.1" rx="1.55"/>
        <path class="ribbon-type" transform="translate(.63 0)" d="M5.5 16.2v-3h1.1a.85.85 0 0 1 0 1.7H5.5m4.2 1.3v-3h.8a1.5 1.5 0 0 1 0 3h-.8m5 0v-3H17m-2.3 1.4h1.8"/>
      {:else if mark === 'text'}
        <path d="M8 11.2h8.3M8 14.1h8.3M8 17h5.2"/>
      {:else if mark === 'html'}
        <path d="m10.35 12-2.62 2.6 2.62 2.6m3.3-5.2 2.62 2.6-2.62 2.6"/>
        <path class="fine" d="m13 11.2-2 6.8"/>
      {:else if mark === 'table'}
        <path d="M7.75 11.2h8.55v6.4H7.75z"/>
        <path class="fine" d="M7.75 13.4h8.55m-8.55 2.15h8.55m-5.7-4.35v6.4m2.85-6.4v6.4"/>
      {:else if mark === 'json'}
        <path d="M10.15 10.9c-1.4 0-1.7.43-1.7 1.3v1.1c0 .65-.28 1.02-.95 1.18.67.16.95.53.95 1.18v1.1c0 .87.3 1.3 1.7 1.3m3.7-7.16c1.4 0 1.7.43 1.7 1.3v1.1c0 .65.28 1.02.95 1.18-.67.16-.95.53-.95 1.18v1.1c0 .87-.3 1.3-1.7 1.3"/>
      {:else if mark === 'image'}
        <rect x="7.5" y="10.8" width="9.1" height="7.5" rx="1.25"/>
        <circle class="dot" cx="14.4" cy="12.9" r=".77"/>
        <path class="fine" d="m7.8 16.8 2.5-2.55 2 1.95 1.2-1.2 2.7 2.57"/>
      {:else if mark === 'word'}
        <path d="m7.9 11.7 1.9 5.6 2.2-4 2.2 4 1.9-5.6"/>
      {:else if mark === 'sheet'}
        <path d="m8.7 11.85 6.6 5.3m0-5.3-6.6 5.3"/>
        <path class="fine" d="M7.9 10.7h8.6v7.65H7.9z"/>
      {:else if mark === 'slides'}
        <rect x="7.35" y="10.8" width="9.8" height="7.15" rx="1.05"/>
        <path class="fine" d="M11 12.6v3.95l3.25-1.98L11 12.6Z"/>
      {:else if mark === 'archive'}
        <path d="M11.9 7.4v8.35m-2.2-6.4h2.15m.1 2.2h2.15m-4.4 2.2h2.15"/>
        <rect x="10.35" y="16" width="3.2" height="2.5" rx=".65"/>
      {:else}
        <path class="fine" d="M8.5 12.1h6.3m-6.3 3.4h4.15"/>
      {/if}
    </g>
  {/if}
</svg>

<style>
  .tree-glyph {
    --pigment: var(--folder-pigment, var(--mark-day));
    --paper-pigment: 12%;
    --paper: color-mix(in srgb, var(--pigment) var(--paper-pigment), var(--bg-elevated));
    --line: color-mix(in srgb, var(--pigment) 64%, var(--text-primary));
    --imprint: color-mix(in srgb, var(--pigment) 84%, var(--text-primary));
    --reversed: var(--bg-elevated);
    display: block;
    flex: none;
    overflow: visible;
  }

  :global(:root[data-appearance='dark']) .tree-glyph {
    --pigment: var(--folder-pigment, var(--mark-night));
    --paper-pigment: 16%;
  }

  .paper, .fold, .folder-seam, .imprint {
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .paper { fill: var(--paper); stroke: var(--line); stroke-width: 1.24; }
  .fold { fill: color-mix(in srgb, var(--pigment) 19%, var(--paper)); stroke: var(--line); stroke-width: 1.16; }
  .folder-seam { fill: none; stroke: var(--imprint); stroke-width: 1; }
  .tree-glyph[data-open='true'] .folder-back { fill: color-mix(in srgb, var(--pigment) 25%, var(--bg-elevated)); }
  .symbol {
    --ink: var(--imprint);
    --facet: color-mix(in srgb, var(--ink) 72%, var(--bg-elevated));
    --inlay: color-mix(in srgb, var(--ink) 46%, var(--bg-elevated));
    --cut: var(--bg-elevated);
  }
  .symbol-body { fill: var(--ink); }
  .symbol-facet { fill: var(--facet); }
  .symbol-inlay { fill: var(--inlay); }
  .symbol-cut { fill: var(--cut); }
  .imprint { fill: none; stroke: var(--imprint); stroke-width: 1.42; }
  .fine { stroke-width: 1.08; }
  .dot, .ribbon { fill: var(--imprint); stroke: none; }
  .ribbon-type { stroke: var(--reversed); stroke-width: 1.03; }

  @media (prefers-contrast: more) {
    .tree-glyph { --line: var(--text-primary); --imprint: var(--text-primary); --paper: var(--bg-elevated); }
  }

  @media (forced-colors: active) {
    .tree-glyph { forced-color-adjust: none; --paper: Canvas; --line: CanvasText; --imprint: CanvasText; --reversed: Canvas; }
    .symbol { --ink: CanvasText; --facet: CanvasText; --inlay: CanvasText; --cut: Canvas; }
    .fold, .tree-glyph[data-open='true'] .folder-back { fill: Canvas; }
  }
</style>
