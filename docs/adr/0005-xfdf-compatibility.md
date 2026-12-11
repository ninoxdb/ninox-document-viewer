# 0005 — XFDF compatibility with existing host data

- Status: accepted
- Date: 2026-10-22

## Context

The host stores annotations as XFDF next to the PDF, written by the previous commercial viewer. Existing data must load,
and files saved by the new viewer should stay readable by other XFDF readers.

## Decision

- `parseXfdf` reads the stored XFDF: all common annotation elements, `coords`, `inklist/gesture`, `vertices`, line endings, `defaultappearance`/`defaultstyle`, `imagedata` stamps, replies (`inreplyto`), review state annotations, `<fields>` values, and the XFDF command format (`<add>`, `<modify>`, `<delete>`).
- `serializeXfdf` writes the same element and attribute names. Properties XFDF can't express exactly (ink and custom text stamps, signature flag, millisecond timestamps, colour case, …) are stored as JSON under an `ndv-data` key inside the `<trn-custom-data>` element of the stored format, which readers that do not know the key keep when they re-save.
- Round trip `parseXfdf(serializeXfdf(model))` is exact for every annotation type (property-based tests) and for the provided host sample.

## Consequences

- Old data opens without migration. Other XFDF readers show ink and custom text stamps without an image (they ignore our custom data) until the stamp is re-rendered to a PNG.
- Unknown elements (caret, redact, file attachment) are skipped with a warning instead of failing the import.

## Alternatives considered

- **Own JSON format:** simpler, but would need a migration of all stored annotations and drop compatibility with other XFDF readers.
- **Storing annotations only inside the PDF:** The host keeps the original PDF immutable and the annotations separate; XFDF matches that.
