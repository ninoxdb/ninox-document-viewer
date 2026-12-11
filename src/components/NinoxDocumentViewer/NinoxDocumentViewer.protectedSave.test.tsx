/**
 * spec-live-check-1 LC10 (viewer) and LC0 (viewer part):
 * (a) "Flatten annotations…" on a protected PDF is enabled and opens a dialog that explains the
 *     protection and offers [Lock this version] (only with a versioning host that can lock and
 *     write) and [Cancel]; nothing is written or archived before a choice.
 * (b) The handle method `confirmStampsNotPermanent(reason, canLock)` shows the reason-specific
 *     warning with [Lock this version] / [Close] and "Remember my decision", or [Close] only when
 *     locking is not available; the remembered choice is the setting `protectedSave`, and a
 *     setting other than "ask" resolves without a dialog. The Settings dialog shows the setting.
 * Assumed reason codes (spec lists the causes, not their identifiers): see REASONS.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildOwnerEncryptedPdf } from "../../../tests/fixtures/dataSafetyPdfs";
import { makeSquare } from "../../../tests/fixtures/factories";
import { createMemoryStore, type KeyValueStore } from "../../lib/storage/kvStore";
import { DEFAULT_SETTINGS, SETTINGS_KEY } from "../../lib/storage/settings";
import { addAnnotations } from "../../lib/model/mutations";
import {
  flush,
  makePdf,
  openDialog,
  openMainMenu,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";
import { fakeVersioningHost } from "../../test/versioning";
import type {
  NinoxDocumentViewerHandle,
  NinoxDocumentViewerProps,
  VersioningHost,
} from "./NinoxDocumentViewer";

const FLATTEN = /^flatten annotations/i;
const PROTECTED_FLATTEN =
  "This document is protected. Its annotations cannot be made permanent without removing the protection; they stay editable.";
const FLATTEN_QUESTION = "Flatten all annotations?";
const CANNOT_UNDO = "This cannot be undone.";
const STAY_EDITABLE = "Stamps and signatures stay editable.";
const LOCK = "Lock this version";

const ENCRYPTED_PDF = new Uint8Array(
  readFileSync(resolve(import.meta.dirname, "../../../tests/fixtures/documents/encrypted.pdf")),
);
/** Fixture-only password of `tests/fixtures/documents/encrypted.pdf`. */
const ENCRYPTED_FIXTURE_PASSWORD = "test";

/** Reason codes for the causes listed in LC10(b) (identifiers assumed, see clarification). */
const REASONS = [
  "protected",
  "signed",
  "tooLarge",
  "notRewritable",
  "sharedXfdf",
  "imageTooLarge",
  "exportFailed",
] as const;

type StampsHandle = NinoxDocumentViewerHandle & {
  confirmStampsNotPermanent(reason: string, canLock: boolean): Promise<"lock" | "close">;
};

const onFlattenMock = () => vi.fn(async (_bytes: Uint8Array) => undefined);

function lockingHost(options: { canWrite?: boolean; lock?: boolean } = {}) {
  const host = fakeVersioningHost({ canWrite: options.canWrite });
  return options.lock === false
    ? host
    : Object.assign(host, { lock: vi.fn(async (_n: number) => undefined) });
}

/** Owner-password-only PDF (protected, opens without a prompt, has an annotation). */
async function openProtected(
  props: Partial<NinoxDocumentViewerProps> & { onFlatten?: unknown } = {},
) {
  const viewer = await renderViewer({
    file: { bytes: await buildOwnerEncryptedPdf(), name: "owner-only.pdf" },
    ...(props as NinoxDocumentViewerProps),
  });
  await flush(100);
  expect(viewer.doc()!.annotations.length).toBeGreaterThan(0);
  return viewer;
}

function flattenItem(): HTMLElement | null {
  openMainMenu();
  return (
    screen.queryAllByRole("menuitem").find((el) => FLATTEN.test(el.textContent?.trim() ?? "")) ??
    null
  );
}

const isDisabled = (el: HTMLElement) =>
  (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true";

async function clickFlatten(): Promise<HTMLElement> {
  const item = flattenItem();
  expect(item, "Flatten annotations… entry").not.toBeNull();
  fireEvent.click(item!);
  await flush();
  return openDialog();
}

const buttonLabels = (dialog: HTMLElement) =>
  within(dialog)
    .getAllByRole("button")
    .map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim() ?? "")
    .filter((name) => name !== "" && !/^close dialog$/i.test(name));

function noWrites(
  viewer: RenderedViewer,
  onFlatten: ReturnType<typeof onFlattenMock>,
  host?: VersioningHost,
) {
  expect(onFlatten).not.toHaveBeenCalled();
  expect(viewer.platform.saveFile).not.toHaveBeenCalled();
  if (host) {
    expect(host.create).not.toHaveBeenCalled();
    expect(host.restore).not.toHaveBeenCalled();
    if (host.lock) expect(host.lock).not.toHaveBeenCalled();
  }
}

/** Calls the handle method and returns its pending result. */
function confirmStamps(viewer: RenderedViewer, reason: string, canLock: boolean) {
  let result!: Promise<"lock" | "close">;
  act(() => {
    result = (viewer.handle as StampsHandle).confirmStampsNotPermanent(reason, canLock);
  });
  return result;
}

async function viewerWithSettings(protectedSave?: string) {
  const storage: KeyValueStore = createMemoryStore();
  if (protectedSave) await storage.set(SETTINGS_KEY, { ...DEFAULT_SETTINGS, protectedSave });
  const viewer = await renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" }, storage });
  await flush();
  return { viewer, storage };
}

afterEach(() => vi.restoreAllMocks());

describe(
  "NinoxDocumentViewer stamps that cannot be made permanent (LC10)",
  { timeout: 30000 },
  () => {
    describe("LC10(a) Flatten on a protected PDF", () => {
      it("enables the Flatten item for an owner-password-only PDF", async () => {
        await openProtected({ onFlatten: onFlattenMock() });

        const item = flattenItem();
        expect(item).not.toBeNull();
        expect(isDisabled(item!)).toBe(false);
      });

      it("enables the Flatten item for a PDF opened with a password", async () => {
        const viewer = await renderViewer({
          file: { bytes: ENCRYPTED_PDF, name: "secret.pdf" },
          ...({ onFlatten: onFlattenMock() } as NinoxDocumentViewerProps),
        });
        await waitFor(() => expect(viewer.store.getState().password).not.toBeNull());
        const input = openDialog().querySelector<HTMLInputElement>("input[type=password]")!;
        fireEvent.change(input, { target: { value: ENCRYPTED_FIXTURE_PASSWORD } });
        fireEvent.submit(input.closest("form")!);
        await waitFor(() => expect(viewer.store.getState().status).toBe("ready"), {
          timeout: 8000,
        });
        await flush(100);
        act(() =>
          viewer.store
            .getState()
            .commit((d) =>
              addAnnotations(d, [
                makeSquare({ id: "sq", pageId: d.pages[0].id, rect: [50, 50, 300, 300] }),
              ]),
            ),
        );

        const item = flattenItem();
        expect(item).not.toBeNull();
        expect(isDisabled(item!)).toBe(false);
      });

      it("opens the protection dialog with Lock this version and Cancel, and writes nothing", async () => {
        const onFlatten = onFlattenMock();
        const host = lockingHost();
        const viewer = await openProtected({ onFlatten, versioning: host });

        const dialog = await clickFlatten();

        expect(dialog).toHaveTextContent(PROTECTED_FLATTEN);
        expect(dialog).toHaveTextContent(CANNOT_UNDO);
        expect(dialog).not.toHaveTextContent(FLATTEN_QUESTION);
        expect(buttonLabels(dialog)).toEqual(expect.arrayContaining([LOCK, "Cancel"]));
        expect(buttonLabels(dialog)).not.toContain("Flatten");
        await flush(100);
        noWrites(viewer, onFlatten, host);
      });

      it("Cancel closes the dialog and writes nothing", async () => {
        const onFlatten = onFlattenMock();
        const host = lockingHost();
        const viewer = await openProtected({ onFlatten, versioning: host });
        const dialog = await clickFlatten();

        fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
        await flush(100);

        expect(document.querySelector("dialog[open]")).toBeNull();
        noWrites(viewer, onFlatten, host);
      });

      it("Lock this version locks through the host and flattens nothing", async () => {
        const onFlatten = onFlattenMock();
        const host = lockingHost();
        const viewer = await openProtected({ onFlatten, versioning: host });
        const dialog = await clickFlatten();

        fireEvent.click(within(dialog).getByRole("button", { name: LOCK }));
        await waitFor(() => expect(host.lock).toHaveBeenCalledTimes(1));

        expect(onFlatten).not.toHaveBeenCalled();
        expect(viewer.platform.saveFile).not.toHaveBeenCalled();
      });

      it.each([
        ["without a versioning host (LC0)", () => undefined],
        ["with a host that cannot lock", () => lockingHost({ lock: false })],
        ["with a host that cannot write", () => lockingHost({ canWrite: false })],
      ])("offers Cancel only %s", async (_case, makeHost) => {
        const onFlatten = onFlattenMock();
        const viewer = await openProtected({ onFlatten, versioning: makeHost() });

        const dialog = await clickFlatten();

        expect(dialog).toHaveTextContent(PROTECTED_FLATTEN);
        expect(buttonLabels(dialog)).toEqual(["Cancel"]);
        noWrites(viewer, onFlatten);
      });

      it("keeps the normal Flatten confirm for an unprotected PDF (guard)", async () => {
        const viewer = await renderViewer({
          file: { bytes: await makePdf(), name: "doc.pdf" },
          ...({ onFlatten: onFlattenMock() } as NinoxDocumentViewerProps),
        });
        await flush(100);
        act(() =>
          viewer.store
            .getState()
            .commit((d) =>
              addAnnotations(d, [
                makeSquare({ id: "sq", pageId: d.pages[0].id, rect: [50, 50, 300, 300] }),
              ]),
            ),
        );

        const dialog = await clickFlatten();

        expect(dialog).toHaveTextContent(FLATTEN_QUESTION);
        expect(dialog).not.toHaveTextContent(PROTECTED_FLATTEN);
      });
    });

    describe("LC10(b) confirmStampsNotPermanent", () => {
      it.each([
        ["protected", "This document is protected."],
        ["signed", "This document has digital signatures."],
      ])("starts the %s warning with its reason sentence", async (reason, sentence) => {
        const { viewer } = await viewerWithSettings();

        void confirmStamps(viewer, reason, true);
        await flush();
        const dialog = openDialog();

        expect(dialog.textContent ?? "").toContain(sentence);
        expect(dialog).toHaveTextContent(STAY_EDITABLE);
        expect((dialog.textContent ?? "").indexOf(sentence)).toBeLessThan(
          (dialog.textContent ?? "").indexOf(STAY_EDITABLE),
        );
      });

      it("gives every reason its own first sentence, followed by 'Stamps and signatures stay editable.'", async () => {
        const { viewer } = await viewerWithSettings();
        const firstSentences: string[] = [];

        for (const reason of REASONS) {
          const result = confirmStamps(viewer, reason, false);
          await flush();
          const dialog = openDialog();
          const text = dialog.textContent ?? "";
          expect(text, reason).toContain(STAY_EDITABLE);
          firstSentences.push(text.slice(0, text.indexOf(STAY_EDITABLE)).trim());
          fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
          await expect(result).resolves.toBe("close");
          await flush();
        }

        expect(new Set(firstSentences).size).toBe(REASONS.length);
      });

      it("offers Lock this version, Close and 'Remember my decision' when locking is available", async () => {
        const { viewer } = await viewerWithSettings();

        void confirmStamps(viewer, "protected", true);
        await flush();
        const dialog = openDialog();

        expect(within(dialog).getByRole("button", { name: LOCK })).toBeInTheDocument();
        expect(within(dialog).getByRole("button", { name: "Close" })).toBeInTheDocument();
        expect(
          within(dialog).getByRole("checkbox", { name: "Remember my decision" }),
        ).not.toBeChecked();
      });

      it("offers Close only and no checkbox when locking is not available", async () => {
        const { viewer } = await viewerWithSettings();

        const result = confirmStamps(viewer, "protected", false);
        await flush();
        const dialog = openDialog();

        expect(buttonLabels(dialog)).toEqual(["Close"]);
        expect(within(dialog).queryByRole("checkbox")).not.toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
        await expect(result).resolves.toBe("close");
      });

      it.each([
        [LOCK, "lock"],
        ["Close", "close"],
      ] as const)(
        "%s resolves '%s' and keeps the setting 'ask' without Remember",
        async (button, answer) => {
          const { viewer } = await viewerWithSettings();

          const result = confirmStamps(viewer, "protected", true);
          await flush();
          fireEvent.click(within(openDialog()).getByRole("button", { name: button }));

          await expect(result).resolves.toBe(answer);
          await flush();
          expect(document.querySelector("dialog[open]")).toBeNull();
          expect(viewer.store.getState().settings).toMatchObject({ protectedSave: "ask" });
        },
      );

      it.each([
        [LOCK, "lock", "lock"],
        ["Close", "close", "dontLock"],
      ] as const)(
        "Remember + %s resolves '%s' and stores protectedSave '%s'",
        async (button, answer, stored) => {
          const { viewer, storage } = await viewerWithSettings();

          const result = confirmStamps(viewer, "protected", true);
          await flush();
          const dialog = openDialog();
          fireEvent.click(within(dialog).getByRole("checkbox", { name: "Remember my decision" }));
          fireEvent.click(within(dialog).getByRole("button", { name: button }));

          await expect(result).resolves.toBe(answer);
          await flush(50);
          expect(viewer.store.getState().settings).toMatchObject({ protectedSave: stored });
          expect(await storage.get(SETTINGS_KEY)).toMatchObject({ protectedSave: stored });
        },
      );

      it("Escape with Remember ticked resolves 'close' and stores nothing", async () => {
        const { viewer, storage } = await viewerWithSettings();

        const result = confirmStamps(viewer, "protected", true);
        await flush();
        const dialog = openDialog();
        fireEvent.click(within(dialog).getByRole("checkbox", { name: "Remember my decision" }));
        fireEvent.keyDown(dialog, { key: "Escape" });
        fireEvent(dialog, new Event("cancel", { cancelable: true }));

        await expect(result).resolves.toBe("close");
        await flush(50);
        expect(viewer.store.getState().settings).toMatchObject({ protectedSave: "ask" });
        expect(await storage.get(SETTINGS_KEY)).toBeUndefined();
      });

      it.each([
        ["lock", "lock"],
        ["dontLock", "close"],
      ] as const)(
        "resolves without a dialog when protectedSave is '%s' (answer '%s')",
        async (setting, answer) => {
          const { viewer } = await viewerWithSettings(setting);

          const result = confirmStamps(viewer, "protected", true);
          await flush();

          expect(document.querySelector("dialog[open]")).toBeNull();
          await expect(result).resolves.toBe(answer);
        },
      );
    });

    describe("LC10(b) Settings dialog", () => {
      it("shows 'Stamps that cannot be made permanent' with its three choices and stores the pick", async () => {
        const { viewer, storage } = await viewerWithSettings();
        fireEvent.click(screen.getAllByRole("button", { name: "Main menu" })[0]!);
        fireEvent.click(screen.getByRole("menuitem", { name: /settings/i }));
        await flush();
        const dialog = openDialog();

        expect(dialog).toHaveTextContent("Stamps that cannot be made permanent");
        for (const label of ["Ask each time", "Lock the version", "Don't lock"]) {
          expect(within(dialog).getByText(label)).toBeInTheDocument();
        }
        choose(dialog, "Stamps that cannot be made permanent", "Don't lock");
        await flush(50);

        expect(viewer.store.getState().settings).toMatchObject({ protectedSave: "dontLock" });
        expect(await storage.get(SETTINGS_KEY)).toMatchObject({ protectedSave: "dontLock" });
      });

      it("hides the setting where saving is off (the apps): it would have no effect", async () => {
        await renderViewer({ file: { bytes: await makePdf(), name: "doc.pdf" }, allowSave: false });
        await flush();
        fireEvent.click(screen.getAllByRole("button", { name: "Main menu" })[0]!);
        fireEvent.click(screen.getByRole("menuitem", { name: /settings/i }));
        await flush();

        expect(openDialog()).not.toHaveTextContent("Stamps that cannot be made permanent");
      });
    });
  },
);

/** Picks `option` in the control labelled `label`: a radio group or a select. */
function choose(dialog: HTMLElement, label: string, option: string) {
  const group = within(dialog).queryByRole("radiogroup", { name: label });
  if (group) {
    fireEvent.click(within(group).getByRole("radio", { name: option }));
    return;
  }
  const select = within(dialog).getByRole("combobox", { name: label }) as HTMLSelectElement;
  const value = [...select.options].find((o) => o.textContent?.trim() === option)!.value;
  fireEvent.change(select, { target: { value } });
}
