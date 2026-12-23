import {
  ChevronsDownUp,
  ChevronsUpDown,
  Code,
  Columns2,
  Eye,
  FileCode,
  Link2,
  Link2Off,
  ListOrdered,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { MarkdownView } from "../../lib/storage/settings";
import type { TextEditor } from "../../lib/text/editor.browser";
import { isHtmlFileName, languageLabel, supportsFolding } from "../../lib/text/languages";
import { StatusBar } from "../Chrome/StatusBar";
import {
  CloseButton,
  FullscreenButton,
  InfoButton,
  MainMenu,
  SaveButton,
  VersionsButton,
} from "../Chrome/MainMenu";
import { useViewer, useViewerState } from "../context";
import { IconButton, Segmented } from "../ui/ui";
import { PREVIEW_DEBOUNCE_MS, useDebouncedValue } from "./useDebouncedValue";
import { useScrollSync } from "./useScrollSync";

type TextModule = typeof import("../../lib/text");

const NO_SECTIONS: ReadonlySet<number> = new Set();

/**
 * Editor for text files with syntax highlighting, plus a rendered preview for Markdown and a
 * sandboxed preview for HTML pages.
 */
export function TextView() {
  const { runtime, controller, store, t, titleBar, readOnly, onSaveText } = useViewer();
  const fileName = useViewerState((s) => s.fileName);
  const zoom = useViewerState((s) => s.zoom);
  // User settings, so they carry over to the next file and the next session.
  const view = useViewerState((s) => s.settings.markdownView);
  const scrollSync = useViewerState((s) => s.settings.markdownScrollSync);
  const lineNumbers = useViewerState((s) => s.settings.textLineNumbers);
  // The viewer keys this view by file id, so every opened file starts with fresh state.
  const [file] = useState(() => runtime.textFile);
  const language = file?.language ?? "plaintext";
  const isMarkdown = language === "markdown";
  const isHtml = isHtmlFileName(fileName);
  const foldable = supportsFolding(language);
  const text = useViewerState((s) => s.text);
  // The host writes text back as UTF-8, so other encodings stay read-only there (LT12).
  const needsUtf8 = !!onSaveText && !!file && file.encoding !== "utf-8";
  // The store's flag is also on while comparing (LT18).
  const locked = useViewerState((s) => s.readOnly) || needsUtf8;
  const [render, setRender] = useState<TextModule | null>(null);
  const [editor, setEditor] = useState<TextEditor | null>(null);
  const [previewPane, setPreviewPane] = useState<HTMLDivElement | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(NO_SECTIONS);
  const [error, setError] = useState<string | null>(null);
  const sourceHostRef = useRef<HTMLDivElement>(null);
  const focusSectionRef = useRef<number | null>(null);
  // Values the editor is created with; later changes reach it through the effects below.
  const creationRef = useRef({ text, lineNumbers, t, locked });
  const savingRef = useRef(false);
  const hasPreview = isMarkdown || isHtml;
  // An HTML file starts in Source and its choice is not remembered: a hostile page can freeze the
  // tab while it renders, so the preview is always an explicit click (ADR 0017).
  const [htmlView, setHtmlView] = useState<MarkdownView>("source");
  const activeView = isHtml ? htmlView : view;
  const showSource = !hasPreview || activeView !== "preview";
  const showPreview = hasPreview && activeView !== "source";
  const isSplit = showSource && showPreview;

  useEffect(() => {
    let cancelled = false;
    void import("../../lib/text").then(
      (module) => !cancelled && setRender(module),
      (e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // The editor stays mounted (hidden in preview-only mode), so undo history and folds survive
  // switching views.
  useEffect(() => {
    const host = sourceHostRef.current;
    if (!host) return;
    let cancelled = false;
    let created: TextEditor | null = null;
    const {
      text: initialText,
      lineNumbers: showNumbers,
      t: translate,
      locked: initiallyLocked,
    } = creationRef.current;
    void import("../../lib/text/editor.browser")
      .then(({ createTextEditor }) =>
        createTextEditor(host, {
          text: initialText,
          language,
          lineNumbers: showNumbers,
          readOnly: initiallyLocked,
          label: translate("textEditor"),
          phrases: {
            "Fold line": translate("foldLine"),
            "Unfold line": translate("unfoldLine"),
            "folded code": translate("foldedCode"),
            unfold: translate("unfold"),
            "Folded lines": translate("foldedLines"),
            "Unfolded lines": translate("unfoldedLines"),
            to: translate("lineRangeTo"),
          },
          onChange: (next) =>
            store.setState((s) => ({ text: next, textDirty: next !== s.savedText })),
        }),
      )
      .then(
        (instance) => {
          if (cancelled) instance.destroy();
          else setEditor((created = instance));
        },
        (e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)),
      );
    return () => {
      cancelled = true;
      created?.destroy();
      setEditor(null);
    };
  }, [language, store]);

  useEffect(() => editor?.setLineNumbers(lineNumbers), [editor, lineNumbers]);
  useEffect(() => editor?.setReadOnly(locked), [editor, locked]);
  useEffect(() => editor?.measure(), [editor, zoom, showSource]);

  // Rendering waits for a pause in typing; a preview that just became visible shows the live text.
  const debounced = useDebouncedValue(text, PREVIEW_DEBOUNCE_MS, showPreview);
  const preview = useMemo(
    () =>
      render && isMarkdown && showPreview
        ? render.renderMarkdown(debounced, { sourceLines: true, foldable: true, collapsed })
        : "",
    [render, isMarkdown, showPreview, debounced, collapsed],
  );
  // Never from the live text: the sanitiser parses up to four times (ADR 0017). Null: too many tags.
  const srcdoc = useMemo(
    () =>
      render && isHtml && showPreview
        ? render.isHtmlPreviewable(debounced)
          ? render.buildHtmlPreviewDocument(debounced)
          : null
        : "",
    [render, isHtml, showPreview, debounced],
  );

  // Rendering replaces the preview's buttons; give focus back to the one the user toggled.
  useEffect(() => {
    const section = focusSectionRef.current;
    if (section === null || !previewPane) return;
    focusSectionRef.current = null;
    previewPane.querySelector<HTMLElement>(`button.ndv-fold[data-section="${section}"]`)?.focus();
  }, [preview, previewPane]);

  useScrollSync(isMarkdown && isSplit && scrollSync, editor, previewPane, preview);

  const toggleSection = (target: EventTarget) => {
    const button = (target as Element).closest<HTMLElement>("button.ndv-fold");
    if (!button) return;
    const section = Number(button.dataset.section);
    focusSectionRef.current = section;
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(section)) next.add(section);
      return next;
    });
  };

  // Acts on whichever panes are visible.
  const collapseAll = () => {
    if (showSource) editor?.foldAll();
    if (previewPane) {
      const sections = previewPane.querySelectorAll<HTMLElement>("section[data-section]");
      setCollapsed(new Set(Array.from(sections, (s) => Number(s.dataset.section))));
    }
  };

  const expandAll = () => {
    if (showSource) editor?.unfoldAll();
    if (showPreview) setCollapsed(NO_SECTIONS);
  };

  const save = async () => {
    try {
      await controller.saveText(text);
      store.setState((s) => ({ savedText: text, textDirty: s.text !== text }));
      return true;
    } catch (e) {
      store.getState().toast(e instanceof Error ? e.message : String(e), "error");
      return false;
    }
  };

  // "Save" in the host (LT13): the host writes the bytes back to the record; unchanged text writes nothing.
  const saveToHost = async () => {
    const { text: saving, savedText } = store.getState();
    if (!onSaveText || locked || savingRef.current) return false;
    if (saving === savedText) return true;
    savingRef.current = true;
    try {
      await onSaveText(controller.exportText());
      store.setState((s) => ({ savedText: saving, textDirty: s.text !== saving }));
      return true;
    } catch (error) {
      // The host reports why (permission, concurrent change); the text stays unsaved.
      console.error("NinoxDocumentViewer: the text could not be saved", error);
      return false;
    } finally {
      savingRef.current = false;
    }
  };

  // Prints HTML rather than page images, so text stays vector and selectable in "Save as PDF".
  // Whenever the Markdown preview is visible (also in split view), the rendered Markdown is
  // printed, with every section expanded. HTML pages always print their source: the print frame
  // is same-origin and unsandboxed.
  const print = async () => {
    // Printing right after opening must not depend on the lazy module having arrived yet.
    const module = render ?? (await import("../../lib/text"));
    const printMarkdown = isMarkdown && showPreview;
    const html = module.buildTextPrintDocument({
      title: fileName,
      html: printMarkdown ? module.renderMarkdown(text) : module.highlightCode(text, language),
      kind: printMarkdown ? "markdown" : "code",
    });
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    document.body.append(frame);
    const doc = frame.contentDocument;
    if (!doc || !frame.contentWindow) return;
    doc.open();
    doc.write(html);
    doc.close();
    frame.contentWindow.focus();
    frame.contentWindow.print();
    setTimeout(() => frame.remove(), 60_000);
  };

  useEffect(() => {
    runtime.setTextActions({
      save,
      print: () => void print(),
      saveToHost: onSaveText && !locked ? saveToHost : undefined,
    });
    return () => runtime.setTextActions(null);
  });

  return (
    <div className="ndv-text">
      <div className="ndv-docx-bar">
        {!titleBar && <MainMenu />}
        <span className="ndv-docx-badge">
          <FileCode size={16} aria-hidden="true" /> {languageLabel(language) ?? t("plainText")}
        </span>
        {hasPreview && (
          <Segmented
            label={t("textViewMode")}
            value={activeView}
            options={[
              { value: "source", label: t("textSource"), icon: <Code size={16} /> },
              { value: "preview", label: t("textPreview"), icon: <Eye size={16} /> },
              { value: "split", label: t("textSplit"), icon: <Columns2 size={16} /> },
            ]}
            onChange={(next: MarkdownView) =>
              isHtml ? setHtmlView(next) : store.getState().updateSettings({ markdownView: next })
            }
          />
        )}
        {isMarkdown && isSplit && (
          <IconButton
            label={t("syncScroll")}
            icon={scrollSync ? <Link2 size={16} /> : <Link2Off size={16} />}
            pressed={scrollSync}
            onClick={() => store.getState().updateSettings({ markdownScrollSync: !scrollSync })}
          />
        )}
        {showSource && (
          <IconButton
            label={t("lineNumbers")}
            icon={<ListOrdered size={16} />}
            pressed={lineNumbers}
            onClick={() => store.getState().updateSettings({ textLineNumbers: !lineNumbers })}
          />
        )}
        {/* The HTML preview has no sections, so these act on the editor only. */}
        {foldable && (isMarkdown || showSource) && (
          <>
            <IconButton
              label={t("collapseAll")}
              icon={<ChevronsDownUp size={16} />}
              onClick={collapseAll}
            />
            <IconButton
              label={t("expandAll")}
              icon={<ChevronsUpDown size={16} />}
              onClick={expandAll}
            />
          </>
        )}
        {!titleBar && (
          <>
            <SaveButton />
            <VersionsButton />
            <InfoButton />
            <FullscreenButton />
            <CloseButton />
          </>
        )}
      </div>
      {error && (
        <p className="ndv-error" role="alert">
          {error}
        </p>
      )}
      {needsUtf8 && !readOnly && <p className="ndv-text-notice">{t("textUtf8Only")}</p>}
      <div className={`ndv-text-panes${isSplit ? " ndv-text-split" : ""}`}>
        <div
          ref={sourceHostRef}
          className="ndv-text-source"
          data-testid="text-source"
          hidden={!showSource}
          style={{ "--ndv-text-size": `${13 * zoom}px` } as CSSProperties}
        />
        {showPreview && isHtml && (
          // No tab stop on the pane: the frame is focusable itself. sandbox="" with no allow-*
          // token, static so nothing can loosen it (ADR 0017).
          <div className="ndv-text-frame">
            {srcdoc === null ? (
              <p className="ndv-text-notice">{t("htmlPreviewTooComplex")}</p>
            ) : (
              <iframe
                data-testid="html-preview"
                title={t("htmlPreview")}
                sandbox=""
                referrerPolicy="no-referrer"
                srcDoc={srcdoc}
              />
            )}
          </div>
        )}
        {showPreview && isMarkdown && (
          // Focusable so keyboard users can scroll the preview (axe scrollable-region-focusable).
          <div ref={setPreviewPane} className="ndv-text-scroller" tabIndex={0}>
            <article
              className="ndv-markdown"
              aria-label={t("markdownPreview")}
              style={{ fontSize: `${14 * zoom}px` }}
              onClick={(e) => toggleSection(e.target)}
              dangerouslySetInnerHTML={{ __html: preview }}
            />
          </div>
        )}
      </div>
      <StatusBar pageCount={0} />
    </div>
  );
}
