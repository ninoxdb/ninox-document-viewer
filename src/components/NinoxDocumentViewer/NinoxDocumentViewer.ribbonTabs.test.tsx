/** AC2–AC5: ribbon tab rendering per `ribbonTabs` setting and the settings dialog radio group. */
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createMemoryStore } from "../../lib/storage/kvStore";
import { DEFAULT_SETTINGS, SETTINGS_KEY } from "../../lib/storage/settings";
import { flush, makePdf, openDialog, renderViewer, ribbon } from "../../test/renderViewer";

// spec AP4.1: "Fill & Sign" sits between Insert and Forms.
const TAB_LABELS = ["View", "Annotate", "Draw", "Insert", "Fill & Sign", "Forms"];

async function viewerWith(ribbonTabs?: string) {
  const storage = createMemoryStore();
  if (ribbonTabs) await storage.set(SETTINGS_KEY, { ...DEFAULT_SETTINGS, ribbonTabs });
  return renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" }, storage });
}

/** Tabs of the visible ribbon only (the hidden measuring copy is aria-hidden). */
function tabs(): HTMLElement[] {
  return within(ribbon()).getAllByRole("tab");
}

function tab(name: string): HTMLElement {
  return within(ribbon()).getByRole("tab", { name });
}

async function openSettings(): Promise<HTMLElement> {
  fireEvent.click(screen.getAllByRole("button", { name: "Main menu" })[0]!);
  fireEvent.click(screen.getByRole("menuitem", { name: /settings/i }));
  await flush();
  return openDialog();
}

describe("ribbon tabs", { timeout: 30000 }, () => {
  it("icons: every tab has aria-label and tooltip, an svg and no text", async () => {
    await viewerWith("icons");

    expect(tabs()).toHaveLength(TAB_LABELS.length);
    for (const label of TAB_LABELS) {
      const el = tab(label);
      expect(el).toHaveAttribute("aria-label", label);
      expect(el).toHaveAttribute("data-tooltip", label);
      expect(el.textContent).toBe("");
      expect(el.querySelector("svg")).not.toBeNull();
    }
  });

  it("both: every tab has an svg and the label text and no tooltip", async () => {
    await viewerWith("both");

    for (const label of TAB_LABELS) {
      const el = tab(label);
      expect(el.querySelector("svg")).not.toBeNull();
      expect(el).toHaveTextContent(label);
      expect(el).not.toHaveAttribute("data-tooltip");
    }
  });

  it("labels (default): every tab has the label text, no svg and no aria-label", async () => {
    await viewerWith();

    for (const label of TAB_LABELS) {
      const el = tab(label);
      expect(el).toHaveTextContent(label);
      expect(el.querySelector("svg")).toBeNull();
      expect(el).not.toHaveAttribute("aria-label");
    }
  });

  it("offers the three options as a radio group named Menu tabs, labels checked by default", async () => {
    await viewerWith();

    const dialog = await openSettings();

    const group = within(dialog).getByRole("radiogroup", { name: "Menu tabs" });
    expect(group).toBeInTheDocument();
    expect(
      within(group)
        .getAllByRole("radio")
        .map((r) => r.textContent),
    ).toEqual(["Labels", "Icons", "Both"]);
    expect(within(group).getByRole("radio", { name: "Labels" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("choosing Icons updates the ribbon immediately and marks the option checked", async () => {
    await viewerWith();
    const dialog = await openSettings();

    fireEvent.click(within(dialog).getByRole("radio", { name: "Icons" }));
    await flush();

    expect(within(dialog).getByRole("radio", { name: "Icons" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(tab("View")).toHaveAttribute("aria-label", "View");
    expect(tab("View").querySelector("svg")).not.toBeNull();
  });

  it("choosing Both after Icons shows the labels next to the icons", async () => {
    await viewerWith("icons");
    const dialog = await openSettings();

    fireEvent.click(within(dialog).getByRole("radio", { name: "Both" }));
    await flush();

    expect(tab("Draw")).toHaveTextContent("Draw");
    expect(tab("Draw").querySelector("svg")).not.toBeNull();
  });
});
