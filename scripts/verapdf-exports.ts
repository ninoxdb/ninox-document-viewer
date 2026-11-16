/**
 * Dev-only: writes the synthetic PDF/A validation exports and, optionally, PDF/A exports of the
 * sample documents, then validates them with veraPDF via scripts/verapdf.sh.
 *
 * Run from the repo root: `node scripts/verapdf-exports.ts [--samples]`
 * (Node 24 strips the types; the exporter is loaded through Vite so its extensionless imports
 * resolve.) Output goes to .tools/verapdf-out (gitignored).
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { PDFDocument } from "@cantoo/pdf-lib";
import { createServer, createServerModuleRunner } from "vite";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = resolve(ROOT, ".tools/verapdf-out");
const SAMPLES = ["text.pdf", "form.pdf", "annotated.pdf"];
const SAMPLE_FLAVOURS = ["PDF/A-1b", "PDF/A-2b", "PDF/A-3b"];

const server = await createServer({
  root: ROOT,
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, ws: false },
});
const runner = createServerModuleRunner(server.environments.ssr);
try {
  const { buildPdf } = await runner.import("/src/lib/export/index.ts");
  const { nodeFontProvider } = await runner.import("/tests/fixtures/export/fonts.ts");
  const { validationCases } = await runner.import("/tests/fixtures/export/validationSuite.ts");
  const factories = await runner.import("/tests/fixtures/factories.ts");

  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const files: { path: string; flavour: string }[] = [];

  for (const testCase of await validationCases()) {
    const { bytes, warnings } = await buildPdf(
      testCase.model,
      testCase.sources,
      testCase.options,
      nodeFontProvider(),
    );
    const path = resolve(OUT, `${testCase.name}.pdf`);
    writeFileSync(path, bytes);
    files.push({ path, flavour: flavourOf(testCase.options.version) });
    report(testCase.name, warnings);
  }

  if (process.argv.includes("--samples")) {
    for (const sample of SAMPLES) {
      const bytes = new Uint8Array(readFileSync(resolve(ROOT, "samples/documents", sample)));
      const pageCount = (await PDFDocument.load(bytes)).getPageCount();
      const model = factories.makeModel({
        name: sample,
        pages: Array.from({ length: pageCount }, (_, index) =>
          factories.makePage({
            id: `p${index}`,
            source: { kind: "pdf", sourceKey: "main", index },
          }),
        ),
      });
      const sources = new Map([["main", factories.makeSource(bytes, { name: sample })]]);
      for (const version of SAMPLE_FLAVOURS) {
        const options = factories.makeExportOptions({
          version,
          pageIndices: model.pages.map((_: unknown, i: number) => i),
        });
        const { bytes: out, warnings } = await buildPdf(
          model,
          sources,
          options,
          nodeFontProvider(),
        );
        const name = `sample-${basename(sample, ".pdf")}-${flavourOf(version)}`;
        const path = resolve(OUT, `${name}.pdf`);
        writeFileSync(path, out);
        files.push({ path, flavour: flavourOf(version) });
        report(name, warnings);
      }
    }
  }

  let failed = false;
  for (const flavour of ["1b", "2b", "3b"]) {
    const group = files.filter((f) => f.flavour === flavour).map((f) => f.path);
    if (group.length === 0) continue;
    const result = spawnSync(resolve(ROOT, "scripts/verapdf.sh"), ["-f", flavour, "-v", ...group], {
      stdio: "inherit",
    });
    failed ||= result.status !== 0;
  }
  process.exitCode = failed ? 1 : 0;
} finally {
  await runner.close();
  await server.close();
}

function flavourOf(version: string): string {
  return version.replace("PDF/A-", "").toLowerCase();
}

function report(name: string, warnings: { code: string; message: string }[]): void {
  const codes = warnings.map((w) => w.code);
  console.log(`${name}: ${codes.length === 0 ? "no warnings" : codes.join(", ")}`);
}
