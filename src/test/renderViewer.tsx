/**
 * Renders the full `NinoxDocumentViewer` in jsdom for component-level acceptance tests and waits until
 * the `file` prop (and its `xfdf`) has been opened.
 */
import { PDFDocument, PDFString } from "@cantoo/pdf-lib";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, expect, vi } from "vitest";
import {
  NinoxDocumentViewer,
  type NinoxDocumentViewerHandle,
  type NinoxDocumentViewerProps,
} from "../components/NinoxDocumentViewer/NinoxDocumentViewer";
import type { PlatformAdapter, PrintJob } from "../lib/platform/types";
import { selectDoc } from "../state/store";
import { installViewerEnv } from "./viewerEnv";

installViewerEnv();
// Vitest runs without globals, so Testing Library cannot register its own cleanup.
afterEach(() => cleanup());

/** Platform adapter whose calls the test can inspect; nothing reaches the real browser. */
export function fakePlatform(overrides: Partial<PlatformAdapter> = {}) {
  const platform = {
    saveFile: vi.fn(async (_data: Uint8Array | string, _name: string, _mime: string) => undefined),
    pickFiles: vi.fn(async (_accept: string, _multiple: boolean) => [] as File[]),
    print: vi.fn(async (_job: PrintJob) => undefined),
  };
  return Object.assign(platform, overrides) as typeof platform;
}

/**
 * Synthetic PDF with blank pages. Each entry of `squares` adds an embedded Square annotation on
 * page 0; `name` becomes its `/NM` (omit it for an annotation without one).
 */
export async function makePdf(
  pageCount = 1,
  squares: Array<{ name?: string; rect?: number[] }> = [],
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) doc.addPage([600, 800]);
  const page = doc.getPage(0);
  squares.forEach(({ name, rect }, i) => {
    const annot = doc.context.register(
      doc.context.obj({
        Type: "Annot",
        Subtype: "Square",
        Rect: rect ?? [50 + i * 120, 600, 150 + i * 120, 700],
        C: [1, 0, 0],
        F: 4,
        T: PDFString.of("Embedded Author"),
        ...(name ? { NM: PDFString.of(name) } : {}),
      }),
    );
    page.node.addAnnot(annot);
  });
  return doc.save({ useObjectStreams: false });
}

export type RenderedViewer = Awaited<ReturnType<typeof renderViewer>>;

/**
 * Renders the viewer with in-memory storage, no title bar and a fake platform, and waits until
 * the `file` prop has been opened (status ready or error) and its XFDF imported.
 */
export async function renderViewer(props: NinoxDocumentViewerProps = {}) {
  const ref = createRef<NinoxDocumentViewerHandle>();
  const platform = (props.platform as ReturnType<typeof fakePlatform>) ?? fakePlatform();
  const element = (p: NinoxDocumentViewerProps) => (
    <NinoxDocumentViewer ref={ref} storage="memory" titleBar={false} {...p} platform={platform} />
  );
  const utils = render(element(props));
  await waitForOpen(ref, props);
  const handle = ref.current!;
  return {
    ...utils,
    handle,
    store: handle.store,
    platform,
    doc: () => selectDoc(handle.store.getState()),
    rerender: async (next: NinoxDocumentViewerProps) => {
      utils.rerender(element(next));
      await flush();
    },
  };
}

async function waitForOpen(
  ref: React.RefObject<NinoxDocumentViewerHandle | null>,
  props: NinoxDocumentViewerProps,
): Promise<void> {
  if (!props.file) {
    await waitFor(() => expect(ref.current).toBeTruthy());
    await flush();
    return;
  }
  await waitFor(
    () => {
      const state = ref.current?.store.getState();
      expect(
        state?.status === "ready" || state?.status === "error" || state?.password != null,
      ).toBe(true);
    },
    { timeout: 8000 },
  );
  // The XFDF import and the "saved" snapshot run right after `open` resolves.
  await flush();
}

/** Lets pending promises and timers of the viewer settle. */
export async function flush(ms = 20): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

/** Presses a key with the viewer (document body) focused. */
export function press(key: string, init: KeyboardEventInit = {}): void {
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });
}

/** Clicks a tool button and then the first page, e.g. to place a comment. */
export async function clickOnPage(pageIndex = 0, at = { x: 20, y: 20 }): Promise<void> {
  const page = document.querySelectorAll<HTMLElement>(".ndv-page")[pageIndex];
  if (!page) throw new Error("No page rendered");
  fireEvent.pointerDown(page, { button: 0, pointerId: 1, clientX: at.x, clientY: at.y, detail: 1 });
  fireEvent.pointerUp(page, { button: 0, pointerId: 1, clientX: at.x, clientY: at.y });
  await flush(0);
}

/** Adds a comment (note) annotation through the UI: Comment tool, then a click on page 0. */
export async function addCommentViaUi(): Promise<void> {
  chooseTool("Annotate", "Comment");
  await clickOnPage();
}

/** The ribbon (tool bar) of the PDF and image modes. */
export function ribbon(): HTMLElement {
  const el = document.querySelector<HTMLElement>(".ndv-ribbon");
  if (!el) throw new Error("No ribbon rendered");
  return el;
}

/** Picks a ribbon tool, switching to its tab first when the ribbon has tabs. */
export function chooseTool(tab: string, tool: string): void {
  const tabButton = within(ribbon()).queryAllByRole("tab", { name: tab })[0];
  if (tabButton) fireEvent.click(tabButton);
  fireEvent.click(within(ribbon()).getByRole("button", { name: tool }));
}

/** The open modal dialog. */
export function openDialog(): HTMLElement {
  const dialog = document.querySelector<HTMLElement>("dialog[open]");
  if (!dialog) throw new Error("No open dialog");
  return dialog;
}

/** Opens the main (burger) menu and returns the names of its entries. */
export function openMainMenu(container: HTMLElement = document.body): string[] {
  fireEvent.click(within(container).getAllByRole("button", { name: "Main menu" })[0]);
  return screen.queryAllByRole("menuitem").map((item) => item.textContent?.trim() ?? "");
}

/** Accessible names of all buttons and menu items currently in the document. */
export function actionNames(): string[] {
  return [...screen.queryAllByRole("button"), ...screen.queryAllByRole("menuitem")].map(
    (el) => el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "",
  );
}

/** A browser `File` with the given bytes. */
export function fileOf(bytes: Uint8Array, name: string, type = ""): File {
  return new File([bytes as BlobPart], name, { type });
}
