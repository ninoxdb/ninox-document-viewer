/**
 * spec-live-check-1 LC11 (viewer) and LC0 (viewer part): with a versioning host whose
 * auto-versioning option is off (`VersioningHost.autoVersioning === false`), the Flatten confirm
 * shows "Keep the current state as a version", checked by default. With auto-versioning on, or
 * without a versioning host, there is no checkbox. "The current state is kept as version n."
 * follows the outcome: checked, or unchecked with a locked or manual current state, shows it.
 * The choice reaches the host with the `onFlatten` call (the host archives, EF14).
 */
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeSquare } from "../../../tests/fixtures/factories";
import { addAnnotations } from "../../lib/model/mutations";
import {
  flush,
  makePdf,
  openDialog,
  openMainMenu,
  renderViewer,
  type RenderedViewer,
} from "../../test/renderViewer";
import { DAY, T0, fakeVersioningHost, sampleVersions } from "../../test/versioning";
import type { NinoxDocumentViewerProps, VersionEntry } from "./NinoxDocumentViewer";

const FLATTEN = /^flatten annotations/i;
const KEEP = "Keep the current state as a version";
const KEPT = "The current state is kept as version 4.";
const KEPT_ANY = /kept as version/i;

const onFlattenMock = () => vi.fn(async (..._args: unknown[]) => undefined);

/** sampleVersions with current state 4 made locked or manual. */
function withCurrent(extra: Partial<VersionEntry>): VersionEntry[] {
  const [current, ...rest] = sampleVersions();
  return [{ ...current, restoredFrom: undefined, at: T0 + 3 * DAY, ...extra }, ...rest];
}

function host(autoVersioning: boolean, entries?: VersionEntry[]) {
  return Object.assign(fakeVersioningHost({ entries }), { autoVersioning });
}

async function open(props: Partial<NinoxDocumentViewerProps> & { onFlatten?: unknown }) {
  const viewer = await renderViewer({
    file: { bytes: await makePdf(), name: "doc.pdf" },
    ...(props as NinoxDocumentViewerProps),
  });
  await flush(100);
  addSquare(viewer);
  return viewer;
}

function addSquare(viewer: RenderedViewer) {
  act(() =>
    viewer.store
      .getState()
      .commit((d) =>
        addAnnotations(d, [
          makeSquare({ id: "sq", pageId: d.pages[0].id, rect: [50, 50, 300, 300] }),
        ]),
      ),
  );
}

async function clickFlatten(): Promise<HTMLElement> {
  openMainMenu();
  const item = screen
    .queryAllByRole("menuitem")
    .find((el) => FLATTEN.test(el.textContent?.trim() ?? ""));
  expect(item, "Flatten annotations… entry").toBeDefined();
  fireEvent.click(item!);
  await flush();
  return openDialog();
}

function confirmFlatten(dialog: HTMLElement) {
  const ok = within(dialog)
    .getAllByRole("button")
    .find((b) => /^(ok|flatten)/i.test(b.textContent?.trim() ?? ""));
  fireEvent.click(ok!);
}

afterEach(() => vi.restoreAllMocks());

describe(
  "NinoxDocumentViewer Flatten keeps a version when auto-versioning is off (LC11)",
  { timeout: 30000 },
  () => {
    it("shows 'Keep the current state as a version', checked, with a session and auto-versioning off", async () => {
      await open({ onFlatten: onFlattenMock(), versioning: host(false) });

      const dialog = await clickFlatten();

      expect(within(dialog).getByRole("checkbox", { name: KEEP })).toBeChecked();
      expect(dialog).toHaveTextContent(KEPT);
    });

    it("shows no checkbox with auto-versioning on (guard)", async () => {
      await open({ onFlatten: onFlattenMock(), versioning: host(true) });

      const dialog = await clickFlatten();

      expect(within(dialog).queryByRole("checkbox", { name: KEEP })).not.toBeInTheDocument();
      expect(dialog).toHaveTextContent(KEPT);
    });

    it("shows no checkbox without a versioning host (LC0, guard)", async () => {
      await open({ onFlatten: onFlattenMock() });

      const dialog = await clickFlatten();

      expect(within(dialog).queryByRole("checkbox", { name: KEEP })).not.toBeInTheDocument();
      expect(dialog).not.toHaveTextContent(KEPT_ANY);
    });

    it("drops 'kept as version' when unchecked with a plain current state", async () => {
      await open({ onFlatten: onFlattenMock(), versioning: host(false) });
      const dialog = await clickFlatten();

      fireEvent.click(within(dialog).getByRole("checkbox", { name: KEEP }));
      await flush();

      expect(dialog).not.toHaveTextContent(KEPT_ANY);
    });

    it.each([
      ["locked", { locked: true }],
      ["manual", { manual: true }],
    ])("keeps 'kept as version' when unchecked with a %s current state", async (_kind, extra) => {
      await open({ onFlatten: onFlattenMock(), versioning: host(false, withCurrent(extra)) });
      const dialog = await clickFlatten();

      fireEvent.click(within(dialog).getByRole("checkbox", { name: KEEP }));
      await flush();

      expect(dialog).toHaveTextContent(KEPT);
    });

    it("hands the host a different choice for checked and unchecked", async () => {
      const checked = onFlattenMock();
      await open({ onFlatten: checked, versioning: host(false) });
      const first = await clickFlatten();
      expect(within(first).getByRole("checkbox", { name: KEEP })).toBeChecked();
      confirmFlatten(first);
      await vi.waitFor(() => expect(checked).toHaveBeenCalledTimes(1));
      cleanup();

      const unchecked = onFlattenMock();
      await open({ onFlatten: unchecked, versioning: host(false) });
      const second = await clickFlatten();
      fireEvent.click(within(second).getByRole("checkbox", { name: KEEP }));
      confirmFlatten(second);
      await vi.waitFor(() => expect(unchecked).toHaveBeenCalledTimes(1));

      expect(checked.mock.calls[0][0]).toBeInstanceOf(Uint8Array);
      expect(unchecked.mock.calls[0][0]).toBeInstanceOf(Uint8Array);
      expect(unchecked.mock.calls[0].slice(1)).not.toEqual(checked.mock.calls[0].slice(1));
    });
  },
);
