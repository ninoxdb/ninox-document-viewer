/**
 * Slide hyperlinks are untrusted like DOCX ones: a `javascript:` target must not survive rendering
 * into the host page. The renderer is replaced by one that emits such links.
 */
import { describe, expect, it, vi } from "vitest";
import { renderPptx } from "./renderPptx.browser";

vi.mock("./detect", () => ({ assertPptx: () => undefined }));
vi.mock("@aiden0z/pptx-renderer", () => ({
  RECOMMENDED_ZIP_LIMITS: {},
  parseZip: async () => ({}),
  buildPresentation: () => ({ width: 960, height: 540, slides: [{ index: 0 }] }),
  renderSlide: () => {
    const element = document.createElement("div");
    element.innerHTML =
      '<a href="javascript:window.__pptxxss=1">bad</a><a href="https://example.com/">web</a>';
    return { element, ready: Promise.resolve(), dispose: () => undefined };
  },
}));

describe("renderPptx links", () => {
  it("drops javascript: hyperlink targets and opens web links in a new tab", async () => {
    const container = document.createElement("div");
    document.body.append(container);

    await renderPptx(new Uint8Array(4), container);

    const [bad, web] = container.querySelectorAll("a");
    expect(bad.hasAttribute("href")).toBe(false);
    expect(web.getAttribute("href")).toBe("https://example.com/");
    expect(web.target).toBe("_blank");
    container.remove();
  });
});
