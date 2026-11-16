/**
 * S2 (hardening spec), print path: printing an Office document builds the print document by
 * importing DOM nodes. Serialising the rendered pages to HTML and re-parsing them with
 * `document.write` / `innerHTML` would run the parser over document-controlled markup.
 */
import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { docxParagraph, makeMinimalDocx } from "../../../tests/fixtures/docx/factories";
import { fakePlatform, flush, press, renderViewer } from "../../test/renderViewer";

const contentWindowOf = Object.getOwnPropertyDescriptor(
  HTMLIFrameElement.prototype,
  "contentWindow",
)!.get!;
const contentDocumentOf = Object.getOwnPropertyDescriptor(
  HTMLIFrameElement.prototype,
  "contentDocument",
)!.get!;

/** What the print iframe's document looked like when `print()` was called on its window. */
let printed: { text: string; styles: string; scripts: number } | null;
/** Parser entry points hit in the print iframe, which is a separate realm with its own prototypes. */
let parsed: string[];
const instrumented = new WeakSet<Window>();

/** Records `write`, `writeln` and `innerHTML` assignments in the iframe's realm and its `print()`. */
function instrument(win: Window | null): void {
  if (!win || instrumented.has(win)) return;
  instrumented.add(win);
  const doc = win.document;
  for (const method of ["write", "writeln"] as const) {
    const original = doc[method].bind(doc);
    doc[method] = (...args: string[]) => {
      parsed.push(method);
      return original(...args);
    };
  }
  const proto = (win as unknown as { Element: typeof Element }).Element.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "innerHTML")!;
  Object.defineProperty(proto, "innerHTML", {
    ...descriptor,
    set(this: Element, value: string) {
      if (value !== "") parsed.push("innerHTML");
      descriptor.set!.call(this, value);
    },
  });
  win.print = () => {
    printed = {
      text: doc.body?.textContent ?? "",
      styles: [...doc.querySelectorAll("style")].map((s) => s.textContent).join("\n"),
      scripts: doc.querySelectorAll("script").length,
    };
  };
}

beforeEach(() => {
  printed = null;
  parsed = [];
  vi.spyOn(window, "print").mockImplementation(() => undefined);
  vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockImplementation(function (
    this: HTMLIFrameElement,
  ) {
    const win = contentWindowOf.call(this) as Window | null;
    instrument(win);
    return win;
  });
  vi.spyOn(HTMLIFrameElement.prototype, "contentDocument", "get").mockImplementation(function (
    this: HTMLIFrameElement,
  ) {
    const doc = contentDocumentOf.call(this) as Document | null;
    instrument(doc?.defaultView ?? null);
    return doc;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("OfficeView print", { timeout: 30000 }, () => {
  it("builds the print document from imported nodes, without document.write or innerHTML", async () => {
    const bytes = await makeMinimalDocx(docxParagraph("Print me &lt;/section&gt;&lt;b&gt; markup"));
    await renderViewer({ file: { bytes, name: "letter.docx" }, platform: fakePlatform() });
    await vi.waitFor(
      () => expect(screen.getByRole("button", { name: "Annotate as PDF" })).toBeEnabled(),
      { timeout: 10000 },
    );
    parsed.length = 0;

    press("p", { ctrlKey: true });
    await flush();
    await vi.waitFor(() => expect(printed).not.toBeNull(), { timeout: 15000 });

    expect(parsed).toEqual([]);
    // The text is carried over as text, and the document's styles come along.
    expect(printed!.text).toContain("Print me </section><b> markup");
    expect(printed!.styles).toContain(".nxdv-word");
    expect(printed!.scripts).toBe(0);
  });
});
