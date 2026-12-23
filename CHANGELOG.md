# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- In upload mode (`onPickFile`), a file the user chose is no longer handed to the host after the viewer was closed, for example while the file waited for a save, was still being read or the file picker was open. A file picked after closing is no longer opened in the background either, with or without `onPickFile`.

## [0.4.0] - 2026-12-23

### Added

- The Comments panel asks for your name while none is set. Saving it stores it as in Settings and also puts it on the unnamed annotations and replies you made before in the open viewer; imported ones stay as they are. "Not now" hides the question for good in this browser; the name can still be set in Settings. It does not appear with an `author` prop or in read-only mode.
- A "Tool buttons" setting (Labels / Icons / Both) next to "Menu tabs" shows the names of the toolbar buttons as text. The default stays Icons.
- Deleting pages, annotations or form fields shows a toast ("Page 2 deleted", "2 annotations deleted", "Form field deleted") with an Undo button. Undo is offered while the delete is still the latest change; the toast stays 9 s and pauses while hovered or focused.
- The export dialog explains the PDF version, the selected annotation option and "Flatten form fields" in a help line below each.

### Changed

- The download action is called "Export" everywhere: the title-bar button (before "Save" without a host save), the main-menu item and shortcuts dialog (before "Save as / Export") and the dialog title now match its "Export" button. "Save" is used only for a host save (`onSave`, `onSaveText`).
- The toolbar wraps onto a second line when its buttons do not fit, instead of scrolling sideways. On phones (up to 768 px) it still scrolls.
- "Clear all comments" in the Annotate toolbar has its own icon and a text label instead of the bin used to delete a single item, and its confirm button is styled as destructive.
- The card display options in the Comments panel have a visible "Cards" label, and "Auto" has a tooltip that explains it. In the comment filter, one "Select all" checkbox per section replaces the "Select all" and "Deselect all" buttons.
- The drop zone hint names all supported formats.

### Fixed

- Comment card headers wrap instead of cutting the author name to "Synthetic …" at the default panel width; the page and date line, which an expanded card hid completely, shows again.
- Opening another file (button, Ctrl/Cmd+O or drop) no longer discards unsaved changes silently: the viewer asks "Save changes to …?" and names the new file, with Don't save, Cancel and Export ("Save" with a host save). The new file opens after the export or save. If several files are chosen in a row, the last one wins, whichever loads first. Edits made while the new file still loads are asked about too. XFDF files are added to the document without asking, and a file the viewer cannot open only shows the error.
- Without a `file` prop, reloading or closing the page with unsaved changes shows the browser's warning. Comment text still being typed counts as unsaved too.
- An open text, Word, PowerPoint, Excel or DXF file stays visible when the password of another file is cancelled, another file cannot be opened, or the host opens nothing for a picked file. Before, the start or error page covered it. A chosen file that can no longer be read is reported.
- Edits made while a host save (`onSave`) is running stay unsaved when the host then calls `markSaved()`. They were counted as saved. A second save requested meanwhile waits for the running one, and is skipped if nothing is unsaved by then. `markSaved()` for a document replaced during its save no longer marks the new one as saved or enables saving after a failed XFDF import.
- Text saves (`onSaveText`) follow the same rules: a second save waits for the running one instead of being ignored, and a save or download that ends after another file was opened no longer changes whether that file counts as unsaved.
- Ctrl/Cmd+S, P, O and F work while typing in a comment or reply. The comment text typed so far is stored first, so a save or export contains it.
- A signature placed in a form field without a name set no longer gets the word "Author" as its author; the author stays empty, as for every other annotation.

## [0.3.1] - 2026-12-18

### Fixed

- After a host save (`onSave`, `onSaveText`) the Versions tab reloads its list, so a version created by the save shows without reopening the tab.
- The author and date line of a text stamp no longer runs past the stamp's border. Stamps with short labels (DRAFT, PAID, COPY) are created wide enough for it, and on screen the line shrinks to the box width as it already did in the exported PDF.
- In dark mode, PDF form check boxes, radio buttons, list boxes and multiline text fields are drawn in light style on the page instead of dark grey, and their scrollbars stay light.

## [0.3.0] - 2026-12-11

### Added

- `allowPrint` prop (default `true`). `allowPrint={false}` hides the Print button and menu item, makes Ctrl/Cmd+P show "Printing is not allowed in this document", disables PNG/JPEG export and prints only that notice via `@media print`, in every document mode. It is a UI control, not a security boundary: the browser menu, screenshots and PDF export (`allowSave`) remain host concerns.

### Changed

- The product is named NinoxDocumentViewer (pre-release name: NxDocViewer); the package is `@ninox/ninox-document-viewer`. Entries below use the current names, not those of the time.
- The package is licensed under MIT (copyright Ninox Software GmbH). `LICENSE` is included in the package.
- The package is published with public access. Releases use npm trusted publishing with provenance instead of a token.
- Contributions need a DCO sign-off (`git commit -s`), checked on every pull request.

## [0.2.5] - 2026-12-09

### Fixed

- `renderThumbnail`: images in JBIG2 or CCITT fax coding inside a PDF were left out, because pdf.js decodes them only with its WebAssembly decoders and was not told where they are. Many scanners store the text of a page as such a black-and-white mask over a faint background image, so their thumbnails showed the background without the text. pdf.js now loads the decoders from the installed `pdfjs-dist`, only when a document needs them. JPEG 2000 images use the same decoders and are drawn now as well, except single-resolution images of about 4000 × 4000 pixels and more, which pdf.js still skips.

### Security

- Development dependencies: `cross-spawn` updated from 7.0.6 to 7.1.2 (GHSA-ghv9-86vm-4v8m, command injection on Windows when spawning batch files) and `minimatch` from 11.0.8 to 11.0.12 (GHSA-3924-r96c-gp9w). Both come with eslint and are not part of the published package.

## [0.2.4] - 2026-12-03

### Changed

- `renderThumbnail`: a PDF page with large embedded images needs less memory. Images and stencil masks with a side of at least twice `maxSize` are made smaller, by averaging blocks of pixels, before pdf.js draws them, so they no longer pass through a canvas of their full size. Peak memory of a page with one JPEG of 5000 × 5000 pixels falls from about 700 MB to about 370 MB, with one Flate image of 3400 × 3400 pixels from about 410 MB to about 290 MB, with a stencil mask of 5000 × 7000 pixels (a scan in black and white) from about 700 MB to about 240 MB (macOS arm64, Node 24). Decoding inside pdf.js still needs about 6 to 9 bytes per pixel of an image. Thumbnails of pages with smaller images are unchanged; those with large images differ by resampling only, except that a page which shows a small part of a large image enlarged loses detail. `scripts/thumbnail-memory.ts` measures these cases.

## [0.2.3] - 2026-12-03

### Fixed

- `renderThumbnail`: text in one of the 14 standard PDF fonts (Helvetica, Times, Courier, Symbol, ZapfDingbats and their variants) that the PDF does not embed was missing on machines without system fonts, for example in a Linux container. pdf.js now reads its substitute fonts and its character maps from the installed `pdfjs-dist`, only the files a document needs. This also covers names that pdf.js maps to a standard font, such as Arial, Times New Roman and Courier New. Text in other fonts that a PDF does not embed still needs a font of the machine.

## [0.2.2] - 2026-11-29

### Security

- ASCII DXF detection: the regex that recognizes an ASCII DXF header could backtrack polynomially on crafted input (CodeQL `js/polynomial-redos`). Whitespace before a line break no longer matches `\n`, so the quantifiers cannot overlap.

### Changed

- `dxf-viewer` updated from 1.0.50 to 1.0.51.

## [0.2.1] - 2026-11-28

### Fixed

- `renderThumbnail`: PDFs crashed the process or failed with `not a valid enum value of type CanvasFillRule` when the package manager installed two copies of `@napi-rs/canvas`, one for this package and one for `pdfjs-dist`. PDF pages are now drawn on a canvas from pdf.js itself.

## [0.2.0] - 2026-11-27

### Added

- `renderThumbnail(bytes, { maxSize, quality, maxPixels })` in the new Node.js entry `@ninox/ninox-document-viewer/thumbnail`: a JPEG thumbnail of page 1 of a PDF or of an image (PNG, JPEG, GIF, BMP, WebP, AVIF, TIFF), without a browser. Returns `null` for files without a thumbnail (other kinds, HEIC, CMYK TIFF, DNG raw, password-protected PDFs) and throws `ThumbnailTooLargeError` for images above `maxPixels`, checked on the header before decoding. TIFF files with directories that link in a circle or declare more tag data than the file holds are refused before decoding. New dependency `utif2` (MIT) decodes TIFF; `@napi-rs/canvas` is now an optional dependency of the package itself (it was already installed through pdf.js).

## [0.1.2] - 2026-11-20

### Changed

- No code changes.

## [0.1.1] - 2026-11-18

### Added

- `appName` prop: replaces the product name above the file name in the title bar (default: the translated `NinoxDocumentViewer`).
- Signature dialog: five bundled handwriting fonts for typed signatures (Dancing Script, Great Vibes, Sacramento, Caveat, Homemade Apple; OFL-1.1/Apache-2.0).
- `signingLine.label`: product name on the signing line (`Signed with <label> | …`), default `NinoxDocumentViewer`.

- `onSave` prop: saves pending changes to the host without closing. Writable PDFs and images show a Save icon in the top row (after the left-panel toggle) and a "Save" main-menu item above Save as / Export, disabled with "No unsaved changes" while there is nothing to save and hidden for read-only viewers, opened versions and an XFDF that did not import cleanly. Text files saved through `onSaveText` get the same icon in their toolbar. While a Save is shown, Ctrl/Cmd+S saves (or does nothing when clean) instead of opening Save as / Export.
- Ctrl/Cmd+Shift+S always opens Save as / Export; the main menu, the title bar's primary button and the shortcuts dialog show it.
- `openAction` prop (`{ label, onSelect }`): an icon button directly before Full screen in the ribbon head, the title bar and the Office, DXF and text toolbars.
- `onPickFile` prop (upload mode, only without `file`): every local open (start page button, drop, Ctrl/Cmd+O with the focus in the viewer, main menu, title bar) hands the file (`name`, `bytes`, browser `type`) to the host instead of opening it. Only displayable kinds reach it (no `.dwg`, `.xfdf` or unknown files; the picker offers none of them); the loading state lasts until the host's promise settles, then the start page returns. The start page shows no samples.
- Start page in small boxes and on touch devices: in a box smaller than 340 px high or 440 px wide (for example a small function field) the drop zone is one line (icon, title, Open file button, no hint) with small padding, so Open file stays in view without scrolling. With `onPickFile` the list of supported formats is collapsed behind "Supported formats" (without it the list stays open). On touch devices (`pointer: coarse`) the drop title and hint are hidden when the Open file button is shown, and the button is at least 48 px high.
- `signingLine` prop (`{ mode, userName, userId }`): the signature dialog offers "Add signing line" (unchecked for "optional", checked and locked for "always"). A placed signature then shows `Signed with NinoxDocumentViewer | <name> [<user id>] | <YYYY-MM-DD HH:mm> UTC` in small type at the bottom of its box, on screen and in exported or drawn-in PDFs. The line survives undo, XFDF and PDF round trips; paste and the signature library never copy it.
- `onProtect` prop: "Protect document…" in the main menu draws signatures and stamps into the pages and hands the PDF to the host, encrypted with write protection or the user's own permissions password and printing allowed or not. Disabled for PDFs that are already protected or cannot be rewritten.
- PDFs that do not allow printing: Print stays visible but disabled with "Printing is not allowed in this document", Ctrl/Cmd+P shows that text, and the browser's print shows only that text. PNG and JPEG export are disabled for them.
- Save as / Export of a protected PDF keeps its protection and permissions; PDF/A and PDF 1.4 are disabled for it.
- Document information: also for PDFs without host `documentInfo` (name, type and size from the viewer), rows "Read-only" and "Printable", and the host's SHA-256 in short form with a copy button. The Versions panel shows a version's SHA-256 the same way.
- HTML preview: `.html`, `.htm` and `.xhtml` files get Source / Preview / Split like Markdown; they always open in Source and the choice is not remembered. The page renders in a sandboxed frame (`sandbox=""`, strict CSP, sanitised copy of the file): no script runs, nothing is loaded from the network, links and forms do nothing. SVG filters, patterns, masks, clip paths and markers, MathML and SVG images are not shown. Printing an HTML file prints its source. Very large or very complex pages (many tags, many attributes, formatting tags with attributes such as `<code class>`, deep nesting, huge table grids or very long SVG text) show a note instead of the preview. See ADR 0017.
- The Markdown and HTML previews update 300 ms after the last edit instead of on every keystroke.

- Document viewer for PDF (including encrypted files and PDF/A-3 attachments), images (PNG, JPEG, GIF, BMP, WebP; HEIC/AVIF where the browser supports them) and DOCX.
- Classic and Modern designs with light, dark and system themes; UI in English (US and UK), German, Spanish, French and Italian, picked from the browser languages and changeable in the settings; responsive layout with drawer and bottom-sheet panels on phones.
- Zoom (presets, auto, fit width, fit page, Ctrl+wheel, pinch), pan tool, page navigation, full-text search with highlighting.
- Left panel: page thumbnails with reorder, rotate, delete, insert from file or drop, blank pages, bookmarks and expanded grid mode; table of contents; bookmarks; attachments; signatures.
- Annotation tools: text markup, pen, marker, highlighter, eraser, shapes, arrows, polygons, text boxes, sticky notes with replies and done state, stamps, images and handwritten signatures; select, move, resize, lock, undo/redo, hide/show; floating quick actions.
- Saved signatures and custom stamps in IndexedDB, with JSON export and import.
- Workspace stamps: new `workspaceStamps` prop (`{ canManage }`). The stamp dialog lists the workspace's stamps (storage key `library:workspace-stamps`, marked "Workspace") next to the user's own; everyone can place them. With `canManage` a new stamp can be made available to "Only me" or "All workspace users", workspace stamps can be deleted, Export offers "My stamps" or "Workspace stamps" (each a normal stamps file), and Import asks whether the file goes to "Only me" or "Workspace". Imported stamps whose id exists in the other list get a new id. A rejected workspace write shows an error and reloads the list from storage; the list is also reloaded after every successful workspace write. Without the prop nothing changes; signatures never have a scope.
- Form filling and a form designer for text, check box, radio, list, combo and signature fields.
- XFDF import and export in the format the host stores. Annotations embedded in the PDF that the user deletes are exported as `<delete>` records, so they stay deleted when the XFDF is imported again; embedded annotations without `/NM` get the same id on every open.
- Host integration props: `readOnly`, `onClose` (close button and Escape), `onDownloadOriginal`, `allowSave`; a host-owned `file` cannot be replaced by the user; `author` overrides the stored name. Handle methods `isChangedSinceOpen()` and `hasXfdfContent()`. `PlatformAdapter.printPdf` lets a host print PDFs with its own print engine.
- Export to PDF 1.4–2.0, PDF/A-1b/2b/3b, PNG and JPEG with page ranges, flattening, annotation exclusion and password protection; printing through the browser.
- DOCX export to PDF, printing, and "Annotate as PDF".
- The start screen lists every supported file format with its extensions; the text formats come from the same table the file picker uses.
- Excel (XLSX) workbooks: read-only view of all visible worksheets as printed pages (paper size, orientation, margins, scale or fit to page, print areas, page breaks), with a worksheet picker, page navigation and zoom, export as PDF, printing, and "Annotate as PDF". Cell values use the workbook's number formats (dates, percentages, currencies, fractions, coloured sections) in the UI language; fonts, fills, borders, alignment, wrapping and merged cells are kept. Parsed in the browser without a new dependency.
- PowerPoint (PPTX) presentations: read-only view with slide navigation and zoom, export as PDF (one slide-sized page per slide), printing, and "Annotate as PDF". Rendered in the browser; linked external media is not loaded.
- The page navigation and zoom bar is also shown for DOCX (with fit width, fit page and auto) and for text files (zoom levels only, as text has no pages).
- Text file editor with syntax highlighting for Markdown, JSON, XML/HTML, YAML, INI/TOML, CSS, JavaScript, TypeScript, Python, Java, C#, Go, Rust, PHP, SQL, shell scripts and diffs; other UTF-8 files open as plain text. Markdown files can be shown as source, rendered preview, or both side by side (stacked on phones) with scrolling kept in sync section by section (can be switched off). The chosen view and the sync setting are remembered between sessions. Saving keeps line endings and the byte order mark; printing uses the rendered view.
- Text editor: optional line numbers (remembered between sessions), folding of JSON objects and arrays, Markdown heading sections and code blocks, and "Collapse all" / "Expand all". Markdown sections can also be collapsed in the preview. The editor is now based on CodeMirror 6.
- PDF layers (optional content): a Layers tab in the left panel lists the layers of the open PDFs with their tree and lets you show or hide each one, or all at once. Changes can be undone, apply to pages and thumbnails, and are kept when you print or export; the exported file opens with the layers you chose. Layers of inserted PDFs are kept under the file's name.
- DXF drawings: read-only view with pan and zoom, a layer list to show and hide layers, "Fit drawing", export as PDF (one A3 page, image), printing, and "Annotate as PDF"; hidden layers are left out. Rendered in the browser with WebGL (`dxf-viewer`). DWG files are recognised and refused with a hint to save them as DXF.
- Tooltips in the viewer's design for icon buttons, colour swatches, page thumbnails, outline toggles and other controls without visible text, shown on mouse hover (after a short delay, then at once while moving along a toolbar) and on keyboard focus, with the keyboard shortcut where there is one. They also show above dialogs and stay inside the window. Names cut off with an ellipsis (file name, comment author) show in full. Replaces the browser's native `title` tooltips.
- Ribbon tabs have icons. A new "Menu tabs" setting shows them as labels (default), icons or both; labels and both switch to icons when the tabs do not fit, e.g. in a narrow embedded viewer.
- `titleBar` prop (default `true`): with `false` the viewer hides its title bar for hosts that have their own, such as an application shell. Open, Save as / Export, Print and Settings move to a main menu behind a burger button at the top left; for PDFs and images the panel toggles and search move into the ribbon's tab row. The demo app shows this mode with `?titlebar=0`.
- `ribbon` prop (default `true`): with `false` the viewer hides its ribbon, e.g. for form filling in an embedded viewer. Tools, the main menu and the side panels cannot be reached; pages, the status bar (page, zoom), the search shortcut and form fields keep working.
- Plural forms in UI messages ("1 page inserted", "3 pages inserted").
- `@ninox/ninox-document-viewer` package with React component, `mountViewer()` for non-React hosts, and platform/storage adapters.
- The active tool, "Keep tool active", the selected ribbon tab and the comments filter are remembered between sessions. A stored tool the tab does not offer, or one that needs a dialog first (stamp, signature, image), starts as Select; read-only viewers always start with Select on the View tab.
- Comment ownership: new `authorId` prop. New annotations and replies store the author id, kept in XFDF and in PDFs saved with embedded annotations (private key `/NdvAuthorId`, ignored by other tools). Annotations of other users (compared by id, by name when an id is missing) can be replied to and marked done, but not edited, moved, resized, restyled, locked or deleted; "Clear all comments" clears only your own. Without `author` and `authorId` everything stays editable.
- Editing your own comment that already has replies first asks for confirmation, once per comment and session.
- Mentions: new `users` prop. Typing `@` in a comment or reply opens a list of these users (arrow keys, Enter/Tab or click inserts `@Name`, Esc closes); mentions of known users are highlighted in read-only comments and replies. The comments filter has a third option, "Mentions me".
- Full screen: new `onFullscreenChange` prop. A "Full screen" toggle in the title bar (or next to the panel toggles without title bar) requests browser full screen on the viewer where available and reports the state to the host; leaving browser full screen switches it off. Esc in full screen does not close the viewer, and closing leaves browser full screen first. The demo app reads `author`, `authorId` and `users` (JSON) from its URL.
- Structural save: new `structuralSave` prop and `hasStructuralChanges()` handle method. With the prop, page, attachment and form changes in a host file are allowed and the host saves the whole PDF; the first change of a signed PDF asks whether the signatures may become invalid, annotations the viewer cannot reproduce can be flattened into the page with their original look, and deleting pages with annotations asks with the counts (also other users'). Changes made while a question is open wait and are applied together, or all dropped on Cancel. Where the PDF cannot be rewritten (encrypted, not a PDF, over 50 MB, annotations without a stable id, an `.xfdf` that did not import cleanly) those tools are disabled with the reason as tooltip, or the change is refused with an explanation. Without the prop a host file keeps them disabled. The demo app reads `?structuralSave=1`.
- Document versioning for hosts: new `versioning` prop (`VersioningHost`: `canWrite`, `list`, `load`, `create`, `restore`). For PDFs and images the main menu offers "Create version…" with an optional comment (up to 500 characters), and the right panel gets a "Versions" tab listing the current state and the archived versions, newest first, with date, user, comment and "Manual" / "Restored from k" badges. Archived versions can be opened read-only in place of the document (unsaved changes are kept), compared side by side (only while the viewer is at least 1024 px wide; narrower, compare falls back to the opened version). Compare closes both sidebars, hides ribbon, panel rail and tool rows in both panes (each keeps its page navigation and zoom bar), labels the panes "Version k · date · user" and "Current version · n · date · user", starts both in Fit width with independent paging, scrolling and zoom, keeps the current document read-only, and gives back sidebars, zoom, tool and ribbon tab on Exit compare or Back to current; Esc outside the version pane leaves compare and restored after a confirmation. The demo app passes a test host from `window.__nxdvVersioning`.
- Delete a version: `VersioningHost` gets `canDelete` and `remove(n)`. When `canDelete` is true, the Versions panel shows "Delete" on archived versions (never on the current state) and the version bar shows it next to Restore in the Open view and in compare. Delete asks "Delete version k? This cannot be undone." and keeps the dialog open until the host finished; it does not save pending edits. Success shows "Version k deleted", refreshes the list and closes an open view or compare of k; failure shows "Version k could not be deleted".
- "Sync scrolling" in compare: a toggle in the version bar (off when compare opens, not remembered) makes both panes scroll together, anchored to the page and the relative position inside it, so different page sizes and zoom levels line up; a pane with fewer pages stays at its last page. Switching it on aligns the current pane to the version once; zoom and horizontal position stay independent. The toggle appears once the version pane shows its pages.
- "Show differences" in a text compare shows the changes inside the two panes (`@codemirror/merge`): the version left with removed lines in red, the current text right with added lines in green, changed characters underlined, gaps that keep the lines aligned and one shared scrollbar. The number of changes is shown next to the toggle in the version bar. Both sides are read-only copies with the file's syntax highlighting and the line-number setting; Markdown is shown as source while the differences are on. Line endings and a missing final newline are no change. Files with more than 20 000 lines on either side cannot be compared line by line; very different large files get a coarser result after about a second instead of being refused.
- Flatten annotations: new `onFlatten` prop. The main menu offers "Flatten annotations…" for PDFs and images (not read-only); after a confirmation the viewer draws all annotations of the current state into the pages (PDF, or the image in its own format at its size) and hands the bytes to the host. Disabled with the reason as tooltip when there is nothing to flatten or the file cannot be rewritten without loss.
- Upload new version: optional `VersioningHost.upload(file, comment)`. Writers get "Upload new version…" in the Versions tab; the picker and a check accept only the document's file type (jpg = jpeg, tif = tiff). The Versions tab is now shown for Office, DXF and text files too (Open, Restore, Delete; Compare also for text files; Create version stays PDF/image only).
- Stamps, signatures and image stamps written into a PDF carry a private `/NdvStamp` entry and open again as editable stamps.
- Document information: new `documentInfo` prop. An info button in the ribbon, title bar and the Office, DXF and text format bars shows file name, type, size, version, and who created, last changed and versioned the document.
- Both sidebars can be resized by dragging their inner edge or with the arrow, Home and End keys on the handle (left panel 160–480 px, right sidebar 240–560 px, together at most half the viewer); the widths are remembered. Not on phones and not in the expanded pages grid.
- Page thumbnails: "Fit width" (default, follows the panel width) or a fixed width of 80–300 px with a slider; remembered between sessions.
- Handle method `markSaved()`: after a host saved during the session, `isChangedSinceOpen()` compares against the saved state and `hostXfdfImported()` is true.
- `titleBarColor` prop (`{ background, foreground }`): sets `--ndv-brand`, `--ndv-brand-2` and `--ndv-on-brand` on the viewer root in both themes, e.g. to match the host's workspace colour. Ribbon hover overlays follow `--ndv-on-brand`, so they stay visible on light colours.
- `libraryOnServer` prop: the settings say that signatures and stamps are stored in the workspace.
- `PlatformAdapter.openUrl(url)`: when set, external links (PDF links, outline entries, Markdown links) open through the host instead of a new browser tab.
- Burn-in of stamps and signatures: export mode `annotations: "burnStamps"` draws them into the pages and embeds every other annotation (a stamp or signature with replies stays an editable annotation with its thread); their ids go into the private catalog key `/NdvBurned` (at most 1 000), and annotations (PDF or XFDF) with such an id are dropped on open. Handle: `exportAnnotatedPdf({ burnStamps })`, `exportBurnedIn()` (PDF, or an image raster in its own format and pixel size), `exportXfdfWithoutStamps()` (keeps stamps with replies).
- Handle `versionThumbnail()`: page 1 of the state as last opened or saved as a JPEG data URL (at most 6 000 characters, 96 px), not for text files or PDFs opened with a password. `VersionEntry.thumb` is shown in the Versions tab; the current row shows the live page 1.
- Handle `confirmStampsNotPermanent(reason, canLock)`: after a save that left stamps editable, explains why and offers "Lock this version", with "Remember my decision" (Escape or the backdrop remembers nothing) and the setting "Stamps that cannot be made permanent" (`protectedSave`, shown only with `allowSave`).
- "Flatten annotations…" on a protected PDF explains that it cannot be flattened and offers "Lock this version" (`VersioningHost.lock(n, { save: true })`). With `VersioningHost.autoVersioning === false` the Flatten confirm asks "Keep the current state as a version"; `onFlatten` gets `{ keepVersion }`.
- Document information shows for PDFs whether the file is encrypted and, if so, its permissions (display only).
- Close without saving: new props `saveOnClose` (the host saves on `onClose`) and `onDiscard` (close without any write). With both, closing with unsaved changes (close button or Escape; writable session: no `readOnly` prop and `hostXfdfImported()`) asks "Save changes to <file>?" with Save, Don't save and Cancel and "Remember my decision" (remembered only with Save). The setting "When closing with unsaved changes" (Ask always / Save automatically, `closeAction`, shown only with `saveOnClose`) skips the question. The main menu offers "Close without saving…" with a confirm. Structural changes count only with `structuralSave`.
- UI in Catalan, Polish, Russian, Simplified Chinese and Traditional Chinese (`ca-ES`, `pl-PL`, `ru-RU`, `zh-CN`, `zh-TW`; `zh-HK`, `zh-MO` and `zh-Hant` map to `zh-TW`, other `zh` tags to `zh-CN`), including XLSX number and date formats. The translations need a check by native speakers.
- `languageFixed` prop: the host decides the language (`locale`); the settings hide the language field, a stored language is ignored but kept, and browser languages are not tried. `hostLocaleFor(language, navigator.languages)` turns a host's `en` into `en-GB` when a browser language is British English.
- Multi-selection with the Select tool: drag a box from an empty spot of a page (a drag that starts on text still selects text), Shift+click adds or removes, Ctrl/Cmd+click toggles, Ctrl/Cmd+A selects every annotation of the current page. Move (drag or arrow keys), delete, lock, bring to front and restyle act on the whole selection as one undo step; Properties shows only shared properties and marks differing values as "mixed". Ctrl/Cmd+C, X and V copy, cut and paste annotations through an in-memory clipboard of the browser tab (also into another document opened in the same tab); placed signatures and annotations from other programs that the viewer cannot reproduce are not copied. Ctrl/Cmd+C and X leave selected document text to the browser.
- Callout tool (Annotate tab): a text box with a leader line and arrow, written as a standard `/FreeText /IT /FreeTextCallout` with `/CL /LE /RD` and as XFDF `intent="FreeTextCallout" callout head fringe` (geometry also mirrored in `ndv-data`, so older viewers open such an `.xfdf` read-only instead of saving it back as a plain text box). Acrobat-style callouts from PDF and XFDF become editable.
- Insert text and Replace text tools (Annotate tab): a caret (`/Caret`, XFDF `<caret>`) whose comment holds the text to insert; Replace text also strikes out the selected text as one grouped mark (`/StrikeOut` with `/IRT` to the caret and `/RT /Group`, id `${id}-s`). Carets and replace marks from PDF and XFDF are imported in either group direction.
- "Fill & Sign" ribbon tab (between Insert and Forms) with Text, Check, Cross, Date, Signature and Stamp. Check and cross are 14 × 14 pt ink stamps (subject "Check" / "Cross") that are burned into the page on save like signatures; Date places an editable text box with today's date in the viewer language.
- Comments panel: every card names the annotation's type before the author (Highlight, Drawing, Arrow, Callout, Replace text, Signature, Check, Image, …). Cards collapse to one header line (type, author, page, date, reply count, the first 40 characters of the marked text); clicking or pressing Enter/Space on the header expands the card and selects the annotation, selecting an annotation on the page expands its card, and the selected card always stays expanded. A new panel control "Collapse all / Expand all / Auto" starts as Auto on every open and is not remembered: Auto expands cards with comment text or replies. An empty card collapses when it is left without typing, except in Expand all; text typed before leaving is saved and keeps the card open. Manual expands and collapses hold until a mode is chosen again.
- Form designer: a "Label" tool places fixed text (Text, Size, Text colour), written as a read-only text field with an appearance, so it prints and other tools show it. Check boxes and radio buttons have a Caption (a label to the right of the box) and a font size; the box is 1.2 × the size, and the caption moves, resizes and is deleted with its box. New check boxes are 12 × 12 pt with size 10 and the caption "Option". Labels and captions carry the private key `/NdvLabel` on their widget (`true`, or a reference to the box widget for a caption), so this viewer recognises them when the file is reopened; other tools see separate read-only text fields, and a read-only text field without the key stays a text field. Label texts are never form values, so XFDF neither writes nor overrides them.
- Form designer: the Radio button tool asks for the options (one per line) and creates a whole group, one button with caption per line, as one undo step. The Form panel adds options ("Add option"); deleting the option that is the group's value clears it, renaming the selected export value keeps it selected, and an export value another option of the group has is rejected with a message under the field. Screen readers announce a check box or radio button by its tooltip, else its caption; in design mode a label or caption by its text.
- Form designer: several fields can be selected in design mode by a box drag from an empty spot, Shift/Ctrl+click or Ctrl/Cmd+A, then moved (drag, arrow keys) or deleted (Delete key or the Form panel) together, one undo step each. With two or more selected, the Form panel aligns them left, centre, right, top, middle or bottom.
- Form panel: a search box above "Fields in document" finds fields by name, tooltip or text (a check box or radio button also by its caption), and a Filter button hides field types (Select all / Deselect all). Both are kept until the document is closed; the fields on the page are not changed.
- Comments panel: a Filter button hides comments by type and by author (comments without author are one entry "Author"), each with Select all / Deselect all, combined with All / Open / Mentions me. Kept until the document is closed; types and authors added later are shown.

### Changed

- Every user who may write the document can move, restyle, edit, lock, unlock and delete any annotation and comment text, whoever wrote it; only locked annotations and read-only viewers are blocked. "Clear all comments" still clears only the user's own comments.
- XFDF stamps whose image is not a PNG or JPEG base64 data URL are skipped with an import warning instead of being shown as text stamps.
- The settings dialog hides the Design or Theme choice when the host forces it with the `design` or `theme` prop.
- The right sidebar tabs (Properties, Comments, Form, Versions) are icons with tooltips, so they fit at any sidebar width. The ribbon's "Design mode" button is icon-only like the other ribbon buttons.
- Comments of other users and all comments of a read-only viewer show their text as read-only; read-only viewers offer no reply, done or delete actions in the comments panel.
- The browser languages are tried in the user's order; before, any German entry selected German.
- The `locale` prop accepts any BCP 47 tag (e.g. `es-MX`) and is a default: a language picked in the settings takes precedence. Stored `de`/`en` choices become German and English (US).
- English dates use US format unless English (UK) is chosen or detected.
- The close button calls `onClose()` without arguments; before, it passed the click event.
- `hostXfdfImported()` is also false when merging the host XFDF into the PDF could duplicate an annotation: the XFDF names or deletes the `/NM` of an embedded annotation the viewer does not import (e.g. a stamp), the PDF has a non-imported annotation without `/NM` (other than widgets, popups and links), or the XFDF does not name the fallback id of an imported annotation or reply without `/NM`. Import itself is unchanged.
- XFDF import: a `<widget>` whose `field` names a form field of the PDF (as stored by the previous commercial viewer) is skipped without a warning. Other `<widget>` and all `<link>` elements still warn.
- Uploaded signature images are scaled to at most 1200 px on the long edge and re-encoded (JPEG stays JPEG, other formats become PNG); an image still larger than 512 KB is refused with "Image too large".
- "Clear all comments" asks in the viewer's own dialog instead of the browser's confirm box.
- Without `allowSave`, the signature and stamp library Import/Export and "Import annotations (XFDF)" are hidden.
- With `PlatformAdapter.printPdf`, text and Markdown files offer no Print (menu, title bar, Ctrl+P): they print through the browser.
- PDF export and stamp burn-in show Latin-extended (Polish, Catalan, Czech, …) and Cyrillic text in text stamps and text boxes instead of `?`. The Noto Latin-extended and Cyrillic font files are loaded and embedded only when the text contains such characters. `FontProvider.load` gets an optional fourth argument `subset` (`"latin"`, `"latin-ext"` or `"cyrillic"`; new type `FontSubset`). Form field appearances still use the Latin font only, and Chinese text still exports as `?`, so the Chinese UI keeps the English preset stamp labels.
- Form fields show their tooltip (or name) in the viewer's tooltip on hover and keyboard focus instead of the browser's `title`; in design mode the tooltip shows name and tooltip. Read-only fields are no longer `disabled`, so the tooltip also works there; they still cannot be filled.
- The open list of a combo box uses the UI's text size at every zoom; the field's own text still scales with the page.
- Resizing a check box or radio button in the form designer keeps it square and moves its caption along; a radio button resizes its whole group.
- An editable combo box lists all options instead of only those matching the current value (own list with "Show options" button, arrow keys, Enter, Esc); the list opens upwards near the page bottom.
- The quick actions above a selected annotation stay inside the page at its left, right and top edge.
- Disabled entries of the main menu (e.g. "Flatten annotations…" without annotations) are dimmed and not highlighted on hover.

### Fixed

- Form design changes to fields of an opened PDF are saved: font size and text colour (`/DA`), tooltip (`/TU`), read-only and required, border and background colour (`/MK`), a check box or radio export value (the state name, or the `/Opt` entry in groups that have one) and a label's text. Only changed properties are written: a `/TU` on the parent field, a font size 0 (auto) on a colour-only change and a missing `/MK` stay as they were, and a renamed export value also renames a matching `/DV`. Before, only position and size were written once a form had been saved.
- Compare: the version pane had the padding and border of a Versions list row, so its pages sat lower and narrower than in the current pane; going to page 1 now shows the whole top margin in every pane.
- "Sync scrolling" and "Show differences" show their pressed state.
- Closing a document while a page thumbnail was rendering no longer leaves an unhandled rejection.
- Page thumbnails blend only highlights with the page, like the page view; other annotations (e.g. an opaque polygon) cover the page content.
- Fit zoom modes (auto, fit width, fit page) no longer shrink a hidden document view to 10 %.
- Owner-password-only encrypted PDFs (no password prompt) now open with their annotation ids, subjects and signature info; a failing display copy no longer blocks the open. They count as encrypted, so annotations are not written into them (the encryption would be lost).
- Exporting a PDF writes a form value, and regenerates its appearance, only for fields whose value changed since open; unchanged fields keep their original look (number formats, comb fields, custom check box values).
- Imported annotations keep `/RC` (rich text), `/IT` (intent) and `/RD` (rectangle differences) when the PDF is saved, unless their text or style was edited. Annotations with detail the viewer cannot draw (e.g. cloud borders, measurements) are no longer rewritten when annotations are embedded; `canEmbedAnnotations()` is false for them. The `.xfdf` does not carry the kept keys.
- DOCX security: embedded HTML parts (`altChunk`) are no longer rendered, and frames, objects, embeds and scripts are removed from the rendered pages. The generated CSS is rebuilt from rules scoped to the pages (plus `@font-face` with `data:` fonts), without `@import` or external URLs, so font names from the document cannot inject styles or scripts. Printing Office documents builds the print page from DOM nodes instead of re-parsing HTML, and PDF export inlines only same-origin, `data:` and `blob:` resources. DOCX files over 50 MB or whose archive declares more than the XLSX limits are refused with a translated message (`too-large`).
- DOCX: choosing a zoom level right after opening a document could jump back to the automatic zoom.
- DOCX: a file name containing HTML markup is shown as text in the print document's title.
