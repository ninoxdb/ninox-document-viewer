/**
 * spec AP4 (G4): the "Fill & Sign" ribbon tab.
 * - Tab between Insert and Forms with Select, Text, Check, Cross, Date, Signature, Stamp; hidden
 *   when read-only; remembered like the other tabs.
 * - Check / Cross: one click places a 14 × 14 pt mark centred on the click, in the tool colour
 *   (default black), stored as a stamp with an ink appearance, `isSignature` false and the subject
 *   "Check" / "Cross" (round-trips through `/Subj` and XFDF); burned into the page by the LC9
 *   export; copy/paste works for it. One undo step.
 * - Date: one click places an editable free text with today's date in the viewer language
 *   (de "08.11.2026", en-US "11/08/2026", en-GB "08/11/2026"); a free text, so the LC9 burn-in
 *   (stamps only, burnIn.test.ts) leaves it. Free text export needs Node fonts, not jsdom.
 */
import { PDFArray, PDFDocument, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { annotDicts, subtypeOf } from "../../../tests/fixtures/export/inspect";
import { createMemoryStore } from "../../lib/storage/kvStore";
import type { Annotation, Point, StampAnnotation } from "../../lib/model/types";
import {
  chooseTool,
  flush,
  makePdf,
  press,
  renderViewer,
  ribbon,
  type RenderedViewer,
} from "../../test/renderViewer";
import type { NinoxDocumentViewerHandle, NinoxDocumentViewerProps } from "./NinoxDocumentViewer";

const TAB = "Fill & Sign";
const PAGE_HEIGHT = 800;
const pageEl = () => document.querySelectorAll<HTMLElement>(".ndv-page")[0]!;

type BurnHandle = NinoxDocumentViewerHandle & {
  exportBurnedIn(): Promise<Uint8Array>;
  exportAnnotatedPdf(): Promise<Uint8Array>;
};

async function open(props: NinoxDocumentViewerProps = {}) {
  const viewer = await renderViewer({
    file: { bytes: await makePdf(1), name: "doc.pdf" },
    ...props,
  });
  act(() => viewer.store.getState().setZoom(1));
  await flush();
  return viewer;
}

async function clickAt(at: Point) {
  const page = pageEl();
  const point = { clientX: at.x, clientY: PAGE_HEIGHT - at.y };
  fireEvent.pointerDown(page, { button: 0, pointerId: 1, detail: 1, ...point });
  fireEvent.pointerUp(page, { button: 0, pointerId: 1, ...point });
  await flush(0);
}

const tabNames = () =>
  within(ribbon())
    .getAllByRole("tab")
    .map((t) => t.getAttribute("aria-label") ?? t.textContent?.trim() ?? "");
const only = (viewer: RenderedViewer): Annotation => {
  const list = viewer.doc()!.annotations;
  expect(list).toHaveLength(1);
  return list[0];
};

async function place(viewer: RenderedViewer, tool: "Check" | "Cross", at = { x: 300, y: 400 }) {
  chooseTool(TAB, tool);
  await clickAt(at);
  return only(viewer) as StampAnnotation;
}

const textOf = (value: unknown) =>
  value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : undefined;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Fill & Sign tab (AP4)", { timeout: 30000 }, () => {
  describe("tab and tools (AP4.1, AP4.5)", () => {
    it("sits between Insert and Forms", async () => {
      await open();

      const tabs = tabNames();
      expect(tabs.indexOf(TAB)).toBe(tabs.indexOf("Insert") + 1);
      expect(tabs.indexOf("Forms")).toBe(tabs.indexOf(TAB) + 1);
    });

    it("offers Select, Text, Check, Cross, Date, Signature and Stamp in that order", async () => {
      await open();
      fireEvent.click(within(ribbon()).getByRole("tab", { name: TAB }));

      const wanted = ["Select", "Text", "Check", "Cross", "Date", "Signature", "Stamp"];
      const shown = within(ribbon())
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim() ?? "")
        .filter((name) => wanted.includes(name));
      expect(shown).toEqual(wanted);
    });

    it("is hidden in a read-only viewer", async () => {
      await open({ readOnly: true });

      expect(tabNames()).not.toContain(TAB);
    });

    it("is remembered like the other tabs", async () => {
      const storage = createMemoryStore();
      await open({ storage });
      fireEvent.click(within(ribbon()).getByRole("tab", { name: TAB }));
      await flush(50);
      cleanup();

      await open({ storage });

      expect(within(ribbon()).getByRole("tab", { name: TAB })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
  });

  describe("Check and Cross (AP4.2)", () => {
    it.each(["Check", "Cross"] as const)(
      "%s: one click places a 14 × 14 pt black ink stamp centred on it",
      async (tool) => {
        const viewer = await open();

        const mark = await place(viewer, tool);

        expect(mark).toMatchObject({ type: "stamp", isSignature: false, subject: tool });
        expect(mark.rect).toEqual([293, 393, 307, 407]);
        expect(mark.appearance.kind).toBe("ink");
        expect(mark.appearance.kind === "ink" && mark.appearance.color.toUpperCase()).toBe(
          "#000000",
        );
      },
    );

    it("check and cross look different", async () => {
      const viewer = await open();
      const check = await place(viewer, "Check");
      act(() => viewer.store.getState().commit((d) => ({ ...d, annotations: [] })));
      const cross = await place(viewer, "Cross");

      expect(check.appearance).not.toEqual(cross.appearance);
    });

    it("uses the tool colour set in Properties", async () => {
      const viewer = await open();
      chooseTool(TAB, "Check");
      act(() => viewer.store.getState().openRightTab("style"));
      await flush();
      const panel = screen.getByRole("complementary", { name: "Properties" });
      fireEvent.change(
        within(panel)
          .getAllByLabelText("Color")
          .find((el) => el.tagName === "INPUT")!,
        {
          target: { value: "#1d4ed8" },
        },
      );

      await clickAt({ x: 300, y: 400 });

      const mark = only(viewer) as StampAnnotation;
      expect(mark.appearance.kind === "ink" && mark.appearance.color.toUpperCase()).toBe("#1D4ED8");
    });

    it("placing a mark is one undo step", async () => {
      const viewer = await open();
      await place(viewer, "Cross");

      act(() => viewer.store.getState().undo());

      expect(viewer.doc()!.annotations).toHaveLength(0);
    });

    it("keeps the subject through .xfdf save and reopen", async () => {
      const pdf = await makePdf(1);
      const viewer = await open({ file: { bytes: pdf, name: "doc.pdf" } });
      const mark = await place(viewer, "Check");
      const xfdf = viewer.handle.exportXfdf();
      cleanup();

      const again = await open({ file: { bytes: pdf, name: "doc.pdf" }, xfdf });

      expect(again.handle.hostXfdfImported()).toBe(true);
      expect(only(again)).toMatchObject({
        id: mark.id,
        type: "stamp",
        subject: "Check",
        isSignature: false,
      });
      expect((only(again) as StampAnnotation).appearance.kind).toBe("ink");
    });

    it("writes the subject as /Subj when embedded", async () => {
      const viewer = await open();
      await place(viewer, "Cross");

      const bytes = await (viewer.handle as BurnHandle).exportAnnotatedPdf();

      const stamps = annotDicts(await PDFDocument.load(bytes), 0).filter(
        (d) => subtypeOf(d) === "Stamp",
      );
      expect(stamps.map((d) => textOf(d.lookup(PDFName.of("Subj"))))).toEqual(["Cross"]);
    });

    it("is burned into the page by the LC9 export", async () => {
      const viewer = await open();
      const mark = await place(viewer, "Check");

      const bytes = await (viewer.handle as BurnHandle).exportBurnedIn();

      const doc = await PDFDocument.load(bytes);
      expect(annotDicts(doc, 0).filter((d) => subtypeOf(d) === "Stamp")).toHaveLength(0);
      const burned = doc.catalog.lookupMaybe(PDFName.of("NdvBurned"), PDFArray);
      expect(burned?.asArray().map((v) => textOf(doc.context.lookup(v)))).toContain(mark.id);
    });

    it("can be copied and pasted (not a signature)", async () => {
      const viewer = await open();
      const mark = await place(viewer, "Check");
      act(() => viewer.store.getState().select({ kind: "annotation", ids: [mark.id] }));

      press("c", { ctrlKey: true });
      press("v", { ctrlKey: true });
      await flush();

      const stamps = viewer.doc()!.annotations.filter((a) => a.type === "stamp");
      expect(stamps).toHaveLength(2);
      expect(stamps[1]).toMatchObject({ subject: "Check", isSignature: false });
    });
  });

  describe("Date (AP4.3)", () => {
    it.each([
      ["de-DE", "08.11.2026"],
      ["en-US", "11/08/2026"],
      ["en-GB", "08/11/2026"],
    ])("in %s places an editable text box with %s", async (locale, expected) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-11-08T10:00:00Z"));
      const viewer = await open();
      chooseTool(TAB, "Date");
      act(() => viewer.store.getState().updateSettings({ locale } as never));
      await flush();

      await clickAt({ x: 100, y: 400 });

      const box = only(viewer);
      expect(box).toMatchObject({ type: "freetext", text: expected, locked: false });
      expect(box.rect[0]).toBeCloseTo(100, 0);
    });
  });
});
