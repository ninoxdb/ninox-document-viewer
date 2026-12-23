# User guide

For people who use NinoxDocumentViewer inside another product (the "host"). The host decides which of these features
you see: some need the host to support them (marked "if your product offers it"). Labels below are the English UI
texts; the viewer also speaks German, Spanish, French, Italian, Catalan, Polish, Russian and Chinese.

Developers embedding the viewer: see the [integrator guide](integrator-guide.md).

## Contents

- [Privacy: where your documents go](#privacy-where-your-documents-go)
- [Opening files](#opening-files)
- [Finding your way around](#finding-your-way-around)
- [Navigating and zooming](#navigating-and-zooming)
- [Searching](#searching)
- [Annotating](#annotating)
- [Comments and review status](#comments-and-review-status)
- [Forms](#forms)
- [Signatures](#signatures)
- [Stamps](#stamps)
- [Pages](#pages)
- [Versions](#versions)
- [Saving, exporting and printing](#saving-exporting-and-printing)
- [Flatten and protect](#flatten-and-protect)
- [Password-protected PDFs](#password-protected-pdfs)
- [Word, PowerPoint, Excel and CAD files](#word-powerpoint-excel-and-cad-files)
- [Text, Markdown and HTML files](#text-markdown-and-html-files)
- [Settings](#settings)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Limitations](#limitations)

## Privacy: where your documents go

- The viewer runs entirely in your browser. It opens, renders and edits files on your device and sends nothing to a
  server by itself. It sets no cookies.
- Your settings, saved signatures and custom stamps are stored in this browser (IndexedDB). Clearing the site data
  of the browser removes them. Your product may store them on its server instead; the settings then say so.
- When you save, the host product receives the document or your annotations and stores them under its own rules.
- Your name (and your user id, if your product passes it) is stored on every annotation and comment you create, and
  others who open the document can see it.

## Opening files

- Your product usually opens the document for you. If the viewer shows its start page, drag a file onto it, click
  **Open file**, or press **Ctrl+O** (**⌘+O** on a Mac).
- The start page lists every supported format. PDF and images can be edited; Word (DOCX), PowerPoint (PPTX), Excel
  (XLSX) and DXF drawings are read-only; text and code files can be edited.
- `.doc`, `.ppt`, `.xls` and AutoCAD `.dwg` are not supported. For a DWG drawing, save it as DXF in your CAD program.

## Finding your way around

- **Title bar** (top): file name, and buttons for search, open, print, settings, save, the right panel, document
  information and full screen. Some products hide the title bar; these actions are then in the **Main menu** (the
  button with three lines, top left).
- **Ribbon** below it, with tabs:
  - **View**: select, pan, hide annotations.
  - **Annotate**: highlight, underline, strike-out, squiggly, comment (sticky note), text box, callout, insert and
    replace text, stamp, hide annotations, import and export annotations (XFDF), clear all comments.
  - **Draw**: pen, marker, highlighter, eraser, line, arrow, rectangle, ellipse, polygon, polyline.
  - **Insert**: text, image, stamp, signature, insert pages from file, attach file.
  - **Fill & Sign**: text, check, cross, date, signature, stamp.
  - **Forms**: text field, check box, radio button, list box, combo box, signature field, label, design mode.
- **Left panel**: page thumbnails, table of contents, bookmarks, attachments, signatures (and layers, if the PDF has
  them).
- **Right panel**: properties of the selected annotation or tool, comments, form fields (and versions, if your product
  offers them).
- **Status bar** (bottom): page number, first/previous/next/last page, zoom.

On a phone the panels open as a drawer and a bottom sheet.

## Navigating and zooming

- Scroll, or use the page buttons in the status bar, or type a page number there.
- **Page Up** / **Page Down** go to the previous or next page.
- Zoom with **+** and **−** in the status bar, **Ctrl** + mouse wheel, pinching on a touchpad or touch screen, or
  **Ctrl/⌘ + +** and **Ctrl/⌘ + −**. The zoom menu offers Automatic, Fit width, Fit page and fixed levels.
  **Ctrl/⌘ + 0** fits the width.
- **H** switches to the pan tool (drag the page), **V** back to select.
- Click entries in the table of contents or links in the document to jump. Links to websites open in a new tab.

## Searching

1. Press **Ctrl/⌘ + F** or click the magnifier.
2. Type the text. All matches are highlighted and the bar shows "n of m".
3. **Enter** goes to the next match, **Shift+Enter** to the previous one. **Aa** matches case, **ab** whole words.
4. **Esc** closes the search.

Search finds text in PDFs. Scanned pages without a text layer and Office files exported as images have no searchable
text.

## Annotating

1. Choose a tool in the **Annotate**, **Draw**, **Insert** or **Fill & Sign** tab.
2. For highlight, underline, strike-out and squiggly, select text (or drag over an area). For shapes and ink, draw on
   the page. For a comment or text box, click where it should go.
3. After one use the tool switches back to select. Turn on **Keep tool active** to use it several times.
4. Change colour, line width, font and so on in the right panel (**Properties**) while the annotation or tool is
   selected.

Working with annotations:

- Select with a click; add more with **Shift** or **Ctrl/⌘** + click, a selection box, or **Ctrl/⌘ + A**.
- Move by dragging or with the arrow keys (**Shift** for bigger steps); resize with the handles.
- **Delete** removes the selection. **Ctrl/⌘ + C / X / V** copy, cut and paste within the same browser tab.
- **Ctrl/⌘ + Z** undoes, **Ctrl/⌘ + Shift + Z** or **Ctrl + Y** redoes.
- **Lock** (in the **Properties** tab of the right panel) keeps an annotation from being moved or changed by
  accident; **Bring to front** is there too.
- **Hide annotations** (eye button) hides all of them while you read.

## Comments and review status

- Every annotation can carry a comment and replies. The **Comments** tab of the right panel lists them; it opens when
  you add a comment.
- Type in the comment box; add replies under it. If your product passes a list of people, typing **@** lets you
  mention someone.
- **Mark as done** (check mark) sets a comment's review status to done; **Reopen** sets it back.
- Filters: **All**, **Open** (not done) and **Mentions me**. **Collapse all** / **Expand all** fold the threads.
- **Clear all comments** (Annotate tab) removes only your own comments and replies, after a confirmation.

## Forms

- Click into a field of a PDF form and type, or choose from lists, check boxes and radio buttons. **Tab** moves to the
  next field.
- The **Form** tab of the right panel lists all fields; you can search and filter it.
- **Design mode** (Forms tab) lets you add and edit fields: text fields, check boxes, radio groups with captions, list
  boxes, combo boxes, signature fields and labels. Select several fields to move, delete or align them. Your product
  may switch form design off.
- When exporting, **Flatten form fields** turns the filled values into plain page content.

## Signatures

There are two different things called a signature:

- **Handwritten signature** (Fill & Sign or Insert → **Signature**): draw it, type your name in a handwriting font, or
  upload an image. **Save for later** keeps it for next time. Click on the page to place it, or click into a signature
  field. It is an image on the page, not a cryptographic signature. If your product turns it on, a line with your
  name, your user id and the time can be printed under it ("Add signing line").
- **Digital signatures** already in a PDF are listed in the **Signatures** tab of the left panel ("Signed by …", or
  "Empty signature field"), together with the handwritten signatures placed in the document. **The viewer does not
  verify them**: it shows "Shown for information only — the cryptographic
  signature is not verified." To check a digital signature, use a program that validates signatures.

Saved signatures can be exported and imported as a file in the signature dialog, to move them to another browser.

## Stamps

- **Stamp** (Annotate, Insert or Fill & Sign tab) offers standard stamps: APPROVED, REJECTED, DRAFT, FINAL,
  CONFIDENTIAL, REVIEWED, RECEIVED, PAID, FOR COMMENT and COPY. **Add name and date** prints your name and the time on
  the stamp.
- Under **Custom** you create stamps with your own text, and import or export them as a file.
- Your product may offer **workspace stamps** shared with your team; only some users may manage them.

## Pages

In the **Pages** tab of the left panel (PDF and images):

- Drag thumbnails to reorder pages, or use move up / move down.
- Rotate counter-clockwise or clockwise, delete pages, insert pages from a PDF or image file (or drop one onto the
  thumbnails), insert a blank page, bookmark a page.
- **Expand** shows the pages as a large grid; the slider sets the thumbnail size.

Your product may switch page changes off for stored documents. If a change would break a digital signature or remove
annotations, the viewer asks first.

## Versions

If your product offers versions:

- **Create version…** in the main menu saves the current state with a comment.
- The **Versions** tab of the right panel lists versions with who created them and when. For each older version you
  can **Open** it (read-only), **Compare** it side by side with the current one (in a window at least 1024 px wide;
  **Sync scrolling** keeps the panes together; for text files **Show differences** marks the changes) and **Restore**
  it. Some products also offer **Delete**, **Lock** and **Upload new version…**.
- **Esc** or **Back to current** returns to the current document.

## Saving, exporting and printing

- **Save** (title bar or **Ctrl/⌘ + S**) stores your changes in your product, if it offers saving. A dot after the
  file name shows unsaved changes.
- **Save as / Export** (**Ctrl/⌘ + Shift + S**, or **Ctrl/⌘ + S** where your product has no own save) downloads a
  copy:
  - format **PDF**, **PNG** or **JPEG** (several pages as a ZIP);
  - **PDF version** 1.4 to 2.0, or PDF/A-1b, -2b, -3b for archiving;
  - **Pages**: all, current, or a range;
  - **Annotations**: include (editable), flatten into the page, or exclude;
  - **Protect with password**: a password to open and/or a permissions password with what others may do (print,
    copy, change, comment, fill forms). Needs PDF 1.5 or later; PDF/A cannot be protected.
- **Print** (**Ctrl/⌘ + P**) uses the browser's print dialog: page range, annotations on or off, orientation, fit to
  page or actual size.
- Your product may hide saving, exporting or printing.
- If your product asks when you close with unsaved changes, choose **Save**, **Don't save** or **Cancel**. You can
  change this in the settings.

## Flatten and protect

If your product offers them, in the main menu:

- **Flatten annotations…** draws all annotations into the pages. They can no longer be edited, and this cannot be
  undone (your product may keep the previous state as a version). Signed PDFs, PDFs over 50 MB and PDFs with
  annotations from other programs cannot be flattened.
- **Protect document…** draws signatures and stamps into the pages and protects the PDF against changes, with write
  protection or your own permissions password. Anyone can still open it.

## Password-protected PDFs

- When a PDF needs a password to open, the viewer asks for it. The password is used only to open the file in your
  browser and is not saved.
- **Document information** (the "i" button) shows whether the file is encrypted and what it permits (copying,
  changing, adding annotations, filling forms, and so on).
- Annotations on such a PDF are saved separately from the file; an exported copy keeps the protection unless you
  remove it.

## Word, PowerPoint, Excel and CAD files

- These files are **read-only**. A bar at the top says so (for example "Word document — read only").
- **Export as PDF** saves a PDF copy; **Print** prints it.
- **Annotate as PDF** converts the file to a PDF copy and opens it with all PDF tools. The original file is not
  changed. The PDF consists of page images, so its text cannot be searched or copied.
- Excel workbooks are shown as printed pages, with a picker for the worksheet. Formulas are not recalculated; you see
  the values Excel saved.
- DXF drawings support pan, zoom and showing or hiding layers. They need a browser with WebGL.

## Text, Markdown and HTML files

- Text and code files open in an editor with syntax highlighting, optional line numbers and folding. Save keeps the
  file's line endings and encoding.
- Markdown files can be shown as **Source**, **Preview** or both side by side, with optional synced scrolling.
- HTML files open in **Source**. **Preview** shows a safe rendering: scripts, links, forms and images from the web do
  not work there. Very large HTML files are not previewed.

## Settings

The gear button (or **Main menu → Settings**) offers:

- **Design** (Classic or Modern) and **Theme** (light, dark, or as the system);
- **Menu tabs** as labels, icons or both;
- **Language**;
- **Stamps that cannot be made permanent**: ask each time, lock the version, or don't lock;
- **Your name** shown on comments (fixed if your product sets it);
- **Keyboard shortcuts** and **Reset settings**.

Your product may fix some of these, which hides them.

## Keyboard shortcuts

**Ctrl** on Windows and Linux, **⌘** on a Mac. The list is also under **Settings → Keyboard shortcuts**, or press
**?** while a document is open.

| Keys                             | Action                                        |
| -------------------------------- | --------------------------------------------- |
| Ctrl/⌘ + O                       | Open file                                     |
| Ctrl/⌘ + S                       | Save (where your product saves)               |
| Ctrl/⌘ + Shift + S               | Save as / Export                              |
| Ctrl/⌘ + P                       | Print                                         |
| Ctrl/⌘ + F                       | Search                                        |
| Ctrl/⌘ + Z                       | Undo                                          |
| Ctrl/⌘ + Shift + Z, Ctrl + Y     | Redo                                          |
| Ctrl/⌘ + + / −                   | Zoom in / out                                 |
| Ctrl/⌘ + 0                       | Fit width                                     |
| Ctrl/⌘ + A                       | Select all annotations on the page            |
| Ctrl/⌘ + C / X / V               | Copy / cut / paste annotations                |
| Shift or Ctrl/⌘ + click          | Add to or remove from the selection           |
| V / H                            | Select tool / pan tool                        |
| Delete or Backspace              | Delete the selection                          |
| Arrow keys (Shift: larger steps) | Move the selected annotations or form fields  |
| Page Up / Page Down              | Previous / next page                          |
| Esc                              | Cancel, deselect, close search or full screen |
| ?                                | Show the shortcuts                            |

## Limitations

- Digital signatures are shown but not verified.
- Word, PowerPoint, Excel and DXF files are read-only; their PDF copies are images without searchable text.
- Excel: no recalculation, no pictures, charts, comments or conditional formatting.
- PowerPoint: no animations, no linked media.
- DXF: thin lines only, no layouts; WebGL needed. DWG is not supported.
- HEIC, HEIF and TIFF images open only in browsers that can decode them (Safari).
- Copy and paste of annotations works only within one browser tab.
- Settings, saved signatures and stamps stay in this browser unless your product stores them for you.
