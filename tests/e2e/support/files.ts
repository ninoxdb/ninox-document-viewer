import { resolve } from "node:path";
import { FIXTURE_FILES, GENERATED_DIR } from "../../fixtures/e2e/generate";

const COMMITTED_DIR = resolve(import.meta.dirname, "../../fixtures/documents");

/** Absolute paths of the documents the specs open. */
export const files = {
  text: resolve(GENERATED_DIR, FIXTURE_FILES.text),
  annotated: resolve(GENERATED_DIR, FIXTURE_FILES.annotated),
  form: resolve(GENERATED_DIR, FIXTURE_FILES.form),
  attachment: resolve(GENERATED_DIR, FIXTURE_FILES.attachment),
  layers: resolve(GENERATED_DIR, FIXTURE_FILES.layers),
  dxf: resolve(GENERATED_DIR, FIXTURE_FILES.dxf),
  dwg: resolve(GENERATED_DIR, FIXTURE_FILES.dwg),
  image: resolve(GENERATED_DIR, FIXTURE_FILES.image),
  xfdf: resolve(GENERATED_DIR, FIXTURE_FILES.xfdf),
  markdown: resolve(GENERATED_DIR, FIXTURE_FILES.markdown),
  code: resolve(GENERATED_DIR, FIXTURE_FILES.code),
  unsupported: resolve(GENERATED_DIR, FIXTURE_FILES.unsupported),
  /** Committed fixture: 2 pages, RC4 128-bit, password {@link ENCRYPTED_PASSWORD}. */
  encrypted: resolve(COMMITTED_DIR, "encrypted.pdf"),
  /** Committed fixture: synthetic three-page Word document. */
  docx: resolve(COMMITTED_DIR, "sample.docx"),
  /** Committed fixture: synthetic three-slide presentation (picture, table, chart). */
  pptx: resolve(COMMITTED_DIR, "sample.pptx"),
  /** Committed fixture: synthetic workbook (formatted summary, 120-row log, hidden sheet). */
  xlsx: resolve(COMMITTED_DIR, "sample.xlsx"),
} as const;

/** Fixture-only password of `tests/fixtures/documents/encrypted.pdf`. */
export const ENCRYPTED_PASSWORD = "test";
