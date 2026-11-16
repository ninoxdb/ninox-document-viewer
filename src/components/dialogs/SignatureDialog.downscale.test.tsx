/**
 * Spec L4: an uploaded signature image is scaled to at most 1200 px on its long edge and
 * re-encoded in its own format (PNG stays PNG, JPEG stays JPEG); when the result is still larger
 * than the 511 KiB data-URL budget the dialog shows "Image too large" and nothing is saved.
 *
 * jsdom decodes no images and draws nothing, so the decoded size (`Image`, `createImageBitmap`)
 * and the encoded output (`canvas.toDataURL` / `toBlob`) are faked at that browser boundary and
 * the test records what size and type the viewer encoded.
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeJpegBytes, makePngBytes } from "../../../tests/fixtures/docx/factories";
import { createMemoryStore, type KeyValueStore } from "../../lib/storage/kvStore";
import { fileOf, flush, makePdf, openDialog, renderViewer } from "../../test/renderViewer";

const LIBRARY_KEY = "library:signatures";

interface Encoded {
  width: number;
  height: number;
  type: string;
}

let decoded = { width: 3000, height: 1500 };
let outputBytes = 1024;
let encoded: Encoded[] = [];
const restore: Array<() => void> = [];

function override<T extends object, K extends keyof T>(target: T, key: K, value: T[K]): void {
  const original = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, writable: true, value });
  restore.push(() =>
    original ? Object.defineProperty(target, key, original) : delete (target as never)[key],
  );
}

function overrideGetter<T extends object>(target: T, key: string, get: () => number): void {
  const original = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, get });
  restore.push(() => original && Object.defineProperty(target, key, original));
}

beforeEach(() => {
  decoded = { width: 3000, height: 1500 };
  outputBytes = 1024;
  encoded = [];
  overrideGetter(HTMLImageElement.prototype, "naturalWidth", () => decoded.width);
  overrideGetter(HTMLImageElement.prototype, "naturalHeight", () => decoded.height);
  overrideGetter(HTMLImageElement.prototype, "width", () => decoded.width);
  overrideGetter(HTMLImageElement.prototype, "height", () => decoded.height);
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: decoded.width, height: decoded.height, close: () => undefined })),
  );
  const canvas = HTMLCanvasElement.prototype;
  override(canvas, "toDataURL", function (this: HTMLCanvasElement, type = "image/png") {
    encoded.push({ width: this.width, height: this.height, type });
    const mime = type === "image/jpeg" ? "image/jpeg" : "image/png";
    // base64 grows by 4/3; enough characters to decode to `outputBytes`.
    return `data:${mime};base64,${"A".repeat(Math.ceil(outputBytes / 3) * 4)}`;
  });
  override(
    canvas,
    "toBlob",
    function (this: HTMLCanvasElement, callback: BlobCallback, type = "image/png") {
      encoded.push({ width: this.width, height: this.height, type });
      const mime = type === "image/jpeg" ? "image/jpeg" : "image/png";
      setTimeout(() => callback(new Blob([new Uint8Array(outputBytes)], { type: mime })));
    },
  );
});

afterEach(() => {
  while (restore.length) restore.pop()!();
});

async function uploadSignature(file: File): Promise<{ storage: KeyValueStore }> {
  const storage = createMemoryStore();
  const viewer = await renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" }, storage });
  act(() => viewer.store.getState().openDialog("signature"));
  const dialog = openDialog();
  fireEvent.click(within(dialog).getByRole("radio", { name: "Image" }));
  fireEvent.change(within(dialog).getByLabelText("Upload"), { target: { files: [file] } });
  await flush(100);
  const use = within(dialog).queryByRole("button", { name: "Use" });
  if (use && !use.hasAttribute("disabled")) fireEvent.click(use);
  await flush(100);
  return { storage };
}

const longEdge = (e: Encoded) => Math.max(e.width, e.height);

describe("SignatureDialog image upload (L4)", { timeout: 30000 }, () => {
  it("scales a large PNG to 1200 px on the long edge and keeps it PNG", async () => {
    const { storage } = await uploadSignature(fileOf(makePngBytes(), "sig.png", "image/png"));

    await waitFor(() => expect(encoded.some((e) => longEdge(e) > 0)).toBe(true));
    const last = encoded.at(-1)!;
    expect(longEdge(last)).toBe(1200);
    expect(last.width / last.height).toBeCloseTo(2, 1);
    expect(last.type).toBe("image/png");
    const saved = (await storage.get(LIBRARY_KEY)) as Array<{ appearance: { dataUrl?: string } }>;
    expect(saved).toHaveLength(1);
    expect(saved[0].appearance.dataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it("scales a tall JPEG by its height and keeps it JPEG", async () => {
    decoded = { width: 1000, height: 4000 };

    const { storage } = await uploadSignature(fileOf(makeJpegBytes(), "sig.jpg", "image/jpeg"));

    await waitFor(() => expect(encoded.length).toBeGreaterThan(0));
    const last = encoded.at(-1)!;
    expect(last.height).toBe(1200);
    expect(last.width).toBe(300);
    expect(last.type).toBe("image/jpeg");
    const saved = (await storage.get(LIBRARY_KEY)) as Array<{ appearance: { dataUrl?: string } }>;
    expect(saved[0].appearance.dataUrl).toMatch(/^data:image\/jpeg;base64,/);
  });

  it("never encodes more than 1200 px on the long edge", async () => {
    decoded = { width: 1201, height: 1201 };

    await uploadSignature(fileOf(makePngBytes(), "sig.png", "image/png"));

    await waitFor(() => expect(encoded.length).toBeGreaterThan(0));
    for (const e of encoded) expect(longEdge(e)).toBeLessThanOrEqual(1200);
  });

  // The limit is the data URL (item budget 512 KiB serialized minus 1 KiB, spec L2/L4), not the binary size.
  it("shows 'Image too large' and saves nothing when the data URL exceeds the item budget", async () => {
    outputBytes = 384 * 1024;

    const { storage } = await uploadSignature(fileOf(makePngBytes(), "sig.png", "image/png"));

    expect(await screen.findByText("Image too large")).toBeInTheDocument();
    expect(await storage.get(LIBRARY_KEY)).toBeUndefined();
  });

  it("accepts a result whose data URL fits the item budget", async () => {
    outputBytes = 380 * 1024;

    const { storage } = await uploadSignature(fileOf(makePngBytes(), "sig.png", "image/png"));

    await waitFor(async () => expect(await storage.get(LIBRARY_KEY)).toHaveLength(1));
    expect(screen.queryByText("Image too large")).not.toBeInTheDocument();
  });
});
