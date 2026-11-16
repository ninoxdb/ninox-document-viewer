import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const SAMPLE_PPTX = resolve(import.meta.dirname, "../documents/sample.pptx");

/** Reads the synthetic three-slide fixture produced by `scripts/make-pptx-fixture.ts`. */
export function loadSamplePptx(): Uint8Array {
  return new Uint8Array(readFileSync(SAMPLE_PPTX));
}
