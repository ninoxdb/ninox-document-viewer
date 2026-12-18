/** One occurrence of the search term. */
export interface SearchMatch {
  pageIndex: number;
  /** Offset of the match in the page text. */
  start: number;
  /** Offset just after the match. */
  end: number;
}

/** Options for {@link findMatches}. */
export interface SearchOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;

// toLowerCase keeps string length for practically all scripts, so match offsets stay valid.
function fold(text: string, caseSensitive: boolean): string {
  return caseSensitive ? text : text.toLowerCase();
}

/**
 * Finds all occurrences of a term in the text of each page.
 *
 * Whitespace in the term matches any run of whitespace in the text, because
 * PDF text often contains line breaks or double spaces where the user typed one.
 *
 * @param pageTexts - Plain text per page.
 * @param term - Search term; blank terms find nothing.
 * @param options - Case and whole-word matching.
 * @param limit - Stop after this many matches; default all.
 * @returns Matches in document order.
 */
export function findMatches(
  pageTexts: readonly string[],
  term: string,
  options: SearchOptions,
  limit = Infinity,
): SearchMatch[] {
  const trimmed = term.trim();
  if (trimmed === "") return [];
  const pattern = trimmed
    .split(/\s+/)
    .map((word) => fold(word, options.caseSensitive).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("\\s+");
  const regex = new RegExp(pattern, "gu");
  const matches: SearchMatch[] = [];
  for (let pageIndex = 0; pageIndex < pageTexts.length && matches.length < limit; pageIndex++) {
    const text = pageTexts[pageIndex];
    const haystack = fold(text, options.caseSensitive);
    for (const m of haystack.matchAll(regex)) {
      if (matches.length >= limit) break;
      const start = m.index;
      const end = start + m[0].length;
      if (options.wholeWord) {
        const before = text[start - 1];
        const after = text[end];
        if ((before && WORD_CHAR.test(before)) || (after && WORD_CHAR.test(after))) continue;
      }
      matches.push({ pageIndex, start, end });
    }
  }
  return matches;
}

/**
 * Cuts a short excerpt around a match for the results list.
 *
 * @param text - Page text.
 * @param match - The match.
 * @param context - Characters to show on each side.
 * @returns Text before, the match itself, and text after.
 */
export function excerpt(
  text: string,
  match: Pick<SearchMatch, "start" | "end">,
  context = 30,
): { before: string; hit: string; after: string } {
  const from = Math.max(0, match.start - context);
  const to = Math.min(text.length, match.end + context);
  const squash = (s: string) => s.replace(/\s+/g, " ");
  return {
    before: (from > 0 ? "…" : "") + squash(text.slice(from, match.start)),
    hit: squash(text.slice(match.start, match.end)),
    after: squash(text.slice(match.end, to)) + (to < text.length ? "…" : ""),
  };
}
