/**
 * Spec sign-record SL1-SL3, SL4 (box at placement), SL6: the optional viewer prop
 * `signingLine?: { mode: "optional" | "always"; userName: string; userId: string }`.
 * - SL1: without the prop nothing changes (no checkbox, no line on the stamp).
 * - SL2: the signature dialog (create and choose from library) shows "Add signing line";
 *   optional = unchecked and not remembered, always = checked and disabled; while checked the
 *   privacy note is shown; never in the stamp dialog.
 * - SL3: `place()` builds `Signed with NinoxDocumentViewer | <userName> [<userId>] | <YYYY-MM-DD HH:mm> UTC`
 *   from the device clock; the pending placement carries it and both placement paths (free and
 *   signature field) put it on the stamp (`StampAnnotation.signingLine`); the name is cut to 60.
 * - SL4: the box height at placement is the signature height plus the line height; in a field
 *   it stays within the field height.
 * - SL6: signatures saved to the library never contain the line.
 */
import { act, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeWidget } from "../../../tests/fixtures/factories";
import type { StampAnnotation, StampAppearance } from "../../lib/model/types";
import { createMemoryStore, type KeyValueStore } from "../../lib/storage/kvStore";
import {
  clickOnPage,
  flush,
  makePdf,
  openDialog,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";
import type { NinoxDocumentViewerProps } from "../NinoxDocumentViewer/NinoxDocumentViewer";

const CHECKBOX = "Add signing line";
const NOTE = "Your name, your user ID and the time are printed under the signature.";
const LIBRARY_KEY = "library:signatures";
const NOW = "2026-03-04T05:06:07.000Z";
const LINE = "Signed with NinoxDocumentViewer | Anna Berg [u-anna] | 2026-03-04 05:06 UTC";

interface SigningLineProp {
  mode: "optional" | "always";
  userName: string;
  userId: string;
}
type SigningProps = NinoxDocumentViewerProps & { signingLine?: SigningLineProp };
type SignedStamp = StampAnnotation & { signingLine?: string };
type Pending = { width: number; height: number; signingLine?: string } | null;

/** An ink signature 3:1, so no image has to be decoded. */
const INK: StampAppearance = {
  kind: "ink",
  strokes: [
    [
      { x: 0, y: 0.5 },
      { x: 1, y: 0.5 },
    ],
  ],
  color: "#1F2A6B",
  strokeWidth: 1.6,
  aspectRatio: 3,
};

const optional: SigningLineProp = { mode: "optional", userName: "Anna Berg", userId: "u-anna" };
const always: SigningLineProp = { ...optional, mode: "always" };

afterEach(() => {
  vi.useRealTimers();
});

async function open(
  signingLine?: SigningLineProp,
  storage: KeyValueStore = createMemoryStore(),
): Promise<RenderedViewer & { storage: KeyValueStore }> {
  const props: SigningProps = {
    file: { bytes: await makePdf(), name: "doc.pdf" },
    storage,
    ...(signingLine ? { signingLine } : {}),
  };
  const viewer = await renderViewer(props as NinoxDocumentViewerProps);
  act(() => viewer.store.getState().setZoom(1));
  await flush();
  return { ...viewer, storage };
}

/** A viewer whose library holds one ink signature (the "Saved" tab of the dialog). */
async function openWithLibrary(signingLine?: SigningLineProp) {
  const storage = createMemoryStore();
  await storage.set(LIBRARY_KEY, [
    { id: "sig-1", name: "Anna", createdAt: "2026-01-01T00:00:00.000Z", appearance: INK },
  ]);
  return open(signingLine, storage);
}

function openSignatureDialog(viewer: RenderedViewer): HTMLElement {
  act(() => viewer.store.getState().openDialog("signature"));
  return openDialog();
}

const checkbox = (dialog: HTMLElement) =>
  within(dialog).queryByRole("checkbox", { name: CHECKBOX }) as HTMLInputElement | null;

/** Clicks the saved signature of the library. */
async function chooseSaved(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole("button", { name: "Anna" }));
  await flush(50);
}

const stamps = (viewer: RenderedViewer) =>
  (viewer.doc()?.annotations ?? []).filter((a): a is SignedStamp => a.type === "stamp");

function freezeClock() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW));
}

describe("signing line in the signature dialog (SL1, SL2)", { timeout: 30000 }, () => {
  it("SL1: shows no checkbox without the prop and places the signature without a line", async () => {
    const viewer = await openWithLibrary();

    const dialog = openSignatureDialog(viewer);
    expect(checkbox(dialog)).toBeNull();
    await chooseSaved(dialog);
    await clickOnPage();

    const [stamp] = stamps(viewer);
    expect(stamp).toBeDefined();
    expect(stamp.signingLine).toBeUndefined();
  });

  it("SL2 optional: the checkbox starts unchecked and enabled, also on the library tab", async () => {
    const viewer = await openWithLibrary(optional);

    const box = checkbox(openSignatureDialog(viewer));

    expect(box).not.toBeNull();
    expect(box!.checked).toBe(false);
    expect(box!.disabled).toBe(false);
  });

  it("SL2 optional: the checkbox is also on the create (draw) tab", async () => {
    const viewer = await open(optional);

    const dialog = openSignatureDialog(viewer);

    expect(within(dialog).getByRole("radio", { name: "Draw" })).toBeInTheDocument();
    expect(checkbox(dialog)).not.toBeNull();
  });

  it("SL2 optional: the choice is not remembered when the dialog opens again", async () => {
    const viewer = await openWithLibrary(optional);
    fireEvent.click(checkbox(openSignatureDialog(viewer))!);
    act(() => viewer.store.getState().openDialog(null));
    await flush();

    expect(checkbox(openSignatureDialog(viewer))!.checked).toBe(false);
  });

  it("SL2 always: the checkbox is checked and disabled", async () => {
    const viewer = await openWithLibrary(always);

    const box = checkbox(openSignatureDialog(viewer));

    expect(box!.checked).toBe(true);
    expect(box!.disabled).toBe(true);
  });

  it("SL2: shows the privacy note only while the box is checked", async () => {
    const viewer = await openWithLibrary(optional);
    const dialog = openSignatureDialog(viewer);
    expect(dialog).not.toHaveTextContent(NOTE);

    fireEvent.click(checkbox(dialog)!);

    expect(dialog).toHaveTextContent(NOTE);
  });

  it("SL2: the stamp dialog has no signing line checkbox", async () => {
    const viewer = await open(always);

    act(() => viewer.store.getState().openDialog("stamp"));

    expect(checkbox(openDialog())).toBeNull();
  });
});

describe("signing line text and placement (SL3, SL4)", { timeout: 30000 }, () => {
  it("SL3 free placement: pending carries the line and the placed stamp gets it", async () => {
    freezeClock();
    const viewer = await openWithLibrary(always);

    await chooseSaved(openSignatureDialog(viewer));
    const pending = viewer.store.getState().pending as Pending;
    expect(pending?.signingLine).toBe(LINE);
    await clickOnPage();

    expect(stamps(viewer).map((s) => s.signingLine)).toEqual([LINE]);
  });

  it("SL3: optional mode without the box checked places no line", async () => {
    const viewer = await openWithLibrary(optional);

    await chooseSaved(openSignatureDialog(viewer));
    await clickOnPage();

    expect(stamps(viewer)[0].signingLine).toBeUndefined();
  });

  it("SL3: optional mode with the box checked places the line", async () => {
    freezeClock();
    const viewer = await openWithLibrary(optional);
    const dialog = openSignatureDialog(viewer);
    fireEvent.click(checkbox(dialog)!);

    await chooseSaved(dialog);
    await clickOnPage();

    expect(stamps(viewer)[0].signingLine).toBe(LINE);
  });

  it("SL3: uses UTC, not the local time zone", async () => {
    freezeClock();
    vi.setSystemTime(new Date("2026-12-31T23:59:59.000Z"));
    const viewer = await openWithLibrary(always);

    await chooseSaved(openSignatureDialog(viewer));

    expect((viewer.store.getState().pending as Pending)?.signingLine).toBe(
      "Signed with NinoxDocumentViewer | Anna Berg [u-anna] | 2026-12-31 23:59 UTC",
    );
  });

  it("SL3: cuts the user name to 60 characters", async () => {
    freezeClock();
    const longName = "N".repeat(59) + "XYZ";
    const viewer = await openWithLibrary({ ...always, userName: longName });

    await chooseSaved(openSignatureDialog(viewer));

    expect((viewer.store.getState().pending as Pending)?.signingLine).toBe(
      `Signed with NinoxDocumentViewer | ${"N".repeat(59)}X [u-anna] | 2026-03-04 05:06 UTC`,
    );
  });

  it("SL3 field placement: the stamp in the signature field gets the line", async () => {
    freezeClock();
    const viewer = await openWithLibrary(always);
    // An empty 200 × 40 signature field, set without a (structural) undo step.
    const { history } = viewer.store.getState();
    const d = history!.present;
    const field = makeWidget({
      id: "sig-field",
      pageId: d.pages[0].id,
      type: "signature" as never,
      rect: [100, 100, 300, 140],
    });
    act(() =>
      viewer.store.setState({
        history: { ...history!, present: { ...d, fields: [...d.fields, field] } },
      }),
    );
    // Like a click on an empty signature field: the dialog opens for that field.
    act(() => viewer.store.setState({ dialog: "signature", signFieldId: "sig-field" }));

    await chooseSaved(openDialog());

    expect(stamps(viewer)).toHaveLength(1);
    const [stamp] = stamps(viewer);
    expect(stamp.signingLine).toBe(LINE);
    // SL4: the box (signature + line) stays within the 200 × 40 field; the signature shrinks.
    const height = stamp.rect[3] - stamp.rect[1];
    const width = stamp.rect[2] - stamp.rect[0];
    expect(height).toBeLessThanOrEqual(40 + 1e-6);
    expect(width).toBeLessThan(120);
  });

  it("SL4 free placement: the box is the signature height plus the line height", async () => {
    const plain = await openWithLibrary();
    await chooseSaved(openSignatureDialog(plain));
    const without = plain.store.getState().pending as Pending;
    plain.unmount();

    const signed = await openWithLibrary(always);
    await chooseSaved(openSignatureDialog(signed));
    const withLine = signed.store.getState().pending as Pending;

    expect(withLine!.width).toBe(without!.width);
    expect(without!.height).toBeCloseTo(without!.width / 3);
    expect(withLine!.height).toBeGreaterThan(without!.height);
    // A 4-5 pt line takes a few points, not a second signature.
    expect(withLine!.height - without!.height).toBeLessThan(15);
  });
});

describe("library never stores the line (SL6)", { timeout: 30000 }, () => {
  it("saves a newly drawn signature without the line while placing it with the line", async () => {
    freezeClock();
    const viewer = await open(always);
    const dialog = openSignatureDialog(viewer);
    fireEvent.click(within(dialog).getByRole("radio", { name: "Draw" }));
    const pad = within(dialog).getByLabelText("Sign here");
    fireEvent.pointerDown(pad, { pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(pad, { pointerId: 1, clientX: 90, clientY: 30 });
    fireEvent.pointerUp(pad, { pointerId: 1, clientX: 90, clientY: 30 });

    fireEvent.click(within(dialog).getByRole("button", { name: "Use" }));
    await waitFor(async () => expect(await viewer.storage.get(LIBRARY_KEY)).toHaveLength(1));
    await clickOnPage();

    const saved = await viewer.storage.get(LIBRARY_KEY);
    expect(JSON.stringify(saved)).not.toContain("Signed with NinoxDocumentViewer");
    expect(JSON.stringify(saved)).not.toContain("signingLine");
    expect(stamps(viewer)[0]?.signingLine).toBe(LINE);
  });
});
