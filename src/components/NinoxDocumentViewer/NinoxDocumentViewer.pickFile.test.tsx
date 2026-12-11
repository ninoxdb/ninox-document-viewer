/**
 * AC5 / AC10 (spec ninoxdocumentviewer-upload-empty-src): `onPickFile` hands a locally chosen file to the
 * host instead of opening it. Every local-open entry point (start page button, drop, Ctrl+O, main
 * menu, title bar icon) routes to it; the viewer shows its loading state while the returned
 * promise is pending and returns to the start page when it settles. Without the prop the viewer
 * opens files itself as before (AC10).
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makePngBytes } from "../../../tests/fixtures/docx/factories";
import { createTranslator } from "../../lib/i18n";
import {
  fakePlatform,
  fileOf,
  flush,
  makePdf,
  openMainMenu,
  press,
  renderViewer,
} from "../../test/renderViewer";

const t = createTranslator("en-US");

type PickedFile = { name: string; bytes: Uint8Array; type: string };
type OnPickFile = (file: PickedFile) => void | Promise<void>;

/** A promise the test settles. */
function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Renders the viewer without a file; `onPickFile` is the new prop (not in the props type yet). */
function renderStart(props: { onPickFile?: OnPickFile } & Record<string, unknown> = {}) {
  return renderViewer(props as Parameters<typeof renderViewer>[0]);
}

const startPage = () => document.querySelector<HTMLElement>(".ndv-empty-state")!;
const startOpenButton = () => within(startPage()).queryByRole("button", { name: t("openFile") });
const viewerRoot = () => document.querySelector<HTMLElement>(".ndv")!;

/** A platform whose picker returns `files`. */
const pickerWith = (...files: File[]) => fakePlatform({ pickFiles: vi.fn(async () => files) });

function drop(...files: File[]) {
  const dataTransfer = { types: ["Files"], files };
  fireEvent.dragOver(viewerRoot(), { dataTransfer });
  fireEvent.drop(viewerRoot(), { dataTransfer });
}

async function pdfFile(name = "doc.pdf") {
  return fileOf(await makePdf(), name, "application/pdf");
}

/** One of the five local-open entry points. */
type Entry = {
  name: string;
  titleBar: boolean;
  /** Triggers the entry point; `file` is what the picker or the drop delivers. */
  run: (file: File) => void;
  /** Whether the entry point goes through the platform picker. */
  picker: boolean;
};

const ENTRIES: Entry[] = [
  {
    name: "the start page Open button",
    titleBar: false,
    picker: true,
    run: () => fireEvent.click(startOpenButton()!),
  },
  {
    name: "a drop on the viewer",
    titleBar: false,
    picker: false,
    run: (file) => drop(file),
  },
  {
    name: "Ctrl+O with focus inside the viewer",
    titleBar: false,
    picker: true,
    run: () => {
      startOpenButton()!.focus();
      press("o", { ctrlKey: true });
    },
  },
  {
    name: 'the main menu "Open file"',
    titleBar: false,
    picker: true,
    run: () => {
      openMainMenu();
      fireEvent.click(screen.getByRole("menuitem", { name: /open file/i }));
    },
  },
  {
    name: 'the title bar "Open file" icon',
    titleBar: true,
    picker: true,
    run: () => {
      const topBar = document.querySelector<HTMLElement>(".ndv-topbar")!;
      fireEvent.click(within(topBar).getByRole("button", { name: t("openFile") }));
    },
  },
];

describe("NinoxDocumentViewer onPickFile", { timeout: 30000 }, () => {
  describe("entry points", () => {
    it.each(ENTRIES.map((e) => [e.name, e] as const))(
      "%s hands the file to onPickFile and does not open it",
      async (_name, entry) => {
        const file = await pdfFile();
        const bytes = new Uint8Array(await file.arrayBuffer());
        const onPickFile = vi.fn<OnPickFile>(async () => undefined);
        const viewer = await renderStart({
          onPickFile,
          titleBar: entry.titleBar,
          platform: pickerWith(file),
        });

        entry.run(file);
        await waitFor(() => expect(onPickFile).toHaveBeenCalledTimes(1));
        await flush(100);

        expect(onPickFile).toHaveBeenCalledWith({
          name: "doc.pdf",
          bytes,
          type: "application/pdf",
        });
        if (entry.picker) expect(viewer.platform.pickFiles).toHaveBeenCalledTimes(1);
        // Nothing was opened locally: no document, no mode, the start page is back.
        expect(viewer.store.getState().mode).toBeNull();
        // The store starts with an empty file name (store.ts initial state), not null.
        expect(viewer.store.getState().fileName).toBe("");
        expect(document.querySelector(".ndv-page")).toBeNull();
        expect(startOpenButton()).toBeInTheDocument();
      },
    );

    it("passes the browser's empty File.type as an empty string", async () => {
      const file = fileOf(await makePdf(), "scan.pdf", "");
      const onPickFile = vi.fn<OnPickFile>(async () => undefined);
      await renderStart({ onPickFile, platform: pickerWith(file) });

      fireEvent.click(startOpenButton()!);
      await waitFor(() => expect(onPickFile).toHaveBeenCalledTimes(1));

      expect(onPickFile.mock.calls[0][0]).toEqual(
        expect.objectContaining({ name: "scan.pdf", type: "" }),
      );
    });

    it("uses only the first file of a drop of several", async () => {
      const first = await pdfFile("first.pdf");
      const second = fileOf(makePngBytes(), "second.png", "image/png");
      const onPickFile = vi.fn<OnPickFile>(async () => undefined);
      await renderStart({ onPickFile });

      drop(first, second);
      await waitFor(() => expect(onPickFile).toHaveBeenCalled());
      await flush(100);

      expect(onPickFile).toHaveBeenCalledTimes(1);
      expect(onPickFile.mock.calls[0][0].name).toBe("first.pdf");
    });
  });

  describe("Ctrl+O focus rule", () => {
    it.each([{ ctrlKey: true }, { metaKey: true }])(
      "ignores %o+O while the focus is on an element outside the viewer",
      async (mod) => {
        const outside = document.createElement("button");
        outside.textContent = "host button";
        document.body.appendChild(outside);
        try {
          const onPickFile = vi.fn<OnPickFile>(async () => undefined);
          const viewer = await renderStart({ onPickFile, platform: pickerWith(await pdfFile()) });

          outside.focus();
          press("o", mod);
          await flush(100);

          expect(viewer.platform.pickFiles).not.toHaveBeenCalled();
          expect(onPickFile).not.toHaveBeenCalled();
        } finally {
          outside.remove();
        }
      },
    );

    it("ignores Ctrl+O while nothing is focused (every viewer on the page would react)", async () => {
      const onPickFile = vi.fn<OnPickFile>(async () => undefined);
      const viewer = await renderStart({ onPickFile, platform: pickerWith(await pdfFile()) });

      (document.activeElement as HTMLElement | null)?.blur?.();
      fireEvent.keyDown(document.body, { key: "o", ctrlKey: true });
      await flush(100);

      expect(viewer.platform.pickFiles).not.toHaveBeenCalled();
      expect(onPickFile).not.toHaveBeenCalled();
    });
  });

  describe("start page", () => {
    it("shows no samples, but the drop zone, the Open button and the formats", async () => {
      await renderStart({
        onPickFile: vi.fn(),
        samples: [{ name: "sample.pdf", url: "/sample.pdf" }],
      });

      expect(screen.queryByText(t("samples"))).toBeNull();
      expect(screen.queryByRole("button", { name: /sample\.pdf/ })).toBeNull();
      expect(screen.getByRole("heading", { name: t("dropTitle") })).toBeInTheDocument();
      expect(startOpenButton()).toBeInTheDocument();
      expect(screen.getByText(t("supportedFormats"))).toBeInTheDocument();
    });

    it('has a main menu with exactly "Open file" and "Settings"', async () => {
      await renderStart({ onPickFile: vi.fn() });

      const entries = openMainMenu();

      expect(entries).toHaveLength(2);
      expect(entries[0]).toMatch(/^open file/i);
      expect(entries[1]).toMatch(/^settings/i);
    });

    it("offers only supported kinds in the picker (no .dwg, no .xfdf)", async () => {
      const viewer = await renderStart({ onPickFile: vi.fn(), platform: pickerWith() });

      fireEvent.click(startOpenButton()!);
      await waitFor(() => expect(viewer.platform.pickFiles).toHaveBeenCalled());

      const [accept, multiple] = viewer.platform.pickFiles.mock.calls[0];
      const kinds = accept.split(",").map((k) => k.trim().toLowerCase());

      expect(multiple).toBe(false);
      expect(kinds).not.toContain(".dwg");
      expect(kinds).not.toContain(".xfdf");
      expect(kinds).toEqual(
        expect.arrayContaining([".pdf", ".docx", ".pptx", ".xlsx", ".dxf", "image/*"]),
      );
    });
  });

  describe("while the host handles the file", () => {
    it("shows the loading state until the promise resolves, then the start page without an error", async () => {
      const pending = deferred();
      const onPickFile = vi.fn<OnPickFile>(() => pending.promise);
      const viewer = await renderStart({ onPickFile, platform: pickerWith(await pdfFile()) });

      fireEvent.click(startOpenButton()!);
      await waitFor(() => expect(onPickFile).toHaveBeenCalledTimes(1));
      await flush();

      expect(screen.getByText(t("loading"))).toBeInTheDocument();
      expect(startOpenButton()).toBeNull();

      await act(async () => pending.resolve());
      await flush();

      expect(viewer.store.getState().status).toBe("empty");
      expect(startOpenButton()).toBeInTheDocument();
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("returns to the start page without an error of its own when the promise rejects", async () => {
      const pending = deferred();
      const onPickFile = vi.fn<OnPickFile>(() => pending.promise);
      const viewer = await renderStart({ onPickFile, platform: pickerWith(await pdfFile()) });

      fireEvent.click(startOpenButton()!);
      await waitFor(() => expect(onPickFile).toHaveBeenCalledTimes(1));

      await act(async () => pending.reject(new Error("upload failed")));
      await flush();

      expect(viewer.store.getState().status).toBe("empty");
      expect(startOpenButton()).toBeInTheDocument();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByText(/upload failed/)).toBeNull();
    });

    it("lets a second pick reach the callback after a resolve and after a reject", async () => {
      const results = [deferred(), deferred(), deferred()];
      let call = 0;
      const onPickFile = vi.fn<OnPickFile>(() => results[call++].promise);
      await renderStart({ onPickFile, platform: pickerWith(await pdfFile()) });

      fireEvent.click(startOpenButton()!);
      await waitFor(() => expect(onPickFile).toHaveBeenCalledTimes(1));
      await act(async () => results[0].resolve());
      await waitFor(() => expect(startOpenButton()).toBeInTheDocument());

      fireEvent.click(startOpenButton()!);
      await waitFor(() => expect(onPickFile).toHaveBeenCalledTimes(2));
      await act(async () => results[1].reject(new Error("nope")));
      await waitFor(() => expect(startOpenButton()).toBeInTheDocument());

      fireEvent.click(startOpenButton()!);
      await waitFor(() => expect(onPickFile).toHaveBeenCalledTimes(3));
    });

    it("ignores drop, Ctrl+O and the main menu while the promise is pending and keeps the loading state", async () => {
      const pending = deferred();
      const onPickFile = vi.fn<OnPickFile>(() => pending.promise);
      const file = await pdfFile();
      const viewer = await renderStart({ onPickFile, platform: pickerWith(file) });

      fireEvent.click(startOpenButton()!);
      await waitFor(() => expect(onPickFile).toHaveBeenCalledTimes(1));
      await flush();

      drop(await pdfFile("dropped.pdf"));
      await flush(100);
      screen.getByRole("button", { name: t("mainMenu") }).focus();
      press("o", { ctrlKey: true });
      await flush(100);
      openMainMenu();
      fireEvent.click(screen.getByRole("menuitem", { name: /open file/i }));
      await flush(100);

      expect(onPickFile).toHaveBeenCalledTimes(1);
      // The native picker is not opened again either: only the first Open click used it.
      expect(viewer.platform.pickFiles).toHaveBeenCalledTimes(1);
      expect(screen.getByText(t("loading"))).toBeInTheDocument();
      expect(viewer.store.getState().status).toBe("loading");

      await act(async () => pending.resolve());
      await flush();

      expect(viewer.store.getState().status).toBe("empty");
      expect(onPickFile).toHaveBeenCalledTimes(1);
    });

    it("ignores the title bar Open icon while the promise is pending", async () => {
      const pending = deferred();
      const onPickFile = vi.fn<OnPickFile>(() => pending.promise);
      const viewer = await renderStart({
        onPickFile,
        titleBar: true,
        platform: pickerWith(await pdfFile()),
      });

      fireEvent.click(startOpenButton()!);
      await waitFor(() => expect(onPickFile).toHaveBeenCalledTimes(1));
      await flush();

      const topBar = document.querySelector<HTMLElement>(".ndv-topbar")!;
      const icon = within(topBar).queryByRole("button", { name: t("openFile") });
      if (icon) fireEvent.click(icon);
      await flush(100);

      expect(onPickFile).toHaveBeenCalledTimes(1);
      expect(viewer.store.getState().status).toBe("loading");
      expect(screen.getByText(t("loading"))).toBeInTheDocument();
    });
  });

  describe("with a host file", () => {
    it("is not honored: no Open entry, a drop does not reach it", async () => {
      const onPickFile = vi.fn<OnPickFile>(async () => undefined);
      const viewer = await renderViewer({
        file: { bytes: await makePdf(), name: "doc.pdf" },
        onPickFile,
      } as Parameters<typeof renderViewer>[0]);

      expect(openMainMenu()).not.toContainEqual(expect.stringMatching(/open file/i));
      drop(await pdfFile("other.pdf"));
      await flush(200);

      expect(onPickFile).not.toHaveBeenCalled();
      expect(viewer.store.getState().fileName).toBe("doc.pdf");
    });
  });
});

describe("NinoxDocumentViewer without onPickFile (AC10: unchanged)", { timeout: 30000 }, () => {
  it("shows the samples on the start page", async () => {
    await renderStart({ samples: [{ name: "sample.pdf", url: "/sample.pdf" }] });

    expect(screen.getByText(t("samples"))).toBeInTheDocument();
  });

  it.each(ENTRIES.map((e) => [e.name, e] as const))(
    "%s opens the file locally",
    async (_name, entry) => {
      const viewer = await renderStart({
        titleBar: entry.titleBar,
        platform: pickerWith(await pdfFile()),
      });

      // Ctrl+O also works from the document body without a host prop (today's behaviour).
      entry.run(await pdfFile());
      await waitFor(() => expect(viewer.store.getState().status).toBe("ready"), { timeout: 8000 });

      expect(viewer.store.getState().fileName).toBe("doc.pdf");
    },
  );

  it("still offers .dwg and .xfdf in the picker", async () => {
    const viewer = await renderStart({ platform: pickerWith() });

    fireEvent.click(startOpenButton()!);
    await waitFor(() => expect(viewer.platform.pickFiles).toHaveBeenCalled());

    const kinds = viewer.platform.pickFiles.mock.calls[0][0].split(",");
    expect(kinds).toEqual(expect.arrayContaining([".pdf", ".dwg", ".xfdf"]));
  });

  it("opens a file with Ctrl+O while nothing is focused", async () => {
    const viewer = await renderStart({ platform: pickerWith(await pdfFile()) });

    fireEvent.keyDown(document.body, { key: "o", ctrlKey: true });
    await waitFor(() => expect(viewer.store.getState().status).toBe("ready"), { timeout: 8000 });

    expect(viewer.platform.pickFiles).toHaveBeenCalledTimes(1);
  });
});
