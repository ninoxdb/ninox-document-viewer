import { expect, type Download, type Locator, type Page } from "@playwright/test";
import { readDownload } from "../support/pdf";

/** A point on a page as fractions of its width and height (0,0 = top left). */
export type PagePoint = readonly [number, number];

/** File input for the browser's file chooser: a path or an in-memory file. */
export type ChooserFile = string | string[] | { name: string; mimeType: string; buffer: Buffer };

type RibbonTab = "View" | "Annotate" | "Draw" | "Insert" | "Forms";
type LeftTab = "Pages" | "Contents" | "Layers" | "Bookmarks" | "Attachments" | "Signatures";
type RightTab = "Properties" | "Comments" | "Form" | "Versions";

/** Page object for the whole viewer app (top bar, ribbon, sidebars, pages, dialogs). */
export class ViewerPage {
  constructor(readonly page: Page) {}

  /**
   * Loads the app and waits for the start screen.
   *
   * @param path - App URL; `/?titlebar=0` hides the title bar as in an embedding host.
   */
  async goto(path = "/"): Promise<void> {
    await this.page.goto(path);
    await expect(this.emptyStateHeading).toBeVisible();
  }

  // ------------------------------------------------------------------ chrome

  get topBar(): Locator {
    return this.page.getByRole("banner");
  }

  get emptyStateHeading(): Locator {
    return this.page.getByRole("heading", { name: "Drop a document here" });
  }

  get openFileButton(): Locator {
    return this.topBar.getByRole("button", { name: "Open file" });
  }

  /** Burger button that replaces the title bar when the host hides it. */
  get mainMenuButton(): Locator {
    return this.page.getByRole("button", { name: "Main menu", exact: true });
  }

  get mainMenu(): Locator {
    return this.page.getByRole("menu", { name: "Main menu" });
  }

  mainMenuItem(name: string): Locator {
    return this.mainMenu.getByRole("menuitem", { name });
  }

  /** Opens the main menu and picks an entry. */
  async chooseFromMainMenu(name: string): Promise<void> {
    await this.mainMenuButton.click();
    await this.mainMenuItem(name).click();
  }

  /** The viewer's shared tooltip (hover or keyboard focus). */
  get tooltip(): Locator {
    return this.page.getByRole("tooltip");
  }

  topBarButton(name: string | RegExp): Locator {
    return this.topBar.getByRole("button", { name, exact: typeof name === "string" });
  }

  /** The "Save as / Export" button; its visible text is "Save". */
  get saveButton(): Locator {
    return this.topBar.getByRole("button", { name: "Save", exact: true });
  }

  get errorAlert(): Locator {
    return this.page.getByRole("alert").filter({ hasText: "This file could not be opened" });
  }

  /** A toast message at the bottom of the viewer. */
  toast(text: string | RegExp): Locator {
    return this.page
      .getByRole("status")
      .filter({ hasText: text })
      .or(this.page.getByRole("alert").filter({ hasText: text }));
  }

  // ------------------------------------------------------------------ opening files

  /** Runs `trigger`, which must open the browser file chooser, and picks `files`. */
  async chooseFiles(trigger: () => Promise<void>, files: ChooserFile): Promise<void> {
    const chooser = this.page.waitForEvent("filechooser");
    await trigger();
    await (await chooser).setFiles(files);
  }

  /** Opens a file through the top bar's "Open file" button. */
  async open(files: ChooserFile): Promise<void> {
    await this.chooseFiles(() => this.openFileButton.click(), files);
  }

  /** Opens a PDF or image and waits until its first page is shown. */
  async openDocument(file: ChooserFile, pageCount?: number): Promise<void> {
    await this.open(file);
    await expect(this.pageRegion(1)).toBeVisible();
    if (pageCount !== undefined) await expect(this.pageCountLabel).toHaveText(`/ ${pageCount}`);
    // The viewer fits the zoom and scrolls to page 1 in the next two animation frames; let that
    // finish so it cannot undo the test's first navigation.
    await this.page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
        ),
    );
  }

  // ------------------------------------------------------------------ pages & navigation

  pageRegion(pageNumber: number): Locator {
    return this.page.getByRole("region", { name: `Page ${pageNumber}`, exact: true });
  }

  get pageInput(): Locator {
    return this.page
      .getByRole("group", { name: "Page", exact: true })
      .getByRole("textbox", { name: "Page" });
  }

  /** Navigates with the page field; pages far from the viewport are placeholders until then. */
  async goToPage(pageNumber: number): Promise<void> {
    await this.pageInput.fill(String(pageNumber));
    await this.pageInput.press("Enter");
    await expect(this.pageRegion(pageNumber)).toBeInViewport();
  }

  /** The "/ N" label next to the page input. */
  get pageCountLabel(): Locator {
    return this.page.getByRole("group", { name: "Page", exact: true }).getByText(/^\/ \d+$/);
  }

  get zoomSelect(): Locator {
    return this.page.getByRole("combobox", { name: "Zoom" });
  }

  /** The zoom in percent as shown in the zoom select. */
  async zoomPercent(): Promise<number> {
    const label = await this.zoomSelect.locator("option:checked").textContent();
    return Number(/(\d+) %/.exec(label ?? "")?.[1]);
  }

  statusButton(name: string): Locator {
    return this.page.getByRole("button", { name, exact: true });
  }

  // ------------------------------------------------------------------ ribbon

  ribbonTab(name: RibbonTab): Locator {
    return this.page.getByRole("tablist", { name: "Menu" }).getByRole("tab", { name, exact: true });
  }

  /** The ribbon toolbar; its name is the active ribbon tab. */
  get toolbar(): Locator {
    return this.page.getByRole("toolbar", { name: /^(View|Annotate|Draw|Insert|Forms)$/ });
  }

  /** Floating actions shown next to a single selected annotation. */
  get quickBar(): Locator {
    return this.page.getByRole("toolbar", { name: "Properties", exact: true });
  }

  tool(name: string): Locator {
    return this.toolbar.getByRole("button", { name, exact: true });
  }

  /** Switches the ribbon tab and activates a tool on it. */
  async selectTool(tab: RibbonTab, name: string): Promise<void> {
    await this.ribbonTab(tab).click();
    await this.tool(name).click();
    await expect(this.tool(name)).toHaveAttribute("aria-pressed", "true");
  }

  /** Clicks a ribbon button that opens a dialog or picker instead of becoming the active tool. */
  async selectToolButton(tab: RibbonTab, name: string): Promise<void> {
    await this.ribbonTab(tab).click();
    await this.tool(name).click();
  }

  get undoButton(): Locator {
    return this.toolbar.getByRole("button", { name: "Undo", exact: true });
  }

  get redoButton(): Locator {
    return this.toolbar.getByRole("button", { name: "Redo", exact: true });
  }

  // ------------------------------------------------------------------ sidebars

  get leftSidebar(): Locator {
    return this.page.getByRole("complementary", { name: "Pages", exact: true });
  }

  leftTab(name: LeftTab): Locator {
    return this.leftSidebar.getByRole("tab", { name, exact: true });
  }

  get leftPanel(): Locator {
    return this.leftSidebar.getByRole("tabpanel");
  }

  /** Opens a tab of the left sidebar (and the sidebar itself when it is closed). */
  async openLeftTab(name: LeftTab): Promise<void> {
    const toggle = this.topBarButton("Toggle left panel");
    if ((await toggle.getAttribute("aria-pressed")) !== "true") await toggle.click();
    const tab = this.leftTab(name);
    if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
    await expect(this.leftPanel).toHaveAccessibleName(name);
  }

  /** Page thumbnail button in the pages panel. */
  thumbnail(pageNumber: number): Locator {
    return this.leftPanel.getByRole("button", { name: `Page ${pageNumber}`, exact: true });
  }

  get thumbnails(): Locator {
    return this.leftPanel.getByRole("button", { name: /^Page \d+$/ });
  }

  pagesPanelButton(name: string): Locator {
    return this.leftPanel.getByRole("button", { name, exact: true });
  }

  get rightSidebar(): Locator {
    return this.page.getByRole("complementary", { name: /^(Properties|Comments|Form|Versions)$/ });
  }

  /** Drag handle on the inner edge of a sidebar (U2): a vertical `separator`. */
  resizeHandle(side: "left" | "right"): Locator {
    const sidebar = side === "left" ? this.leftSidebar : this.rightSidebar;
    return sidebar.getByRole("separator", { name: "Resize panel", exact: true });
  }

  /** Opens a tab of the right sidebar (and the sidebar itself when it is closed). */
  async openRightTab(name: RightTab): Promise<void> {
    if (!(await this.rightSidebar.isVisible()))
      await this.topBarButton("Toggle right panel").click();
    await this.rightSidebar.getByRole("tab", { name, exact: true }).click();
    await expect(this.rightSidebar).toHaveAccessibleName(name);
  }

  /**
   * Comment cards in the comments panel; every annotation has one. Found by the header toggle
   * (`aria-expanded`), which collapsed cards have too.
   */
  get commentCards(): Locator {
    return this.rightSidebar
      .getByRole("listitem")
      .filter({ has: this.page.locator("button[aria-expanded]") });
  }

  commentCard(text: string | RegExp): Locator {
    return this.commentCards.filter({ hasText: text });
  }

  /** A filter option ("All", "Open", "Mentions me") of the comments panel. */
  commentsFilter(name: "All" | "Open" | "Mentions me"): Locator {
    return this.rightSidebar
      .getByRole("radiogroup", { name: "Comments" })
      .getByRole("radio", { name, exact: true });
  }

  /** The full-screen toggle; its name is "Exit full screen" (or it is pressed) while on. */
  get fullscreenToggle(): Locator {
    return this.page.getByRole("button", { name: /^(Full screen|Exit full screen)$/ });
  }

  /** Whether the full-screen toggle shows the on state. */
  async isFullscreenOn(): Promise<boolean> {
    const toggle = this.fullscreenToggle;
    return (
      (await toggle.getAttribute("aria-pressed")) === "true" ||
      (await toggle.getAttribute("aria-label")) === "Exit full screen" ||
      (await toggle.textContent())?.trim() === "Exit full screen"
    );
  }

  /** Opens the comments panel and waits for `count` annotation cards. */
  async expectAnnotationCount(count: number): Promise<void> {
    await this.openRightTab("Comments");
    await expect(this.commentCards).toHaveCount(count);
  }

  // ------------------------------------------------------------------ dialogs

  dialog(name: string | RegExp): Locator {
    return this.page.getByRole("dialog", { name });
  }

  /**
   * Reads the colour pdf.js rendered at a point of a page.
   *
   * @returns Red, green and blue, 0–255.
   */
  async pagePixel(pageNumber: number, [fx, fy]: PagePoint): Promise<[number, number, number]> {
    const canvas = this.pageRegion(pageNumber).locator("canvas[data-rendered]");
    return canvas.evaluate(
      (el, [x, y]) => {
        const c = el as HTMLCanvasElement;
        const data = c
          .getContext("2d")!
          .getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data;
        return [data[0], data[1], data[2]] as [number, number, number];
      },
      [fx, fy] as const,
    );
  }

  // ------------------------------------------------------------------ pointer input on pages

  private async pointOn(
    pageNumber: number,
    [fx, fy]: PagePoint,
  ): Promise<{ x: number; y: number }> {
    const region = this.pageRegion(pageNumber);
    await region.scrollIntoViewIfNeeded();
    // Pages can be taller than the viewport: scroll the target point to the middle of the view.
    await region.evaluate((el, fraction) => {
      let scroller: HTMLElement | null = el.parentElement;
      while (
        scroller &&
        !(
          scroller.scrollHeight > scroller.clientHeight &&
          getComputedStyle(scroller).overflowY !== "visible"
        )
      ) {
        scroller = scroller.parentElement;
      }
      if (!scroller) return;
      const box = el.getBoundingClientRect();
      const view = scroller.getBoundingClientRect();
      const y = box.top + box.height * fraction;
      if (y < view.top + 60 || y > view.bottom - 60)
        scroller.scrollTop += y - (view.top + view.height / 2);
    }, fy);
    const box = await region.boundingBox();
    if (!box) throw new Error(`Page ${pageNumber} is not on screen`);
    return { x: box.x + box.width * fx, y: box.y + box.height * fy };
  }

  /** Clicks a point of a page. */
  async clickOnPage(
    pageNumber: number,
    at: PagePoint,
    options: { clickCount?: number } = {},
  ): Promise<void> {
    const { x, y } = await this.pointOn(pageNumber, at);
    await this.page.mouse.click(x, y, options);
  }

  /**
   * Presses the mouse at the first point, moves through the others and releases it.
   * All points must be visible together; the view is scrolled to the first one.
   */
  async dragOnPage(
    pageNumber: number,
    points: readonly PagePoint[],
    { steps = 8 } = {},
  ): Promise<void> {
    const [first] = points;
    const start = await this.pointOn(pageNumber, first);
    const box = (await this.pageRegion(pageNumber).boundingBox())!;
    const toAbsolute = ([fx, fy]: PagePoint) => ({
      x: box.x + box.width * fx,
      y: box.y + box.height * fy,
    });
    await this.page.mouse.move(start.x, start.y);
    await this.page.mouse.down();
    for (const point of points.slice(1)) {
      const p = toAbsolute(point);
      await this.page.mouse.move(p.x, p.y, { steps });
    }
    await this.page.mouse.up();
  }

  /**
   * Drops files from "the desktop" onto an element, the way the browser reports an OS file drag:
   * dragenter, dragover and drop with a DataTransfer that carries the files.
   */
  async dropFiles(
    target: Locator,
    files: Array<{ name: string; mimeType: string; buffer: Buffer }>,
  ): Promise<void> {
    const payload = files.map((f) => ({
      name: f.name,
      mimeType: f.mimeType,
      base64: f.buffer.toString("base64"),
    }));
    const dataTransfer = await this.page.evaluateHandle((items) => {
      const transfer = new DataTransfer();
      for (const item of items) {
        const bytes = Uint8Array.from(atob(item.base64), (c) => c.charCodeAt(0));
        transfer.items.add(new File([bytes], item.name, { type: item.mimeType }));
      }
      return transfer;
    }, payload);
    for (const type of ["dragenter", "dragover", "drop"])
      await target.dispatchEvent(type, { dataTransfer });
  }

  // ------------------------------------------------------------------ downloads

  /** Runs `trigger` and returns the download it starts plus its bytes. */
  async download(trigger: () => Promise<void>): Promise<{ download: Download; bytes: Uint8Array }> {
    const pending = this.page.waitForEvent("download");
    await trigger();
    const download = await pending;
    return { download, bytes: await readDownload(download) };
  }
}
