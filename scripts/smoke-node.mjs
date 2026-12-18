// Imports the built package in plain Node.js, the way a consumer does: by package name, so the
// `exports` map and the files in dist are what is tested, not the sources. Run after
// `npm run build` (CI does). Exits with 1 on the first failure.
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const name = "@ninox/ninox-document-viewer";
const sample = new Uint8Array(
  await readFile(new URL("../samples/documents/text.pdf", import.meta.url)),
);

// "." — the viewer entry must at least load in Node (React stays a peer dependency).
const main = await import(name);
assert.equal(typeof main.parseXfdf, "function");
assert.equal(typeof main.NinoxDocumentViewer, "object");

// "./thumbnail"
const { renderThumbnail } = await import(`${name}/thumbnail`);
const thumbnail = await renderThumbnail(sample, { maxSize: 64 });
assert.equal(thumbnail?.mimeType, "image/jpeg");

// "./core": open, annotate, XFDF round trip, export, render.
const core = await import(`${name}/core`);
const doc = await core.openDocument(sample, { name: "text.pdf" });
try {
  const {
    matches: [hit],
    truncated,
  } = await doc.search("handbook");
  assert.ok(hit, "search finds text");
  assert.equal(truncated, false, "search reports whether it was capped");
  const pageId = doc.model.pages[hit.pageIndex].id;
  const who = { author: "Smoke test", authorId: "smoke" };
  let model = core.mutations.addAnnotations(doc.model, [
    core.create.textMarkup({ ...who, pageId, type: "highlight", quadPoints: hit.quadPoints }),
    core.create.note({ ...who, pageId, at: { x: 72, y: 700 }, contents: "Checked" }),
  ]);
  const xfdf = core.toXfdf(doc, model);
  const back = core.applyXfdf(doc, doc.model, xfdf);
  assert.deepEqual(back.model.annotations, model.annotations, "XFDF round trip");
  assert.equal(core.diff(doc.model, model).annotations.added.length, 2);
  model = back.model;
  const { bytes } = await core.exportPdf(doc, model);
  assert.equal(new TextDecoder().decode(bytes.subarray(0, 5)), "%PDF-");
  const page = await core.renderPage(doc, model, hit.pageIndex, { maxSize: 200 });
  assert.equal(page.mimeType, "image/jpeg");
  assert.equal(Math.max(page.width, page.height), 200);
} finally {
  await doc.close();
}
// "./core" with Office files: read-only text, search and outline.
for (const [file, term] of [
  ["newsletter.docx", "Larch Ridge"],
  ["season-plan.pptx", "Trips by month"],
  ["budget.xlsx", "Old Mill Trail"],
]) {
  const bytes = new Uint8Array(
    await readFile(new URL(`../samples/documents/${file}`, import.meta.url)),
  );
  const office = await core.openDocument(bytes, { name: file });
  assert.ok(office instanceof core.OfficeDocument, `${file} opens as an Office document`);
  assert.equal(office.kind, "office");
  assert.ok(
    office.sections.length > 0 && office.outline.length > 0,
    `${file} has text and outline`,
  );
  const {
    matches: [hit],
    truncated: officeTruncated,
  } = await office.search(term);
  assert.ok(hit && hit.section.title, `search finds "${term}" in ${file}`);
  assert.equal(officeTruncated, false);
  assert.throws(() => office.model, { code: "READ_ONLY" });
  await office.close();
}
console.log(
  `smoke test passed: ${name} ".", "./thumbnail" and "./core" (PDF and Office) load and work in Node.js`,
);
