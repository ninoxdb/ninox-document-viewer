/**
 * S2 (hardening spec): the resource inliner used for PDF export fetches only same-origin, `data:`
 * and `blob:` URLs. Anything else (a `url()` smuggled in by a document) is refused without a
 * request, so exporting a document cannot be used to make the browser call out.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createResourceInliner } from "./rasterize.browser";

const FONT_BYTES = new Uint8Array([1, 2, 3, 4]);
let fetchMock: ReturnType<typeof vi.fn>;

function fakeResponse() {
  return {
    ok: true,
    status: 200,
    blob: async () => ({ type: "font/woff2", arrayBuffer: async () => FONT_BYTES.buffer }),
  };
}

beforeEach(() => {
  fetchMock = vi.fn(async () => fakeResponse());
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("createResourceInliner", () => {
  it("inlines a same-origin URL as a data URL", async () => {
    const url = `${window.location.origin}/assets/font.woff2`;

    const inlined = await createResourceInliner()(url);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(url);
    expect(inlined).toMatch(/^data:font\/woff2;base64,/);
  });

  it("inlines a blob: URL", async () => {
    const url = `blob:${window.location.origin}/0b1c2d3e`;

    const inlined = await createResourceInliner()(url);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(inlined).toMatch(/^data:/);
  });

  it("passes a data: URL through as a data URL", async () => {
    const url = "data:font/woff2;base64,AQIDBA==";

    const inlined = await createResourceInliner()(url);

    expect(inlined).toMatch(/^data:/);
  });

  it.each([
    ["a cross-origin https URL", "https://t.example/p"],
    ["a cross-origin http URL", "http://t.example/p"],
    ["a protocol-relative URL", "//t.example/p"],
    ["a different port of the same host", `http://${window.location.hostname}:1/p`],
    ["a file: URL", "file:///etc/hosts"],
    ["a blob: URL of another origin", "blob:https://t.example/0b1c2d3e"],
  ])("refuses %s without a request", async (_name, url) => {
    const inlined = await createResourceInliner()(url);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(inlined).not.toContain("t.example");
    expect(inlined).not.toBe(url);
  });
});
