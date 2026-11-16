# 0014 — UI languages

- Status: accepted
- Date: 2026-10-23

## Context

The UI was available in German and English, kept in one file with a hard-coded `"de" | "en"` type that was repeated
in the settings schema, the `locale` prop, the settings dialog and the XLSX number formatter. Product needs American
and British English, Spanish, French and Italian now, and more languages later. English was inconsistent: US spelling and US
Excel dates, but British date formatting elsewhere. Count messages had no plural forms ("1 pages"), and the browser
language was detected by checking whether _any_ preferred language was German.

## Decision

- **Languages** are BCP 47 tags with a region: `en-US`, `en-GB`, `de-DE`, `es-ES`, `fr-FR`, `it-IT`
  (`LOCALE_TAGS` in `src/lib/i18n/locales.ts`). The region also selects date and number formats. The settings schema, the language
  picker and the XLSX locale tables are derived from this list, so a new tag fails to compile until every table has
  an entry.
- **Catalogs** live in `src/lib/i18n/messages/`, one file per language. `en-US.ts` is the source and defines the
  message keys. Full catalogs are typed so that a missing key, or a plural message translated as a plain string, is
  a type error. `en-GB.ts` contains only the messages spelled differently and is merged over `en-US`.
  `catalogs.test.ts` checks every catalog for empty texts and for the same `{placeholders}` as the source.
- **Plurals:** a message can be `{ one, other, … }` keyed by CLDR plural category. The translator picks the form
  for `params.count` with `Intl.PluralRules` and falls back to `other`. Call sites are unchanged.
- **Negotiation** (`resolveLocale`), in this order:
  1. The language the user picked in the settings (stored, per browser).
  2. The host's `locale` prop.
  3. `navigator.languages`, in order.
  4. `en-US`.

  Each tag is matched exactly first, then by language: `en-GB/IE/AU/NZ/IN/ZA` → `en-GB`, other English →
  `en-US`, `de-*` → `de-DE`, `es-*` → `es-ES`, `fr-*` → `fr-FR`, `it-*` → `it-IT`.

- **Host API change:** the `locale` prop accepts any BCP 47 tag and is a default, no longer a force. The user's
  choice in the settings wins.
- **Migration:** stored `"de"` becomes `de-DE` and stored `"en"` becomes `en-US`. Unknown values fall back to
  automatic.
- All catalogs are bundled statically, about 20 KB gzipped together.

## Consequences

- Adding a language means: a catalog file, an entry in `LOCALE_TAGS` and `LOCALE_LABELS`, and entries in the XLSX
  tables (`numberFormat.ts`, `html.ts`). The compiler points out each one.
- The Spanish, French and Italian catalogs were drafted without native review. The catalog test guards structure, not
  wording.
- Users whose browser lists English before German now get English. Before, any German entry won.
- A host that relied on `locale` to force the language no longer overrides a user who has picked one.
- English dates outside XLSX use US format unless English (UK) is chosen or detected.

## Alternatives considered

| Option                            | Why not                                                                                            |
| --------------------------------- | -------------------------------------------------------------------------------------------------- |
| i18next or FormatJS               | New runtime dependency for features not needed yet (ICU select, nesting, lazy namespaces).         |
| JSON catalogs for a TMS           | No translation management system in use yet; TS catalogs give compile-time key and plural checks.  |
| Lazy-load catalogs per language   | Saves little at five languages and makes the translator asynchronous; revisit when the list grows. |
| Keep the host `locale` as a force | Users could not change the language in the host, which the product wants.                          |
