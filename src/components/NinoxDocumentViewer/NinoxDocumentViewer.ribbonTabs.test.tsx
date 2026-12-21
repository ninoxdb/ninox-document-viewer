/**
 * AC2–AC5: ribbon tab rendering per `ribbonTabs` setting and the settings dialog radio group.
 * Issue #91: tool buttons per `ribbonTools`, and the import/export pair labelled in every mode.
 */
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createMemoryStore } from "../../lib/storage/kvStore";
import { DEFAULT_SETTINGS, SETTINGS_KEY } from "../../lib/storage/settings";
import { flush, makePdf, openDialog, renderViewer, ribbon } from "../../test/renderViewer";

// spec AP4.1: "Fill & Sign" sits between Insert and Forms.
const TAB_LABELS = ["View", "Annotate", "Draw", "Insert", "Fill & Sign", "Forms"];

async function viewerWith(ribbonTabs?: string, ribbonTools?: string) {
  const storage = createMemoryStore();
  if (ribbonTabs || ribbonTools) {
    await storage.set(SETTINGS_KEY, {
      ...DEFAULT_SETTINGS,
      ribbonTabs: ribbonTabs ?? DEFAULT_SETTINGS.ribbonTabs,
      ribbonTools: ribbonTools ?? DEFAULT_SETTINGS.ribbonTools,
    });
  }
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
    const group = within(await openSettings()).getByRole("radiogroup", { name: "Menu tabs" });

    fireEvent.click(within(group).getByRole("radio", { name: "Icons" }));
    await flush();

    expect(within(group).getByRole("radio", { name: "Icons" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(tab("View")).toHaveAttribute("aria-label", "View");
    expect(tab("View").querySelector("svg")).not.toBeNull();
  });

  it("choosing Both after Icons shows the labels next to the icons", async () => {
    await viewerWith("icons");
    const group = within(await openSettings()).getByRole("radiogroup", { name: "Menu tabs" });

    fireEvent.click(within(group).getByRole("radio", { name: "Both" }));
    await flush();

    expect(tab("Draw")).toHaveTextContent("Draw");
    expect(tab("Draw").querySelector("svg")).not.toBeNull();
  });
});

describe("ribbon tool buttons", { timeout: 30000 }, () => {
  /** A button of the Annotate toolbar (the default tab). */
  function toolbarButton(name: string): HTMLElement {
    return within(within(ribbon()).getByRole("toolbar")).getByRole("button", { name });
  }

  it("icons (default): tools show only an icon; import and export are labelled anyway", async () => {
    await viewerWith();

    expect(toolbarButton("Underline").textContent).toBe("");
    expect(toolbarButton("Keep tool active").textContent).toBe("");
    for (const name of ["Import annotations (XFDF)", "Export annotations (XFDF)"]) {
      expect(toolbarButton(name)).toHaveTextContent(name);
      expect(toolbarButton(name).querySelector("svg")).not.toBeNull();
    }
  });

  it("both: tools show the icon and the label", async () => {
    await viewerWith(undefined, "both");

    for (const name of ["Underline", "Keep tool active"]) {
      expect(toolbarButton(name)).toHaveTextContent(name);
      expect(toolbarButton(name).querySelector("svg")).not.toBeNull();
    }
  });

  it("labels: tools show the label and no icon; undo keeps its icon", async () => {
    await viewerWith(undefined, "labels");

    for (const name of ["Underline", "Keep tool active", "Export annotations (XFDF)"]) {
      expect(toolbarButton(name)).toHaveTextContent(name);
      expect(toolbarButton(name).querySelector("svg")).toBeNull();
    }
    expect(toolbarButton("Undo").querySelector("svg")).not.toBeNull();
  });

  it("choosing Both under Tool buttons labels the tools immediately", async () => {
    await viewerWith();
    const dialog = await openSettings();

    const group = within(dialog).getByRole("radiogroup", { name: "Tool buttons" });
    expect(within(group).getByRole("radio", { name: "Icons" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    fireEvent.click(within(group).getByRole("radio", { name: "Both" }));
    await flush();

    expect(toolbarButton("Underline")).toHaveTextContent("Underline");
  });
});
