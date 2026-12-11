/**
 * spec html-live-preview, viewer part:
 * - AC1 the Source / Preview / Split control for .html/.htm/.xhtml, not for svg/xml/json; Markdown keeps it.
 * - AC2 the sandboxed preview frame (attributes, source mode, no sync/fold controls, print = source).
 * - AC7 debounced rendering of the Markdown preview and the HTML srcdoc, measured with fake
 *   `setTimeout`/`clearTimeout` after opening the viewer with real timers.
 * jsdom does not run iframe documents, so the frame is checked through its attributes.
 */
import { EditorView } from "@codemirror/view";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { enUS } from "../../lib/i18n/messages/en-US";
import type { MarkdownView } from "../../lib/storage/settings";
import { buildHtmlPreviewDocument } from "../../lib/text";
import { utf8 } from "../../../tests/fixtures/text/factories";
import { flush, press, renderViewer, type RenderedViewer } from "../../test/renderViewer";

const OLD_HTML = "<h1>Old heading</h1><p>old body</p>";
const NEW_HTML = "<h1>New heading</h1><p>new body</p>";
const FOLDABLE_MARKDOWN = "# One\n\nalpha\n\n## Two\n\nbeta\n\n# Three\n\ngamma\n";

let viewer: RenderedViewer;

/**
 * Markdown starts in the saved view setting; an HTML file always starts in Source and the view is
 * chosen with the control (ADR 0017), so it is clicked here.
 */
async function openText(name: string, text: string, view: MarkdownView = "preview") {
  viewer = await renderViewer({ file: { bytes: utf8(text), name } });
  await waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
  if (/\.(html?|xhtml)$/i.test(name)) {
    if (view !== "source") {
      chooseView(view === "preview" ? "Preview" : "Split");
    }
  } else {
    await act(async () => viewer.store.getState().updateSettings({ markdownView: view }));
  }
  await flush();
}

/** Switches to fake timers once the viewer is open; only the debounce timers are faked. */
function fakeTimers() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
}

const editorView = () =>
  EditorView.findFromDOM(document.querySelector<HTMLElement>(".cm-editor")!)!;

/** Replaces the whole editor text, as a user edit does. */
function replaceText(text: string) {
  const view = editorView();
  act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }));
}

const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

const viewControl = () => screen.queryByRole("radiogroup", { name: "View" });
const chooseView = (name: "Source" | "Preview" | "Split") =>
  act(() => fireEvent.click(screen.getByRole("radio", { name })));

const htmlFrame = () => screen.queryByTestId("html-preview");
const srcdoc = () => screen.getByTestId("html-preview").getAttribute("srcdoc");
const article = () => screen.getByRole("article", { name: "Markdown preview" });

/** Calls of `DOMParser.parseFromString` that parse HTML (the XFDF import parses XML). */
const htmlParses = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.filter(([, type]) => type === "text/html").length;

/** Captures the browser print of the hidden print frame and returns that frame's document. */
function capturePrint() {
  const original = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "contentWindow")!;
  vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockImplementation(function (
    this: HTMLIFrameElement,
  ) {
    const win = original.get!.call(this) as Window | null;
    if (win) win.print = () => undefined;
    return win;
  });
  return () => {
    const frames = [...document.querySelectorAll("iframe")].filter(
      (frame) => !frame.hasAttribute("data-testid"),
    );
    return frames[frames.length - 1]?.contentDocument ?? null;
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("NinoxDocumentViewer HTML preview", { timeout: 30000 }, () => {
  describe("AC1 view control", () => {
    it.each(["page.html", "page.htm", "page.xhtml", "PAGE.HTML"])(
      "offers Source, Preview and Split for %s",
      async (name) => {
        await openText(name, OLD_HTML);

        const control = viewControl();
        expect(control).not.toBeNull();
        expect(
          within(control!)
            .getAllByRole("radio")
            .map((radio) => radio.getAttribute("aria-label") ?? radio.textContent),
        ).toEqual(["Source", "Preview", "Split"]);
      },
    );

    // Already true before the feature; guards that only HTML files gain the control.
    it.each(["logo.svg", "data.xml", "data.json"])(
      "offers no view control for %s",
      async (name) => {
        await openText(name, name.endsWith(".json") ? "{}\n" : "<a/>\n");

        expect(viewControl()).toBeNull();
      },
    );

    // Already true before the feature; Markdown must keep its control.
    it("still offers the view control for Markdown", async () => {
      await openText("notes.md", "# Notes\n");

      expect(viewControl()).not.toBeNull();
    });

    // Already true before the feature (B1).
    it("keeps the XML / HTML badge for an HTML file", async () => {
      await openText("page.html", OLD_HTML);

      expect(screen.getByText("XML / HTML")).toBeInTheDocument();
    });
  });

  describe("HTML starts in Source", () => {
    it("opens an HTML file in Source, whatever view is saved, and does not save the choice", async () => {
      viewer = await renderViewer({ file: { bytes: utf8(OLD_HTML), name: "page.html" } });
      await waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
      await act(async () => viewer.store.getState().updateSettings({ markdownView: "preview" }));
      await flush();

      expect(htmlFrame()).toBeNull();
      expect(screen.getByRole("radio", { name: "Source" }).getAttribute("aria-checked")).toBe(
        "true",
      );

      chooseView("Split");

      expect(htmlFrame()).not.toBeNull();
      expect(viewer.store.getState().settings.markdownView).toBe("preview");
    });

    it("still opens Markdown in the saved view", async () => {
      await openText("notes.md", "# Notes\n", "source");

      expect(screen.getByRole("radio", { name: "Source" }).getAttribute("aria-checked")).toBe(
        "true",
      );
      expect(viewer.store.getState().settings.markdownView).toBe("source");
    });
  });

  describe("AC2 preview frame", () => {
    it("shows a note instead of a frame for a page with too many tags", async () => {
      await openText("page.html", "<p>x</p>".repeat(3000));

      expect(htmlFrame()).toBeNull();
      expect(screen.getByText(enUS.htmlPreviewTooComplex)).toBeTruthy();
    });

    it("is sandboxed with an empty sandbox attribute", async () => {
      await openText("page.html", OLD_HTML);

      expect(htmlFrame()?.getAttribute("sandbox")).toBe("");
    });

    it("sends no referrer", async () => {
      await openText("page.html", OLD_HTML);

      expect(htmlFrame()?.getAttribute("referrerpolicy")).toBe("no-referrer");
    });

    it("has the translated title", async () => {
      await openText("page.html", OLD_HTML);
      const title = (enUS as Record<string, unknown>).htmlPreview;

      expect(typeof title === "string" && title.length > 0).toBe(true);
      expect(htmlFrame()?.getAttribute("title")).toBe(title);
    });

    it("shows the preview document of the file", async () => {
      await openText("page.html", OLD_HTML);

      expect(srcdoc()).toBe(buildHtmlPreviewDocument(OLD_HTML));
      expect(srcdoc()).not.toBe("");
    });

    it("is removed in source mode", async () => {
      await openText("page.html", OLD_HTML);
      expect(htmlFrame()).not.toBeNull();

      await chooseView("Source");

      expect(htmlFrame()).toBeNull();
    });

    it("sits in a pane without its own tab stop or buttons", async () => {
      await openText("page.html", OLD_HTML);
      const pane = htmlFrame()?.parentElement;

      expect(pane).toBeTruthy();
      expect(pane!.hasAttribute("tabindex")).toBe(false);
      expect(within(pane!).queryAllByRole("button")).toHaveLength(0);
    });

    it("offers no scroll sync in split view", async () => {
      await openText("page.html", OLD_HTML, "split");
      expect(htmlFrame()).not.toBeNull();

      expect(screen.queryByRole("button", { name: "Sync scrolling" })).toBeNull();
    });

    it("hides collapse all and expand all while only the preview is shown", async () => {
      await openText("page.html", OLD_HTML, "preview");
      expect(htmlFrame()).not.toBeNull();

      expect(screen.queryByRole("button", { name: "Collapse all" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Expand all" })).toBeNull();
    });

    it("shows collapse all and expand all in split view, where the source is visible", async () => {
      await openText("page.html", OLD_HTML, "split");
      expect(htmlFrame()).not.toBeNull();

      expect(screen.getByRole("button", { name: "Collapse all" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Expand all" })).toBeInTheDocument();
    });

    it("prints the highlighted source, also while the preview is shown", async () => {
      const printed = capturePrint();
      await openText("page.html", OLD_HTML, "preview");
      expect(htmlFrame()).not.toBeNull();

      press("p", { ctrlKey: true });
      await flush();

      const doc = printed();
      expect(doc?.body.textContent).toContain(OLD_HTML);
      expect(doc?.querySelector("h1")).toBeNull();
    });
  });

  describe("AC7 debounced rendering", () => {
    it("updates the Markdown preview 300 ms after an edit, not at 299 ms", async () => {
      await openText("notes.md", "# Old\n", "split");
      fakeTimers();

      replaceText("# New\n");
      advance(299);
      expect(within(article()).getByRole("heading", { name: "Old" })).toBeInTheDocument();

      advance(1);
      expect(within(article()).getByRole("heading", { name: "New" })).toBeInTheDocument();
    });

    it("updates the HTML srcdoc 300 ms after an edit, not at 299 ms", async () => {
      await openText("page.html", OLD_HTML, "split");
      fakeTimers();
      expect(srcdoc()).toBe(buildHtmlPreviewDocument(OLD_HTML));
      // Fixture check: the two texts give different documents.
      expect(buildHtmlPreviewDocument(NEW_HTML)).not.toBe(buildHtmlPreviewDocument(OLD_HTML));

      replaceText(NEW_HTML);
      advance(299);
      expect(srcdoc()).toBe(buildHtmlPreviewDocument(OLD_HTML));

      advance(1);
      expect(srcdoc()).toBe(buildHtmlPreviewDocument(NEW_HTML));
    });

    it("replaces the Markdown preview once for a burst of edits", async () => {
      await openText("notes.md", "# Draft\n", "split");
      fakeTimers();
      const target = article();
      const observer = new MutationObserver(() => undefined);
      observer.observe(target, { childList: true, subtree: true, characterData: true });

      for (const text of ["# Draft 1\n", "# Draft 12\n", "# Draft 123\n", "# Draft 1234\n"]) {
        replaceText(text);
        advance(100);
      }
      replaceText("# Final\n");
      advance(299);
      expect(within(target).getByRole("heading", { name: "Draft" })).toBeInTheDocument();
      advance(1);
      const records = observer.takeRecords();
      observer.disconnect();

      expect(within(target).getByRole("heading", { name: "Final" })).toBeInTheDocument();
      expect(records.filter((r) => r.target === target && r.type === "childList")).toHaveLength(1);
    });

    it("shows a Markdown edit made in source mode immediately when switching to the preview", async () => {
      await openText("notes.md", "# Old\n", "source");
      fakeTimers();

      replaceText("# New\n");
      await chooseView("Preview");

      expect(within(article()).getByRole("heading", { name: "New" })).toBeInTheDocument();
    });

    it("shows an HTML edit made in source mode immediately when switching to the preview", async () => {
      await openText("page.html", OLD_HTML, "source");
      fakeTimers();

      replaceText(NEW_HTML);
      await chooseView("Preview");

      expect(srcdoc()).toBe(buildHtmlPreviewDocument(NEW_HTML));
    });

    it("parses HTML for the preview only after the burst has settled", async () => {
      await openText("page.html", OLD_HTML, "split");
      fakeTimers();
      const parse = vi.spyOn(DOMParser.prototype, "parseFromString");

      for (const n of [1, 2, 3, 4, 5]) {
        replaceText(`<p>edit ${n}</p>`);
        advance(100);
      }
      advance(199);
      expect(htmlParses(parse)).toBe(0);

      advance(1);
      expect(htmlParses(parse)).toBeGreaterThan(0);
    });

    it("does not parse HTML while typing in source mode of an HTML file", async () => {
      await openText("page.html", OLD_HTML, "source");
      fakeTimers();
      const parse = vi.spyOn(DOMParser.prototype, "parseFromString");

      for (const n of [1, 2, 3]) {
        replaceText(`<p>edit ${n}</p>`);
        advance(100);
      }
      advance(300);
      expect(htmlParses(parse)).toBe(0);

      // Control: the spy does see the sanitiser once the preview is visible.
      await chooseView("Preview");
      expect(htmlParses(parse)).toBeGreaterThan(0);
    });

    // Already true before the feature: Markdown rendering never used DOMParser. Guards that the
    // sanitiser does not run for other file types.
    it("does not parse HTML while typing in a Markdown file", async () => {
      await openText("notes.md", "# Old\n", "split");
      fakeTimers();
      const parse = vi.spyOn(DOMParser.prototype, "parseFromString");

      for (const n of [1, 2, 3]) {
        replaceText(`# Edit ${n}\n`);
        advance(100);
      }
      advance(300);

      expect(htmlParses(parse)).toBe(0);
    });

    it("folds a Markdown section immediately, from the already debounced text", async () => {
      await openText("notes.md", FOLDABLE_MARKDOWN, "split");
      fakeTimers();
      replaceText(FOLDABLE_MARKDOWN.replace("gamma", "delta"));

      fireEvent.click(within(article()).getByRole("button", { name: "One" }));

      expect(within(article()).getByRole("button", { name: "One" })).toHaveAttribute(
        "aria-expanded",
        "false",
      );
      expect(within(article()).getByText("gamma")).toBeInTheDocument();
      expect(within(article()).queryByText("delta")).toBeNull();
    });

    it("prints the live text while the preview still waits", async () => {
      const printed = capturePrint();
      await openText("notes.md", "# Old\n", "split");
      fakeTimers();

      replaceText("# Live\n");
      // Fixture check: the preview has not caught up yet.
      expect(within(article()).getByRole("heading", { name: "Old" })).toBeInTheDocument();
      press("p", { ctrlKey: true });
      await act(async () => undefined);

      expect(printed()?.body.querySelector("h1")?.textContent).toBe("Live");
    });
  });
});
