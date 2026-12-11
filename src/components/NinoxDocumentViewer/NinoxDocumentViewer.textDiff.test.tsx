/**
 * Text compare and "Show differences".
 * - spec-lock-text-diff LT18 (Compare for text: version left, current editor text right, both read-only), LT20 (more
 *   than 20 000 lines → toggle disabled with "Too large to compare line by line.") and LT21 (line endings and one
 *   trailing newline are no change; whitespace is compared exactly).
 * - spec-diff-inline DV1-DV5, C1, C3, C4, C6: the differences are shown inside one `@codemirror/merge` side-by-side
 *   view (version left, current text right) instead of the separate diff table; the count moves into the compare bar
 *   (`role="status"`); both viewer panes stay mounted but hidden; the merge editors are read-only copies.
 * DOM contract: the class names come from `@codemirror/merge` as named in the spec (`.cm-mergeView` container,
 * `.cm-merge-a` / `.cm-merge-b` editors, `.cm-changedLine`). They could not be checked against the installed type
 * definitions when this file was written (the package was not installed yet); the implementer verifies them.
 */
import { undo } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { flush, makePdf, renderViewer, type RenderedViewer } from "../../test/renderViewer";
import {
  fakeVersioningHost,
  installViewerWidth,
  openVersionsTab,
  setViewerWidth,
  versionItem,
} from "../../test/versioning";

installViewerWidth();

const SHOW_DIFF = "Show differences";
const TOO_LARGE = "Too large to compare line by line.";
const utf8 = (text: string) => new TextEncoder().encode(text);
const lines = (count: number, prefix: string) =>
  Array.from({ length: count }, (_, i) => `${prefix}${i}`).join("\n");

type Store = RenderedViewer["store"];

async function openText(current: string, version: string, name = "notes.txt") {
  const versioning = fakeVersioningHost({ content: { name, bytes: utf8(version), xfdf: null } });
  const viewer = await renderViewer({ file: { bytes: utf8(current), name }, versioning });
  await waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
  await flush();
  return { viewer, versioning };
}

/** Compare of version 3 through the Versions tab button (LT18). */
async function compareVersion3() {
  const panel = await openVersionsTab();
  const row = await waitFor(() => versionItem(panel, 3));
  fireEvent.click(within(row).getByRole("button", { name: "Compare" }));
  await comparing();
}

/** Compare of version 3 entered through the store, so the diff checks do not depend on the LT18 button. */
async function enterCompare(store: Store) {
  await act(async () => store.setState({ versionView: { n: 3, compare: true } }));
  await comparing();
}

async function comparing() {
  await screen.findByRole("button", { name: "Exit compare" });
  await waitFor(() => expect(visibleEditors().length).toBe(2));
  await flush(50);
}

/** Editor contents not inside a hidden element, in document order (compare: version left, current right). */
const visibleEditors = () =>
  [...document.querySelectorAll<HTMLElement>(".cm-content")].filter(
    (el) => !el.closest("[hidden]"),
  );

const mergeViews = () =>
  [...document.querySelectorAll<HTMLElement>(".cm-mergeView")].filter(
    (el) => !el.closest("[hidden]"),
  );

const viewOf = (content: HTMLElement) => EditorView.findFromDOM(content)!;

const docOf = (content: HTMLElement) => viewOf(content).state.doc.toString();

async function appendToCurrent(text: string) {
  const view = viewOf(document.querySelector<HTMLElement>(".cm-content")!);
  await act(async () => {
    view.dispatch({ changes: { from: view.state.doc.length, insert: text } });
  });
  await flush();
}

const compareBar = () => screen.getByRole("button", { name: "Exit compare" }).parentElement!;
const toggle = () => screen.getByRole("button", { name: SHOW_DIFF });
const changeCount = () => within(compareBar()).queryByRole("status");

/** Turns "Show differences" on and waits for the merge view's two editors. */
async function showDifferences() {
  fireEvent.click(toggle());
  await waitFor(() => expect(mergeViews()).toHaveLength(1));
  await waitFor(() => expect(changeCount()).not.toBeNull());
  await flush(50);
  const [left, right] = visibleEditors();
  return { left, right };
}

async function hideDifferences() {
  fireEvent.click(toggle());
  await waitFor(() => expect(mergeViews()).toHaveLength(0));
  await flush(50);
}

const lineWith = (content: HTMLElement, text: string) =>
  [...content.querySelectorAll<HTMLElement>(".cm-line")].find((line) => line.textContent === text);

describe("NinoxDocumentViewer text compare and diff", { timeout: 30000 }, () => {
  beforeEach(async () => {
    await setViewerWidth(1280);
  });

  describe("LT18 Compare for text", () => {
    it("is offered for a text version in the Versions tab", async () => {
      await openText("a\nb\nc\n", "a\nx\nc\n");
      const panel = await openVersionsTab();
      const row = await waitFor(() => versionItem(panel, 3));

      expect(within(row).getByRole("button", { name: "Compare" })).toBeInTheDocument();
    });

    it("shows the version left and the current text right, both read-only", async () => {
      await openText("a\nb\nc\n", "a\nx\nc\n");
      await compareVersion3();

      const [left, right] = visibleEditors();
      expect(left.textContent).toContain("x");
      expect(right.textContent).toContain("b");
      expect(left).toHaveAttribute("contenteditable", "false");
      expect(right).toHaveAttribute("contenteditable", "false");
    });

    it("the right side is the editor's unsaved text, not the stored file", async () => {
      await openText("a\nb\nc\n", "a\nx\nc\n");
      await appendToCurrent("unsaved");
      await compareVersion3();

      expect(visibleEditors()[1].textContent).toContain("unsaved");
    });
  });

  describe("DV1 differences inside the panes", () => {
    it("shows one merge view with exactly two visible editors and no separate diff table", async () => {
      const { viewer } = await openText("a\nb\nc\n", "a\nx\nc\n");
      await enterCompare(viewer.store);

      await showDifferences();

      expect(screen.queryByTestId("text-diff")).not.toBeInTheDocument();
      expect(document.querySelector("table")).toBeNull();
      expect(mergeViews()).toHaveLength(1);
      const editors = visibleEditors();
      expect(editors).toHaveLength(2);
      for (const editor of editors) expect(mergeViews()[0]).toContainElement(editor);
    });

    it("both viewer panes stay mounted but carry hidden", async () => {
      const { viewer } = await openText("a\nb\nc\n", "a\nx\nc\n");
      await enterCompare(viewer.store);
      const panes = visibleEditors();

      await showDifferences();

      for (const pane of panes) {
        expect(pane.isConnected).toBe(true);
        expect(pane.closest("[hidden]")).not.toBeNull();
      }
    });

    it("version left, current text right, labelled like the panes", async () => {
      const { viewer } = await openText("a\nb\nc\n", "a\nx\nc\n");
      // The labels need the version list, which the Versions panel loads (compare is only reachable from there).
      await waitFor(async () => versionItem(await openVersionsTab(), 3));
      await enterCompare(viewer.store);

      const { left, right } = await showDifferences();

      expect(docOf(left)).toBe("a\nx\nc");
      expect(docOf(right)).toBe("a\nb\nc");
      expect(left).toHaveAttribute(
        "aria-label",
        expect.stringMatching(/^Version 3 · .+ · Ben Kurz$/),
      );
      expect(right).toHaveAttribute(
        "aria-label",
        expect.stringMatching(/^Current version · 4 · .+ · Anna Berg$/),
      );
      const visibleLabel = (pattern: RegExp) =>
        screen.getAllByText(pattern).filter((el) => !el.closest("[hidden]"));
      expect(visibleLabel(/^Version 3 · .+ · Ben Kurz$/)).toHaveLength(1);
      expect(visibleLabel(/^Current version · 4 · .+ · Anna Berg$/)).toHaveLength(1);
    });

    it("marks a removed line on the left and an added line on the right", async () => {
      const { viewer } = await openText("one\ntwo\nadded\nthree\n", "one\nremoved\ntwo\nthree\n");
      await enterCompare(viewer.store);

      const { left, right } = await showDifferences();

      expect(lineWith(left, "removed")).toHaveClass("cm-changedLine");
      expect(lineWith(right, "added")).toHaveClass("cm-changedLine");
      expect(left.closest(".cm-merge-a")).not.toBeNull();
      expect(right.closest(".cm-merge-b")).not.toBeNull();
      // Unchanged lines carry no mark.
      expect(lineWith(left, "one")).not.toHaveClass("cm-changedLine");
      expect(lineWith(right, "three")).not.toHaveClass("cm-changedLine");
    });

    it("compares against the unsaved editor text", async () => {
      const { viewer } = await openText("a\nb\nc\n", "a\nb\nc\n");
      await appendToCurrent("d\n");
      await enterCompare(viewer.store);

      const { right } = await showDifferences();

      expect(docOf(right)).toBe("a\nb\nc\nd");
      expect(lineWith(right, "d")).toHaveClass("cm-changedLine");
      expect(changeCount()).toHaveTextContent(/^\s*1 change\s*$/);
    });

    it("both merge editors are read-only: key input and paste change neither side nor the store", async () => {
      const { viewer } = await openText("a\nb\nc\n", "a\nx\nc\n");
      await enterCompare(viewer.store);
      const before = viewer.store.getState();
      const { text, versionText } = before;

      const { left, right } = await showDifferences();

      for (const content of [left, right]) {
        expect(content).toHaveAttribute("contenteditable", "false");
        expect(viewOf(content).state.readOnly).toBe(true);
        const doc = docOf(content);
        content.focus();
        fireEvent.keyDown(content, { key: "Backspace" });
        fireEvent.keyDown(content, { key: "Enter" });
        fireEvent.paste(content, {
          clipboardData: { getData: () => "PASTED", types: ["text/plain"] },
        });
        await flush();
        expect(docOf(content)).toBe(doc);
      }
      expect(viewer.store.getState().text).toBe(text);
      expect(viewer.store.getState().versionText).toBe(versionText);
    });

    it("hides the per-pane toolbars while differences are shown", async () => {
      const { viewer } = await openText("a\nb\nc\n", "a\nx\nc\n");
      await enterCompare(viewer.store);
      expect(screen.queryAllByRole("button", { name: "Line numbers" }).length).toBeGreaterThan(0);

      await showDifferences();

      expect(screen.queryByRole("button", { name: "Line numbers" })).not.toBeInTheDocument();
    });

    it("line numbers in the merge editors follow the text line-number setting", async () => {
      const { viewer } = await openText("a\nb\nc\n", "a\nx\nc\n");
      await enterCompare(viewer.store);

      const gutter = (content: HTMLElement) =>
        content.closest(".cm-editor")!.querySelector(".cm-lineNumbers");
      const off = await showDifferences();
      expect(gutter(off.left)).toBeNull();
      expect(gutter(off.right)).toBeNull();
      await hideDifferences();

      await act(async () => viewer.store.getState().updateSettings({ textLineNumbers: true }));
      const on = await showDifferences();
      expect(gutter(on.left)).not.toBeNull();
      expect(gutter(on.right)).not.toBeNull();
    });
  });

  describe("DV1 / LT21 / C1 line endings", () => {
    it("CRLF against LF and a missing trailing newline are no change", async () => {
      const { viewer } = await openText("a\nb\nc\n", "a\r\nb\r\nc");
      await enterCompare(viewer.store);

      const { left, right } = await showDifferences();

      expect(changeCount()).toHaveTextContent(/^\s*0 changes\s*$/);
      expect(left.querySelector(".cm-changedLine")).toBeNull();
      expect(right.querySelector(".cm-changedLine")).toBeNull();
    });

    it.each([
      ["the current text", { text: "a\r\nb\r\nc\r\n", versionText: "a\nb\nc" }],
      ["the version text", { text: "a\nb\nc", versionText: "a\r\nb\r\nc\r\n" }],
      ["both texts, with a lone CR", { text: "a\rb\rc\r", versionText: "a\r\nb\r\nc" }],
    ])(
      "CR line breaks in %s, straight from the store, are no change (C1)",
      async (_case, state) => {
        const { viewer } = await openText("a\nb\nc\n", "a\nb\nc\n");
        await enterCompare(viewer.store);
        await act(async () => viewer.store.setState(state));
        await flush();

        await showDifferences();

        expect(changeCount()).toHaveTextContent(/^\s*0 changes\s*$/);
      },
    );

    it("whitespace is compared exactly: a trailing space is a change", async () => {
      const { viewer } = await openText("a\nb\n", "a \nb\n");
      await enterCompare(viewer.store);

      await showDifferences();

      expect(changeCount()).toHaveTextContent(/^\s*1 change\s*$/);
    });
  });

  describe("DV2 toggle and count", () => {
    it("is in the compare bar, not pressed at start, pressed while on", async () => {
      const { viewer } = await openText("a\nb\nc\n", "a\nx\nc\n");
      await enterCompare(viewer.store);

      expect(compareBar()).toContainElement(toggle());
      expect(toggle()).toHaveAttribute("aria-pressed", "false");

      await showDifferences();

      expect(toggle()).toHaveAttribute("aria-pressed", "true");
    });

    it("is not offered when comparing PDFs", async () => {
      const versioning = fakeVersioningHost();
      await renderViewer({ file: { bytes: await makePdf(2), name: "Report.pdf" }, versioning });
      await flush();
      const panel = await openVersionsTab();
      fireEvent.click(
        within(await waitFor(() => versionItem(panel, 3))).getByRole("button", { name: "Compare" }),
      );
      await screen.findByRole("button", { name: "Exit compare" });

      expect(screen.queryByRole("button", { name: SHOW_DIFF })).not.toBeInTheDocument();
    });

    it("shows the count in the compare bar only while on: 1 change for one added line", async () => {
      const { viewer } = await openText("a\nb\nnew\nc\n", "a\nb\nc\n");
      await enterCompare(viewer.store);
      expect(changeCount()).toBeNull();

      await showDifferences();

      expect(changeCount()).toHaveTextContent(/^\s*1 change\s*$/);
      expect(compareBar()).toContainElement(changeCount());

      await hideDifferences();

      expect(changeCount()).toBeNull();
    });

    it("counts three separate blocks as 3 changes", async () => {
      const version = lines(9, "keep");
      const current = version
        .split("\n")
        .flatMap((line, i) => (i === 1 || i === 4 || i === 7 ? [line, `new${i}`] : [line]))
        .join("\n");
      const { viewer } = await openText(current, version);
      await enterCompare(viewer.store);

      await showDifferences();

      expect(changeCount()).toHaveTextContent(/^\s*3 changes\s*$/);
    });

    it("is hidden while the version text is not loaded yet (C3)", async () => {
      // Guard: the toggle is already hidden until the version is loaded today.
      const versioning = fakeVersioningHost({
        content: { name: "notes.txt", bytes: utf8("a\n"), xfdf: null },
      });
      versioning.load.mockImplementation(() => new Promise(() => undefined));
      const viewer = await renderViewer({
        file: { bytes: utf8("a\n"), name: "notes.txt" },
        versioning,
      });
      await waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
      await act(async () => viewer.store.setState({ versionView: { n: 3, compare: true } }));
      await screen.findByRole("button", { name: "Exit compare" });
      await flush(50);

      expect(viewer.store.getState().versionText).toBeNull();
      expect(screen.queryByRole("button", { name: SHOW_DIFF })).not.toBeInTheDocument();
    });

    it("off restores the two normal panes", async () => {
      const { viewer } = await openText("a\nb\nc\n", "a\nx\nc\n");
      await enterCompare(viewer.store);
      await showDifferences();

      await hideDifferences();

      expect(toggle()).toHaveAttribute("aria-pressed", "false");
      const [left, right] = visibleEditors();
      expect(visibleEditors()).toHaveLength(2);
      expect(left.closest(".cm-mergeView")).toBeNull();
      expect(right.closest(".cm-mergeView")).toBeNull();
      expect(left.textContent).toContain("x");
      expect(right.textContent).toContain("b");
    });

    it("keeps the undo history of the current text across on and off", async () => {
      // An implementation that remounts the text viewer for the diff loses this history (V8).
      const { viewer } = await openText("a\nb\nc\n", "a\nx\nc\n");
      await appendToCurrent("d\n");
      expect(viewer.store.getState().text).toBe("a\nb\nc\nd\n");
      await enterCompare(viewer.store);
      await showDifferences();
      await hideDifferences();
      fireEvent.click(screen.getByRole("button", { name: "Exit compare" }));
      await waitFor(() => expect(visibleEditors()).toHaveLength(1));
      await flush(50);

      await act(async () => {
        undo(viewOf(visibleEditors()[0]));
      });
      await flush();

      expect(viewer.store.getState().text).toBe("a\nb\nc\n");
    });

    it("is off again after Exit compare and a new compare (not persisted)", async () => {
      const { viewer } = await openText("a\nb\nc\n", "a\nx\nc\n");
      await enterCompare(viewer.store);
      await showDifferences();

      fireEvent.click(screen.getByRole("button", { name: "Exit compare" }));
      await flush(50);
      await enterCompare(viewer.store);

      expect(toggle()).toHaveAttribute("aria-pressed", "false");
      expect(mergeViews()).toHaveLength(0);
    });
  });

  describe("C6 Sync scrolling", () => {
    // In text compare the compare bar has no "Sync scrolling" (only paged documents pair their panes); the toggle a
    // user sees is the one in each Markdown Split pane's toolbar.
    it("is hidden while differences are shown and back after off (Markdown Split)", async () => {
      const { viewer } = await openText("# T\n\nnew\n", "# T\n\nold\n", "notes.md");
      await act(async () => viewer.store.getState().updateSettings({ markdownView: "split" }));
      await act(async () => viewer.store.setState({ versionView: { n: 3, compare: true } }));
      await screen.findByRole("button", { name: "Exit compare" });
      const sync = () => screen.queryAllByRole("button", { name: "Sync scrolling" });
      await waitFor(() => expect(sync().length).toBeGreaterThan(0));

      fireEvent.click(await screen.findByRole("button", { name: SHOW_DIFF }));
      await waitFor(() => expect(mergeViews()).toHaveLength(1));
      await flush(50);
      expect(sync()).toHaveLength(0);
      // DV5: Split shows source only while on.
      expect(screen.queryAllByRole("article", { name: "Markdown preview" })).toHaveLength(0);

      await hideDifferences();
      expect(sync().length).toBeGreaterThan(0);
      expect(screen.queryAllByRole("article", { name: "Markdown preview" })).toHaveLength(2);
      expect(viewer.store.getState().settings.markdownView).toBe("split");
    });
  });

  describe("DV3 removed parts", () => {
    it("no separate diff region is rendered", async () => {
      const { viewer } = await openText("a\nb\nc\n", "a\nx\nc\n");
      await enterCompare(viewer.store);

      await showDifferences();

      expect(screen.queryByRole("region", { name: "Differences" })).not.toBeInTheDocument();
      expect(document.querySelector("[data-diff-row], [data-diff]")).toBeNull();
    });
  });

  describe("DV4 / LT20 limits", () => {
    it.each([
      ["the version", "a\n", lines(20_001, "line ")],
      ["the current text", lines(20_001, "line "), "a\n"],
    ])(
      "disables the toggle with the reason when %s has more than 20 000 lines",
      async (_case, current, version) => {
        const { viewer } = await openText(current, version);
        await enterCompare(viewer.store);

        expect(toggle()).toBeDisabled();
        expect(toggle()).toHaveAttribute("data-tooltip", TOO_LARGE);
      },
    );

    it("20 000 lines per side can be compared", async () => {
      const text = lines(20_000, "line ");
      const { viewer } = await openText(text, text);
      await enterCompare(viewer.store);

      expect(toggle()).toBeEnabled();
      expect(toggle()).not.toHaveAttribute("data-tooltip");
    });

    it("more than 2 000 changed lines are no longer too large", async () => {
      const { viewer } = await openText("z\n", `z\n${lines(2_001, "x")}\n`);
      await enterCompare(viewer.store);

      expect(toggle()).toBeEnabled();
      await showDifferences();
      expect(changeCount()).toHaveTextContent(/^\s*1 change\s*$/);
    });

    it("two completely different large texts are compared within a time bound", async () => {
      const { viewer } = await openText(lines(15_000, "right "), lines(15_000, "left "));
      await enterCompare(viewer.store);
      expect(toggle()).toBeEnabled();

      const started = performance.now();
      fireEvent.click(toggle());
      await waitFor(() => expect(changeCount()).not.toBeNull(), { timeout: 15000 });

      // The merge diff runs with a timeout (about 1 s) or scan limit; without one this input takes far longer.
      expect(performance.now() - started).toBeLessThan(6000);
    });
  });

  describe("DV5 / C4 Markdown", () => {
    const MD_VERSION = "# Title\n\nold paragraph\n";
    const MD_CURRENT = "# Title\n\nnew paragraph\n";
    const previews = () => screen.queryAllByRole("article", { name: "Markdown preview" });

    it("shows source while differences are on and the preview again after off, setting unchanged", async () => {
      const { viewer } = await openText(MD_CURRENT, MD_VERSION, "notes.md");
      expect(viewer.store.getState().settings.markdownView).toBe("preview");
      await act(async () => viewer.store.setState({ versionView: { n: 3, compare: true } }));
      await screen.findByRole("button", { name: "Exit compare" });
      await waitFor(() => expect(previews()).toHaveLength(2));

      fireEvent.click(await screen.findByRole("button", { name: SHOW_DIFF }));
      await waitFor(() => expect(mergeViews()).toHaveLength(1));
      await flush(50);

      expect(previews()).toHaveLength(0);
      const [left, right] = visibleEditors();
      expect(docOf(left)).toBe("# Title\n\nold paragraph");
      expect(docOf(right)).toBe("# Title\n\nnew paragraph");
      expect(viewer.store.getState().settings.markdownView).toBe("preview");

      await hideDifferences();

      expect(previews()).toHaveLength(2);
      expect(viewer.store.getState().settings.markdownView).toBe("preview");
    });
  });
});
