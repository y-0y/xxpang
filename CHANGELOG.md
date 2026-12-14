# Changelog

## 0.3.9

- Resize note images with a corner grip on hover. Preview the dimensions while dragging and undo the change in one step.
- Open pictures inside the editor window with zoom, pan, copy and download controls. Highlight the image instead of the whole line.
- Hide Windows caption buttons during image previews and keep them clear of the draggable toolbar when restored.

## 0.3.8

- Refine all eight settings pages with quieter surfaces, more compact controls and clearer option placement. Preview each theme as a small document page; keep common appearance controls together.
- Collapse plugin details until needed, and take search results and plugin context menus directly to the relevant settings. Fix the data viewer’s settings button so it opens the CSV, TSV and JSON picker instead of HTML.
- Redraw all 20 custom folder icons as faceted standalone miniatures, and use the same artwork in a denser picker and the tree. Keep existing icon assignments, uncustomized open and closed folders, file-type marks, and plugin rail artwork.

## 0.3.7

- Reorganize Settings around what you want to change. Separate application appearance from document typography and layout, with quieter navigation and clearer control groups. Search preferences by label or alias and jump directly to the relevant group or plugin.
- Redraw all 20 custom folder marks as standalone vector artwork. Plain folders still use an open/closed folder shape. Existing folder icon choices, supported file marks and plugin rail stay unchanged.

## 0.3.6

- Start a literature note, experiment log or meeting note from a built-in template. The result is a new Markdown draft, not an overwrite.
- Send selected Markdown to a different note as an excerpt. Review the insertion first; the source stays unchanged.
- Add the optional **本文待办** plugin. See and filter the current document’s Markdown checklists, including unsaved edits, and jump to the source line. Toggle tasks in Edit or Source mode using normal, undoable edits.
- Find these actions under **更多** without adding permanent toolbar buttons. Switching tabs no longer steals focus from a newly opened picker or repositions a tooltip for the previous document.

## 0.3.5

- Find in the current Markdown in Reading mode with Ctrl+F (Command+F on macOS). The inline bar shows match counts, highlights, and next/previous navigation. Workspace search still uses Ctrl+Shift+F.
- Jump to a heading with Ctrl+J (Command+J on macOS), the outline, or the More menu. Search headings by text and section path; repeated headings show their line numbers.
- Reopen an unchanged saved Markdown document in Reading mode at its last place. Keep at most 150 local positions; disable and clear them in Editor settings.
- After using the floating Back to Top button in Reading mode, jump back to the old position with a temporary button. It never changes document content.

## 0.3.4

- Carry the paper-and-ink style across the workbench, without changing the original plugin rail or file-type artwork. Show the current file separately from tree navigation, identify workspace search hits by file type and line, and make clear search return focus to the field.
- Refine document controls, the outline, and version comparison, as well as the settings, command palette, export and folder icon dialogs.
- Align the viewer controls across PDF, HTML, data, web, diagrams and the graph. Keep small panes usable with compact controls and recovery actions for empty states. Preserve an unchanged HTML preview when switching tabs before its resources finish loading.

## 0.3.3

- Redrew the file tree and starred-file marks as compact paper silhouettes. Markdown uses M and a down-arrow, PDF uses a printed strip, and other common file types have distinct marks. Folder emblems now sit on an actual open or closed folder silhouette.
- File and folder actions, saved choices, and the plugin rail are unchanged.

## 0.3.2

- Replaced the off-the-shelf plugin artwork with eight original xxpang Margin marks. The sidebar and plugin settings share the same paper, ink and line work, with quiet pigment details and a high-contrast version.
- The sidebar marks the currently open plugin viewer without changing the button's action, shortcuts or menu.

## 0.3.1

- Choose folder icons in a searchable, categorized picker. Preview, try a random suggestion, or use the plain folder icon; only Apply saves the change.
- Refine title-bar tab sizing, scrolling, and focus handling on narrow or scaled windows.
- Replace the six accent recipes with quieter natural pigments without invalidating saved choices. Improve swatch previews, keyboard operation and menu highlighting.
- Use locally bundled Microsoft Fluent color glyphs for plugins and notes, with outline alternatives for high contrast. Open-file dialogs prioritize each plugin's supported formats, including CSV, TSV and JSON for the data viewer. PDF web links honor the selected browser preference and the Shift override. Returning to an unchanged HTML report preserves its live state; reading its title only reads the first 64 KiB.

## 0.3.0

- Redesigned the workbench, with labeled file/search navigation, a simpler welcome screen, keyboard navigation for tabs and modes, a collapsible backlinks panel, and clearer document state.
- Refined all ten themes with quieter surfaces and readable controls. Theme cards apply to the entire workbench, including across light/dark modes. Keep built-in theme identities, custom accents, and accessibility preferences.
- Reduced work during common long-note interactions: cached text counts and outlines, stopped re-reading the entire note for its title, and avoided repainting/re-measuring when unrelated settings update.
- Refined the reading pane and compact progress control; file-conflict notices now fit before the editor and do not overlap it when the window is narrow.

## 0.2.0

- Recover unsaved work as new editor tabs without replacing original files.
- Excerpt selected PDF text to Markdown, with portable page links for documents in the same workspace.
- Show open-buffer search results first. Cancel superseded folder queries and reuse unchanged local content for search and backlinks.

## 0.1.91

- Fixed the outline and backlinks panel layout so long lists do not overlap the status bar.

## 0.1.90

- Regular-file saves now flush a sibling temporary file before replacing the destination. Failed staging or replacement leaves the original untouched. A conflicting edit detected during the save is not overwritten automatically. Replacement can change the file identity and creation time; use Save As for symbolic links or multiply linked files.
- Local version history follows file and folder renames and moves performed in xxpang. Copies do not inherit history. Existing destination history is merged within the 100-snapshot limit. Migration errors are reported separately from a completed filesystem move.
- Repaired the dependency lockfile, aligned the declared Node versions, and added a Windows workflow for clean installation, build and regression tests.
