/**
 * Host handle (AC6 g: `isChangedSinceOpen`, `hasXfdfContent`) and the `author` prop (AC11).
 */
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { xfdfDocument } from "../../../tests/fixtures/xfdf/xfdf";
import { createMemoryStore } from "../../lib/storage/kvStore";
import { DEFAULT_SETTINGS, SETTINGS_KEY } from "../../lib/storage/settings";
import {
  addCommentViaUi,
  flush,
  makePdf,
  openDialog,
  openMainMenu,
  press,
  renderViewer,
} from "../../test/renderViewer";

const STORED_XFDF = xfdfDocument(
  '<square page="0" rect="100,100,200,200" color="#FF0000" name="stored-square" title="Stored" />',
);

describe("NinoxDocumentViewer handle", { timeout: 30000 }, () => {
  describe("isChangedSinceOpen", () => {
    it("is false right after the file and its xfdf were opened", async () => {
      const viewer = await renderViewer({
        file: { bytes: await makePdf(), name: "doc.pdf" },
        xfdf: STORED_XFDF,
      });
      expect(viewer.doc()?.annotations).toHaveLength(1);

      expect(viewer.handle.isChangedSinceOpen()).toBe(false);
    });

    it("keeps the stored annotations when undo is pressed right after open", async () => {
      const viewer = await renderViewer({
        file: { bytes: await makePdf(), name: "doc.pdf" },
        xfdf: STORED_XFDF,
      });

      press("z", { ctrlKey: true });
      await flush();

      expect(viewer.doc()?.annotations).toHaveLength(1);
      expect(viewer.handle.isChangedSinceOpen()).toBe(false);
    });

    it("is true after an annotation was added", async () => {
      const viewer = await renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" } });

      await addCommentViaUi();

      expect(viewer.doc()?.annotations).toHaveLength(1);
      expect(viewer.handle.isChangedSinceOpen()).toBe(true);
    });

    it("stays true after the annotated document was exported as PDF", async () => {
      const viewer = await renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" } });
      await addCommentViaUi();
      // The new comment's text box has focus and keeps its keys; leave it like a user would.
      (document.activeElement as HTMLElement | null)?.blur();

      press("s", { ctrlKey: true });
      await flush();
      fireEvent.click(
        [...openDialog().querySelectorAll("button")].find(
          (b) => b.textContent?.trim() === "Export",
        )!,
      );
      await vi.waitFor(() => expect(viewer.platform.saveFile).toHaveBeenCalled(), {
        timeout: 8000,
      });
      await flush();

      expect(viewer.handle.isChangedSinceOpen()).toBe(true);
    });
  });

  describe("hasXfdfContent", () => {
    it("is false for a document without annotations, field values or deletions", async () => {
      const viewer = await renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" } });

      expect(viewer.handle.hasXfdfContent()).toBe(false);
    });

    it("is true when the document has an annotation", async () => {
      const viewer = await renderViewer({
        file: { bytes: await makePdf(), name: "doc.pdf" },
        xfdf: STORED_XFDF,
      });

      expect(viewer.handle.hasXfdfContent()).toBe(true);
    });

    it("is true when the only content is the deletion of an embedded annotation", async () => {
      const viewer = await renderViewer({
        file: { bytes: await makePdf(1, [{ name: "embedded-1" }]), name: "doc.pdf" },
      });
      expect(viewer.doc()?.annotations.map((a) => a.id)).toEqual(["embedded-1"]);
      viewer.store.getState().select({ kind: "annotation", ids: ["embedded-1"] });

      press("Delete");
      await flush();

      expect(viewer.doc()?.annotations).toHaveLength(0);
      expect(viewer.handle.exportXfdf()).toMatch(/<delete\b/);
      expect(viewer.handle.hasXfdfContent()).toBe(true);
    });
  });
});

describe("NinoxDocumentViewer author", { timeout: 30000 }, () => {
  async function storageWithAuthor(author: string) {
    const storage = createMemoryStore();
    await storage.set(SETTINGS_KEY, { ...DEFAULT_SETTINGS, author });
    return storage;
  }

  it("uses the author prop over the stored author for new annotations", async () => {
    const viewer = await renderViewer({
      file: { bytes: await makePdf(), name: "doc.pdf" },
      storage: await storageWithAuthor("A"),
      author: "B",
    });

    await addCommentViaUi();

    expect(viewer.doc()?.annotations.map((a) => a.author)).toEqual(["B"]);
  });

  it("follows changes of the author prop", async () => {
    const file = { bytes: await makePdf(), name: "doc.pdf" };
    const storage = await storageWithAuthor("A");
    const viewer = await renderViewer({ file, storage, author: "B" });

    await viewer.rerender({ file, storage, author: "C" });
    await addCommentViaUi();

    expect(viewer.doc()?.annotations.map((a) => a.author)).toEqual(["C"]);
  });

  it("shows the author in the settings as read-only while the prop is set", async () => {
    await renderViewer({
      file: { bytes: await makePdf(), name: "doc.pdf" },
      storage: await storageWithAuthor("A"),
      author: "B",
    });

    openMainMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /settings/i }));
    const field = await screen.findByLabelText(/your name/i);

    expect(field).toHaveValue("B");
    expect(field).toHaveAttribute("readonly");
  });
});
