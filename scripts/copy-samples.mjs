// Copies synthetic sample documents into public/ for the demo app (not committed there).
import { cpSync, mkdirSync, rmSync } from "node:fs";

rmSync("public/samples", { recursive: true, force: true });

mkdirSync("public/samples", { recursive: true });
for (const file of ["text.pdf", "form.pdf", "annotated.pdf"]) {
  cpSync(`samples/documents/${file}`, `public/samples/${file}`);
}
cpSync("tests/fixtures/documents/sample.docx", "public/samples/sample.docx");
cpSync("tests/fixtures/documents/sample.pptx", "public/samples/sample.pptx");
cpSync("tests/fixtures/documents/sample.xlsx", "public/samples/sample.xlsx");
cpSync("tests/fixtures/documents/encrypted.pdf", "public/samples/encrypted.pdf");
