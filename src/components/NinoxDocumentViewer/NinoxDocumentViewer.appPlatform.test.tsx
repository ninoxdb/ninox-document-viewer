/**
 * spec-lock-text-diff LT22 (app safety) in the viewer:
 * - MF7: without `allowSave` (the apps) the signature/stamp library Import/Export and "Import annotations (XFDF)"
 *   are hidden; they rely on the browser's download and file picker.
 * - MF8: with `platform.openUrl`, external links (here a Markdown preview link) open through it, not a new tab.
 * - MF9: with `platform.printPdf`, text files offer no Print (menu and Ctrl+P): they print through the browser.
 */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  fakePlatform,
  flush,
  makePdf,
  openDialog,
  openMainMenu,
  press,
  renderViewer,
  ribbon,
} from "../../test/renderViewer";

const utf8 = (text: string) => new TextEncoder().encode(text);

async function openPdf(allowSave: boolean) {
  const viewer = await renderViewer({
    file: { bytes: await makePdf(1), name: "a.pdf" },
    allowSave,
  });
  fireEvent.click(within(ribbon()).getAllByRole("tab", { name: "Annotate" })[0]);
  return viewer;
}

async function openMarkdown(platform = fakePlatform()) {
  const viewer = await renderViewer({
    file: { bytes: utf8("# Title\n\n[Viewer](https://example.com/page)\n"), name: "readme.md" },
    platform,
  });
  await waitFor(() => expect(document.querySelector(".ndv-markdown a")).not.toBeNull());
  return viewer;
}

describe(
  "NinoxDocumentViewer in a host without browser downloads (LT22)",
  { timeout: 30000 },
  () => {
    describe("MF7 allowSave false", () => {
      it.each([
        [true, true],
        [false, false],
      ])("allowSave %s: Import annotations (XFDF) shown %s", async (allowSave, shown) => {
        await openPdf(allowSave);

        const button = within(ribbon()).queryByRole("button", {
          name: "Import annotations (XFDF)",
        });
        expect(button !== null).toBe(shown);
      });

      it.each([
        ["signature", true],
        ["signature", false],
        ["stamp", true],
        ["stamp", false],
      ] as const)("%s dialog, allowSave %s: library Import/Export", async (dialog, allowSave) => {
        const viewer = await openPdf(allowSave);
        viewer.store.getState().openDialog(dialog);
        await flush();
        // The signature library sits on the "Saved signatures" page.
        if (dialog === "signature")
          fireEvent.click(within(openDialog()).getByText("Saved signatures"));
        await flush();

        const names = within(openDialog())
          .queryAllByRole("button")
          .map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim());
        expect(names.includes("Import") && names.includes("Export")).toBe(allowSave);
      });
    });

    describe("MF8 external links", () => {
      it("open through platform.openUrl when the host has it", async () => {
        const openUrl = vi.fn();
        await openMarkdown(fakePlatform({ openUrl }));
        const link = document.querySelector<HTMLAnchorElement>(".ndv-markdown a")!;

        const event = new MouseEvent("click", { bubbles: true, cancelable: true });
        link.dispatchEvent(event);

        expect(openUrl).toHaveBeenCalledWith("https://example.com/page");
        expect(event.defaultPrevented).toBe(true);
      });

      it.each([
        "intent://scan#Intent;scheme=x;end",
        "tel:+491234",
        "blob:https://example.com/x",
        "myapp://open",
      ])("never hand %s to the native opener", async (href) => {
        const openUrl = vi.fn();
        await openMarkdown(fakePlatform({ openUrl }));
        const link = document.querySelector<HTMLAnchorElement>(".ndv-markdown a")!;
        link.setAttribute("href", href);

        link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));

        expect(openUrl).not.toHaveBeenCalled();
      });

      it("stay plain new-tab links without openUrl", async () => {
        await openMarkdown();
        const link = document.querySelector<HTMLAnchorElement>(".ndv-markdown a")!;

        const event = new MouseEvent("click", { bubbles: true, cancelable: true });
        link.dispatchEvent(event);

        expect(link.target).toBe("_blank");
        expect(event.defaultPrevented).toBe(false);
      });
    });

    describe("MF9 Print for text files", () => {
      it("is offered when the browser prints", async () => {
        await openMarkdown();

        expect(openMainMenu()).toContainEqual(expect.stringMatching(/^Print/));
      });

      it("is hidden, also for Ctrl+P, when the host prints PDFs natively", async () => {
        const printPdf = vi.fn(async () => undefined);
        await openMarkdown(fakePlatform({ printPdf }));
        const append = vi.spyOn(document.body, "append");

        expect(openMainMenu()).not.toContainEqual(expect.stringMatching(/^Print/));
        fireEvent.keyDown(document.body, { key: "Escape" });
        press("p", { ctrlKey: true });
        await flush();

        // The browser print path appends a hidden iframe.
        expect(append).not.toHaveBeenCalledWith(expect.any(HTMLIFrameElement));
        expect(screen.queryByRole("dialog")).toBeNull();
      });
    });
  },
);
