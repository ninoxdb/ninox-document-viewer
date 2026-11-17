// Copies the demo sample documents into public/ for the demo app (not committed there).
// The files come from `npm run samples` (scripts/demo/); the test fixtures are separate.
import { cpSync, mkdirSync, rmSync } from "node:fs";

rmSync("public/samples", { recursive: true, force: true });

mkdirSync("public/samples", { recursive: true });
cpSync("samples/documents", "public/samples", { recursive: true });
