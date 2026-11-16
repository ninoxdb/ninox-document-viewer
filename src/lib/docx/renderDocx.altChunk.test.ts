/**
 * S1 (hardening spec): `altChunk` HTML parts must never reach the page. docx-preview turns them
 * into `<iframe srcdoc>` without a sandbox, which runs the part's scripts as soon as the iframe
 * is inserted into a connected container. The control is `renderAltChunks: false`; removing
 * `iframe`, `frame`, `object`, `embed` and `script` after rendering is defense in depth.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeZip } from "../../../tests/fixtures/docx/factories";
import { renderDocx } from "./renderDocx";

// Only the boundary library is wrapped: the real renderer still runs, the test just observes it.
vi.mock("docx-preview", async (importOriginal) => {
  const actual = await importOriginal<typeof import("docx-preview")>();
  return { ...actual, renderAsync: vi.fn(actual.renderAsync) };
});

const FORBIDDEN = "iframe, frame, object, embed, script";
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const ALT_CHUNK_HTML =
  "<html><body><p>alt chunk text</p>" +
  "<script>window.__altchunk = 1; parent.__altchunk = 1; top.__altchunk = 1;</script></body></html>";

/** A DOCX whose body holds one paragraph and an `altChunk` pointing at a scripted HTML part. */
async function makeAltChunkDocx(): Promise<Uint8Array> {
  return makeZip({
    "[Content_Types].xml":
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="html" ContentType="text/html"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${REL_NS}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/_rels/document.xml.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${REL_NS}"><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/aFChunk" Target="afchunk.html"/></Relationships>`,
    "word/afchunk.html": ALT_CHUNK_HTML,
    "word/document.xml":
      `<?xml version="1.0" encoding="UTF-8"?><w:document ${W} ${R}><w:body>` +
      '<w:p><w:r><w:t>body text</w:t></w:r></w:p><w:altChunk r:id="rId5"/>' +
      '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>',
  });
}

function makeContainer(): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  return container;
}

/** Lets a script that was inserted into the document run before the test looks for its effect. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

beforeEach(() => {
  delete (window as unknown as Record<string, unknown>).__altchunk;
});

afterEach(() => {
  document.body.replaceChildren();
});

describe("renderDocx altChunk handling", () => {
  it("asks docx-preview not to render altChunk parts", async () => {
    const { renderAsync } = await import("docx-preview");
    vi.mocked(renderAsync).mockClear();

    await renderDocx(await makeAltChunkDocx(), makeContainer(), { tabStopSettleMs: 0 });

    expect(renderAsync).toHaveBeenCalledTimes(1);
    expect(vi.mocked(renderAsync).mock.calls[0][3]).toMatchObject({ renderAltChunks: false });
  });

  it("renders a DOCX with a scripted altChunk without frames, scripts or a sentinel", async () => {
    const container = makeContainer();

    const { pages } = await renderDocx(await makeAltChunkDocx(), container, {
      tabStopSettleMs: 0,
    });
    await settle();

    expect(pages[0].element.textContent).toContain("body text");
    expect(container.querySelectorAll(FORBIDDEN)).toHaveLength(0);
    expect(document.querySelectorAll(FORBIDDEN)).toHaveLength(0);
    expect((window as unknown as Record<string, unknown>).__altchunk).toBeUndefined();
  });

  it("removes frames, objects, embeds and scripts that a renderer left in the container", async () => {
    const { renderAsync } = await import("docx-preview");
    const real = await vi.importActual<typeof import("docx-preview")>("docx-preview");
    vi.mocked(renderAsync).mockImplementationOnce(async (data, body, style, options) => {
      const result = await real.renderAsync(data, body, style, options);
      // A page that did make it past the option: markup the control would not have prevented.
      const page = body.querySelector("section") ?? body;
      for (const tag of ["iframe", "frame", "object", "embed", "script"]) {
        page.append(document.createElement(tag));
      }
      return result;
    });
    const container = makeContainer();

    const { pages } = await renderDocx(await makeAltChunkDocx(), container, {
      tabStopSettleMs: 0,
    });

    expect(container.querySelectorAll(FORBIDDEN)).toHaveLength(0);
    expect(pages).toHaveLength(1);
    expect(pages[0].element.textContent).toContain("body text");
  });
});
