import { CaseSensitive, ChevronDown, ChevronUp, Loader2, Search, WholeWord, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useViewer, useViewerState } from "../context";
import { IconButton } from "../ui/ui";

/** Floating search field; highlights all matches and steps through them. */
export function SearchBar() {
  const { store, controller, t } = useViewer();
  const search = useViewerState((s) => s.search);
  const [term, setTerm] = useState(search.term);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (search.open) inputRef.current?.select();
  }, [search.open]);

  // Search while typing, debounced so long documents stay responsive.
  useEffect(() => {
    if (!search.open) return;
    const timer = setTimeout(() => void controller.search(term, search.options), 250);
    return () => clearTimeout(timer);
  }, [term, search.options, search.open, controller]);

  if (!search.open) return null;
  const close = () => store.getState().setSearch({ open: false, matches: [] });
  const toggle = (key: "caseSensitive" | "wholeWord") =>
    store.getState().setSearch({ options: { ...search.options, [key]: !search.options[key] } });

  return (
    <div className="nxdv-searchbar" role="search">
      <Search size={16} aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        aria-label={t("searchPlaceholder")}
        placeholder={t("searchPlaceholder")}
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") controller.stepMatch(e.shiftKey ? -1 : 1);
          if (e.key === "Escape") close();
          e.stopPropagation();
        }}
      />
      <span className="nxdv-search-count" aria-live="polite">
        {search.running || term !== search.term ? (
          <Loader2 size={14} className="nxdv-spin" />
        ) : term.trim() === "" ? (
          ""
        ) : search.matches.length === 0 ? (
          t("noMatches")
        ) : (
          t("matchCount", { active: search.active + 1, total: search.matches.length })
        )}
      </span>
      <IconButton
        className="nxdv-hide-mobile"
        label={t("matchCase")}
        icon={<CaseSensitive size={16} />}
        pressed={search.options.caseSensitive}
        onClick={() => toggle("caseSensitive")}
      />
      <IconButton
        className="nxdv-hide-mobile"
        label={t("wholeWords")}
        icon={<WholeWord size={16} />}
        pressed={search.options.wholeWord}
        onClick={() => toggle("wholeWord")}
      />
      <IconButton
        label={t("previousMatch")}
        icon={<ChevronUp size={16} />}
        disabled={search.matches.length === 0}
        onClick={() => controller.stepMatch(-1)}
      />
      <IconButton
        label={t("nextMatch")}
        icon={<ChevronDown size={16} />}
        disabled={search.matches.length === 0}
        onClick={() => controller.stepMatch(1)}
      />
      <IconButton label={t("close")} icon={<X size={16} />} onClick={close} />
    </div>
  );
}
