/** Encodes text as UTF-8, optionally with a byte order mark. */
export function utf8(text: string, bom = false): Uint8Array {
  const body = new TextEncoder().encode(text);
  return bom ? Uint8Array.of(0xef, 0xbb, 0xbf, ...body) : body;
}

/** Encodes text as UTF-16 with a byte order mark. */
export function utf16(text: string, byteOrder: "le" | "be"): Uint8Array {
  const bytes = [byteOrder === "le" ? 0xff : 0xfe, byteOrder === "le" ? 0xfe : 0xff];
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    const [high, low] = [unit >> 8, unit & 0xff];
    bytes.push(...(byteOrder === "le" ? [low, high] : [high, low]));
  }
  return Uint8Array.from(bytes);
}

/** Encodes Latin-1 text one byte per character, as Windows-1252 files store it. */
export function latin1(text: string): Uint8Array {
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

/** Synthetic Markdown document exercising the elements the preview renders. */
export const SAMPLE_MARKDOWN = [
  "# Project notes",
  "",
  "Some *emphasis*, **bold** and `inline code`.",
  "",
  "- first item",
  "- second item",
  "",
  "| Region | Units |",
  "| ------ | ----- |",
  "| North  | 12    |",
  "",
  "```ts",
  "const total = 42;",
  "```",
].join("\n");

/**
 * Synthetic Python source for syntax-highlighting checks. Python rather than TypeScript, so the
 * generated fixture is not picked up by the repo's type check and lint.
 */
export const SAMPLE_PYTHON = [
  "# Adds two numbers.",
  "def add(a, b):",
  '    label = "sum"',
  "    return a + b",
  "",
].join("\n");

/**
 * Long synthetic Markdown whose sections render at different heights than their source (tables,
 * headings, code), so proportional scrolling would drift between source and preview.
 */
export function makeLongMarkdown(sections: number): string {
  const parts: string[] = [];
  for (let n = 1; n <= sections; n++) {
    parts.push(
      `## Section ${n}`,
      "",
      `Paragraph ${n} with a few words of filler text to read.`,
      "",
      n % 2 === 0
        ? "| A | B |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |\n| 5 | 6 |"
        : "```\nfirst line\nsecond line\nthird line\nfourth line\n```",
      "",
    );
  }
  return parts.join("\n");
}

/** Host every URL of {@link HOSTILE_HTML} points to; `.invalid` never resolves (RFC 2606). */
export const CANARY_HOST = "canary.invalid";

/** Marker that inline script and event handlers in {@link HOSTILE_HTML} write when they run. */
export const SCRIPT_MARKER = "SCRIPT-RAN";

/** Visible text of {@link HOSTILE_HTML} that the preview must show. */
export const BENIGN_TEXT = "Benign preview text";

const playlist = encodeURIComponent(
  `#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\nhttp://${CANARY_HOST}/segment.ts\n#EXT-X-ENDLIST\n`,
);

/**
 * Synthetic HTML page with one of each way to run script, load a resource or navigate, all
 * pointing at {@link CANARY_HOST}, so any request that leaves the preview is visible.
 */
export const HOSTILE_HTML = `<!doctype html>
<html>
<head>
<meta http-equiv="refresh" content="0;url=http://${CANARY_HOST}/refresh">
<link rel="stylesheet" href="http://${CANARY_HOST}/link.css">
<style>
@import url("http://${CANARY_HOST}/import.css");
body { background-image: url("http://${CANARY_HOST}/background.png"); }
</style>
<script>document.body.append("${SCRIPT_MARKER}")</script>
</head>
<body>
<p>${BENIGN_TEXT}</p>
<p><a href="http://${CANARY_HOST}/plain">Plain link</a></p>
<svg width="200" height="40"><a><set attributeName="href" to="http://${CANARY_HOST}/smil"/><text x="0" y="20">SMIL link</text></a></svg>
<form action="http://${CANARY_HOST}/form" method="get"><input name="q" value="x" aria-label="Query"><button type="submit">Submit form</button></form>
<img src="http://${CANARY_HOST}/image.png" alt="Remote image">
<img src="http://${CANARY_HOST}/missing.png" alt="Broken image" onerror="document.body.append('${SCRIPT_MARKER}')">
<table background="http://${CANARY_HOST}/table.png"><tr><td>Cell</td></tr></table>
<video src="data:video/mpegurl,${playlist}" autoplay muted></video>
<script>document.body.append("${SCRIPT_MARKER}")</script>
</body>
</html>
`;
