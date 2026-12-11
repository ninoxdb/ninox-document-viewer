/**
 * spec-embed-merge-backup AC14: `ribbon?: boolean` (default true). `ribbon={false}` renders no
 * `<Ribbon />`; page view, status bar (page, zoom) and form filling keep working (G7: tools cannot
 * be chosen, fields can still be filled).
 */
import { act, fireEvent, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeWidget } from "../../../tests/fixtures/factories";
import { addWidget } from "../../lib/model/mutations";
import { flush, makePdf, renderViewer } from "../../test/renderViewer";
import type { NinoxDocumentViewerProps } from "./NinoxDocumentViewer";

const pageEl = () => document.querySelectorAll<HTMLElement>(".ndv-page")[0]!;

async function open(props: Partial<NinoxDocumentViewerProps> = {}) {
  const viewer = await renderViewer({
    file: { bytes: await makePdf(2), name: "doc.pdf" },
    author: "Me",
    // Field edits are structural changes and only allowed with structural save (D-6).
    ...({ structuralSave: true } as object),
    ...props,
  });
  act(() => viewer.store.getState().setZoom(1));
  await flush();
  return viewer;
}

describe("AC14 ribbon prop", { timeout: 30000 }, () => {
  it("shows the ribbon by default", async () => {
    await open();

    expect(document.querySelector(".ndv-ribbon")).not.toBeNull();
  });

  it("ribbon={true} shows the ribbon", async () => {
    await open({ ribbon: true });

    expect(document.querySelector(".ndv-ribbon")).not.toBeNull();
  });

  it("ribbon={false} renders no ribbon, but pages and the status bar (page, zoom)", async () => {
    await open({ ribbon: false });

    expect(document.querySelector(".ndv-ribbon")).toBeNull();
    expect(document.querySelectorAll(".ndv-page").length).toBeGreaterThan(0);
    expect(document.querySelector(".ndv-statusbar")).not.toBeNull();
  });

  it("ribbon={false}: a text form field can still be filled", async () => {
    const viewer = await open({ ribbon: false });
    const pageId = viewer.doc()!.pages[0].id;

    act(() =>
      viewer.store
        .getState()
        .commit((d) =>
          addWidget(
            d,
            makeWidget({ pageId, name: "Name", type: "text", rect: [100, 600, 250, 620] }),
          ),
        ),
    );
    await flush(100);

    const field = within(pageEl()).getByRole("textbox", { name: "Name" });

    fireEvent.change(field, { target: { value: "Jane" } });
    fireEvent.blur(field);
    await flush();

    expect(viewer.doc()!.formValues.Name).toBe("Jane");
    expect(document.querySelector(".ndv-ribbon")).toBeNull();
  });
});
