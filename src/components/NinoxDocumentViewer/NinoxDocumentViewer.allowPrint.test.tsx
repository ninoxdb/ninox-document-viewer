/**
 * `allowPrint` prop (default true). AC1-AC6; AC7 is a doc review. Every allowPrint={false}
 * assertion has a default-allowPrint positive control so it cannot pass vacuously.
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadSampleDocx,
  makeJpegBytes,
  makePngBytes,
} from "../../../tests/fixtures/docx/factories";
import { createTranslator } from "../../lib/i18n";
import {
  ViewerController,
  type ExportRequest,
  type PrintRequest,
} from "../../state/controller.browser";
import { ViewerRuntime } from "../../state/runtime.browser";
import { createViewerStore } from "../../state/store";
import {
  fakePlatform,
  flush,
  makePdf,
  openDialog,
  openMainMenu,
  press,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";
import type { NinoxDocumentViewerProps } from "./NinoxDocumentViewer";

const DENIED = "Printing is not allowed in this document";

const iframePrint = vi.fn();
let windowPrint: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  iframePrint.mockClear();
  windowPrint = vi.spyOn(window, "print").mockImplementation(() => undefined);
  // Office and text documents print from a hidden iframe; catch its print() before jsdom rejects it.
  const original = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "contentWindow")!;
  vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockImplementation(function (
    this: HTMLIFrameElement,
  ) {
    const win = original.get!.call(this) as Window | null;
    if (win) win.print = iframePrint;
    return win;
  });
});
afterEach(() => vi.restoreAllMocks());

async function docxPagesReady(): Promise<void> {
  await vi.waitFor(
    () => expect(screen.getByRole("button", { name: "Annotate as PDF" })).toBeEnabled(),
    { timeout: 10000 },
  );
}

const root = () => document.querySelector<HTMLElement>(".ndv")!;
const titlePrint = () =>
  document.querySelector(".ndv-titlebar button[aria-label='Print']") ??
  screen.queryAllByRole("button", { name: "Print" })[0] ??
  null;
const menuPrint = () => {
  openMainMenu();
  return screen
    .queryAllByRole("menuitem")
    .find((el) => /^Print(Ctrl\+P)?$/.test(el.textContent?.trim() ?? ""));
};

const text = () => ({ bytes: new TextEncoder().encode("plain notes\n"), name: "notes.txt" });
const docs = {
  pdf: async () => ({ bytes: await makePdf(), name: "doc.pdf" }),
  png: async () => ({ bytes: makePngBytes(), name: "photo.png" }),
  jpeg: async () => ({ bytes: makeJpegBytes(), name: "photo.jpg" }),
  docx: async () => ({ bytes: loadSampleDocx(), name: "letter.docx" }),
  text: async () => text(),
};

async function open(
  kind: keyof typeof docs,
  allowPrint?: boolean,
  extra: NinoxDocumentViewerProps = {},
) {
  const viewer = await renderViewer({
    file: await docs[kind](),
    platform: fakePlatform(),
    ...(allowPrint === undefined ? {} : { allowPrint }),
    ...extra,
  });
  if (kind === "docx") await docxPagesReady();
  await flush(100);
  return viewer;
}

describe("allowPrint", { timeout: 30000 }, () => {
  // ---------------------------------------------------------------- AC1 / AC5
  describe("AC1/AC5: data-print-denied on the root", () => {
    it.each(["pdf", "png", "docx", "text"] as const)(
      "%s: set with allowPrint={false}",
      async (kind) => {
        await open(kind, false);
        expect(root()).toHaveAttribute("data-print-denied");
      },
    );

    it.each(["pdf", "png", "docx", "text"] as const)(
      "%s: absent by default (control)",
      async (kind) => {
        await open(kind);
        expect(root()).not.toHaveAttribute("data-print-denied");
      },
    );

    it("absent with allowPrint={true} (control)", async () => {
      await open("pdf", true);
      expect(root()).not.toHaveAttribute("data-print-denied");
    });

    it("the print-only notice text is rendered for a non-PDF mode (AC5)", async () => {
      await open("docx", false);
      const holders = [...root().querySelectorAll<HTMLElement>("*")].filter(
        (el) => el.childElementCount === 0 && el.textContent?.trim() === DENIED,
      );
      expect(holders.length).toBeGreaterThan(0);
    });
  });

  // ------------------------------------------------- AC1 / AC4: ViewerController directly
  describe("AC1/AC4: ViewerController", () => {
    async function controllerWith(kind: keyof typeof docs, allowPrint: boolean | undefined) {
      const platform = fakePlatform();
      const store = createViewerStore();
      const controller = new ViewerController(
        store,
        new ViewerRuntime(),
        platform as never,
        null,
        createTranslator("en-US"),
      );
      // Same pattern as `readOnly`: the host prop is mirrored into the store.
      if (allowPrint !== undefined) store.setState({ allowPrint } as never);
      await controller.open(await docs[kind]());
      return { controller, store, platform };
    }
    const exportReq = (format: "png" | "pdf"): ExportRequest =>
      ({
        format,
        fileName: "out",
        options: {
          version: "1.7",
          pageIndices: [0],
          annotations: "flatten",
          flattenForms: true,
          protection: null,
          title: "t",
          author: "a",
        },
        dpi: 72,
        quality: 0.9,
      }) as ExportRequest;
    const printReq: PrintRequest = {
      pageIndices: [0],
      annotations: "include",
      orientation: "auto",
      scaling: "fit",
    };

    it.each(["text", "png", "pdf"] as const)(
      "AC1: printDenied() is true for %s when allowPrint is false",
      async (kind) => {
        const { controller } = await controllerWith(kind, false);
        expect(controller.printDenied()).toBe(true);
      },
    );

    it.each(["text", "png", "pdf"] as const)(
      "AC1: printDenied() is false for an unrestricted %s by default (control)",
      async (kind) => {
        const { controller } = await controllerWith(kind, undefined);
        expect(controller.printDenied()).toBe(false);
      },
    );

    it("AC4: print() rejects with the printDenied message and prints nothing", async () => {
      const { controller, platform } = await controllerWith("pdf", false);
      await expect(controller.print(printReq)).rejects.toThrow(DENIED);
      expect(platform.print).not.toHaveBeenCalled();
    });

    it("AC4 control: print() reaches the platform by default", async () => {
      const { controller, platform } = await controllerWith("pdf", undefined);
      await controller.print(printReq);
      expect(platform.print).toHaveBeenCalledTimes(1);
    });

    it("AC4: PNG export rejects with the printDenied message and saves nothing", async () => {
      const { controller, platform } = await controllerWith("pdf", false);
      await expect(controller.exportDocument(exportReq("png"))).rejects.toThrow(DENIED);
      expect(platform.saveFile).not.toHaveBeenCalled();
    });

    it("AC4 control: PNG export saves by default; PDF export still works when denied", async () => {
      const ok = await controllerWith("pdf", undefined);
      await ok.controller.exportDocument(exportReq("png"));
      expect(ok.platform.saveFile).toHaveBeenCalledTimes(1);

      const denied = await controllerWith("pdf", false);
      await denied.controller.exportDocument(exportReq("pdf"));
      expect(denied.platform.saveFile).toHaveBeenCalledTimes(1);
    });
  });

  // ---------------------------------------------------------------- AC2
  describe("AC2: Print button and menu item", () => {
    it("title-bar Print button is rendered by default (control)", async () => {
      await open("pdf", undefined, { titleBar: true });
      expect(titlePrint()).not.toBeNull();
    });

    it("title-bar Print button is not rendered with allowPrint={false} (hidden, not disabled)", async () => {
      await open("pdf", false, { titleBar: true });
      expect(titlePrint()).toBeNull();
    });

    it.each(["pdf", "docx"] as const)(
      "%s: main-menu Print item is rendered by default (control)",
      async (kind) => {
        await open(kind);
        expect(menuPrint()).toBeDefined();
      },
    );

    it.each(["pdf", "docx"] as const)(
      "%s: main-menu Print item is not rendered with allowPrint={false}",
      async (kind) => {
        await open(kind, false);
        expect(menuPrint()).toBeUndefined();
        // The menu itself opened (other items exist), so the absence is not vacuous.
        expect(screen.queryAllByRole("menuitem").length).toBeGreaterThan(0);
      },
    );
  });

  // ---------------------------------------------------------------- AC3
  describe("AC3: Ctrl+P", () => {
    async function ctrlP() {
      const event = new KeyboardEvent("keydown", {
        key: "p",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      (document.activeElement ?? document.body).dispatchEvent(event);
      await flush(100);
      return event;
    }

    it.each(["docx", "text"] as const)(
      "%s: default allowPrint prints through the iframe (control)",
      async (kind) => {
        await open(kind);
        await ctrlP();
        await vi.waitFor(() => expect(iframePrint).toHaveBeenCalledTimes(1), { timeout: 15000 });
      },
    );

    it.each(["docx", "text"] as const)(
      "%s: allowPrint={false} prevents default, shows the toast, prints nothing",
      async (kind) => {
        await open(kind, false);
        const event = await ctrlP();
        await flush(300);

        expect(event.defaultPrevented).toBe(true);
        await waitFor(() =>
          expect(document.querySelector(".ndv-toasts")?.textContent).toContain(DENIED),
        );
        expect(document.querySelector("dialog[open]")).toBeNull();
        expect(iframePrint).not.toHaveBeenCalled();
        expect(windowPrint).not.toHaveBeenCalled();
      },
    );

    it("pdf: default allowPrint opens the print dialog and prints via platform.print (control)", async () => {
      const viewer = await open("pdf");
      press("p", { ctrlKey: true });
      await flush();
      const confirm = [...openDialog().querySelectorAll("button")].filter(
        (b) => b.textContent?.trim() === "Print",
      );
      fireEvent.click(confirm[confirm.length - 1]);
      await vi.waitFor(() => expect(viewer.platform.print).toHaveBeenCalledTimes(1), {
        timeout: 15000,
      });
    });

    it("pdf: allowPrint={false} opens no dialog and never calls platform.print", async () => {
      const viewer = await open("pdf", false);
      const event = await ctrlP();

      expect(event.defaultPrevented).toBe(true);
      await waitFor(() =>
        expect(document.querySelector(".ndv-toasts")?.textContent).toContain(DENIED),
      );
      expect(document.querySelector("dialog[open]")).toBeNull();
      expect(viewer.platform.print).not.toHaveBeenCalled();
      expect(windowPrint).not.toHaveBeenCalled();
      expect(iframePrint).not.toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------- AC4 UI
  describe("AC4: dialogs", () => {
    function exportDialog(viewer: RenderedViewer): HTMLElement {
      act(() => viewer.store.getState().openDialog("export"));
      return openDialog();
    }

    it("print dialog reached by store: Print click does not print (PR1 pattern)", async () => {
      const viewer = await open("pdf", false);
      act(() => viewer.store.getState().openDialog("print"));
      await flush();
      const buttons = [...openDialog().querySelectorAll("button")].filter(
        (b) => b.textContent?.trim() === "Print",
      );
      expect(buttons.length).toBeGreaterThan(0);
      fireEvent.click(buttons[buttons.length - 1]);
      await flush(300);
      expect(viewer.platform.print).not.toHaveBeenCalled();
    });

    it("PNG and JPEG are disabled in the Export dialog, PDF stays enabled", async () => {
      const dialog = exportDialog(await open("pdf", false));
      expect(within(dialog).getByRole("radio", { name: "PNG" })).toBeDisabled();
      expect(within(dialog).getByRole("radio", { name: "JPEG" })).toBeDisabled();
      expect(within(dialog).getByRole("radio", { name: "PDF" })).toBeEnabled();
    });

    it("PNG and JPEG are enabled by default (control)", async () => {
      const dialog = exportDialog(await open("pdf"));
      expect(within(dialog).getByRole("radio", { name: "PNG" })).toBeEnabled();
      expect(within(dialog).getByRole("radio", { name: "JPEG" })).toBeEnabled();
    });

    it.each([
      ["png", "PNG"],
      ["jpeg", "JPEG"],
    ] as const)(
      "image mode (%s): default allowPrint preselects the image's format (control)",
      async (kind, label) => {
        const dialog = exportDialog(await open(kind));
        expect(within(dialog).getByRole("radio", { name: label })).toBeChecked();
      },
    );

    it.each(["png", "jpeg"] as const)(
      "image mode (%s): allowPrint={false} preselects PDF and exports a PDF",
      async (kind) => {
        const viewer = await open(kind, false);
        const dialog = exportDialog(viewer);
        expect(within(dialog).getByRole("radio", { name: "PDF" })).toBeChecked();

        fireEvent.click(dialog.querySelector<HTMLButtonElement>(".ndv-button-primary")!);
        await waitFor(() => expect(viewer.platform.saveFile).toHaveBeenCalled(), {
          timeout: 15000,
        });
        const [bytes, name, mime] = viewer.platform.saveFile.mock.calls[0];
        expect(mime).toBe("application/pdf");
        expect(name).toMatch(/\.pdf$/);
        expect(new TextDecoder().decode((bytes as Uint8Array).slice(0, 5))).toBe("%PDF-");
      },
    );
  });

  // ---------------------------------------------------------------- AC6
  describe("AC6: runtime change without remount", () => {
    it("data-print-denied and the Print button follow the prop both ways", async () => {
      const file = await docs.pdf();
      const props = { file, titleBar: true } as NinoxDocumentViewerProps;
      const viewer = await renderViewer({ ...props, allowPrint: true });
      await flush(100);
      const rootBefore = root();
      expect(root()).not.toHaveAttribute("data-print-denied");
      expect(titlePrint()).not.toBeNull();

      await viewer.rerender({ ...props, allowPrint: false });
      expect(root()).toHaveAttribute("data-print-denied");
      expect(titlePrint()).toBeNull();

      await viewer.rerender({ ...props, allowPrint: true });
      expect(root()).not.toHaveAttribute("data-print-denied");
      expect(titlePrint()).not.toBeNull();
      expect(root()).toBe(rootBefore); // same element: not remounted
    });
  });
});
