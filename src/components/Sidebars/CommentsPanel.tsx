import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ListFilter,
  MessageSquare,
  RotateCcw,
  Send,
  Trash2,
} from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { mentionQuery, mentionsName, splitMentions } from "../../lib/annotations/mentions";
import { canEdit } from "../../lib/annotations/ownership";
import { createId } from "../../lib/model/id";
import {
  addReply,
  deleteAnnotations,
  setStatus,
  updateAnnotation,
} from "../../lib/model/mutations";
import type { Annotation } from "../../lib/model/types";
import type { CommentsFilter } from "../../lib/storage/settings";
import { commitDelete, selectDoc } from "../../state/store";
import { isAppShortcut } from "../Chrome/documentActions";
import { useViewer, useViewerState } from "../context";
import { annotationLabel } from "../toolLabel";
import { Dialog, Field, FilterButton, IconButton, Segmented } from "../ui/ui";

/** Text with the mentions of known users highlighted. */
function MentionText({ text }: { text: string }) {
  const { users } = useViewer();
  const parts = splitMentions(
    text,
    users.map((u) => u.name),
  );
  return <>{parts.map((part, i) => (i % 2 === 1 ? <mark key={i}>{part}</mark> : part))}</>;
}

/**
 * `@` user picker for a text field: tracks the query before the caret and inserts the chosen
 * `@<name> `. `commitDraft` stores the typed text before Save, Print or Open act on the document.
 * Returns props for the field and the list to render below it.
 */
function useMentionPicker(
  value: string,
  setValue: (value: string) => void,
  field: React.RefObject<HTMLTextAreaElement | HTMLInputElement | null>,
  commitDraft?: () => void,
) {
  const { users, t } = useViewer();
  const listId = useId();
  const [query, setQuery] = useState<{ start: number; end: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const caret = useRef<number | null>(null);
  const needle = query?.query.toLowerCase();
  const options =
    needle === undefined ? [] : users.filter((u) => u.name.toLowerCase().includes(needle));
  const open = options.length > 0;

  // The inserted name moves the caret to its end, also when the mention is not at the end.
  useLayoutEffect(() => {
    if (caret.current === null) return;
    field.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  const track = (el: HTMLTextAreaElement | HTMLInputElement) => {
    const end = el.selectionStart ?? el.value.length;
    const found = mentionQuery(el.value, end);
    setQuery(found && { ...found, end });
    setActive(0);
  };

  const insert = (name: string) => {
    if (!query) return;
    const mention = `@${name} `;
    setValue(value.slice(0, query.start) + mention + value.slice(query.end));
    caret.current = query.start + mention.length;
    setQuery(null);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (isAppShortcut(e)) return commitDraft?.();
    // Viewer shortcuts (Delete, arrows, Escape) must not act while typing.
    e.stopPropagation();
    if (!open) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + step + options.length) % options.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      insert(options[Math.min(active, options.length - 1)].name);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setQuery(null);
    }
  };

  const fieldProps = {
    "aria-autocomplete": "list" as const,
    "aria-controls": open ? listId : undefined,
    "aria-activedescendant": open ? `${listId}-${active}` : undefined,
    onKeyDown,
  };
  const list: ReactNode = open && (
    <ul id={listId} role="listbox" aria-label={t("mentionPicker")} className="ndv-mention-list">
      {options.map((u, i) => (
        <li
          key={u.id}
          id={`${listId}-${i}`}
          role="option"
          aria-selected={i === active}
          // Keeps the focus (and the draft) in the text field.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => insert(u.name)}
        >
          {u.name}
        </li>
      ))}
    </ul>
  );
  return { track, fieldProps, list };
}

/** Panel mode for the cards: not remembered, every panel starts in "auto". */
type ExpandMode = "collapsed" | "expanded" | "auto";

/** Characters of the marked text shown on a collapsed card. */
const QUOTE_LENGTH = 40;

function CommentCard({
  annotation: a,
  pageNumber,
  selected,
  mode,
  manual,
  onToggle,
}: {
  annotation: Annotation;
  pageNumber: number;
  selected: boolean;
  mode: ExpandMode;
  /** The user's own expand (true) or collapse (false) of this card; undefined: none. */
  manual: boolean | undefined;
  onToggle: (expanded: boolean) => void;
}) {
  const { store, runtime, controller, t, locale, readOnly } = useViewer();
  const [reply, setReply] = useState("");
  // null shows the stored text; a string is an edit in progress.
  const [draft, setDraft] = useState<string | null>(null);
  // The change waiting for the answered-comment confirmation (null: not asking).
  const [asking, setAsking] = useState<string | null>(null);
  const contents = draft ?? a.contents;
  const ref = useRef<HTMLTextAreaElement>(null);
  const replyRef = useRef<HTMLInputElement>(null);
  const chevron = useRef<HTMLButtonElement>(null);
  const author = useViewerState((s) => s.settings.author);
  const identity = useViewerState((s) => s.identity);
  const state = store.getState;
  const done = a.status === "completed";
  const textReadOnly = readOnly || a.locked;
  const askBeforeEdit = !textReadOnly && a.replies.length > 0;
  // Focus anywhere in the card but its chevron: the user is working in the card. The chevron is
  // left out so collapsing by keyboard works; it stays mounted, so the focus is never lost.
  const [focused, setFocused] = useState(false);
  const empty = a.contents === "" && !draft && a.replies.length === 0;
  // Selection, then focus, then manual toggle, then mode. An empty card collapses once it is
  // left (no selection, no focus), except in Expand all.
  const expanded =
    selected || focused || ((manual ?? mode !== "collapsed") && (mode === "expanded" || !empty));
  const markup =
    a.type === "highlight" ||
    a.type === "underline" ||
    a.type === "strikeout" ||
    a.type === "squiggly";

  /** Applies a text change unless the answered-comment confirmation must come first. */
  const changeText = (value: string): boolean => {
    if (askBeforeEdit && !runtime.confirmedEdits.has(a.id)) {
      setAsking(value);
      return false;
    }
    setDraft(value);
    store.setState({
      commentDraft: value === a.contents ? null : { id: a.id, commit: () => storeText(value) },
    });
    return true;
  };
  const storeText = (text: string) => {
    store.setState({ commentDraft: null });
    if (text !== a.contents) {
      state().commit((d) =>
        updateAnnotation(d, a.id, (x) => ({ ...x, contents: text }), new Date().toISOString()),
      );
    }
    setDraft(null);
  };
  const saveContents = () => {
    if (draft !== null) storeText(draft);
  };
  // A field removed while typing (panel closed) gets no blur event.
  useEffect(
    () => () => {
      const pending = store.getState().commentDraft;
      if (pending?.id === a.id) pending.commit();
    },
    [store, a.id],
  );
  const textMentions = useMentionPicker(contents, changeText, ref, saveContents);
  const replyMentions = useMentionPicker(reply, setReply, replyRef);

  useEffect(() => {
    if (selected && (a.type === "note" || a.type === "caret") && a.contents === "")
      ref.current?.focus();
  }, [selected, a.type, a.contents]);

  const sendReply = () => {
    if (reply.trim() === "") return;
    const id = createId();
    runtime.ownItemIds.add(id);
    state().commit((d) =>
      addReply(d, a.id, {
        id,
        author,
        ...(identity.authorId ? { authorId: identity.authorId } : {}),
        contents: reply.trim(),
        createdAt: new Date().toISOString(),
      }),
    );
    setReply("");
  };

  const selectHere = () => {
    if (selected) return;
    state().select({ kind: "annotation", ids: [a.id] });
    controller.goToPage(pageNumber - 1, "smooth");
  };

  return (
    <li
      className="ndv-comment"
      data-selected={selected || undefined}
      data-done={done || undefined}
      data-collapsed={!expanded || undefined}
      onClick={selectHere}
      onFocus={(e) => setFocused(!chevron.current?.contains(e.target))}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      }}
    >
      <header className="ndv-comment-header">
        <button
          ref={chevron}
          type="button"
          className="ndv-btn ndv-comment-chevron"
          aria-label={expanded ? t("collapse") : t("expand")}
          data-tooltip={expanded ? t("collapse") : t("expand")}
          aria-expanded={expanded}
          // The selected card stays expanded.
          aria-disabled={selected || undefined}
          // A mouse click must not steal focus first: that would collapse a card held open by focus before the click lands.
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            if (selected) return;
            onToggle(!expanded);
            if (!expanded) selectHere();
          }}
        >
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        {/* Not a button: a click here bubbles to the card and selects it. */}
        <div className="ndv-comment-summary">
          <span className="ndv-comment-swatch" style={{ background: a.color }} aria-hidden="true" />
          <span className="ndv-comment-type">{t(annotationLabel(a))}</span>
          <span className="ndv-comment-author" data-tooltip={a.author} data-tooltip-overflow>
            {a.author}
          </span>
          <span className="ndv-comment-meta">
            {t("page")} {pageNumber} ·{" "}
            {new Date(a.modifiedAt).toLocaleString(locale, {
              dateStyle: "short",
              timeStyle: "short",
            })}
            {!expanded &&
              a.replies.length > 0 &&
              ` · ${t("replyCount", { count: a.replies.length })}`}
          </span>
          {!expanded && markup && a.text && (
            <span className="ndv-comment-excerpt">
              {a.text.length > QUOTE_LENGTH
                ? `${a.text.slice(0, QUOTE_LENGTH).trimEnd()}…`
                : a.text}
            </span>
          )}
        </div>
        {expanded && (
          <>
            <IconButton
              label={done ? t("markOpen") : t("markDone")}
              icon={done ? <RotateCcw size={14} /> : <Check size={14} />}
              pressed={done}
              disabled={readOnly}
              onClick={() =>
                state().commit((d) =>
                  setStatus(d, a.id, done ? "none" : "completed", new Date().toISOString()),
                )
              }
            />
            <IconButton
              label={t("delete")}
              icon={<Trash2 size={14} />}
              disabled={readOnly || !canEdit(a, identity)}
              onClick={() =>
                void commitDelete(
                  store,
                  (d) => deleteAnnotations(d, [a.id]),
                  t("annotationDeleted"),
                )
              }
            />
          </>
        )}
      </header>
      {expanded && (
        <div className="ndv-comment-body">
          {markup && a.text && <blockquote className="ndv-comment-quote">{a.text}</blockquote>}
          {textReadOnly ? (
            // Not a textarea, so mentions can be highlighted.
            <div
              className="ndv-comment-text ndv-comment-text-readonly"
              role="textbox"
              aria-label={t("addComment")}
              aria-readonly="true"
              aria-multiline="true"
            >
              <MentionText text={contents} />
            </div>
          ) : (
            <>
              <textarea
                ref={ref}
                className="ndv-comment-text"
                aria-label={t("addComment")}
                placeholder={t("addComment")}
                value={contents}
                rows={Math.min(6, Math.max(1, contents.split("\n").length))}
                onChange={(e) => {
                  if (changeText(e.target.value)) textMentions.track(e.target);
                }}
                onBlur={saveContents}
                {...textMentions.fieldProps}
              />
              {textMentions.list}
            </>
          )}
          {a.replies.length > 0 && (
            <ul className="ndv-replies">
              {a.replies.map((r) => (
                <li key={r.id}>
                  <strong>{r.author}</strong>{" "}
                  <small>
                    {new Date(r.createdAt).toLocaleString(locale, {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </small>
                  <p>
                    <MentionText text={r.contents} />
                  </p>
                </li>
              ))}
            </ul>
          )}
          {selected && !readOnly && (
            <>
              <form
                className="ndv-reply-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  sendReply();
                }}
              >
                <input
                  ref={replyRef}
                  aria-label={t("reply")}
                  placeholder={t("replyPlaceholder")}
                  value={reply}
                  onChange={(e) => {
                    setReply(e.target.value);
                    replyMentions.track(e.target);
                  }}
                  {...replyMentions.fieldProps}
                />
                <IconButton
                  label={t("reply")}
                  icon={<Send size={14} />}
                  disabled={reply.trim() === ""}
                  onClick={sendReply}
                />
              </form>
              {replyMentions.list}
            </>
          )}
        </div>
      )}
      {askBeforeEdit && (
        <Dialog
          title={t("editAnsweredTitle")}
          open={asking !== null}
          onClose={() => setAsking(null)}
          footer={
            <>
              <button type="button" className="ndv-button" onClick={() => setAsking(null)}>
                {t("cancel")}
              </button>
              <button
                type="button"
                className="ndv-button ndv-button-primary"
                onClick={() => {
                  runtime.confirmedEdits.add(a.id);
                  if (asking !== null) changeText(asking);
                  setAsking(null);
                  // Back in the field, the usual save-on-blur keeps the draft.
                  requestAnimationFrame(() => ref.current?.focus());
                }}
              >
                {t("editAnyway")}
              </button>
            </>
          }
        >
          <p>{t("editAnsweredText")}</p>
        </Dialog>
      )}
    </li>
  );
}

/**
 * Asks for the name shown on comments while there is none (#120). Saving it also names what the
 * user created before in this viewer.
 */
function NameForm({ onLeave }: { onLeave: () => void }) {
  const { store, runtime, t } = useViewer();
  const [name, setName] = useState("");
  const hintId = useId();
  const author = name.trim();
  return (
    <form
      className="ndv-form-grid ndv-name-form"
      // Viewer shortcuts and an unfinished polygon (Enter, Escape) must not act while typing;
      // app-level commands (Ctrl/Cmd+S, P, F, O) still work.
      onKeyDown={(e) => {
        if (!(e.ctrlKey || e.metaKey) || e.key === "Enter") e.stopPropagation();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        onLeave();
        store.getState().updateSettings({ author });
        store.getState().nameItems(runtime.ownItemIds, author);
      }}
    >
      <Field label={t("authorName")}>
        <input
          value={name}
          maxLength={100}
          autoComplete="name"
          aria-describedby={hintId}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <span id={hintId} className="ndv-field-hint">
        {t("authorNameHint")}
      </span>
      <div className="ndv-field-row">
        <button
          type="button"
          className="ndv-button"
          onClick={() => {
            onLeave();
            store.getState().updateSettings({ nameDeclined: true });
          }}
        >
          {t("notNow")}
        </button>
        <button type="submit" className="ndv-button ndv-button-primary" disabled={!author}>
          {t("save")}
        </button>
      </div>
    </form>
  );
}

/** All annotations as a comment thread list with replies, done state and mention filter. */
export function CommentsPanel() {
  const { store, t, authorLocked, readOnly } = useViewer();
  const panel = useRef<HTMLDivElement>(null);
  const doc = useViewerState(selectDoc);
  const selection = useViewerState((s) => s.selection);
  const filter = useViewerState((s) => s.settings.commentsFilter);
  const me = useViewerState((s) => s.settings.author);
  const nameDeclined = useViewerState((s) => s.settings.nameDeclined);
  const listFilters = useViewerState((s) => s.listFilters);
  const [mode, setMode] = useState<ExpandMode>("auto");
  const [manual, setManual] = useState<ReadonlyMap<string, boolean>>(new Map());
  if (!doc) return null;
  const pageIndex = new Map(doc.pages.map((p, i) => [p.id, i]));
  const shown = (a: Annotation) =>
    filter === "all" ||
    (filter === "open"
      ? a.status !== "completed"
      : mentionsName(a.contents, me) || a.replies.some((r) => mentionsName(r.contents, me)));
  // L2-13: the thread's own author; a missing or empty one is the bucket "".
  const authorOf = (a: Annotation) => a.author ?? "";
  const { commentTypes, commentAuthors } = listFilters;
  const candidates = doc.annotations.filter((a) => pageIndex.has(a.pageId) && shown(a));
  const items = candidates
    .filter(
      (a) => !commentTypes.includes(annotationLabel(a)) && !commentAuthors.includes(authorOf(a)),
    )
    .sort((a, b) => pageIndex.get(a.pageId)! - pageIndex.get(b.pageId)! || b.rect[3] - a.rect[3]);
  const setFilters = (patch: Partial<typeof listFilters>) =>
    store.setState({ listFilters: { ...store.getState().listFilters, ...patch } });
  return (
    <div
      ref={panel}
      className="ndv-comments-panel"
      role="group"
      aria-label={t("comments")}
      tabIndex={-1}
    >
      {!readOnly && !authorLocked && !nameDeclined && me.trim() === "" && (
        // The form unmounts with the focused button, so the focus moves to the panel first.
        <NameForm onLeave={() => panel.current?.focus()} />
      )}
      <div className="ndv-comments-toolbar">
        <Segmented<CommentsFilter>
          label={t("comments")}
          value={filter}
          options={[
            { value: "all", label: t("filterAll") },
            { value: "open", label: t("filterOpen") },
            { value: "mentions", label: t("filterMentions") },
          ]}
          onChange={(commentsFilter) => store.getState().updateSettings({ commentsFilter })}
        />
        <FilterButton
          label={t("filter")}
          icon={<ListFilter size={16} />}
          selectAllLabel={t("selectAll")}
          sections={[
            {
              title: t("types"),
              items: [...new Set(doc.annotations.map(annotationLabel))].map((key) => ({
                value: key,
                label: t(key),
              })),
              excluded: commentTypes,
              onChange: (next) => setFilters({ commentTypes: next }),
            },
            {
              title: t("authors"),
              items: [...new Set(doc.annotations.map(authorOf))].map((author) => ({
                value: author,
                label: author || t("author"),
              })),
              excluded: commentAuthors,
              onChange: (next) => setFilters({ commentAuthors: next }),
            },
          ]}
        />
        <div className="ndv-comments-mode">
          {/* The radiogroup carries the same name, so this visible label stays out of the a11y tree. */}
          <span className="ndv-field-label" aria-hidden="true">
            {t("cards")}
          </span>
          <Segmented<ExpandMode>
            label={t("cards")}
            value={mode}
            options={[
              { value: "collapsed", label: t("collapseAll"), icon: <ChevronsDownUp size={14} /> },
              { value: "expanded", label: t("expandAll"), icon: <ChevronsUpDown size={14} /> },
              { value: "auto", label: t("expandAuto"), tooltip: t("expandAutoHint") },
            ]}
            // Choosing a mode, also the active one, drops the manual toggles.
            onChange={(next) => {
              setMode(next);
              setManual(new Map());
            }}
          />
        </div>
      </div>
      {items.length === 0 ? (
        <p className="ndv-empty">
          <MessageSquare size={16} aria-hidden="true" />{" "}
          {t(candidates.length > 0 ? "noMatchingComments" : "noComments")}
        </p>
      ) : (
        <ul className="ndv-comment-list">
          {items.map((a) => (
            <CommentCard
              key={a.id}
              annotation={a}
              pageNumber={pageIndex.get(a.pageId)! + 1}
              selected={selection?.kind === "annotation" && selection.ids.includes(a.id)}
              mode={mode}
              manual={manual.get(a.id)}
              onToggle={(open) => setManual((m) => new Map(m).set(a.id, open))}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
