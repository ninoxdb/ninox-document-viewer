/** Spec ui-round2: U8 storage hint per `libraryOnServer`, U9 forced options hidden, U11 `titleBarColor`. */
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { NinoxDocumentViewerProps } from "./NinoxDocumentViewer";
import { flush, openDialog, renderViewer } from "../../test/renderViewer";

const OLD_HINT =
  "Settings, signatures and stamps are stored in this browser only (IndexedDB, no cookies).";
const SERVER_HINT =
  "Settings are stored in this browser. Signatures and stamps are stored in your workspace.";

/** Props the implementation adds later; cast so the tests compile before it exists. */
const extra = (props: object) => props as NinoxDocumentViewerProps;

async function openSettings(props: object = {}): Promise<HTMLElement> {
  await renderViewer(extra(props));
  fireEvent.click(screen.getAllByRole("button", { name: "Main menu" })[0]!);
  fireEvent.click(screen.getByRole("menuitem", { name: /settings/i }));
  await flush();
  return openDialog();
}

const root = () => document.querySelector<HTMLElement>(".ndv")!;
const brandVars = () =>
  ["--ndv-brand", "--ndv-brand-2", "--ndv-on-brand"].map((name) =>
    root().style.getPropertyValue(name),
  );

describe("U8 storage hint", { timeout: 30000 }, () => {
  it("without libraryOnServer: the browser-only text", async () => {
    const dialog = await openSettings();

    expect(within(dialog).getByText(OLD_HINT)).toBeInTheDocument();
    expect(within(dialog).queryByText(SERVER_HINT)).toBeNull();
  });

  it("libraryOnServer false: the browser-only text", async () => {
    const dialog = await openSettings({ libraryOnServer: false });

    expect(within(dialog).getByText(OLD_HINT)).toBeInTheDocument();
  });

  it("libraryOnServer true: settings in the browser, signatures and stamps in the workspace", async () => {
    const dialog = await openSettings({ libraryOnServer: true });

    expect(within(dialog).getByText(SERVER_HINT)).toBeInTheDocument();
    expect(within(dialog).queryByText(OLD_HINT)).toBeNull();
  });
});

describe("U9 forced options are hidden", { timeout: 30000 }, () => {
  const group = (dialog: HTMLElement, name: string) =>
    within(dialog).queryByRole("radiogroup", { name });

  it("standalone: Design and Theme are offered", async () => {
    const dialog = await openSettings();

    expect(group(dialog, "Design")).not.toBeNull();
    expect(group(dialog, "Theme")).not.toBeNull();
    expect(within(dialog).getByRole("radio", { name: "Modern" })).toBeInTheDocument();
    expect(within(dialog).getByRole("radio", { name: "Dark" })).toBeInTheDocument();
  });

  it("design passed: no Design choice, Theme stays", async () => {
    const dialog = await openSettings({ design: "classic" });

    expect(group(dialog, "Design")).toBeNull();
    expect(within(dialog).queryByRole("radio", { name: "Modern" })).toBeNull();
    expect(group(dialog, "Theme")).not.toBeNull();
  });

  it("theme passed: no Theme choice, Design stays", async () => {
    const dialog = await openSettings({ theme: "light" });

    expect(group(dialog, "Theme")).toBeNull();
    expect(within(dialog).queryByRole("radio", { name: "Dark" })).toBeNull();
    expect(group(dialog, "Design")).not.toBeNull();
  });

  it("both passed: neither choice; the other options stay", async () => {
    const dialog = await openSettings({ design: "classic", theme: "dark" });

    expect(group(dialog, "Design")).toBeNull();
    expect(group(dialog, "Theme")).toBeNull();
    expect(group(dialog, "Menu tabs")).not.toBeNull();
  });
});

describe("U11 titleBarColor", { timeout: 30000 }, () => {
  const titleBarColor = { background: "#ff8800", foreground: "#102030" };

  it.each(["light", "dark"] as const)(
    "%s theme: --ndv-brand, --ndv-brand-2 and --ndv-on-brand carry the given colours",
    async (theme) => {
      await renderViewer(extra({ design: "classic", theme, titleBarColor }));

      expect(root().getAttribute("data-theme")).toBe(theme);
      expect(brandVars()).toEqual(["#ff8800", "#ff8800", "#102030"]);
    },
  );

  it("also applies with the stored/system theme and the standalone design", async () => {
    await renderViewer(extra({ titleBarColor }));

    expect(brandVars()).toEqual(["#ff8800", "#ff8800", "#102030"]);
  });

  it("absent prop: none of the variables is set inline", async () => {
    await renderViewer(extra({ design: "classic", theme: "dark" }));

    expect(brandVars()).toEqual(["", "", ""]);
  });

  it("follows a change of the prop and is removed again when it goes away", async () => {
    const viewer = await renderViewer(extra({ theme: "dark", titleBarColor }));

    await viewer.rerender(
      extra({ theme: "dark", titleBarColor: { background: "#00aa44", foreground: "#ffffff" } }),
    );
    expect(brandVars()).toEqual(["#00aa44", "#00aa44", "#ffffff"]);

    await viewer.rerender(extra({ theme: "dark" }));
    expect(brandVars()).toEqual(["", "", ""]);
  });
});
