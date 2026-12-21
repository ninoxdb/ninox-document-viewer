import {
  ArrowUpRight,
  BookOpen,
  ClipboardList,
  MessageSquareText,
  Pencil,
  SquarePlus,
  Brush,
  Circle,
  CircleDot,
  Eraser,
  Eye,
  EyeOff,
  FileDown,
  FilePlus,
  FileUp,
  Hand,
  Highlighter,
  ImagePlus,
  List,
  Lock,
  MessageSquare,
  MessageSquareX,
  Minus,
  MousePointer2,
  PanelLeft,
  PanelRight,
  Paperclip,
  PenLine,
  Pentagon,
  Redo2,
  Search,
  Signature,
  Spline,
  Square,
  SquareCheck,
  Stamp,
  Strikethrough,
  TextCursorInput,
  Type,
  Underline,
  Undo2,
  Waves,
  Wrench,
  ChevronsUpDown,
  PenTool,
  FileSignature,
  MessageSquareQuote,
  TextCursor,
  Replace,
  Check,
  X,
  CalendarDays,
  ChevronDown,
  Ellipsis,
  Info,
  Maximize,
  Minimize,
  SquareArrowOutUpRight,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { MessageKey } from "../../lib/i18n";
import type { RibbonTabs } from "../../lib/storage/settings";
import { isFieldTool, TAB_TOOLS, type RibbonTab, type Tool } from "../../lib/tools";
import { selectDoc } from "../../state/store";
import { useStructuralBlockReason, useViewer, useViewerState } from "../context";
import { toolLabel } from "../toolLabel";
import { IconButton, MenuButton, type MenuItem } from "../ui/ui";
import { CloseButton, FullscreenButton, InfoButton, MainMenu, SaveButton } from "./MainMenu";

const TABS: Array<{ id: RibbonTab; label: MessageKey; icon: ReactNode }> = [
  { id: "view", label: "tabView", icon: <BookOpen size={18} /> },
  { id: "annotate", label: "tabAnnotate", icon: <MessageSquareText size={18} /> },
  { id: "draw", label: "tabDraw", icon: <Pencil size={18} /> },
  { id: "insert", label: "tabInsert", icon: <SquarePlus size={18} /> },
  { id: "sign", label: "tabSign", icon: <PenTool size={18} /> },
  { id: "forms", label: "tabForms", icon: <ClipboardList size={18} /> },
];

const TOOL_ICONS: Partial<Record<Tool, ReactNode>> = {
  select: <MousePointer2 size={18} />,
  pan: <Hand size={18} />,
  highlight: <Highlighter size={18} />,
  underline: <Underline size={18} />,
  strikeout: <Strikethrough size={18} />,
  squiggly: <Waves size={18} />,
  note: <MessageSquare size={18} />,
  freetext: <Type size={18} />,
  callout: <MessageSquareQuote size={18} />,
  insertText: <TextCursor size={18} />,
  replaceText: <Replace size={18} />,
  check: <Check size={18} />,
  cross: <X size={18} />,
  date: <CalendarDays size={18} />,
  pen: <PenLine size={18} />,
  marker: <Brush size={18} />,
  highlighter: <Highlighter size={18} />,
  eraser: <Eraser size={18} />,
  line: <Minus size={18} />,
  arrow: <ArrowUpRight size={18} />,
  square: <Square size={18} />,
  circle: <Circle size={18} />,
  polygon: <Pentagon size={18} />,
  polyline: <Spline size={18} />,
  stamp: <Stamp size={18} />,
  signature: <Signature size={18} />,
  image: <ImagePlus size={18} />,
  "field-text": <TextCursorInput size={18} />,
  "field-checkbox": <SquareCheck size={18} />,
  "field-radio": <CircleDot size={18} />,
  "field-listbox": <List size={18} />,
  "field-combobox": <ChevronsUpDown size={18} />,
  "field-signature": <FileSignature size={18} />,
  "field-label": <Type size={18} />,
};

/** Tab bar with the tools of the chosen category, plus undo/redo. */
export function Ribbon() {
  const { store, controller, t, titleBar, readOnly, allowSave } = useViewer();
  const blocked = useStructuralBlockReason();
  const chosenTab = useViewerState((s) => s.settings.ribbonTab);
  const setTab = (ribbonTab: RibbonTab) => store.getState().updateSettings({ ribbonTab });
  // Read-only documents get the View tab only: every other tab edits.
  const tab = readOnly ? "view" : chosenTab;
  const tabList = readOnly ? TABS.filter((item) => item.id === "view") : TABS;
  const tabMode = useViewerState((s) => s.settings.ribbonTabs);
  const toolsMode = useViewerState((s) => s.settings.ribbonTools);
  /** Label, icon and visible text of a toolbar button per the Tool buttons setting. */
  const look = (label: string, icon: ReactNode) => ({
    label,
    icon: toolsMode === "labels" ? null : icon,
    text: toolsMode === "icons" ? undefined : label,
  });
  const rowRef = useRef<HTMLElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const iconCopyRef = useRef<HTMLDivElement>(null);
  const fit = useTabsFit(rowRef, copyRef, iconCopyRef, tabMode, titleBar, tabList.length > 1);
  // A single tab (read-only) never needs a menu: it fits down to the icon.
  const asMenu = fit === "menu";
  const iconOnly = fit !== "full" || tabMode === "icons";
  const tool = useViewerState((s) => s.tool);
  const toolLocked = useViewerState((s) => s.toolLocked);
  const canUndo = useViewerState((s) => (s.history?.past.length ?? 0) > 0);
  const canRedo = useViewerState((s) => (s.history?.future.length ?? 0) > 0);
  const showAnnotations = useViewerState((s) => s.settings.showAnnotations);
  const formDesign = useViewerState((s) => s.formDesign);
  const currentPage = useViewerState((s) => s.currentPage);
  const hasComments = useViewerState((s) =>
    (selectDoc(s)?.annotations ?? []).some(
      (a) => a.contents || a.replies.length > 0 || a.type === "note" || a.type === "caret",
    ),
  );
  const state = store.getState;

  const chooseTool = (next: Tool) => {
    const s = state();
    if (next === "stamp") {
      s.openDialog("stamp");
      return;
    }
    if (next === "signature") {
      store.setState({ signFieldId: null });
      s.openDialog("signature");
      return;
    }
    if (next === "image") {
      void pickImage();
      return;
    }
    s.setTool(next === tool && next !== "select" ? "select" : next);
  };

  const pickImage = async () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp,image/gif,image/bmp";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(file);
      });
      const img = new Image();
      img.src = dataUrl;
      await img.decode();
      // PNG keeps transparency; other formats are converted so the PDF writer can embed them.
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext("2d")?.drawImage(img, 0, 0);
      const png = file.type === "image/jpeg" ? dataUrl : canvas.toDataURL("image/png");
      const width = Math.min(240, img.naturalWidth);
      store.setState({
        pending: {
          appearance: { kind: "image", dataUrl: png },
          isSignature: false,
          width,
          height: (width * img.naturalHeight) / img.naturalWidth,
        },
        tool: "image",
      });
    };
    input.click();
  };

  const toolButtons = TAB_TOOLS[tab].map((id) => (
    <IconButton
      key={id}
      {...look(t(toolLabel(id)), TOOL_ICONS[id])}
      pressed={tool === id}
      disabledReason={isFieldTool(id) ? blocked : undefined}
      onClick={() => chooseTool(id)}
    />
  ));

  const current = tabList.find((item) => item.id === tab) ?? tabList[0]!;
  const tabsRow = asMenu ? (
    // The tabs as one dropdown when even icons do not fit; no overflow clipping, so the menu shows.
    <nav ref={rowRef} className="ndv-ribbon-tabs ndv-ribbon-tabs-menu" aria-label={t("menu")}>
      <MenuButton
        label={t(current.label)}
        text={t(current.label)}
        icon={current.icon}
        chevron={<ChevronDown size={16} />}
        items={tabList.map((item) => ({
          label: t(item.label),
          icon: item.icon,
          checked: item.id === tab,
          onSelect: () => setTab(item.id),
        }))}
      />
    </nav>
  ) : (
    <nav ref={rowRef} className="ndv-ribbon-tabs" role="tablist" aria-label={t("menu")}>
      {tabList.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          aria-selected={tab === item.id}
          aria-label={iconOnly ? t(item.label) : undefined}
          data-tooltip={iconOnly ? t(item.label) : undefined}
          className="ndv-ribbon-tab"
          onClick={() => setTab(item.id)}
        >
          {(iconOnly || tabMode === "both") && item.icon}
          {!iconOnly && t(item.label)}
        </button>
      ))}
    </nav>
  );

  const tabs = (
    <>
      {tabsRow}
      {/* Copies of the row in the preferred and the icon-only rendering; their widths decide the fallback. */}
      <div className="ndv-ribbon-measure" aria-hidden="true">
        {tabMode !== "icons" && (
          <div ref={copyRef} className="ndv-ribbon-tabs">
            {tabList.map((item) => (
              <button key={item.id} type="button" tabIndex={-1} className="ndv-ribbon-tab">
                {tabMode === "both" && item.icon}
                {t(item.label)}
              </button>
            ))}
          </div>
        )}
        <div ref={iconCopyRef} className="ndv-ribbon-tabs">
          {tabList.map((item) => (
            <button key={item.id} type="button" tabIndex={-1} className="ndv-ribbon-tab">
              {item.icon}
            </button>
          ))}
        </div>
      </div>
    </>
  );

  return (
    <div className="ndv-ribbon">
      {titleBar ? tabs : <RibbonHead>{tabs}</RibbonHead>}
      <div
        className="ndv-toolbar"
        role="toolbar"
        aria-label={t(TABS.find((x) => x.id === tab)!.label)}
      >
        <div className="ndv-toolbar-group">{toolButtons}</div>
        <div className="ndv-toolbar-group">
          {tab === "annotate" && (
            <>
              <IconButton
                {...look(
                  showAnnotations ? t("hideAnnotations") : t("showAnnotations"),
                  showAnnotations ? <Eye size={18} /> : <EyeOff size={18} />,
                )}
                pressed={!showAnnotations}
                onClick={() => state().updateSettings({ showAnnotations: !showAnnotations })}
              />
              {allowSave && (
                <>
                  <IconButton
                    {...look(t("importXfdf"), <FileUp size={18} />)}
                    // Labelled in every mode: the two icons are too alike to tell apart.
                    text={t("importXfdf")}
                    onClick={() => void controller.pickXfdf()}
                  />
                  <IconButton
                    {...look(t("exportXfdf"), <FileDown size={18} />)}
                    // Labelled in every mode: the two icons are too alike to tell apart.
                    text={t("exportXfdf")}
                    onClick={() => void controller.downloadXfdf()}
                  />
                </>
              )}
              <IconButton
                {...look(t("clearComments"), <MessageSquareX size={18} />)}
                text={t("clearComments")}
                disabled={!hasComments}
                onClick={() => state().openDialog("clearComments")}
              />
            </>
          )}
          {tab === "insert" && (
            <>
              <IconButton
                {...look(t("insertPages"), <FilePlus size={18} />)}
                disabledReason={blocked}
                onClick={() => void controller.pickAndInsert(currentPage + 1)}
              />
              <IconButton
                {...look(t("attachFile"), <Paperclip size={18} />)}
                disabledReason={blocked}
                onClick={() => void controller.attachFiles()}
              />
            </>
          )}
          {tab === "forms" && (
            <IconButton
              {...look(t("formDesign"), <Wrench size={18} />)}
              disabledReason={blocked}
              pressed={formDesign}
              onClick={() => store.setState({ formDesign: !formDesign, selection: null })}
            />
          )}
          {tab === "view" && (
            <IconButton
              {...look(
                showAnnotations ? t("hideAnnotations") : t("showAnnotations"),
                showAnnotations ? <Eye size={18} /> : <EyeOff size={18} />,
              )}
              pressed={!showAnnotations}
              onClick={() => state().updateSettings({ showAnnotations: !showAnnotations })}
            />
          )}
          {tab !== "view" && (
            <IconButton
              {...look(t("keepTool"), toolLocked ? <Lock size={18} /> : <PenTool size={18} />)}
              pressed={toolLocked}
              onClick={() => store.setState({ toolLocked: !toolLocked })}
            />
          )}
        </div>
        {!readOnly && (
          <div className="ndv-toolbar-group ndv-toolbar-end">
            <IconButton
              label={t("undo")}
              shortcut="Ctrl+Z"
              icon={<Undo2 size={18} />}
              disabled={!canUndo}
              onClick={() => state().undo()}
            />
            <IconButton
              label={t("redo")}
              shortcut="Ctrl+Y"
              icon={<Redo2 size={18} />}
              disabled={!canRedo}
              onClick={() => state().redo()}
            />
          </div>
        )}
      </div>
      {(tool === "polygon" || tool === "polyline") && (
        <div className="ndv-hint">{t("polygonHint")}</div>
      )}
      <PendingHint />
    </div>
  );
}

/** How the tab row is rendered: as chosen, icons only, or one dropdown. */
type TabsFit = "full" | "icons" | "menu";

/**
 * Picks the richest tab rendering that fits the visible row. The measuring copies never change
 * with the visible rendering, so the result cannot oscillate; the row's width comes from its
 * parent, not from its content.
 */
function useTabsFit(
  row: RefObject<HTMLElement | null>,
  copy: RefObject<HTMLDivElement | null>,
  iconCopy: RefObject<HTMLDivElement | null>,
  mode: RibbonTabs,
  titleBar: boolean,
  menuAllowed: boolean,
): TabsFit {
  const [fit, setFit] = useState<TabsFit>("full");
  const menu = fit === "menu";
  useEffect(() => {
    const rowEl = row.current;
    const copyEl = copy.current;
    const iconEl = iconCopy.current;
    if (!rowEl || !iconEl) return;
    // Fires once on observe too, so a new copy (mode or locale change) is measured.
    const observer = new ResizeObserver(() => {
      const available = rowEl.getBoundingClientRect().width;
      const preferred = copyEl?.getBoundingClientRect().width ?? 0;
      const icons = iconEl.getBoundingClientRect().width;
      // Zero means no layout (hidden or jsdom): keep the preferred rendering.
      // flushSync commits before paint, so overflowing labels never flash for a frame.
      flushSync(() =>
        setFit(
          available <= 0 || (copyEl ? preferred <= available : icons <= available)
            ? "full"
            : icons <= available || !menuAllowed
              ? "icons"
              : "menu",
        ),
      );
    });
    observer.observe(rowEl);
    if (copyEl) observer.observe(copyEl);
    observer.observe(iconEl);
    return () => observer.disconnect();
    // `menu`: the visible row is another element in the dropdown rendering.
  }, [row, copy, iconCopy, mode, titleBar, menuAllowed, menu]);
  return fit;
}

/**
 * Width of the head below which Search, Info and the host's icons move into a "More" menu: the
 * full groups (up to nine buttons) leave the tabs about 140 px, which is a dropdown at best.
 * shortcut: fixed limit; upgrade by measuring the groups' natural width.
 */
const HEAD_COMPACT_BELOW = 480;

/** Whether the element is narrower than `limit` px; false without layout (hidden, jsdom). */
function useNarrowerThan(ref: RefObject<HTMLElement | null>, limit: number): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      const width = el.getBoundingClientRect().width;
      flushSync(() => setNarrow(width > 0 && width < limit));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, limit]);
  return narrow;
}

/** Search, Info and the host's open and full-screen icons as menu entries (compact head). */
function HeadMoreMenu() {
  const { store, documentInfo, fullscreen, toggleFullscreen, openAction, t } = useViewer();
  const isPdf = useViewerState((s) => s.mode === "pdf");
  const searchOpen = useViewerState((s) => s.search.open);
  const state = store.getState;
  const items: MenuItem[] = [
    {
      label: t("search"),
      icon: <Search size={18} />,
      shortcut: "Ctrl+F",
      onSelect: () => state().setSearch({ open: !searchOpen }),
    },
    ...(documentInfo || isPdf
      ? [
          {
            label: t("documentInfo"),
            icon: <Info size={18} />,
            onSelect: () => state().openDialog("documentInfo"),
          },
        ]
      : []),
    ...(openAction
      ? [
          {
            label: openAction.label,
            icon: <SquareArrowOutUpRight size={18} />,
            onSelect: openAction.onSelect,
          },
        ]
      : []),
    ...(toggleFullscreen
      ? [
          {
            label: fullscreen ? t("exitFullscreen") : t("fullscreen"),
            icon: fullscreen ? <Minimize size={18} /> : <Maximize size={18} />,
            onSelect: toggleFullscreen,
          },
        ]
      : []),
  ];
  return <MenuButton label={t("more")} icon={<Ellipsis size={20} />} items={items} align="end" />;
}

/** Tab row with the title bar's controls, used when the host hides the title bar. */
function RibbonHead({ children }: { children: ReactNode }) {
  const { store, t } = useViewer();
  const leftOpen = useViewerState((s) => s.settings.leftSidebar.open);
  const rightOpen = useViewerState((s) => s.settings.rightSidebar.open);
  const searchOpen = useViewerState((s) => s.search.open);
  const state = store.getState;
  const headRef = useRef<HTMLDivElement>(null);
  const compact = useNarrowerThan(headRef, HEAD_COMPACT_BELOW);
  return (
    <div ref={headRef} className="ndv-ribbon-head">
      <div className="ndv-ribbon-head-group">
        <MainMenu />
        <IconButton
          label={t("toggleLeftSidebar")}
          icon={<PanelLeft size={20} />}
          pressed={leftOpen}
          onClick={() => state().setLeftSidebar({ open: !leftOpen })}
        />
        <SaveButton />
      </div>
      {children}
      <div className="ndv-ribbon-head-group">
        {!compact && (
          <IconButton
            label={t("search")}
            shortcut="Ctrl+F"
            icon={<Search size={20} />}
            pressed={searchOpen}
            onClick={() => state().setSearch({ open: !searchOpen })}
          />
        )}
        <IconButton
          label={t("toggleRightSidebar")}
          icon={<PanelRight size={20} />}
          pressed={rightOpen}
          onClick={() => state().setRightSidebar({ open: !rightOpen })}
        />
        {compact ? (
          <HeadMoreMenu />
        ) : (
          <>
            <InfoButton />
            <FullscreenButton />
          </>
        )}
        <CloseButton />
      </div>
    </div>
  );
}

function PendingHint() {
  const { t } = useViewer();
  const pending = useViewerState((s) => s.pending);
  return pending ? <div className="ndv-hint">{t("placeHint")}</div> : null;
}
