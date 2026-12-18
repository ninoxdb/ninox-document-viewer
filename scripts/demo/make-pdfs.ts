/**
 * Writes the PDF demo samples to `samples/documents/`: `text.pdf` (a three-page handbook),
 * `annotated.pdf` (a trip plan with one annotation of each common kind), `form.pdf` (a membership
 * form with every field type the viewer fills) and `encrypted.pdf` (password: see
 * {@link ENCRYPTED_DEMO_PASSWORD}). All content is fictional and generated here, so nothing in the
 * files is real data and they can be rebuilt byte-for-byte (except `encrypted.pdf`: encryption adds random salts).
 *
 * Run from the repo root: `node scripts/demo/make-pdfs.ts` (Node 24 strips the types).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  PDFDocument,
  PDFString,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
  type PDFRef,
} from "@cantoo/pdf-lib";
import { CLUB, FIXED_DATE, PDF_DATE, makeLandscapePng } from "./art.ts";

const OUT_DIR = resolve(import.meta.dirname, "../../samples/documents");

/** Fixture-only password of `encrypted.pdf`; the demo shows it in the file's display name. */
export const ENCRYPTED_DEMO_PASSWORD = "demo";

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 64;
const CONTENT_W = PAGE_W - 2 * MARGIN;
const BOTTOM = 80;

const INK = rgb(0.13, 0.15, 0.2);
const MUTED = rgb(0.42, 0.45, 0.52);
const ACCENT = rgb(0.12, 0.31, 0.55);
const BAND = rgb(0.93, 0.95, 0.98);

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
}

interface Line {
  text: string;
  x: number;
  y: number;
  size: number;
  font: PDFFont;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function newDocument(title: string): Promise<{ doc: PDFDocument; fonts: Fonts }> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setAuthor(CLUB);
  doc.setSubject("Fictional demo document for NinoxDocumentViewer");
  doc.setProducer("NinoxDocumentViewer demo samples");
  doc.setCreator("NinoxDocumentViewer demo samples");
  doc.setCreationDate(FIXED_DATE);
  doc.setModificationDate(FIXED_DATE);
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
  };
  return { doc, fonts };
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of text.split(" ")) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && font.widthOfTextAtSize(candidate, size) > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** Lays text out top to bottom, adding pages (with running header) when one is full. */
class Flow {
  page: PDFPage;
  y = PAGE_H - MARGIN;
  readonly pages: PDFPage[] = [];
  readonly doc: PDFDocument;
  readonly fonts: Fonts;
  readonly runningTitle: string;

  constructor(doc: PDFDocument, fonts: Fonts, runningTitle: string) {
    this.doc = doc;
    this.fonts = fonts;
    this.runningTitle = runningTitle;
    this.page = this.addPage(false);
  }

  addPage(withHeader = true): PDFPage {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.pages.push(this.page);
    this.y = PAGE_H - MARGIN;
    if (withHeader) {
      this.page.drawText(this.runningTitle, {
        x: MARGIN,
        y: PAGE_H - 40,
        size: 9,
        font: this.fonts.regular,
        color: MUTED,
      });
      this.page.drawLine({
        start: { x: MARGIN, y: PAGE_H - 46 },
        end: { x: PAGE_W - MARGIN, y: PAGE_H - 46 },
        thickness: 0.5,
        color: rgb(0.8, 0.82, 0.86),
      });
    }
    return this.page;
  }

  /** Starts a new page unless `height` still fits. */
  need(height: number): void {
    if (this.y - height < BOTTOM) {
      this.addPage();
      this.y = PAGE_H - 72;
    }
  }

  gap(points: number): void {
    this.y -= points;
  }

  heading(text: string, level: 1 | 2 = 1): void {
    const size = level === 1 ? 17 : 13;
    this.need(size + 40);
    this.gap(level === 1 ? 14 : 8);
    this.y -= size;
    this.page.drawText(text, { x: MARGIN, y: this.y, size, font: this.fonts.bold, color: ACCENT });
    this.y -= level === 1 ? 10 : 6;
  }

  para(
    text: string,
    opts: { size?: number; italic?: boolean; x?: number; width?: number } = {},
  ): Line[] {
    const size = opts.size ?? 10.5;
    const font = opts.italic ? this.fonts.italic : this.fonts.regular;
    const x = opts.x ?? MARGIN;
    const lines = wrap(text, font, size, opts.width ?? CONTENT_W - (x - MARGIN));
    const leading = size * 1.5;
    const result: Line[] = [];
    this.need(leading * Math.min(lines.length, 3));
    for (const line of lines) {
      this.need(leading);
      this.y -= leading;
      this.page.drawText(line, { x, y: this.y, size, font, color: INK });
      result.push({ text: line, x, y: this.y, size, font });
    }
    this.y -= size * 0.7;
    return result;
  }

  bullets(items: string[]): Line[] {
    const drawn: Line[] = [];
    for (const item of items) {
      const lines = wrap(item, this.fonts.regular, 10.5, CONTENT_W - 18);
      this.need(16 * lines.length);
      this.page.drawCircle({ x: MARGIN + 5, y: this.y - 13, size: 1.8, color: ACCENT });
      drawn.push(...this.para(item, { x: MARGIN + 18 }));
      this.y += 4;
    }
    this.y -= 4;
    return drawn;
  }

  table(rows: string[][], widths: number[]): Box {
    const rowHeight = 22;
    this.need(rowHeight * rows.length + 8);
    const top = this.y;
    rows.forEach((cells, r) => {
      const bottom = this.y - rowHeight;
      if (r === 0) {
        this.page.drawRectangle({
          x: MARGIN,
          y: bottom,
          width: CONTENT_W,
          height: rowHeight,
          color: ACCENT,
        });
      } else if (r % 2 === 0) {
        this.page.drawRectangle({
          x: MARGIN,
          y: bottom,
          width: CONTENT_W,
          height: rowHeight,
          color: BAND,
        });
      }
      let x = MARGIN;
      cells.forEach((cell, c) => {
        this.page.drawText(cell, {
          x: x + 8,
          y: bottom + 7,
          size: 10,
          font: r === 0 ? this.fonts.bold : this.fonts.regular,
          color: r === 0 ? rgb(1, 1, 1) : INK,
        });
        x += widths[c];
      });
      this.y = bottom;
    });
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: MARGIN + CONTENT_W, y: this.y },
      thickness: 0.5,
      color: rgb(0.75, 0.78, 0.84),
    });
    this.gap(14);
    return { x: MARGIN, y: this.y + 14, width: CONTENT_W, height: top - (this.y + 14) };
  }

  /** Page numbers on every page after layout. */
  footers(): void {
    this.pages.forEach((page, i) => {
      const label = `${CLUB} (fictional)  ·  Page ${i + 1} of ${this.pages.length}`;
      page.drawText(label, {
        x: PAGE_W / 2 - this.fonts.regular.widthOfTextAtSize(label, 8.5) / 2,
        y: 36,
        size: 8.5,
        font: this.fonts.regular,
        color: MUTED,
      });
    });
  }
}

async function drawCover(flow: Flow, title: string, subtitle: string): Promise<void> {
  const image = await flow.doc.embedPng(makeLandscapePng(595, 230));
  flow.page.drawImage(image, { x: 0, y: PAGE_H - 230, width: PAGE_W, height: 230 });
  flow.y = PAGE_H - 230 - 46;
  flow.page.drawText(title, { x: MARGIN, y: flow.y, size: 28, font: flow.fonts.bold, color: INK });
  flow.y -= 24;
  flow.page.drawText(subtitle, {
    x: MARGIN,
    y: flow.y,
    size: 12.5,
    font: flow.fonts.regular,
    color: MUTED,
  });
  flow.y -= 10;
}

// ------------------------------------------------------------------------------ text.pdf

async function buildHandbook(): Promise<Uint8Array> {
  const { doc, fonts } = await newDocument("Hiking Safety Handbook");
  const flow = new Flow(doc, fonts, `${CLUB}  ·  Hiking Safety Handbook`);
  await drawCover(
    flow,
    "Hiking Safety Handbook",
    `${CLUB}  ·  Edition 2026  ·  A fictional sample document`,
  );

  flow.heading("1  Plan the day");
  flow.para(
    "Most trouble in the mountains starts at the kitchen table, not on the trail. A good plan is short, " +
      "written down, and shared with someone who is not coming along. It names the route, the people, " +
      "the start time and the time at which the group turns around no matter how close the summit looks.",
  );
  flow.para(
    "Choose a route that fits the weakest member of the group. A day that ends early with everyone " +
      "smiling is a good day; a day that ends in the dark with one tired hiker is not.",
  );
  flow.heading("Before you leave", 2);
  flow.bullets([
    "Read the weather report the evening before and again in the morning.",
    "Tell a contact the route, the group size and the time you expect to be back.",
    "Check that the trail is open: snow, rockfall and forestry work close paths without notice.",
    "Charge the phone, download the offline map and carry a paper map as a fallback.",
    "Agree on a turn-back time and stick to it.",
  ]);

  flow.heading("2  Weather and timing");
  flow.para(
    "Mountain weather changes faster than forecasts do. Cumulus clouds that build up before noon are an " +
      "early sign of afternoon thunderstorms; a falling barometer, a sudden wind from the south and a " +
      "sky that turns milky all point the same way. Start early so that the exposed part of the day " +
      "is behind you before the weather turns.",
  );
  flow.need(170); // keep the intro line with its table
  flow.para("Suggested start and turn-back times for day hikes above the tree line:");
  flow.table(
    [
      ["Season", "Latest start", "Turn back by", "Back at the car"],
      ["Spring (snow patches)", "08:00", "13:00", "17:00"],
      ["Summer", "07:30", "14:00", "18:30"],
      ["Autumn", "08:30", "13:00", "17:00"],
      ["Winter (marked routes)", "09:00", "12:30", "15:30"],
    ],
    [160, 100, 100, 107],
  );
  flow.para(
    "These times are a starting point. Shorten them when the forecast is uncertain, when the group is " +
      "large, or when the route has a long descent over rock or roots.",
    { italic: true },
  );

  flow.heading("3  What to carry");
  flow.para(
    "Pack for the conditions you might meet, not the ones you expect. The list below is the club's " +
      "minimum for a day hike; for overnight trips add a shelter, a stove and a spare layer.",
  );
  flow.table(
    [
      ["Item", "Why you need it", "Day", "Overnight"],
      ["Rain shell", "Wind and rain protection", "Yes", "Yes"],
      ["Warm layer", "Temperature drops fast at altitude", "Yes", "Yes"],
      ["First-aid kit", "Blisters, cuts, a triangular bandage", "Yes", "Yes"],
      ["Headlamp", "Finishing in the dark safely", "Yes", "Yes"],
      ["Emergency blanket", "Keeps an injured person warm", "Yes", "Yes"],
      ["Water, 1.5 litres", "Dehydration slows decisions", "Yes", "Yes"],
      ["Shelter, stove", "Cooking and a dry place to sleep", "No", "Yes"],
    ],
    [120, 217, 60, 70],
  );

  flow.heading("4  On the trail");
  flow.para(
    "Walk at the pace of the slowest person and keep the group within sight of each other. Put the " +
      "least experienced hiker second from the front, where the leader can watch them. Eat and drink " +
      "before you feel the need to: hunger and thirst arrive together with tired legs and short tempers.",
  );
  flow.heading("Reading the terrain", 2);
  flow.bullets([
    "Wet grass slopes are slippery even when they look gentle; cross them diagonally, not straight down.",
    "On scree, keep a gap between people so that a loosened stone cannot hit the person below.",
    "Do not cross a stream you cannot see the bottom of. Unbuckle the hip belt of your pack first.",
    "If a path ends at a cliff or a snowfield you did not expect, go back and re-read the map.",
  ]);
  flow.heading("Group rules", 2);
  flow.para(
    "Nobody walks alone out of sight. Anyone can call a break, and anyone can ask to turn around, " +
      "without explaining why. The leader decides in the end, and a decision to turn back is never " +
      "wrong when it was made on time.",
  );

  flow.heading("5  If something goes wrong");
  flow.para(
    "Stay calm, stop the group, and make the place safe: move everyone out of the line of fall, put " +
      "on warm layers, and tend to the injured person. Then decide whether the group can walk out " +
      "on its own. If the answer is not an obvious yes, call for help.",
  );
  flow.table(
    [
      ["Step", "What to do"],
      ["1  Stop and secure", "Move out of the danger zone, count heads, keep everyone warm."],
      ["2  Call 112", "European emergency number; works without mobile credit."],
      ["3  Say where", "Coordinates from the map app, trail name, last landmark."],
      ["4  Wait", "Stay together, keep the phone on, use the whistle: six blasts a minute."],
    ],
    [140, 327],
  );
  flow.para(
    "If there is no signal, one person goes up to a ridge or a clearing while the rest stay put. " +
      "Do not split into three groups to look for a better spot.",
  );

  flow.heading("6  After the hike");
  flow.para(
    "Let your contact know you are back. Write down what went well and what you would change, and " +
      "send a short note to the trip lead: which section took longer than planned, where the path " +
      "was damaged, which hut had water. The next group will thank you.",
  );
  flow.para(
    "Leave no trace: carry out everything you carried in, stay on the path where there is one, and " +
      "keep your distance from grazing animals and their young.",
  );
  flow.footers();
  return doc.save({ useObjectStreams: false });
}

// -------------------------------------------------------------------------- annotated.pdf

const str = (text: string): PDFString => PDFString.of(text);

function addAnnotation(doc: PDFDocument, page: PDFPage, entries: Record<string, unknown>): PDFRef {
  const ref = doc.context.register(
    doc.context.obj({ Type: "Annot", P: page.ref, M: str(PDF_DATE), F: 4, ...entries } as never),
  );
  page.node.addAnnot(ref);
  return ref;
}

async function buildAnnotated(): Promise<Uint8Array> {
  const { doc, fonts } = await newDocument("Trip plan: Lake Circuit");
  const flow = new Flow(doc, fonts, `${CLUB}  ·  Trip plan`);
  flow.page.drawText("Trip plan: Lake Circuit", {
    x: MARGIN,
    y: flow.y - 12,
    size: 24,
    font: fonts.bold,
    color: INK,
  });
  flow.y -= 36;
  flow.page.drawText("Saturday day hike  ·  draft for review", {
    x: MARGIN,
    y: flow.y,
    size: 11,
    font: fonts.regular,
    color: MUTED,
  });
  flow.y -= 8;

  flow.heading("Overview");
  flow.para(
    "A relaxed loop around the lake with a short climb to the viewpoint. The route is suitable for " +
      "the whole group and has two places to fill up water. Please read the plan and mark anything " +
      "that needs a change before Thursday.",
  );
  flow.heading("Route at a glance", 2);
  const table = flow.table(
    [
      ["Stage", "Distance", "Ascent", "Time"],
      ["Car park to lake shore", "3.2 km", "60 m", "1 h"],
      ["Lake shore to viewpoint", "2.1 km", "340 m", "1 h 30"],
      ["Viewpoint to hut", "1.8 km", "-120 m", "40 min"],
      ["Hut to car park", "4.6 km", "-280 m", "1 h 20"],
    ],
    [190, 90, 90, 97],
  );
  flow.heading("Timing", 2);
  const timing = flow.para(
    "We meet at 07:30 at the car park and start walking at 08:00. Lunch is planned at the hut. " +
      "Everyone turns back by 14:00 at the latest, whatever the weather looks like, so that the " +
      "group is back at the cars well before dark.",
  );
  flow.para(
    "Please bring a rain shell, a warm layer and enough water for the first half of the route. " +
      "The trip lead will carry the first-aid kit and the group shelter.",
  );
  flow.heading("Roles", 2);
  const roles = flow.bullets([
    "Trip lead: decides on route changes and the turn-back time.",
    "Sweeper: walks last and makes sure nobody is left behind.",
    "Navigator: keeps the map and the offline route open.",
  ]);

  flow.addPage();
  flow.heading("Contacts and logistics");
  flow.para(
    "Car park, toilets and a bus stop are at the start. The hut serves hot drinks and simple meals " +
      "until 16:00. There is no mobile signal in the valley below the viewpoint, so agree on a " +
      "meeting point before the group splits.",
  );
  flow.table(
    [
      ["Item", "Detail"],
      ["Meeting point", "Car park, 07:30"],
      ["Emergency", "112 (EU emergency number)"],
      ["Hut", "Open daily, last meal 16:00"],
      ["Back at the cars", "Around 17:30"],
    ],
    [170, 297],
  );
  flow.footers();

  const [page] = flow.pages;
  const author = str("Alex Reviewer");
  // Order matters: the unit tests expect square, ink, note (+ reply), highlight, free text, line.
  addAnnotation(doc, page, {
    Subtype: "Square",
    NM: str("demo-square"),
    Rect: [table.x - 4, table.y - 4, table.x + table.width + 4, table.y + table.height + 4],
    C: [0.89, 0.26, 0.2],
    BS: { W: 2 },
    T: author,
    Contents: str("Check these distances against the current route map."),
  });
  const tableTop = table.y + table.height;
  addAnnotation(doc, page, {
    Subtype: "Ink",
    NM: str("demo-ink"),
    Rect: [200, tableTop + 8, 232, tableTop + 30],
    // A hand-drawn check mark next to the "Route at a glance" heading.
    InkList: [[203, tableTop + 18, 210, tableTop + 11, 228, tableTop + 29]],
    C: [0.15, 0.39, 0.92],
    BS: { W: 2.5 },
    T: str("Sam Editor"),
  });
  const note = addAnnotation(doc, page, {
    Subtype: "Text",
    NM: str("demo-note"),
    Rect: [PAGE_W - 40, timing[0].y - 2, PAGE_W - 16, timing[0].y + 22],
    Name: "Comment",
    C: [1, 0.76, 0.2],
    T: author,
    Contents: str("Who approved the 07:30 meeting time? Last season we met at 07:00."),
  });
  addAnnotation(doc, page, {
    Subtype: "Text",
    NM: str("demo-reply"),
    Rect: [PAGE_W - 40, timing[0].y - 2, PAGE_W - 16, timing[0].y + 22],
    Name: "Comment",
    IRT: note,
    T: str("Sam Editor"),
    Contents: str("The trip lead did, on Monday. The car park opens at 07:15."),
  });
  const phrase = "Everyone turns back by 14:00 at the latest";
  const line = timing.find((l) => l.text.includes(phrase)) ?? timing[1];
  const prefix = line.text.slice(0, Math.max(0, line.text.indexOf(phrase)));
  const x0 = line.x + line.font.widthOfTextAtSize(prefix, line.size);
  const x1 =
    x0 + line.font.widthOfTextAtSize(line.text.includes(phrase) ? phrase : line.text, line.size);
  addAnnotation(doc, page, {
    Subtype: "Highlight",
    NM: str("demo-highlight"),
    Rect: [x0, line.y - 3, x1, line.y + line.size + 1],
    QuadPoints: [
      x0,
      line.y + line.size + 1,
      x1,
      line.y + line.size + 1,
      x0,
      line.y - 3,
      x1,
      line.y - 3,
    ],
    C: [1, 0.9, 0.2],
    T: str("Casey Lead"),
  });
  // The free text sits right of the first role; the arrow points at the end of that line.
  const role = roles[0];
  const roleEnd = role.x + role.font.widthOfTextAtSize(role.text, role.size) + 6;
  addAnnotation(doc, page, {
    Subtype: "FreeText",
    NM: str("demo-freetext"),
    Rect: [roleEnd + 50, role.y - 8, PAGE_W - MARGIN, role.y + 20],
    DA: str("/Helv 12 Tf 0.1 0.35 0.1 rg"),
    T: str("Casey Lead"),
    Contents: str("Approved: 07:30"),
  });
  addAnnotation(doc, page, {
    Subtype: "Line",
    NM: str("demo-line"),
    Rect: [roleEnd, role.y, roleEnd + 48, role.y + 8],
    L: [roleEnd + 48, role.y + 4, roleEnd, role.y + 4],
    LE: ["None", "ClosedArrow"],
    C: [0.1, 0.35, 0.1],
    BS: { W: 2 },
    T: str("Casey Lead"),
  });
  return doc.save({ useObjectStreams: false });
}

// --------------------------------------------------------------------------------- form.pdf

async function buildForm(): Promise<Uint8Array> {
  const { doc, fonts } = await newDocument("Membership application");
  const page = doc.addPage([PAGE_W, PAGE_H]);
  const image = await doc.embedPng(makeLandscapePng(595, 150));
  page.drawImage(image, { x: 0, y: PAGE_H - 150, width: PAGE_W, height: 150 });
  page.drawText("Membership application", {
    x: MARGIN,
    y: PAGE_H - 192,
    size: 24,
    font: fonts.bold,
    color: INK,
  });
  page.drawText(`${CLUB}  ·  fictional sample form`, {
    x: MARGIN,
    y: PAGE_H - 214,
    size: 11,
    font: fonts.regular,
    color: MUTED,
  });
  const intro = wrap(
    "Fill in the fields below. You can type into the boxes, pick a country from the list, choose a " +
      "membership type and tick the box at the end. Nothing is sent anywhere.",
    fonts.regular,
    10.5,
    CONTENT_W,
  );
  intro.forEach((text, i) =>
    page.drawText(text, {
      x: MARGIN,
      y: PAGE_H - 244 - i * 15,
      size: 10.5,
      font: fonts.regular,
      color: INK,
    }),
  );

  const label = (text: string, x: number, y: number): void =>
    page.drawText(text, { x, y, size: 10, font: fonts.bold, color: ACCENT });
  const section = (text: string, y: number): void => {
    page.drawText(text, { x: MARGIN, y, size: 13, font: fonts.bold, color: INK });
    page.drawLine({
      start: { x: MARGIN, y: y - 6 },
      end: { x: PAGE_W - MARGIN, y: y - 6 },
      thickness: 0.5,
      color: rgb(0.8, 0.82, 0.86),
    });
  };
  const form = doc.getForm();
  const fieldStyle = { borderColor: rgb(0.55, 0.6, 0.7), borderWidth: 1 };

  // Widgets are created in this order (name, email, country, terms, plan, notes): the unit test
  // for the imported widget order depends on it. Their position on the page is independent.
  section("Your details", 556);
  label("Full name", MARGIN, 530);
  form
    .createTextField("name")
    .addToPage(page, { x: MARGIN, y: 498, width: 220, height: 26, ...fieldStyle });
  label("E-mail", 316, 530);
  form
    .createTextField("email")
    .addToPage(page, { x: 316, y: 498, width: 215, height: 26, ...fieldStyle });
  label("Country", MARGIN, 470);
  const country = form.createDropdown("country");
  country.setOptions(["Austria", "France", "Germany", "Italy", "Slovenia", "Switzerland", "Other"]);
  country.addToPage(page, { x: MARGIN, y: 438, width: 220, height: 26, ...fieldStyle });

  section("Membership", 396);
  label("Type", MARGIN, 370);
  const terms = form.createCheckBox("terms");
  const plan = form.createRadioGroup("plan");

  section("Anything we should know?", 276);
  const notes = form.createTextField("notes");

  // Created in the required order after the layout is fixed.
  terms.addToPage(page, { x: MARGIN, y: 120, width: 16, height: 16, ...fieldStyle });
  page.drawText("I have read the safety handbook and accept the club rules.", {
    x: MARGIN + 26,
    y: 124,
    size: 10.5,
    font: fonts.regular,
    color: INK,
  });
  plan.addOptionToPage("Basic", page, { x: MARGIN, y: 336, width: 16, height: 16, ...fieldStyle });
  page.drawText("Basic  (guided day hikes)", {
    x: MARGIN + 26,
    y: 340,
    size: 10.5,
    font: fonts.regular,
    color: INK,
  });
  plan.addOptionToPage("Pro", page, { x: 316, y: 336, width: 16, height: 16, ...fieldStyle });
  page.drawText("Pro  (day hikes and overnight trips)", {
    x: 342,
    y: 340,
    size: 10.5,
    font: fonts.regular,
    color: INK,
  });
  notes.enableMultiline();
  notes.addToPage(page, { x: MARGIN, y: 190, width: CONTENT_W, height: 62, ...fieldStyle });

  page.drawLine({
    start: { x: MARGIN, y: 80 },
    end: { x: MARGIN + 260, y: 80 },
    thickness: 0.8,
    color: INK,
  });
  page.drawText("Signature", { x: MARGIN, y: 66, size: 9, font: fonts.regular, color: MUTED });
  page.drawText("Date", { x: 350, y: 66, size: 9, font: fonts.regular, color: MUTED });
  page.drawLine({
    start: { x: 350, y: 80 },
    end: { x: PAGE_W - MARGIN, y: 80 },
    thickness: 0.8,
    color: INK,
  });
  form.updateFieldAppearances(fonts.regular);
  // pdf-lib writes the size it computed for the empty field into /DA (20 and 53 pt here); keep
  // the fields auto-sized so filled text is fitted to the box.
  for (const field of form.getFields()) {
    const da = field.acroField.getDefaultAppearance();
    if (da) field.acroField.setDefaultAppearance(da.replace(/[\d.]+(\s+Tf)/, "0$1"));
  }
  return doc.save({ useObjectStreams: false });
}

// ---------------------------------------------------------------------------- encrypted.pdf

async function buildEncrypted(): Promise<Uint8Array> {
  const { doc, fonts } = await newDocument("Members-only price list");
  const flow = new Flow(doc, fonts, `${CLUB}  ·  Members only`);
  await drawCover(
    flow,
    "Members-only price list",
    `${CLUB}  ·  fictional sample, protected with a password`,
  );
  flow.heading("Equipment rental, per day");
  flow.table(
    [
      ["Item", "Members", "Guests"],
      ["Trekking poles", "2.00", "4.00"],
      ["Day pack, 30 litres", "3.50", "7.00"],
      ["Headlamp", "1.50", "3.00"],
      ["Gaiters", "2.50", "5.00"],
    ],
    [227, 120, 120],
  );
  flow.para(
    "You opened this file with its password, so the viewer can read it. Saving an annotated copy " +
      "keeps the protection unless you choose to remove it.",
    { italic: true },
  );
  flow.footers();
  // Everything but editing the page content is allowed, so the demo user can still annotate and print.
  doc.encrypt({
    userPassword: ENCRYPTED_DEMO_PASSWORD,
    ownerPassword: "demo-owner",
    permissions: {
      printing: "highResolution",
      annotating: true,
      fillingForms: true,
      copying: true,
      contentAccessibility: true,
      modifying: false,
    },
  });
  // Object streams on: @cantoo/pdf-lib leaves strings unencrypted without them.
  return doc.save();
}

mkdirSync(OUT_DIR, { recursive: true });
const files: Record<string, Uint8Array> = {
  "text.pdf": await buildHandbook(),
  "annotated.pdf": await buildAnnotated(),
  "form.pdf": await buildForm(),
  "encrypted.pdf": await buildEncrypted(),
};
for (const [name, bytes] of Object.entries(files)) {
  writeFileSync(resolve(OUT_DIR, name), bytes);
  console.warn(`Wrote samples/documents/${name} (${bytes.length} bytes)`);
}
