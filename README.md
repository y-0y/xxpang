# xxpang 0.5.3

本地恢复版保留 0.5.1 界面。请使用 `npm run build` 构建。部分模块依赖[发布差异补丁](recovery/0.5.3/README.md)，单独运行 electron-vite 会漏掉这些修复。

A local-first Markdown editor with live preview, built with Electron, Svelte 5 and CodeMirror 6. Its architecture follows the design ideas of [Moeka](https://github.com/MoekaProject/moeka), reimplemented from scratch for a web-technology stack.

## Getting started

Node.js 24 LTS is recommended. Supported versions: 22.13+ on Node 22, Node 24, or Node 26 and newer.

```sh
npm ci             # installs from the lockfile and downloads Electron
npm run dev        # build the recovered version and launch Electron
npm run build      # production build into out/
npm run verify     # compare the unmodified build with the 0.5.3 release
npm start          # run the production build
npm run check      # type checks + unit tests + build
npm run dist       # Windows installer: dist\xxpang Setup <version>.exe
npm run dist:dir   # unpacked app only: dist\win-unpacked\xxpang.exe (faster)
```

`npm run dist` produces an installer (choose the folder; desktop and Start menu shortcuts) and, along the way, `dist\win-unpacked\`, a self-contained folder whose `xxpang.exe` runs without installing. Re-run it after code changes; running the new installer upgrades an existing install. The app icon is `build/icon.png` (512 px; electron-builder converts it to `.ico`); `build/icon-source.png` is the original artwork it was cut from. Builds are unsigned, so if a copy reaches another PC by download, Windows SmartScreen asks for confirmation the first time. Uninstalling never deletes `%APPDATA%\xxpang`.

## What it does

- **Three document modes**, switched with the three-icon mode control in the toolbar (pencil · book · code; the current one is pressed, its name is in the tooltip and the status bar) or Ctrl+Shift+M: **Edit** hides Markdown syntax except where the cursor is; **Reading** renders everything read-only (links open on click); **Source** shows plain Markdown.
- **WYSIWYG editing** (Edit mode):
  - **Images** show in the note: `![alt](path)` (relative to the note, absolute, or web) and Obsidian embeds `![[image.png]]`; `|300` in the alt text or embed sets the width. **Paste** a screenshot or **drop** a picture onto the note: it is saved into `assets/` next to the note (never overwriting) and linked; pictures already in the folder are linked where they are.
  - **Math** with KaTeX (bundled, offline): `$inline$` and `$$ display $$` blocks (prices like "$5 and $6" stay text). Exports use MathML, so PDF/HTML/PNG need no fonts or scripts.
  - **Tables are edited in place**: click a cell, Tab / Shift+Tab / Enter move between cells (Tab or Enter past the end adds a row), Esc cancels; only that cell's characters change in the file. A hover bar adds or removes rows and columns, cycles column alignment, or shows the source.
  - **Diagrams and formulas keep a live preview** below their source while you edit them; images stay visible below their syntax.
  - **Format bar** above selected text (bold, italic, strike, code, link, formula, headings, quote, list) and an **Aa** panel in the toolbar with every format and insert, laid out like Apple Notes' format panel: paragraph styles (正文 / H1–H3, the cursor's current style marked), an icon row for bold, italic, strike, underline, code, link and formula, highlight swatches, quote and list buttons, labeled tiles for table, image, formula block, code block and divider, and the formula tools. Every button has a tooltip with its shortcut; in Reading mode the panel switches to Edit first.
  - **Pure WYSIWYG** (Settings › 阅读与编辑 › 纯所见即所得, off by default): Markdown marks stay hidden even under the cursor, which steps over them.
- **Wikilinks**: Obsidian-style `[[note]]`, `[[note|alias]]`, `[[note#heading]]` and `![[file]]` show as links (only the alias when there is one) and open the note by name, nearest first (click in Reading mode, Ctrl+click in Edit mode). Links to notes that do not exist yet are drawn fainter with a dashed underline; clicking one offers to create it. Exports show the link text.
- **Live preview**: headings, emphasis, inline code, links, quotes, bullets, clickable task checkboxes, rules, fenced code with syntax highlighting, and real rendered **tables** (click a cell to edit its source). Bold next to Chinese punctuation (`**结论。**后文`) renders as bold; `[text]` without a URL stays plain text.
- **Diagrams**: ` ```mermaid ` blocks (flowcharts, sequence, class, state, Gantt, pie, mind maps…) render offline with colors taken from the current theme; ` ```plantuml ` / ` ```puml ` blocks render with your local Java (Java 8+ on PATH or `JAVA_HOME`) and the bundled `resources/plantuml/plantuml.jar` (PlantUML 1.2026.10, GPL), sandboxed so diagrams cannot read files or the network. Click a diagram in Edit mode to edit its source; exports include the diagrams.
- **Dense, adjustable layout**: a wide text column (1280 px by default; 正文加宽 / 变窄 step from the width actually visible, and say so when the column already fills the window), compact blank lines, and a **left-align** toggle (Ctrl+Alt+L) that keeps the column width.
- **Find in this document** (Ctrl+F / Cmd+F): in Reading mode, type in the compact find bar, use the previous/next buttons or Enter/Shift+Enter to move among hits, and Esc to dismiss. Ctrl+Shift+F remains the separate whole-workspace search. The More menu also opens document find.
- **Outline panel** (Ctrl+Alt+1) that follows your scroll position. Use its heading finder or Ctrl+J / Cmd+J to filter the current Markdown's headings and jump directly to a section. Repeated headings include section context and line numbers.
- **Reading place**: use the floating back-to-top button to peek at the start, then click **返回阅读位置**. On reopening an unchanged, saved Markdown file in Reading mode, xxpang can restore the previous place. At most 150 positions are kept locally, without copying the document content. Turn off **设置 › 阅读与编辑 › 重新打开时续读** to turn it off and clear the saved positions.
- **macOS-style interface**: traffic-light window controls, full-height source-list sidebar, unified toolbar with capsule tabs, Spotlight-style palette, translucent menus, sheets and tooltips. Ten themes: Sage (default light), Slate (default dark), Wasp (light and dark), after santiyounger's MIT-licensed [Wasp Obsidian theme](https://github.com/santiyounger/Wasp-Obsidian-Theme); and Retroma (light and dark), after emarpiee's [Retroma Obsidian theme](https://github.com/emarpiee/Retroma), with its raised retro chrome: a colored frame, grooved panels, beveled outlined buttons, and color-coded archive sleeves with tabs, a solid-colored tab for the folder containing the open document, and a gradient highlight on the selected file. And 素笺 Sujian (light and dark): a quiet, flat note page with small H1–H6 level labels, a rule under H1, orange bold, green links, outlined code chips and full-grid tables. 樱花奶霜 Sakura Cream is a light theme with warm cream pages, muted rose accents, a dashed sticker for the selected tab, rounded quotes and wavy dividers. 制图 Drafting is a restrained dark, technical drawing-inspired theme. Every folder in the sidebar gets its own small icon, one of 20 standalone vector marks in muted colors: a random design the first time the folder appears (opened, created or dragged in), never the same as its sibling folders', kept across restarts and through renames and moves; right-click › 换个图标 opens a categorized, searchable picker with a live preview, a random suggestion, and a plain-folder option. Nothing changes until Apply. Tables come in three styles (card, grid, minimal/booktabs): by default each theme uses its own, and Settings › 文档排版 › 表格样式 (or `tableStyle` in settings.yaml) applies one style everywhere; exports use the same style. Themes can color each heading level, the selection, the active sidebar row and rules individually. Each has its own Markdown colors, and all pass WCAG contrast checks.
- **Paper-and-ink workbench**: quiet surfaces and fine borders throughout the app, with a separate current-file mark, line numbers on search excerpts, consistent keyboard focus and compact viewer controls. Original plugin and file marks stay consistent with workspace search, file drop and export.
- **The sidebar follows the tab in front**: switching to a note shows the 备忘录 list with that note selected; switching to a workspace file shows the file tree with its folders opened and the row scrolled into sight; other tabs (web, graph, files outside the folder) leave the view as it is and mark no file. Only a tab change switches it, so the ribbon's 备忘录 button can still browse notes beside a file.
- **Workspace**: open a folder; lazy file tree with create, rename, move to Recycle Bin, reveal, and keyboard navigation. Drag files or folders onto the window to open them. With a folder open, files dragged in from outside are **copied into it** (like an Obsidian vault): into the folder you drop them on in the sidebar, else the selected folder, else the top level. Name clashes get a numbered name (`note (2).md`), the original is never touched, and the toast's **撤销** moves the copies to the Recycle Bin. Dropping a folder still switches the workspace. Turn it off in Settings › 文件 › 拖入文件时复制到工作区 to just open dropped files.
- **File marks**: the tree and starred list use distinct paper marks for Markdown, PDF, plain text, HTML, CSV/TSV, JSON, images, Word, spreadsheets, slides and archives. The icons describe the filename extension; they do not add file viewers. Custom folder marks are standalone vector icons without a surrounding folder. Plain folders still use the open or closed folder shape.
- **Organizing files**: drag a file or folder in the sidebar onto a folder (or the folder's header, or empty space for the top level) to **move** it; hold **Ctrl** at the drop to **copy** instead. Hovering over a closed folder opens it, and the list scrolls near its edges. Open tabs, stars and expanded folders follow the move; a folder can't go into itself; a name clash asks before keeping both (`note (2).md`) and never overwrites; the toast's **撤销** moves it back. Right-click › **移动到…** picks a folder by name instead. Dropping a sidebar file into a note (Edit or Source mode) inserts a relative link to it (`[plan](notes/plan.md)`, images as `![…](…)`).
- **Tabs and windows**: each tab keeps its own text, selection and undo history. Right-click a Markdown file or its tab and choose **在新窗口打开** to open the saved file in a separate window. Drag a Markdown tab onto the editor area to move it into a new window, or onto another window's tab strip to move it there. The move carries the unsaved text and undo history.
- **Safe files**: saves stage and flush content before atomically replacing ordinary files; a failed replacement leaves the existing file intact. Replacement can change the file identity or creation time. Symbolic links and multiply linked files cannot be overwritten by this save path; use Save As to write a separate regular file. Line endings and BOM are preserved, with autosave, conflict detection, and external-change reload. Local version history follows in-app renames and moves, including folders; copies start with their own history.
- **Draft recovery**: unsaved edits are checkpointed locally, separately from saved-file history. On the next launch, review leftover drafts and restore them as separate unsaved tabs or explicitly discard them. Restoring never writes over the original file. Named drafts can also be compared to their on-disk file first. Open **恢复上次未保存的草稿…** in the Command Palette to revisit the list. The local recovery copies are plaintext and bounded (4 MiB per draft, 32 MiB total, 64 drafts). Turn off **本地草稿恢复** in Settings to stop new checkpoints without deleting existing copies. Only work that reached a recovery checkpoint is recoverable; this is not a backup.
- **Incremental workspace search** (Ctrl+Shift+F): see matches in open editor buffers, including unsaved edits, before the folder scan finishes. New queries or workspace changes cancel superseded scans. Search and backlinks reuse bounded in-memory data for unchanged files, check disk metadata, and reread changed files. The cache is not written to disk; a cold start or eviction requires reading files again. A reproducible 5,000-note file-read benchmark is in `src/main/search-benchmark.test.ts` (set `XXPANG_BENCH=1` to run it).
- **Research notebook tools**: choose **从模板新建笔记…** to start a literature note, experiment log or meeting note as an unsaved Markdown document. Select text in Markdown and use **摘录选区到笔记…** to preview and insert a quote into a different note without modifying the source. The optional **本文待办** plugin collects tasks from the current Markdown buffer, filters by completion and jumps to the source. In Edit or Source mode, checking a task is an ordinary undoable edit. These tools are available from **更多** or the command palette; the tasks plugin can be switched in **设置 › 插件**.
- **Command palette** (Ctrl+Shift+P), **Go to File** (Ctrl+P), theme picker with live preview, light/dark/auto appearance.
- **Settings window** (Ctrl+, or the gear in the sidebar): a settings finder that jumps to the matching group, separate application appearance and document typography, **background image with frosted glass** (image library, fill mode, image strength and blur, panel opacity and glass blur, live preview), editor and file options.
- **Ribbon**: a narrow strip on the far left, always visible (also with the sidebar hidden): the sidebar toggle on top, one button per enabled plugin, settings at the bottom. Tooltips and right-click menus open to its right; the file filter sits in the sidebar's title row.
- **Plugins** (Settings › Plugins, or their buttons in the ribbon), built in and switchable: The plugin ribbon and settings use original xxpang “Margin marks”: small paper stamps, dark ink silhouettes and restrained color details. High-contrast modes use a single ink and a visible edge. The glyphs are built-in vectors and require no network or external assets.
  - **Web view**: web pages in a tab beside your notes, with an address bar (back, forward, reload, open in browser, collapse). Open from recent pages or by typing an address or search (DuckDuckGo, Google, Bing or Baidu), right-click a link or selection to open or search it, or optionally Ctrl-click web links. Pages run in a locked-down `<webview>` (sandboxed, separate session, http/https only, no permissions).
  - **PDF reader** (pdf.js): PDFs open in a tab from the sidebar, Open File or drag and drop; continuous pages, page jump, zoom buttons and Ctrl+wheel zoom around the pointer, fit width, selectable text, Ctrl+F find with highlights, `file.pdf#page=N` links, and the last page and zoom remembered for 200 PDFs. Non-embedded CJK fonts render through bundled CMaps. PDFs are only read, never written.
  - **PDF excerpts**: select text on one PDF page and use **摘录到笔记** in the PDF toolbar. Pick a Markdown note or create one, preview the excerpt, then append or insert at the note's cursor when available. The result is an ordinary Markdown quote. A saved target and a source PDF in the same workspace get a relative page link; other targets get only a file name and page number, not an absolute path. Image-only pages without selectable text need OCR outside xxpang.
  - **HTML viewer**: `.html`/`.htm` files open as read-only pages with their own styles, served on a per-page `xxpang-html://` origin inside a script-enabled sandbox: no access to the app, no network (strict CSP, frame navigation guarded), and only files from the page's own folder. Web links open in a web view tab or the browser; **编辑源码** opens the file as text, and the page reloads on return when its source file changed. Otherwise the tab retains its live view; use Refresh to pick up changes in linked resources. **Zoom** with Ctrl+wheel (around the pointer), Ctrl+= / Ctrl+- / Ctrl+0 or the − 100% + buttons; the zoom is remembered per file, and pages that handle Ctrl+wheel themselves keep it. Zoom works like a browser's: the frame is scaled and the page gets a smaller or larger viewport, so pages that position things from measurements (diagrams, connector lines, popovers) stay aligned. A page whose scripts would run before its frame has a size (a Chromium race on the first open) is reloaded once with the real size. In HTML and PDF tabs Ctrl+= / Ctrl+- zoom the page instead of the editor font.
  - **Data viewer** (数据查看器): `.csv` / `.tsv` files open as a table and `.json` files as a tree, read only, with **编辑源码** to open the text. Tables: columns start as wide as their content allows, long ones sharing the window's spare room; drag a column's edge to resize it (the table scrolls at the viewport edge), double-click it (or right-click the header › 按整列内容调整列宽) to fit the longest line across all rows, or use ← / → on a focused edge. Widths are remembered per file (header menu › 恢复所有列宽 resets them). Click a cell to read its complete, wrapped value in the bottom panel, with original line breaks and a copy button. Sticky header and row numbers, click a column to sort (numbers by value, text naturally; again for descending, a third time for file order), filter rows, 首行是表头 toggle, delimiter detected (comma, tab, semicolon, pipe), RFC 4180 quoting (commas, line breaks and doubled quotes inside quotes), right-click to copy a cell or a row (tab-separated, pastes into Excel). Trees: the first level open, click to fold, search keys and values (Enter / Shift+Enter jump between matches, the way to each opens), long arrays shown 200 at a time, right-click to copy a value (objects as formatted JSON) or its path (`$.items[3].tags[0]`), or open all nested items. Broken JSON names the line and column of the error. Files saved by Chinese Excel (GBK) or as Excel "Unicode text" (UTF-16) are decoded correctly and marked with their encoding; since the text editor is UTF-8 only, 编辑源码 on such a file first warns that saving would garble it. Only the rows in sight are drawn, so a 5,000-row table scrolls at full frame rate. Turn it off (`pluginData`) to open these files as text.
  - **Graph view** (关系图谱; sidebar button, command palette or Ctrl+Alt+2): every note in the workspace as a node, sized by its number of links, and every link as a line. Understands Markdown links and images (`[x](a.md)`, `<…>` and `%20` paths, and Obsidian-style bare names found anywhere in the vault) and `[[wikilinks]]` (`|alias`, `#heading`, `folder/name`, nearest match first); links in code and text that cannot be a file name are ignored. Nodes are colored by top-level folder (legend at the bottom: click a folder to highlight it) and loosely grouped by folder; attachments are small squares, not-yet-created notes dashed rings; labels are placed so they never overlap or cover a node. Hover a node to highlight its neighbors, click to open it, drag to move it; drag the background to pan, wheel to zoom around the pointer, double-click to fit. Search (Enter opens the best match), right-click to reveal in the sidebar or center a **local graph** (depth 1–3) on it, and options to show attachments, not-yet-created notes (hollow; click to create) and unlinked notes. Updates from saved files when you come back, keeping the layout; only changed notes are re-read.
  - **Reading status** (阅读状态): right-click a local file to mark it 未读, 在读 or 已读, or clear its mark. The ribbon button marks the current file. Marks are saved locally, appear beside file names, and follow renames and moves made in xxpang. The plugin can be switched off in Settings › 插件.
- **Toolbar**, grouped by purpose: undo/redo · document mode · writing (Aa, checklist) · view (outline, light/dark, export), and a **⋯ 更多** menu with everything else (alignment, column width, font size, sidebar, graph, theme, settings, all commands), so no feature depends on remembering a shortcut. When the window gets narrow the toolbar never squeezes or wraps its buttons: it folds the view group, then undo/redo, then the writing tools into ⋯ (which then lists them too), one at a time, only as far as needed to keep room for the tabs.
- **Export** (Ctrl+Shift+E or the toolbar share button) to **PDF** (paper size, orientation, margins, scale, background), standalone **HTML**, or a long **PNG** image, in light, dark or the current theme, styled like the reading view.
- **Workbench navigation**: the File and Search labels stay visible in the file sidebar. Use the arrow keys or Home/End inside the tab and document mode groups, or the compact menus when space is tight. Click the backlinks header to collapse or reopen its list. The Appearance picker previews and applies the selected whole-window theme, including its light or dark mode.
- **Session restore**: folder, expanded folders, open tabs, sidebar and window geometry.

## Configuration

| File | Owner | Location (Windows) |
| ---- | ----- | ------------------ |
| `settings.yaml` | You (hand-editable, applied live) | `%APPDATA%\xxpang` |
| `sessions.yaml` | The app | `%APPDATA%\xxpang` |
| Unsaved draft recovery copies | The app, stored locally in plaintext | `%APPDATA%\xxpang\recovery-drafts` |
| Chromium profile, `crash.log` | Disposable | `%LOCALAPPDATA%\xxpang` |

Run **Open Settings File** (Ctrl+,) to edit settings inside the app. Edits made by the app keep your comments; a settings file with a syntax error is never overwritten.

## Shortcuts

| Action | Keys | Action | Keys |
| ------ | ---- | ------ | ---- |
| Command palette | Ctrl+Shift+P / F1 | Bold / Italic | Ctrl+B / Ctrl+I |
| Go to file | Ctrl+P | Inline code / Link | Ctrl+E / Ctrl+K |
| New / Open / Save | Ctrl+N / O / S | Heading 1–6 / Paragraph | Ctrl+1…6 / Ctrl+0 |
| Open folder | Ctrl+Shift+O | Quote / Bullets / Numbers | Ctrl+Alt+Q / U / O |
| Close / Reopen tab | Ctrl+W / Ctrl+Shift+T | Task / Code block | Ctrl+Alt+Enter / Ctrl+Alt+C |
| Next / Previous tab | Ctrl+Tab / Ctrl+Shift+Tab | Find and replace | Ctrl+F |
| Toggle sidebar | Ctrl+\ | Next occurrence | Ctrl+D |
| Left align | Ctrl+Alt+L | Outline | Ctrl+Alt+1 |
| Switch mode | Ctrl+Shift+M | | |
| Font size | Ctrl+= / Ctrl+- / Ctrl+Alt+0 | Settings | Ctrl+, |

## Architecture

```
src/
  shared/          Contract used by every process
    ipc.ts           All IPC channels and payload types (whitelisted by the preload)
    settings.ts      Settings type, defaults, per-field validation
  main/            Electron main process (Node)
    index.ts         Window, lifecycle, security, single instance, smoke mode
    ipc.ts           Handlers; every result is { ok, value } | { ok, error }
    fs-service.ts    Atomic writes, conflict checks, tree listing (no Electron import)
    config.ts        settings.yaml / sessions.yaml
    watcher.ts       Batched file watching (chokidar)
  preload/         Sandboxed bridge exposing window.api
  renderer/src/
    editor/          CodeMirror setup, live preview, tables, formatting commands
    state/           Svelte rune stores: app, tabs, workspace, ui; commands; actions
    components/      Shell UI (top bar, sidebar, status bar, palette, dialogs)
    theme/           Palettes -> semantic CSS variables
    lib/             Pure helpers (paths, fuzzy match, word count, diff, keys, IPC)
```

### Design rules carried over from Moeka

1. **One contract per boundary.** IPC channels are declared once in `shared/ipc.ts`; the preload rejects anything else.
2. **Files are never lost.** Writes go through a temp file and a rename. A save carries the modification time it was based on, and a mismatch is a conflict, not an overwrite. A failed save keeps the tab dirty. Only a confirmed "not found" marks a file deleted, and the tab keeps its text.
3. **Async results are identity-checked.** Loads, saves and reloads verify the tab id, path and workspace epoch they started with before applying anything.
4. **One operation, one undo step.** Formatting commands build a single transaction across all cursors; external reloads are undoable.
5. **One command registry.** Shortcuts, the editor keymap and the palette all read `state/commands.ts`.
6. **Theme → tokens → components.** A theme is a small palette; `theme/tokens.ts` derives every color, and components only use CSS variables.
7. **Per-document state, no swapping.** Each tab owns a CodeMirror `EditorState`; one view switches between them. This avoids the field-swapping that Moeka's single-entity pane design needs.
8. **User files vs app files.** `settings.yaml` belongs to you, `sessions.yaml` to the app.

## Testing

- `npm test` runs unit tests for file operations, config handling, live-preview decorations, formatting commands, themes (including WCAG contrast checks) and helpers.
- **Smoke run**: set `XXPANG_SMOKE_SCREENSHOT=<png path>` (plus `XXPANG_CONFIG_DIR` / `XXPANG_CACHE_DIR` pointing at disposable folders) and run `npx electron .` after a build. The app renders hidden, restores that config's session, writes a screenshot and quits. `XXPANG_SMOKE_EVAL` can run a script first. Smoke mode is ignored in packaged builds.
- `npm run e2e` drives the built app end to end (marks, notes, tabs, images, the Retroma retro chrome, table layout, theme looks: table styles, labeled headings, and switching the table style live from Settings, and folder icons: unique among siblings, kept across restarts, new folders, re-roll).

- The Windows workflow also builds and runs the focused Electron checks for save/history, outline layout, draft recovery, PDF excerpts, and incremental workspace search. Each `scripts/e2e-*.mjs` test uses its own temporary data.

## Roadmap

Images, table editing, math (KaTeX), full-text search, split panes and localization.
