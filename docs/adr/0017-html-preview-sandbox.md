# 0017 — HTML preview in a sandboxed frame

- Status: accepted
- Date: 2026-11-11

## Context

Users edit HTML pages in the text view and want to see them rendered, like the Markdown preview (0008). The file is
untrusted: it may contain script, event handlers, links, forms, remote resources and parser tricks (mXSS). 0008
requires that the viewer never executes content from the file in the host page. Rendering on every keystroke is also
slow for larger files, for Markdown as well.

## Decision

- `.html`, `.htm` and `.xhtml` files (`isHtmlFileName`) get the Source / Preview / Split control of Markdown. The view starts in Source
  and is component state, not a setting (see Consequences). SVG and XML do not.
- The preview is one `<iframe sandbox="" referrerpolicy="no-referrer" srcdoc="…">`. The sandbox has no `allow-*`
  token in any state, so the frame has an opaque origin, runs no script, opens no popups and cannot navigate the host.
  `sandbox` and `srcdoc` are static JSX props, never set through a ref or an effect.
- `srcdoc` is `buildHtmlPreviewDocument(text)` (`src/lib/text/htmlPreview.ts`), without a new dependency:
  - A fixed head prefix before any file content: `charset`, `referrer: no-referrer`, a CSP meta
    (`default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-src 'none'`)
    and a light base style.
  - The file is parsed into an inert document with `DOMParser`. Removed with content: `script`, `noscript`,
    `iframe`, `frame`, `frameset`, `object`, `embed`, `applet`, `base`, `meta`, `link`, `portal`, `template` and the
    SMIL elements `animate`, `animateColor`, `set`, `animateMotion`, `animateTransform`; `marquee` (300 nested ones crash a Chrome tab), the SVG reference elements `filter`, `pattern`, `marker`, `mask`, `clipPath` (nested or repeated references multiply the paint cost: seconds to minutes in all three engines, tab crashes in Chromium, from files of a few KB), `math` (nested MathML layout is quadratic in Firefox), and the media elements `video`, `audio`, `source`, `track` (WebKit starts an HLS stream from any media `src` that holds a playlist, whatever its declared type). `form` is unwrapped. Dropped attributes: `on*`, `href`
    (also `xlink:href`), `action`, `formaction`, `ping`, `srcset`, `srcdoc`, `target`, `background`, and `src`,
    `poster`, `data` unless they hold a raster `data:image/` URL (`png`, `jpeg`, `gif`, `webp`, `avif`, `bmp`; an SVG image runs filters and nested layout that no limit can see), read the way the browser's URL parser reads it (tabs and newlines removed, leading control characters and spaces ignored; not `trim()`, which also strips U+00A0).
  - HTML-namespace `<style>` elements move into the head as DOM nodes; the DOM serialiser writes them. File text is
    never interpolated into markup.
  - Fixpoint: the output string is parsed again and cleaned; it is returned only when that round removes nothing,
    so the frame never receives something the sanitiser would remove. After three rounds the body is emptied.
- Markdown and HTML previews render a debounced copy of the text (`useDebouncedValue`, 300 ms trailing). A preview
  that becomes visible renders the live text at once. Printing always uses the live text.
- An HTML file always prints its highlighted source: the print frame is same-origin and unsandboxed.

## Consequences

- Link and navigation safety rests on the sanitiser alone. The CSP has no navigation directive, and a probe showed
  that SVG SMIL (`<set attributeName="href">`) navigates a `sandbox=""` frame on click in Chromium and WebKit. A
  missed navigation vector in the sanitiser is a security bug.
- Script safety rests on the sandbox and the CSP. Network safety rests on the CSP alone: `sandbox=""` does not stop
  `<img src=http…>`, `background` or HLS fetches from media `src` in WebKit. The sanitiser removes these too, but
  only as a second layer; CSS `url()` and `@import` are blocked only by the CSP.
- Every update reloads the frame, so its scroll position resets to the top. The host cannot read it without
  `allow-same-origin`, which is not allowed.
- The host page's own CSP also applies inside the `srcdoc` frame. A host policy with `style-src 'self'` blocks the
  preview's inline styles, so the page renders unstyled. The production CSP of each host must be checked before use.
- No scroll sync, folding or zoom in the HTML preview. Relative and remote resources, scripts and links do not work
  there by design.
- **Availability is not fully protected.** Parsing up to four times per update runs on the main thread, once per 300 ms pause, and the frame's own layout runs in the host's process in Firefox and Safari (Chromium too in some setups). A crash or freeze loses the unsaved text of the tab. The sanitiser removes the elements that multiply cost (see Decision), and limits count what drives the rest instead of measuring time: a file is not previewed (the pane shows a note) when it is over 500,000 characters, has over 5,000 `<` characters, more than 40 formatting start tags (`b big code em font i nobr s small strike strong tt u`) that carry attributes (typical for documentation pages with many `<code class=…>`), or more than 10,240 attributes in all tags. The preview is an empty page when the parser builds more than 10,000 elements, an element with more than 256 attributes, more than 500,000 characters of attribute text in total, elements nested deeper than 128, tables nested deeper than 10, a table grid over 100,000 slots, or more than 20,000 characters of SVG `<text>`. Why these limits:
  - The parser copies an open `a` or formatting element with its attributes after every paragraph, so a 320 KB file with one 300 KB attribute value would serialise to 1.5 GB, and 177,000 attributes on one `<a>` take 34 to 38 s in all engines. Attributes merged into `body` or `html` cost quadratic time (19 to 49 s). The frame parses in standards mode and can copy elements that the quirks-mode first parse does not, so the post-parse limits are checked again on every re-parse.
  - The attribute total is counted before the parse (`countAttributes`) over every state the HTML tokenizer could be in, because comments, raw text and foreign content change where a quote or tag ends. It is an upper bound and exact for plain markup. A differential test against the parser covers it (120,000 random inputs in each engine, and 400,000 more in Chromium, found no undercount; an earlier reading that trusted quotes undercounted, see review round 7). End tags are not counted: the parser ignores their attributes, and 78,000 of them cost 1.4 s at most.
  - Nesting a few hundred boxes deep (`dialog`, positioned or floated `div`s) crashes a Chromium tab (seen in Playwright's headless Chromium only).
  - Layout cost that no size limit sees: the engines build every `rowspan` x `colspan` slot whether or not the rows exist (a 151-byte table froze Firefox for 3.7 s and WebKit for 5.9 s, 35 KB crashed Chromium), nested tables with a percentage height double Firefox's layout time per level (568 bytes: 6 s), and SVG `<text>` with per-glyph positioning is quadratic in Firefox (98 KB: over 25 s). The table grid is bounded from above (all rows plus the longest `rowspan`, times the larger of the `col` spans and the widest row plus the columns that rowspan cells carry into one row: cells of the last `rowspan` rows, and `rowspan=0` cells, which reach the end of the row group, for every row), so ordinary tables are far below the limit. The 100,000, 10 and 20,000 figures come from measurements near them, not from a model; these limits were added after review round 8 and had no further review round.
  - Counting is a heuristic and not a time limit; amplification below the limits remains (about 2 s in all engines for 10,240 attributes spread over 40 tags and 4,900 paragraphs).
  - Not limited, and known to freeze or crash a tab: crafted CSS (a 2.6 KB `display:grid` page blocks the whole tab for 20+ seconds in Firefox and Safari; CSS can also crash a Chromium tab, for example a `data:` SVG `background`) and form controls (5,000 `<input type=datetime-local>` hold the tab for about 3 s in Firefox). SVG presentation attributes (`filter`, `mask`, `stroke-dasharray` and others) are CSS written as attributes and reach the same bombs as `style`; removing the elements does not close them.
  - These lists are examples, not the complete set: every review round found another engine weakness (open at review round 8 and accepted: plain text that switches direction on every character or uses thousands of distinct glyphs, 98 KB blocks WebKit for 16 s; the Markdown preview renders the same text). The Source-first default and the click on Preview are the control for all of them. The same class exists in the Markdown preview (`data:` SVG `<use>` bombs).
- Because of that, an HTML file always opens in Source view and the choice of view is kept only in the component, not in the `markdownView` setting. A hostile attachment cannot freeze the tab on open; the user has to press Preview. Markdown keeps its saved view.

## Alternatives considered

| Option                       | Why not                                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------- |
| DOMPurify                    | A new dependency for a small allow-list pass; it would still need the sandbox, the CSP and the SMIL handling. |
| `sandbox="allow-scripts"`    | Runs the page's script; with `srcdoc` it is one token away from host access. Previews are for layout only.    |
| Rendering in the host DOM    | File CSS and markup would reach the viewer's UI, and any sanitiser miss runs in the host origin.              |
| Following links in a new tab | Opens arbitrary URLs from untrusted files; links stay inert (user decision).                                  |
| Saving the HTML view         | A hostile page would freeze the tab on every open; HTML starts in Source instead (see Consequences).          |
