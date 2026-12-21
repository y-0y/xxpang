import { defaultKeymap, history, historyField, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language'
import { codeHighlightSpecs, resolveCodeLanguage } from './code-highlight'
import { readingHistory, readingLock } from './history-step'
import { markBar } from './mark-bar'
import { editorPhrases } from './phrases'
import { documentFindPanel } from './document-find'
import { tableMarkBar } from './table-mark-bar'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, Prec, type Extension } from '@codemirror/state'
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  lineNumbers,
  highlightSpecialChars,
  keymap,
  rectangularSelection,
  type KeyBinding,
  type ViewUpdate
} from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import type { DocumentMode } from '../../../shared/settings'
import { livePreview } from './live-preview'
import { exitListWithBlankLine } from './list-exit'
import { diagramPreview } from './diagrams'
import { tablePreview } from './tables'
import { wikiLinkSyntax } from './wikilinks'
import { mathBlocks, mathSyntax } from './math'
import { latexAutocomplete } from './latex-complete'
import { formatBar } from './format-bar'
import { IMAGE_FILE } from './images'

/** Per-tab slots that can be reconfigured without rebuilding the state. */
export const languageSlot = new Compartment()
export const previewSlot = new Compartment()
export const kindSlot = new Compartment()

export interface EditorHooks {
  onUpdate: (update: ViewUpdate) => void
  onOpenLink: (target: string, external: boolean) => void
  keymap: readonly KeyBinding[]
  /** Runs an app command by id (the floating format bar). */
  onCommand: (id: string) => void
  /** Image files pasted into the editor, to be saved and linked at `pos`. */
  onImages: (files: File[], pos: number) => void
}

/**
 * Pure WYSIWYG: edit mode keeps Markdown marks hidden even under the cursor
 * (the cursor steps over them). Off by default, like Typora and Obsidian.
 */
let strictWysiwyg = false
export function setStrictWysiwyg(on: boolean): boolean {
  const changed = strictWysiwyg !== on
  strictWysiwyg = on
  return changed
}

let hideHtmlAnchors = true
export function setHideHtmlAnchors(on: boolean): boolean {
  const changed = hideHtmlAnchors !== on
  hideHtmlAnchors = on
  return changed
}

export const highlightStyle = HighlightStyle.define([
  { tag: t.heading, fontWeight: '700', color: 'var(--heading)' },
  // Per-level colors, when the theme defines them (--heading-1..6).
  { tag: t.heading1, color: 'var(--heading-1, var(--heading))' },
  { tag: t.heading2, color: 'var(--heading-2, var(--heading))' },
  { tag: t.heading3, color: 'var(--heading-3, var(--heading))' },
  { tag: t.heading4, color: 'var(--heading-4, var(--heading))' },
  { tag: t.heading5, color: 'var(--heading-5, var(--heading))' },
  { tag: t.heading6, color: 'var(--heading-6, var(--heading))' },
  { tag: t.strong, fontWeight: '700', color: 'var(--md-bold)' },
  { tag: t.emphasis, fontStyle: 'italic', color: 'var(--md-italic)' },
  { tag: t.strikethrough, textDecoration: 'line-through', color: 'var(--md-strike)' },
  { tag: t.link, color: 'var(--link)' },
  { tag: t.url, color: 'var(--text-secondary)' },
  { tag: [t.processingInstruction, t.contentSeparator], color: 'var(--marker)' },
  { tag: t.monospace, fontFamily: 'var(--font-code)' },
  // Code blocks: one table shared with HTML/PDF export.
  ...codeHighlightSpecs
])

export const editorTheme = EditorView.theme({
  '&': {
    height: '100%',
    color: 'var(--text-primary)',
    backgroundColor: 'var(--bg-primary)',
    fontSize: 'var(--editor-font-size)'
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--font-editor)',
    lineHeight: 'var(--editor-line-height)',
    overflowX: 'hidden'
  },
  '.cm-content': {
    padding: '24px var(--editor-pad-right) 30vh var(--editor-pad-left)',
    caretColor: 'var(--cursor)'
  },
  '.cm-line': { padding: '0 2px' },
  // A quiet line reference in source, not a strip of numbers beside prose.
  // CM owns gutter measurements so wrapped lines and zoom stay in register.
  '.cm-gutters': {
    borderRight: '1px solid var(--separator)', backgroundColor: 'var(--bg-primary)',
    color: 'var(--text-secondary)', fontFamily: 'var(--font-code)', fontVariantNumeric: 'tabular-nums'
  },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 8px', fontSize: '0.8em' },
  '.cm-activeLineGutter': { color: 'var(--text-primary)', backgroundColor: 'var(--bg-hover)', fontWeight: '600' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--cursor)', borderLeftWidth: '2px', marginLeft: '-1px' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
    { backgroundColor: 'var(--selection)' },
  '.cm-selectionMatch': { backgroundColor: 'var(--accent-soft)' },
  '.cm-activeLine': { backgroundColor: 'var(--line-highlight)' },
  '.cm-activeLine:has(.cm-lp-image img)': { backgroundColor: 'transparent' },
  '.cm-activeLine .cm-lp-image:not(.cm-lp-image-resizing) img': { outline: '1px solid var(--focus-ring)' },
  '.cm-searchMatch': { backgroundColor: 'var(--search-match)', borderRadius: '2px' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'var(--search-match-current)', boxShadow: '0 0 0 1px var(--warning)' },
  '.cm-specialChar': { color: 'var(--danger)' },
  '.cm-panels': {
    backgroundColor: 'var(--bg-toolbar)',
    color: 'var(--text-primary)',
    fontFamily: 'var(--font-ui)',
    fontSize: '13px'
  },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--separator)' },
  '.cm-panel.cm-search': {
    padding: '8px 40px 8px 12px',
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: '6px'
  },
  '.cm-panel.cm-search br': { flexBasis: '100%', height: '0' },
  '.cm-panel.cm-search input, .cm-panel.cm-search button, .cm-panel.cm-search label': {
    margin: '0',
    fontSize: '13px',
    fontFamily: 'var(--font-ui)'
  },
  '.cm-panel.cm-search label': {
    display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '2px 4px', whiteSpace: 'nowrap',
    borderRadius: '4px', color: 'var(--text-secondary)'
  },
  '.cm-panel.cm-search label:has(:checked)': { backgroundColor: 'var(--bg-hover)', color: 'var(--text-primary)' },
  '.cm-panel.cm-search button:focus-visible, .cm-panel.cm-search label:has(:focus-visible)': {
    outline: '2px solid var(--focus-ring)', outlineOffset: '-2px'
  },
  '.cm-panel.cm-search input[type=checkbox]': { accentColor: 'var(--accent)' },
  '.cm-panel.cm-search [name=close]': {
    top: '8px',
    right: '12px',
    color: 'var(--text-secondary)',
    fontSize: '18px',
    cursor: 'pointer'
  },
  '.cm-textfield': {
    minWidth: '220px',
    padding: '4px 8px',
    color: 'var(--text-primary)',
    backgroundColor: 'var(--bg-input)',
    border: '1px solid var(--border-primary)',
    borderRadius: '6px',
    outline: 'none'
  },
  '.cm-textfield:focus': { borderColor: 'var(--accent)', boxShadow: '0 0 0 2px var(--focus-ring)' },
  '.cm-button': {
    padding: '4px 10px',
    color: 'var(--text-primary)',
    backgroundImage: 'none',
    backgroundColor: 'var(--bg-elevated)',
    border: '1px solid var(--border-primary)',
    borderRadius: '6px',
    cursor: 'pointer'
  },
  '.cm-button:hover': { backgroundColor: 'var(--bg-hover)' },
  '.cm-button:active': { backgroundImage: 'none', backgroundColor: 'var(--bg-active)' },
  '.cm-tooltip': {
    color: 'var(--text-primary)',
    backgroundColor: 'var(--bg-elevated)',
    border: '1px solid var(--border-primary)',
    borderRadius: '8px',
    boxShadow: 'var(--shadow-popover)'
  },
  // LaTeX autocomplete popup.
  '.cm-tooltip.cm-tooltip-autocomplete': { padding: '4px', fontFamily: 'var(--font-code)' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { maxHeight: '16em', fontFamily: 'inherit' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '3px 8px', borderRadius: '5px', lineHeight: '1.5' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    color: 'var(--text-primary)', backgroundColor: 'var(--accent-soft)', boxShadow: 'inset 2px 0 0 var(--accent)'
  },
  '.cm-completionDetail': { marginLeft: '1.2em', fontStyle: 'normal', fontFamily: 'var(--font-ui)', fontSize: '0.88em', opacity: '0.75' },
  '.cm-completionMatchedText': { textDecoration: 'none', fontWeight: '700' },
  '&.is-code .cm-content': { fontFamily: 'var(--font-code)', fontSize: '0.9em', lineHeight: '1.6' }
})

const markdownSupport = markdown({ base: markdownLanguage, codeLanguages: (info) => resolveCodeLanguage(info), extensions: [wikiLinkSyntax, mathSyntax] })

interface Shared {
  base: Extension
  edit: Extension
  reading: Extension
}

let shared: Shared | null = null

/** Extensions shared by every tab; created once so CodeMirror can dedupe them. */
function sharedExtensions(hooks: EditorHooks): Shared {
  if (shared) return shared
  const onOpenLink = (target: string, external: boolean) => hooks.onOpenLink(target, external)
  const revealing = () => !strictWysiwyg
  const hidingAnchors = () => hideHtmlAnchors
  const cellMarks = tableMarkBar((id) => hooks.onCommand(id))
  // Pasted pictures are saved next to the note and linked.
  const pasteImages = EditorView.domEventHandlers({
    paste(event, view) {
      const files = [...(event.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/') || IMAGE_FILE.test(f.name))
      if (!files.length) return false
      event.preventDefault()
      hooks.onImages(files, view.state.selection.main.head)
      return true
    }
  })
  shared = {
    base: [
      history(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      EditorView.clickAddsSelectionRange.of((event) => event.altKey),
      rectangularSelection(),
      crosshairCursor(),
      highlightSpecialChars(),
      indentOnInput(),
      EditorView.lineWrapping,
      syntaxHighlighting(highlightStyle),
      search({ top: true, literal: true, createPanel: documentFindPanel }),
      editorPhrases,
      highlightSelectionMatches(),
      keymap.of([...hooks.keymap, ...searchKeymap, ...historyKeymap, indentWithTab, ...defaultKeymap]),
      EditorView.contentAttributes.of({ spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off' }),
      EditorView.updateListener.of((update) => hooks.onUpdate(update)),
      // LaTeX commands inside formulas (only there: prose never gets a popup).
      latexAutocomplete(),
      editorTheme
    ],
    // Edit mode highlights the line being edited, as Moeka does.
    edit: [
      // Before Markdown's own Enter (Prec.high): leaving a list keeps a blank line.
      Prec.highest(keymap.of([{ key: 'Enter', run: exitListWithBlankLine }])),
      livePreview({ reveal: revealing, hideHtmlMarks: hidingAnchors, editable: true, onOpenLink }),
      tablePreview(true),
      diagramPreview(true),
      mathBlocks(revealing),
      formatBar((id) => hooks.onCommand(id)),
      cellMarks,
      pasteImages,
      highlightActiveLine()
    ],
    reading: [
      livePreview({ reveal: false, hideHtmlMarks: hidingAnchors, onOpenLink }),
      tablePreview(false),
      diagramPreview(false),
      mathBlocks(() => false),
      markBar((id) => hooks.onCommand(id)),
      cellMarks,
      readingHistory, readingLock.of(EditorState.readOnly.of(true)),
      EditorView.editable.of(false)
    ]
  }
  return shared
}

const sourceLayout: Extension = [lineNumbers(), highlightActiveLineGutter()]

/** What a document mode adds: live preview, rendered tables, read-only. */
export function modeExtension(hooks: EditorHooks, isMarkdown: boolean, mode: DocumentMode): Extension {
  if (!isMarkdown || mode === 'source') return sourceLayout
  return sharedExtensions(hooks)[mode]
}

export function kindExtension(isMarkdown: boolean, mode: DocumentMode = 'edit'): Extension {
  const kind = isMarkdown ? 'is-markdown' : 'is-code'
  return EditorView.editorAttributes.of({ class: `${kind} mode-${isMarkdown ? mode : 'source'}` })
}

export const transferableEditorFields = { history: historyField }

export function createEditorState(
  doc: string,
  options: { markdown: boolean; mode: DocumentMode },
  hooks: EditorHooks,
  restored?: unknown
): EditorState {
  const { base } = sharedExtensions(hooks)
  const extensions = [
    base,
    languageSlot.of(options.markdown ? markdownSupport : []),
    previewSlot.of(modeExtension(hooks, options.markdown, options.mode)),
    kindSlot.of(kindExtension(options.markdown, options.mode))
  ]
  return restored === undefined
    ? EditorState.create({ doc, extensions })
    : EditorState.fromJSON(restored, { extensions }, transferableEditorFields)
}

export function markdownExtension(): Extension {
  return markdownSupport
}
