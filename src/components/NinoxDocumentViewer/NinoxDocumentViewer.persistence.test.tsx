/**
 * AC1: the active tool, tool lock, ribbon tab and comments filter survive closing and reopening
 * the viewer with the same storage; read-only viewers fall back to the select tool.
 */
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createMemoryStore, type KeyValueStore } from "../../lib/storage/kvStore";
import { SETTINGS_KEY } from "../../lib/storage/settings";
import { chooseTool, flush, makePdf, renderViewer, ribbon } from "../../test/renderViewer";

async function openPdf(storage: KeyValueStore, props: Parameters<typeof renderViewer>[0] = {}) {
  return renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" }, storage, ...props });
}

const tab = (name: string) => within(ribbon()).getByRole("tab", { name });
const toolButton = (name: string) => within(ribbon()).getByRole("button", { name });
const commentsFilter = (name: string) =>
  within(screen.getByRole("radiogroup", { name: "Comments" })).getByRole("radio", { name });

describe("NinoxDocumentViewer session persistence", { timeout: 30000 }, () => {
  it("restores the tool, tool lock, ribbon tab and comments filter of the previous session", async () => {
    const storage = createMemoryStore();
    const first = await openPdf(storage);
    chooseTool("Draw", "Rectangle");
    fireEvent.click(toolButton("Keep tool active"));
    first.store.getState().openRightTab("comments");
    await flush();
    fireEvent.click(commentsFilter("Open"));
    await flush();
    first.unmount();

    await openPdf(storage);

    expect(tab("Draw")).toHaveAttribute("aria-selected", "true");
    expect(toolButton("Rectangle")).toHaveAttribute("aria-pressed", "true");
    expect(toolButton("Keep tool active")).toHaveAttribute("aria-pressed", "true");
    expect(commentsFilter("Open")).toHaveAttribute("aria-checked", "true");
  });

  it("starts read-only viewers with the select tool on the View tab despite a stored tool", async () => {
    const storage = createMemoryStore();
    await storage.set(SETTINGS_KEY, { tool: "square", toolLocked: true, ribbonTab: "draw" });

    await openPdf(storage, { readOnly: true });

    expect(tab("View")).toHaveAttribute("aria-selected", "true");
    expect(toolButton("Select")).toHaveAttribute("aria-pressed", "true");
  });
});
