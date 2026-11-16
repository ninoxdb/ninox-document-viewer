/**
 * S3 (hardening spec): a DOCX is checked before rendering. Declared central-directory sizes are
 * compared with the XLSX zip limits and the file itself is capped at 50 MB; either excess throws
 * the typed render error `too-large`. docx-preview must not see such a file.
 */
import JSZip from "jszip";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadSampleDocx, makeMinimalDocx } from "../../../tests/fixtures/docx/factories";
import { DEFAULT_PACKAGE_LIMITS } from "../xlsx/package";
import { DocxRenderError } from "./errors";
import { DOCX_MAX_FILE_BYTES, renderDocx } from "./renderDocx";

vi.mock("docx-preview", async (importOriginal) => {
  const actual = await importOriginal<typeof import("docx-preview")>();
  return { ...actual, renderAsync: vi.fn(actual.renderAsync) };
});

const MB = 1024 * 1024;

function makeContainer(): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  return container;
}

/** Rewrites the uncompressed size each central-directory entry declares, in entry order. */
function declareSizes(bytes: Uint8Array, sizes: number[]): Uint8Array {
  const copy = new Uint8Array(bytes);
  const view = new DataView(copy.buffer);
  let eocd = copy.length - 22;
  while (view.getUint32(eocd, true) !== 0x06054b50) eocd--;
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  for (let entry = 0; entry < count; entry++) {
    view.setUint32(offset + 24, sizes[entry] ?? sizes[sizes.length - 1], true);
    offset +=
      46 +
      view.getUint16(offset + 28, true) +
      view.getUint16(offset + 30, true) +
      view.getUint16(offset + 32, true);
  }
  return copy;
}

/** The minimal DOCX plus uncompressed extra parts of the given sizes (name → byte count). */
async function makeDocxWithParts(parts: Record<string, number>): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(await makeMinimalDocx());
  for (const [name, size] of Object.entries(parts)) zip.file(name, new Uint8Array(size));
  return zip.generateAsync({ type: "uint8array", compression: "STORE" });
}

async function expectTooLarge(bytes: Uint8Array | ArrayBuffer): Promise<void> {
  const { renderAsync } = await import("docx-preview");
  vi.mocked(renderAsync).mockClear();

  const rejection = renderDocx(bytes, makeContainer(), { tabStopSettleMs: 0 });

  await expect(rejection).rejects.toBeInstanceOf(DocxRenderError);
  await expect(rejection).rejects.toMatchObject({ name: "DocxRenderError", code: "too-large" });
  expect(renderAsync).not.toHaveBeenCalled();
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("renderDocx size limits", () => {
  it("caps the file size at 50 MB", () => {
    expect(DOCX_MAX_FILE_BYTES).toBe(50 * MB);
  });

  it("rejects a part that declares more than the XLSX part limit", async () => {
    const bytes = declareSizes(await makeMinimalDocx(), [DEFAULT_PACKAGE_LIMITS.maxPartBytes + 1]);

    await expectTooLarge(bytes);
  });

  it("rejects parts that together declare more than the XLSX total limit", async () => {
    // Each part is exactly at the part limit; more of them than the total limit allows.
    const parts = await makeDocxWithParts({ "word/media/a.bin": 1, "word/media/b.bin": 1 });
    const bytes = declareSizes(parts, [DEFAULT_PACKAGE_LIMITS.maxPartBytes]);

    expect(5 * DEFAULT_PACKAGE_LIMITS.maxPartBytes).toBeGreaterThan(
      DEFAULT_PACKAGE_LIMITS.maxTotalBytes,
    );
    await expectTooLarge(bytes);
  });

  it("rejects an oversized declaration in an ArrayBuffer as well", async () => {
    const bytes = declareSizes(await makeMinimalDocx(), [2 * DEFAULT_PACKAGE_LIMITS.maxPartBytes]);

    await expectTooLarge(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    );
  });

  it("rejects an input larger than 50 MB", async () => {
    const bytes = await makeDocxWithParts({ "word/media/padding.bin": 50 * MB });

    expect(bytes.byteLength).toBeGreaterThan(50 * MB);
    await expectTooLarge(bytes);
  });

  it("still renders the valid sample and a minimal document", async () => {
    const sample = await renderDocx(loadSampleDocx(), makeContainer(), { tabStopSettleMs: 0 });
    const minimal = await renderDocx(await makeMinimalDocx(), makeContainer());

    expect(sample.pages).toHaveLength(3);
    expect(minimal.pages).toHaveLength(1);
  });
});
