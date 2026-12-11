/** AC7: `authorId` on new comments and replies, kept through `exportAnnotatedPdf()` and reopen. */
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { USERS } from "../../../tests/fixtures/twoUsers";
import { addCommentViaUi, flush, makePdf, renderViewer } from "../../test/renderViewer";

/** Renders a blank PDF as Anna and adds a comment with one reply through the UI. */
async function commentWithReplyAsAnna() {
  const viewer = await renderViewer({
    file: { bytes: await makePdf(), name: "doc.pdf" },
    author: USERS.anna.name,
    authorId: USERS.anna.id,
  });
  await addCommentViaUi();
  viewer.store.getState().openRightTab("comments");
  await flush();
  fireEvent.change(screen.getByRole("textbox", { name: "Reply" }), {
    target: { value: "A reply from Anna" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Reply" }));
  await flush();
  return viewer;
}

/** Text value of a `/NdvAuthorId` entry of every annotation dict on page 1, keyed by `/NM`. */
async function authorIdsInPdf(bytes: Uint8Array): Promise<Record<string, string | undefined>> {
  const doc = await PDFDocument.load(bytes);
  const result: Record<string, string | undefined> = {};
  for (const ref of doc.getPage(0).node.Annots()?.asArray() ?? []) {
    const dict = doc.context.lookup(ref, PDFDict);
    const name = dict.lookupMaybe(PDFName.of("NM"), PDFString, PDFHexString)?.decodeText();
    const id = dict.lookupMaybe(PDFName.of("NdvAuthorId"), PDFString, PDFHexString)?.decodeText();
    if (name) result[name] = id;
  }
  return result;
}

describe("NinoxDocumentViewer author id", { timeout: 30000 }, () => {
  it("stores the viewer's author id on a new comment and its reply", async () => {
    const viewer = await commentWithReplyAsAnna();

    const [comment] = viewer.doc()!.annotations;

    expect(comment.replies).toHaveLength(1);
    expect(comment.authorId).toBe(USERS.anna.id);
    expect(comment.replies[0].authorId).toBe(USERS.anna.id);
  });

  it("stores no author id when the host passes none", async () => {
    const viewer = await renderViewer({
      file: { bytes: await makePdf(), name: "doc.pdf" },
      author: USERS.anna.name,
    });
    await addCommentViaUi();

    expect(viewer.doc()!.annotations[0].authorId).toBeUndefined();
  });

  it("writes the author id as /NdvAuthorId on the annotation and its reply", async () => {
    const viewer = await commentWithReplyAsAnna();
    const [comment] = viewer.doc()!.annotations;

    const ids = await authorIdsInPdf(await viewer.handle.exportAnnotatedPdf());

    expect(ids[comment.id]).toBe(USERS.anna.id);
    expect(ids[comment.replies[0].id]).toBe(USERS.anna.id);
  });

  it("keeps the author ids of annotations and replies after exportAnnotatedPdf and reopening", async () => {
    const first = await commentWithReplyAsAnna();
    const bytes = await first.handle.exportAnnotatedPdf();
    first.unmount();

    const reopened = await renderViewer({ file: { bytes, name: "doc.pdf" } });
    const [comment] = reopened.doc()!.annotations;

    expect(comment.author).toBe(USERS.anna.name);
    expect(comment.authorId).toBe(USERS.anna.id);
    expect(comment.replies.map((r) => r.authorId)).toEqual([USERS.anna.id]);
  });
});
