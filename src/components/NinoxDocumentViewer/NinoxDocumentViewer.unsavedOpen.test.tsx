/**
 * Issue #87: opening another file or leaving the page with unsaved changes asks first.
 */
import { fireEvent, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createTranslator } from "../../lib/i18n";
import { selectDirty } from "../../state/store";
import {
  addCommentViaUi,
  fileOf,
  flush,
  makePdf,
  openDialog,
  renderViewer,
} from "../../test/renderViewer";

const t = createTranslator("en-US");

function drop(file: File) {
  const root = document.querySelector<HTMLElement>(".ndv")!;
  const dataTransfer = { types: ["Files"], files: [file] };
  fireEvent.dragOver(root, { dataTransfer });
  fireEvent.drop(root, { dataTransfer });
}

async function dirtyViewer() {
  const viewer = await renderViewer();
  drop(fileOf(await makePdf(), "first.pdf", "application/pdf"));
  await waitFor(() => expect(viewer.store.getState().fileName).toBe("first.pdf"));
  await flush();
  await addCommentViaUi();
  expect(selectDirty(viewer.store.getState())).toBe(true);
  return viewer;
}

const unload = () => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe("unsaved changes guard (#87)", () => {
  it("asks before a dropped file replaces a dirty document; Cancel keeps it", async () => {
    const viewer = await dirtyViewer();
    drop(fileOf(await makePdf(2), "second.pdf", "application/pdf"));
    await flush();
    within(openDialog()).getByText(t("closeAskTitle", { name: "first.pdf" }));
    // Enter right away must not discard the changes.
    expect(document.activeElement).toBe(
      within(openDialog()).getByRole("button", { name: t("cancel") }),
    );
    fireEvent.click(within(openDialog()).getByRole("button", { name: t("cancel") }));
    await flush();
    expect(viewer.store.getState().fileName).toBe("first.pdf");
    expect(viewer.store.getState().pendingOpen).toBeNull();
  });

  it("Don't save opens the chosen file", async () => {
    const viewer = await dirtyViewer();
    drop(fileOf(await makePdf(2), "second.pdf", "application/pdf"));
    await flush();
    fireEvent.click(within(openDialog()).getByRole("button", { name: t("dontSave") }));
    await waitFor(() => expect(viewer.store.getState().fileName).toBe("second.pdf"));
  });

  it("imports a dropped XFDF without asking, as it merges into the document", async () => {
    const viewer = await dirtyViewer();
    const xfdf = '<?xml version="1.0"?><xfdf xmlns="http://ns.adobe.com/xfdf/"><annots/></xfdf>';
    drop(fileOf(new TextEncoder().encode(xfdf), "notes.xfdf"));
    await flush();
    expect(viewer.store.getState().dialog).toBeNull();
    expect(viewer.store.getState().fileName).toBe("first.pdf");
  });

  it("warns on page unload only while there are unsaved changes", async () => {
    const viewer = await dirtyViewer();
    expect(unload()).toBe(true);
    viewer.store.getState().markSaved();
    await flush();
    expect(unload()).toBe(false);
  });
});
