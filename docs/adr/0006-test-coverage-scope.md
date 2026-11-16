# 0006 — Unit coverage scope

- Status: accepted
- Date: 2026-10-22

## Context

AGENTS.md requires 100 % function coverage and ≥ 90 % line/branch coverage. Much of the viewer is browser-only
code: canvas rendering through pdf.js, pointer gestures, IndexedDB-backed persistence in the real browser,
printing, file pickers, DOCX rasterization through SVG `foreignObject`. jsdom implements none of these
faithfully, so unit tests for them would mostly test mocks.

## Decision

- Unit coverage (Vitest, thresholds enforced in `vitest.config.ts`) applies to `src/lib/**` and `src/state/**`:
  all pure logic — geometry, model mutations, history, search, page ranges, XFDF, annotation import, PDF export,
  PDF/A, encryption, DOCX geometry and snapshot logic, settings and library validation, the state store.
- Files named `*.browser.ts` hold code that only works in a real browser (pdf.js worker setup, rasterization,
  file download and print, image decoding, font fetching). They are excluded from unit coverage and covered by
  Playwright end-to-end tests in Chromium, Firefox and WebKit.
- React components in `src/components/**` are covered by the end-to-end suite (every user flow, plus axe checks)
  rather than by component unit tests.

## Consequences

- New browser-only code must go into a `*.browser.ts` file and be exercised by an E2E spec; everything else needs unit tests.
- The thresholds are a hard CI gate for the logic layer; UI regressions are caught by E2E.

## Alternatives considered

- **Component tests with Testing Library in jsdom:** possible for simple panels, but the core interactions (drawing, text selection, canvas) can't run there. May be added for form-like panels later.
- **Vitest browser mode:** would allow real-browser unit tests; more setup and slower. Reconsider if E2E runtime grows too large.
