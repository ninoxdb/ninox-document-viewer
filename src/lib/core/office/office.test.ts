// @vitest-environment node
import { readFileSync } from "node:fs";
import { strToU8, zipSync, type Zippable } from "fflate";
import { describe, expect, it } from "vitest";
import {
  applyXfdf,
  attachFile,
  canEmbedAnnotations,
  exportImage,
  exportPdf,
  insertFile,
  openDocument,
  renderPage,
  signatures,
  toXfdf,
} from "../document";
import { CoreError } from "../errors";
import * as mutations from "../mutations";
import { OfficeDocument } from "./document";
import { columnName, shiftFormula } from "./xlsx";
import { DEFAULT_OFFICE_LIMITS } from "./zip";

const sample = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../../samples/documents/${name}`, import.meta.url)));

async function office(bytes: Uint8Array, options = {}): Promise<OfficeDocument> {
  const doc = await openDocument(bytes, options);
  expect(doc).toBeInstanceOf(OfficeDocument);
  return doc as OfficeDocument;
}

const W =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="r" xmlns:mc="mc"';
const RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

function rels(entries: [id: string, type: string, target: string, external?: boolean][]): string {
  return `<Relationships>${entries
    .map(
      ([id, type, target, external]) =>
        `<Relationship Id="${id}" Type="${RELS}/${type}" Target="${target}"${external ? ' TargetMode="External"' : ""}/>`,
    )
    .join("")}</Relationships>`;
}

function zip(files: Record<string, string | Uint8Array>, level: 0 | 9 = 9): Uint8Array {
  const entries: Zippable = {};
  for (const [name, data] of Object.entries(files)) {
    entries[name] = [typeof data === "string" ? strToU8(data) : data, { level }];
  }
  return zipSync(entries);
}

function docx(body: string, extra: Record<string, string> = {}): Uint8Array {
  return zip({
    "word/document.xml": `<w:document ${W}><w:body>${body}</w:body></w:document>`,
    ...extra,
  });
}

const p = (text: string, props = "") =>
  `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ""}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

describe("openDocument with Office files", () => {
  it("reads newsletter.docx per page, with header, footer, table and headings", async () => {
    const doc = await office(sample("newsletter.docx"), { name: "newsletter.docx" });
    expect(doc.kind).toBe("office");
    expect(doc.format).toBe("docx");
    expect(doc.name).toBe("newsletter.docx");
    expect(doc.sections.map((s) => [s.id, s.kind, s.title])).toEqual([
      ["header-1", "header", "Header"],
      ["page-1", "page", "Page 1"],
      ["page-2", "page", "Page 2"],
      ["footer-1", "footer", "Footer"],
    ]);
    expect(doc.sections[0].text).toBe("Alpine Trail Club · Newsletter · Spring 2026");
    expect(doc.sections[1].text).toMatch(/^Alpine Trail Club Newsletter\nSpring edition/);
    expect(doc.sections[1].text).toContain("Registration opens: \t1 April");
    expect(doc.sections[2].text).toContain("Trip\tDate\tLevel\nLake Circuit\tSat 11 April\tEasy\n");
    expect(doc.sections[3].text).toBe("Alpine Trail Club (fictional)");
    expect((await doc.pageText(2)).text).toBe(doc.sections[2].text);
    const titles = (nodes: typeof doc.outline): unknown =>
      nodes.map((n) => [n.title, n.pageIndex, titles(n.children)]);
    expect(titles(doc.outline)).toEqual([
      [
        "Alpine Trail Club Newsletter",
        1,
        [
          ["Season highlights", 1, []],
          ["Picture of the month", 1, []],
        ],
      ],
      [
        "Trip calendar",
        2,
        [
          ["Safety first", 2, []],
          ["How to join", 2, []],
        ],
      ],
    ]);
    const hits = (await doc.search("larch ridge")).matches;
    expect(hits.map((h) => [h.pageIndex, h.pageId, h.section.kind])).toEqual([
      [1, "page-1", "page"],
      [2, "page-2", "page"],
    ]);
    expect(hits[1].excerpt.hit).toBe("Larch Ridge");
    expect(hits[1].quadPoints).toEqual([]);
    expect(hits[1].cell).toBeNull();
    expect(hits[1].inNotes).toBe(false);
    await doc.close();
  });

  it("reads season-plan.pptx per slide with titles, tables and text boxes", async () => {
    const doc = await office(sample("season-plan.pptx"));
    expect(doc.format).toBe("pptx");
    expect(doc.sections.map((s) => s.title)).toEqual([
      "Season Plan 2026",
      "Trips by month",
      "Members by quarter",
    ]);
    expect(doc.sections[1].text).toBe(
      "Trips by month\nMonth\tDay hikes\tOvernight\nApril\t2\t0\nMay\t3\t1\nJune\t3\t1\nJuly\t3\t0\nEleven day hikes, two huts",
    );
    expect(doc.outline.map((n) => [n.title, n.pageIndex])).toEqual([
      ["Season Plan 2026", 0],
      ["Trips by month", 1],
      ["Members by quarter", 2],
    ]);
    const [hit] = (await doc.search("under-26s")).matches;
    expect(hit).toMatchObject({ pageIndex: 2, pageId: "slide-3", inNotes: false });
    expect(hit.section.title).toBe("Members by quarter");
  });

  it("reads budget.xlsx per visible sheet with formatted values and formulas", async () => {
    const doc = await office(sample("budget.xlsx"));
    expect(doc.format).toBe("xlsx");
    expect(doc.sections.map((s) => s.title)).toEqual(["Summary", "Attendance"]);
    const summary = doc.sections[0];
    const cell = (address: string) => summary.cells.find((c) => c.address === address);
    expect(cell("A1")).toEqual({
      address: "A1",
      row: 0,
      col: 0,
      type: "text",
      value: "Alpine Trail Club: Budget 2026",
      text: "Alpine Trail Club: Budget 2026",
      formula: null,
    });
    expect(cell("B4")).toMatchObject({ type: "number", value: 6200, text: "6,200.00 €" });
    expect(cell("D4")).toMatchObject({ text: "37.6%", formula: "C4/$C$9" });
    expect(cell("E4")).toMatchObject({ value: 46095, text: "2026-03-14" });
    expect(cell("B9")).toMatchObject({ value: 15800, formula: "SUM(B4:B8)" });
    expect(cell("B16")).toMatchObject({ type: "boolean", value: true, text: "TRUE" });
    expect(cell("B17")).toMatchObject({ type: "text", value: "EUR" });
    expect(cell("A11")?.value).toBe(
      "All figures are fictional.\nThey only show what the viewer can display.",
    );
    expect(summary.text).toContain("D4\t37.6%\t=C4/$C$9\n");
    expect(summary.text).toContain("A11\tAll figures are fictional. They only show");
    // The hidden "Archive" sheet is not shown in the viewer and not read here.
    expect((await doc.search("Archived note")).matches).toHaveLength(0);
    const hits = (await doc.search("old mill trail")).matches;
    expect(hits[0]).toMatchObject({ pageIndex: 1, cell: "B3", pageId: "sheet-2" });
    expect((await doc.search("$C$9")).matches[0].cell).toBe("D4");
    expect((await doc.search("display")).matches[0].cell).toBe("A11");
    const german = await office(sample("budget.xlsx"), { locale: "de-DE" });
    expect(german.sections[0].cells.find((c) => c.address === "B16")?.text).toBe("WAHR");
    expect(german.sections[0].cells.find((c) => c.address === "B4")?.text).toBe("6.200,00 €");
    // As the viewer shows it in German (checked in the browser): dates, percentages.
    expect(german.sections[1].cells.find((c) => c.address === "A2")?.text).toBe("04.04.2026");
    expect(german.sections[0].cells.find((c) => c.address === "D4")?.text).toBe("37,6%");
  });

  it("refuses mutations, XFDF and exports with READ_ONLY", async () => {
    const doc = await office(sample("newsletter.docx"));
    const readOnly = { code: "READ_ONLY" };
    expect(() => doc.model).toThrow(expect.objectContaining(readOnly));
    expect(() => mutations.setFormValue(doc.model, "x", "y")).toThrow(CoreError);
    expect(() => doc.sources).toThrow(expect.objectContaining(readOnly));
    expect(() => doc.firstSource).toThrow(expect.objectContaining(readOnly));
    expect(() => doc.sourcedIds).toThrow(expect.objectContaining(readOnly));
    expect(() => doc.foreignIds).toThrow(expect.objectContaining(readOnly));
    const model = {
      kind: "pdf" as const,
      name: "x",
      pages: [],
      annotations: [],
      fields: [],
      formValues: {},
      bookmarks: [],
      attachments: [],
      layerVisibility: {},
    };
    await expect(exportPdf(doc, model)).rejects.toMatchObject(readOnly);
    await expect(exportImage(doc, { ...model, kind: "image" })).rejects.toMatchObject(readOnly);
    expect(() => toXfdf(doc, model)).toThrow(expect.objectContaining(readOnly));
    expect(() => applyXfdf(doc, model, "<xfdf/>")).toThrow(expect.objectContaining(readOnly));
    expect(() => canEmbedAnnotations(doc, model)).toThrow(expect.objectContaining(readOnly));
    expect(() => attachFile(doc, model, { name: "a.txt", bytes: new Uint8Array(1) })).toThrow(
      expect.objectContaining(readOnly),
    );
    await expect(insertFile(doc, model, sample("budget.xlsx"), 0)).rejects.toMatchObject({
      code: "UNSUPPORTED_FILE",
    });
    await expect(
      renderPage(
        doc,
        {
          ...model,
          pages: [
            {
              id: "p",
              source: { kind: "blank" },
              width: 1,
              height: 1,
              baseRotation: 0,
              rotation: 0,
            },
          ],
        },
        0,
      ),
    ).rejects.toMatchObject(readOnly);
    await expect(doc.textQuads()).rejects.toMatchObject(readOnly);
    // A foreign model too: the core cannot read Office signatures, so it says nothing about them.
    await expect(signatures(doc, model)).rejects.toMatchObject(readOnly);
    await expect(
      openDocument(sample("newsletter.docx"), { xfdf: "<xfdf/>" }),
    ).rejects.toMatchObject(readOnly);
    expect((await office(sample("newsletter.docx"), { xfdf: " " })).format).toBe("docx");
  });

  it("checks section indices and closing", async () => {
    const doc = await office(sample("season-plan.pptx"));
    await expect(doc.pageText(3)).rejects.toMatchObject({ code: "PAGE_OUT_OF_RANGE" });
    await expect(
      doc.pageText({
        id: "x",
        source: { kind: "blank" },
        width: 1,
        height: 1,
        baseRotation: 0,
        rotation: 0,
      }),
    ).rejects.toMatchObject({ code: "PAGE_OUT_OF_RANGE" });
    await doc.close();
    expect(doc.closed).toBe(true);
    await expect(doc.pageText(0)).rejects.toMatchObject({ code: "CLOSED" });
    await expect(doc.search("x")).rejects.toMatchObject({ code: "CLOSED" });
  });
});

describe("DOCX details", () => {
  it("splits blocks without page breaks and reads notes, text boxes and fields", async () => {
    const styles = `<w:styles ${W}>
      <w:style w:type="paragraph" w:styleId="H"><w:name w:val="Heading 3"/></w:style>
      <w:style w:type="paragraph" w:styleId="Sub"><w:basedOn w:val="Base"/></w:style>
      <w:style w:type="paragraph" w:styleId="Base"><w:pPr><w:outlineLvl w:val="1"/></w:pPr><w:basedOn w:val="Sub"/></w:style>
      <w:style w:type="paragraph" w:styleId="Loop"><w:basedOn w:val="Loop"/></w:style>
      <w:style w:type="paragraph" w:styleId="Body"><w:name w:val="heading x"/><w:pPr><w:outlineLvl w:val="9"/></w:pPr></w:style>
    </w:styles>`;
    const body = [
      p("Main", '<w:pStyle w:val="H"/>'),
      p("Second", '<w:pStyle w:val="Sub"/>'),
      p("Looping", '<w:pStyle w:val="Loop"/>'),
      p("Plain", '<w:pStyle w:val="Body"/>'),
      p("Direct", '<w:outlineLvl w:val="0"/>'),
      `<w:p><w:r><w:t>Note</w:t></w:r><w:r><w:footnoteReference w:id="7"/></w:r><w:r><w:t> and </w:t></w:r><w:r><w:endnoteReference w:id="3"/></w:r><w:r><w:footnoteReference w:id="7" w:customMarkFollows="1"/><w:t>*</w:t></w:r></w:p>`,
      `<w:p><w:r><w:t>A</w:t><w:tab/><w:t>B</w:t><w:br/><w:t>C</w:t><w:cr/><w:noBreakHyphen/><w:delText>gone</w:delText><w:instrText>PAGE</w:instrText></w:r><w:del><w:r><w:t>deleted</w:t></w:r></w:del><w:ins><w:r><w:t>inserted</w:t></w:r></w:ins><w:hyperlink><w:r><w:t> link</w:t></w:r></w:hyperlink><w:fldSimple><w:r><w:t> 4</w:t></w:r></w:fldSimple></w:p>`,
      `<w:p><w:r><mc:AlternateContent><mc:Choice><w:drawing><w:txbxContent>${p("Box one")}${p("Box two")}</w:txbxContent></w:drawing></mc:Choice><mc:Fallback><w:t>fallback</w:t></mc:Fallback></mc:AlternateContent></w:r></w:p>`,
      `<w:sdt><w:sdtContent>${p("In control")}</w:sdtContent></w:sdt>`,
      `<w:customXml>${p("Custom")}</w:customXml>`,
      `<mc:AlternateContent><mc:Fallback>${p("Alt block")}</mc:Fallback></mc:AlternateContent>`,
      `<mc:AlternateContent/>`,
      `<w:tbl><w:tr><w:tc>${p("x")}${p("y")}<w:tbl><w:tr><w:tc>${p("inner")}</w:tc></w:tr></w:tbl><w:sdt><w:sdtContent>${p("sdt cell")}</w:sdtContent></w:sdt><w:tcPr/></w:tc><w:tc>${p("z")}</w:tc></w:tr></w:tbl>`,
      p(""),
      `<w:sectPr><w:headerReference w:type="first" r:id="h1"/><w:headerReference w:type="even" r:id="h1"/><w:footerReference w:type="odd" r:id="f1"/><w:footerReference r:id="f2"/><w:footerReference r:id="missing"/><w:pgSz/></w:sectPr>`,
    ].join("");
    const bytes = docx(body, {
      "word/_rels/document.xml.rels": rels([
        ["s", "styles", "styles.xml"],
        ["fn", "footnotes", "footnotes.xml"],
        ["en", "endnotes", "/word/endnotes.xml"],
        ["h1", "header", "header1.xml"],
        ["f1", "footer", "footer1.xml"],
        ["f2", "footer", "footer2.xml"],
        ["x", "hyperlink", "https://example.com", true],
      ]),
      "word/styles.xml": styles,
      "word/footnotes.xml": `<w:footnotes ${W}><w:footnote w:type="separator" w:id="-1"><w:p/></w:footnote><w:footnote w:id="9"><w:p><w:r><w:t>Unreferenced</w:t></w:r></w:p></w:footnote><w:footnote w:id="7"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t> First note</w:t></w:r></w:p></w:footnote><w:footnote w:id="8"><w:p/></w:footnote></w:footnotes>`,
      "word/endnotes.xml": `<w:endnotes ${W}><w:endnote w:id="3"><w:p><w:r><w:t>End</w:t></w:r></w:p></w:endnote></w:endnotes>`,
      "word/header1.xml": `<w:hdr ${W}>${p("Head")}</w:hdr>`,
      "word/footer1.xml": `<w:ftr ${W}>${p("")}</w:ftr>`,
    });
    const doc = await office(bytes);
    expect(doc.sections.map((s) => [s.kind, s.title, s.text])).toEqual([
      ["header", "Header (first page)", "Head"],
      ["block", "Block 1", "Main"],
      ["block", "Block 2", "Second"],
      ["block", "Block 3", "Looping"],
      ["block", "Block 4", "Plain"],
      ["block", "Block 5", "Direct"],
      ["block", "Block 6", "Note[1] and [1]*"],
      ["block", "Block 7", "A\tB\nC\n-inserted link 4"],
      ["block", "Block 8", "Box one Box two"],
      ["block", "Block 9", "In control"],
      ["block", "Block 10", "Custom"],
      ["block", "Block 11", "Alt block"],
      ["block", "Block 12", "x y inner sdt cell\tz"],
      ["footnotes", "Footnotes", "[1] First note\n[2] Unreferenced"],
      ["endnotes", "Endnotes", "[1] End"],
    ]);
    expect(doc.outline.map((n) => [n.title, n.pageIndex, n.children.map((c) => c.title)])).toEqual([
      ["Main", 1, []],
      ["Second", 2, []],
      ["Direct", 5, []],
    ]);
  });

  it("breaks pages at explicit, section and Word-rendered breaks", async () => {
    const body = [
      p("One"),
      `<w:p><w:r><w:t>Two</w:t><w:br w:type="page"/><w:t>Three</w:t></w:r></w:p>`,
      `<w:p><w:pPr><w:sectPr><w:type w:val="continuous"/></w:sectPr></w:pPr><w:r><w:t>Still three</w:t></w:r></w:p>`,
      `<w:p><w:pPr><w:sectPr/></w:pPr><w:r><w:t>End of section</w:t></w:r></w:p>`,
      `<w:p><w:pPr><w:pStyle w:val="Missing"/><w:outlineLvl w:val="0"/></w:pPr><w:r><w:lastRenderedPageBreak/><w:t>Four</w:t></w:r></w:p>`,
      `<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Five</w:t></w:r></w:p>`,
      `<w:p><w:pPr><w:pageBreakBefore w:val="0"/></w:pPr><w:r><w:t>Still five</w:t></w:r></w:p>`,
      `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`,
      `<w:tbl><w:tr><w:tc>${p("Row one")}</w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:lastRenderedPageBreak/><w:t>Row two</w:t></w:r></w:p></w:tc><w:tc>${p("b")}</w:tc></w:tr></w:tbl>`,
    ].join("");
    const doc = await office(docx(body));
    expect(doc.sections.map((s) => [s.title, s.text])).toEqual([
      ["Page 1", "One\nTwo"],
      ["Page 2", "Three\nStill three\nEnd of section"],
      ["Page 3", "Four"],
      ["Page 4", "Five\nStill five"],
      ["Page 5", "Row one"],
      ["Page 6", "Row two\tb"],
    ]);
    expect(doc.outline.map((n) => [n.title, n.pageIndex])).toEqual([["Four", 2]]);
  });

  it("reads an empty body", async () => {
    const doc = await office(zip({ "word/document.xml": `<w:document ${W}/>` }));
    expect(doc.sections).toEqual([]);
    expect((await doc.search("x")).matches).toHaveLength(0);
  });
});

const P = 'xmlns:p="p" xmlns:a="a" xmlns:r="r" xmlns:mc="mc"';
const sp = (text: string, ph = "", name = "Shape") =>
  `<p:sp><p:nvSpPr><p:cNvPr id="1" name="${name}"/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;

describe("PPTX details", () => {
  it("reads placeholders, groups, tables, fields and speaker notes", async () => {
    const slide1 = `<p:sld ${P}><p:cSld><p:spTree>
      ${sp("Body first", '<p:ph type="body" idx="1"/>')}
      ${sp("The title", '<p:ph type="title"/>')}
      ${sp("12", '<p:ph type="sldNum"/>')}
      ${sp("date", '<p:ph type="dt"/>')}
      <p:grpSp>${sp("Grouped")}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Empty"/></p:nvSpPr></p:sp></p:grpSp>
      <mc:AlternateContent><mc:Choice>${sp("Chosen")}</mc:Choice><mc:Fallback>${sp("Fallback")}</mc:Fallback></mc:AlternateContent>
      <mc:AlternateContent/>
      <p:graphicFrame><a:graphic><a:graphicData><a:tbl><a:tr><a:tc><a:txBody><a:p><a:r><a:t>c1</a:t></a:r><a:br/><a:r><a:t>line</a:t></a:r></a:p></a:txBody></a:tc><a:tc hMerge="1"><a:txBody><a:p><a:r><a:t>merged</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:fld><a:t>7</a:t></a:fld></a:p></a:txBody></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>
      <p:graphicFrame><a:graphic><a:graphicData/></a:graphic></p:graphicFrame>
      <p:pic/>
    </p:spTree></p:cSld></p:sld>`;
    const notes = `<p:notes ${P}><p:cSld><p:spTree>${sp("", '<p:ph type="sldImg"/>')}${sp("Say hello", '<p:ph type="body"/>')}${sp("3", '<p:ph type="sldNum"/>')}</p:spTree></p:cSld></p:notes>`;
    const bytes = zip({
      "ppt/presentation.xml": `<p:presentation ${P}><p:sldIdLst><p:sldId r:id="s1"/><p:sldId r:id="s2"/><p:sldId r:id="s3"/><p:sldId r:id="nope"/><p:sldId r:id="gone"/></p:sldIdLst></p:presentation>`,
      "ppt/_rels/presentation.xml.rels": rels([
        ["s1", "slide", "slides/slide1.xml"],
        ["s2", "slide", "slides/slide2.xml"],
        ["s3", "slide", "slides/slide3.xml"],
        ["gone", "slide", "slides/missing.xml"],
      ]),
      "ppt/slides/slide1.xml": slide1,
      "ppt/slides/_rels/slide1.xml.rels": rels([
        ["n", "notesSlide", "../notesSlides/notesSlide1.xml"],
      ]),
      "ppt/notesSlides/notesSlide1.xml": notes,
      "ppt/slides/slide2.xml": `<p:sld ${P}><p:cSld><p:spTree>${sp("Named title", "", "Title 1")}</p:spTree></p:cSld></p:sld>`,
      "ppt/slides/slide3.xml": `<p:sld ${P}><p:cSld/></p:sld>`,
    });
    const doc = await office(bytes);
    expect(doc.sections.map((s) => [s.title, s.text, s.notesStart])).toEqual([
      ["The title", "The title\nBody first\nGrouped\nChosen\nc1 line\t7\n\nSay hello", 47],
      ["Named title", "Named title", null],
      ["Slide 3", "", null],
    ]);
    const [hit] = (await doc.search("hello")).matches;
    expect(hit.inNotes).toBe(true);
    expect((await doc.search("chosen")).matches[0].inNotes).toBe(false);
  });

  it("puts notes alone on a slide without text", async () => {
    const bytes = zip({
      "ppt/presentation.xml": `<p:presentation ${P}><p:sldIdLst><p:sldId r:id="s1"/></p:sldIdLst></p:presentation>`,
      "ppt/_rels/presentation.xml.rels": rels([["s1", "slide", "slides/slide1.xml"]]),
      "ppt/slides/slide1.xml": `<p:sld ${P}><p:cSld><p:spTree/></p:cSld></p:sld>`,
      "ppt/slides/_rels/slide1.xml.rels": rels([["n", "notesSlide", "../notesSlides/n.xml"]]),
      "ppt/notesSlides/n.xml": `<p:notes ${P}><p:cSld><p:spTree>${sp("Only notes", '<p:ph type="body"/>')}</p:spTree></p:cSld></p:notes>`,
    });
    const doc = await office(bytes);
    expect(doc.sections[0]).toMatchObject({ title: "Slide 1", text: "Only notes", notesStart: 0 });
  });
});

const X = 'xmlns="x" xmlns:r="r"';

describe("XLSX details", () => {
  it("reads every cell type, shared formulas and missing parts", async () => {
    const sheet = `<worksheet ${X}><sheetData>
      <row r="1"><c r="A1" t="str"><f>"a"&amp;"b"</f><v>ab</v></c><c r="B1" t="e"><v>#DIV/0!</v></c><c r="C1" t="d"><v>2026-03-14</v></c><c r="D1" t="d"><v>bad</v></c><c r="E1" t="d"/></row>
      <row><c t="b"><v>0</v></c><c><v>abc</v></c><c><v> </v></c><c t="s"><v>99</v></c><c t="inlineStr"/><c t="s"/><c t="str"/><c t="b"/><c t="e"/><c t="inlineStr"><is><r><t>ri</t></r><r><t>ch_x000A_</t></r></is></c><c t="inlineStr"><is><t>_x_x00_x00GG_ _x0041_</t></is></c></row>
      <row r="4"><c r="A4"><f t="shared" si="0" ref="A4:A6">B4*2+$C$1+SUM(D:D)+Sheet1!E4+'My B4'!B4+"B4"+T[B4]+LOG10(4)+1E5+F$4+$G4+2:3</f><v>1</v></c></row>
      <row r="5"><c r="A5"><f t="shared" si="0"/><v>2</v></c><c r="B5"><f t="shared" si="9"/><v>3</v></c><c r="C5"><f/><v>4</v></c></row>
      <row r="1048577"><c r="A1048577"><v>1</v></c></row>
    </sheetData></worksheet>`;
    const bytes = zip({
      "xl/workbook.xml": `<workbook ${X}><workbookPr date1904="1"/><sheets><sheet name="Data" r:id="w1"/><sheet name="Chart" r:id="c1"/><sheet name="Gone" r:id="none"/><sheet name="Hidden" state="veryHidden" r:id="w2"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": rels([
        ["w1", "worksheet", "worksheets/sheet1.xml"],
        ["w2", "worksheet", "worksheets/sheet2.xml"],
        ["c1", "chartsheet", "chartsheets/sheet1.xml"],
        ["ss", "sharedStrings", "sharedStrings.xml"],
      ]),
      "xl/sharedStrings.xml": `<sst ${X}/>`,
      "xl/worksheets/sheet1.xml": sheet,
    });
    const doc = await office(bytes);
    expect(doc.sections.map((s) => s.title)).toEqual(["Data"]);
    const cells = doc.sections[0].cells;
    expect(cells.map((c) => [c.address, c.type, c.value, c.text, c.formula])).toEqual([
      ["A1", "text", "ab", "ab", '"a"&"b"'],
      ["B1", "error", "#DIV/0!", "#DIV/0!", null],
      ["C1", "number", 44633, "44633", null],
      ["A2", "boolean", false, "FALSE", null],
      ["B2", "text", "abc", "abc", null],
      ["D2", "text", "", "", null],
      ["J2", "text", "rich\n", "rich\n", null],
      ["K2", "text", "_x_x00_x00GG_ A", "_x_x00_x00GG_ A", null],
      [
        "A4",
        "number",
        1,
        "1",
        "B4*2+$C$1+SUM(D:D)+Sheet1!E4+'My B4'!B4+\"B4\"+T[B4]+LOG10(4)+1E5+F$4+$G4+2:3",
      ],
      [
        "A5",
        "number",
        2,
        "2",
        "B5*2+$C$1+SUM(D:D)+Sheet1!E5+'My B4'!B5+\"B4\"+T[B4]+LOG10(4)+1E5+F$4+$G5+3:4",
      ],
      ["B5", "number", 3, "3", null],
      ["C5", "number", 4, "4", null],
    ]);
  });

  it("works without styles or shared strings", async () => {
    const bytes = zip({
      "xl/workbook.xml": `<workbook ${X}><sheets><sheet name="S" r:id="w"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": rels([["w", "worksheet", "s.xml"]]),
      "xl/s.xml": `<worksheet ${X}><sheetData><row><c><v>1.5</v></c></row></sheetData></worksheet>`,
    });
    const doc = await office(bytes);
    expect(doc.sections[0].text).toBe("A1\t1.5");
  });

  it("names columns and shifts shared formulas", () => {
    expect([0, 25, 26, 701, 702, 16383].map(columnName)).toEqual([
      "A",
      "Z",
      "AA",
      "ZZ",
      "AAA",
      "XFD",
    ]);
    expect(shiftFormula("A1+B$2+$C3", 1, 1)).toBe("B2+C$2+$C4");
    expect(shiftFormula("A1", -1, 0)).toBe("#REF!");
    expect(shiftFormula("A1", 0, -1)).toBe("#REF!");
    expect(shiftFormula("XFD1+A1048576", 0, 0)).toBe("XFD1+A1048576");
    expect(shiftFormula("XFE1+ABCD1+A12345678", 1, 1)).toBe("XFE1+ABCD1+A12345678");
    expect(shiftFormula("A:A+$A:B+1:$2+$3:4+A$:B", 1, 1)).toBe("B:B+$A:C+2:$2+$3:5+A$:C");
    expect(shiftFormula("\"open+'x'!A1", 1, 1)).toBe("\"open+'x'!A1");
    expect(shiftFormula('"say ""A1"""&A1', 1, 0)).toBe('"say ""A1"""&A2');
    expect(shiftFormula("'it''s'!A1+T[x", 1, 0)).toBe("'it''s'!A2+T[x");
    expect(shiftFormula("A1:$:1", 1, 0)).toBe("A2:$:2");
  });
});

function xlsx(...sheets: string[]): Uint8Array {
  const files: Record<string, string> = {
    "xl/workbook.xml": `<workbook ${X}><sheets>${sheets
      .map((_, i) => `<sheet name="S${i + 1}" r:id="w${i + 1}"/>`)
      .join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": rels(
      sheets.map((_, i): [string, string, string] => [`w${i + 1}`, "worksheet", `s${i + 1}.xml`]),
    ),
  };
  sheets.forEach((rows, i) => {
    files[`xl/s${i + 1}.xml`] = `<worksheet ${X}><sheetData>${rows}</sheetData></worksheet>`;
  });
  return zip(files);
}

/** `count` rows with one text cell "hit" each in column A. */
const textRows = (count: number) =>
  Array.from(
    { length: count },
    (_, i) => `<row r="${i + 1}"><c r="A${i + 1}" t="inlineStr"><is><t>hit</t></is></c></row>`,
  ).join("");

describe("parity and scale (review round 1)", () => {
  it("searches 100 000 hits in linear time with the right cells, and caps the hits", async () => {
    const doc = await office(xlsx(textRows(100_000)));
    const started = performance.now();
    const all = await doc.search("hit", { maxMatches: 200_000 });
    expect(performance.now() - started).toBeLessThan(3000);
    expect(all.truncated).toBe(false);
    expect(all.matches).toHaveLength(100_000);
    const cells = [0, 54_321, 99_999].map((i) => all.matches[i].cell);
    expect(cells).toEqual(["A1", "A54322", "A100000"]);
    const capped = await doc.search("hit");
    expect(capped.matches).toHaveLength(10_000);
    expect(capped.truncated).toBe(true);
    expect(capped.matches[9_999].cell).toBe("A10000");
    const few = await doc.search("hit", { maxMatches: 2 });
    expect([few.matches.length, few.truncated]).toEqual([2, true]);
    // Same option semantics as PDF search: a positive integer.
    await expect(doc.search("hit", { maxMatches: 0 })).rejects.toThrow(RangeError);
    // The result is plain data, as for PDF.
    expect(JSON.parse(JSON.stringify(few))).toEqual(few);
  }, 60_000);

  it("refuses more cells than maxCells across visible sheets before reading them", async () => {
    expect(DEFAULT_OFFICE_LIMITS.maxCells).toBe(500_000);
    const rows = textRows(600);
    const maxCells = { officeLimits: { maxCells: 1200 } };
    expect((await office(xlsx(rows, rows), maxCells)).sections).toHaveLength(2);
    await expect(openDocument(xlsx(rows, rows, "<row><c/></row>"), maxCells)).rejects.toMatchObject(
      { code: "LIMIT_EXCEEDED" },
    );
    // 1.8 million cells: refused by counting, without building them.
    const huge = xlsx(`<row>${"<c/>".repeat(1_800_000)}</row>`);
    const started = performance.now();
    await expect(openDocument(huge)).rejects.toMatchObject({ code: "LIMIT_EXCEEDED" });
    expect(performance.now() - started).toBeLessThan(3000);
  }, 60_000);

  it("keeps one line per cell when a formula has line breaks", async () => {
    const doc = await office(
      xlsx(`<row r="2"><c r="C2"><f>IF(A2&gt;1,&#10;"big",&#13;&#10;"small")</f><v>0</v></c></row>
        <row r="3"><c r="C3" t="inlineStr"><is><t>needle</t></is></c></row>
        <row r="5"><c r="D5" t="inlineStr"><is><t>needle</t></is></c></row>`),
    );
    expect(doc.sections[0].cells[0].formula).toBe('IF(A2>1,\n"big",\r\n"small")');
    expect((await doc.search("needle")).matches.map((m) => m.cell)).toEqual(["C3", "D5"]);
    expect((await doc.search("big")).matches.map((m) => m.cell)).toEqual(["C2"]);
  });

  it("reads rows outside comments and CDATA, and reports an unclosed row", async () => {
    const doc = await office(
      xlsx(`<!-- <row><c><v>1</v></c></row> --><![CDATA[<row>]]><row><c><v>2</v></c></row><row/>`),
    );
    expect(doc.sections[0].text).toBe("A1\t2");
    await expect(openDocument(xlsx("<row><c><v>1</v></c>"))).rejects.toMatchObject({
      code: "DAMAGED_FILE",
    });
  });

  it("leaves out hidden DOCX runs, as the viewer", async () => {
    const hidden = `<w:p><w:r><w:t xml:space="preserve">Visible </w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t>SECRET</w:t></w:r><w:r><w:rPr><w:vanish w:val="0"/></w:rPr><w:t>shown</w:t></w:r></w:p>`;
    const doc = await office(docx(hidden));
    expect(doc.sections[0].text).toBe("Visible shown");
    expect((await doc.search("secret")).matches).toHaveLength(0);
  });

  it("leaves out hidden PPTX shapes and merged-away table cells, as the viewer", async () => {
    const hiddenShape = sp("HIDDENSHAPE").replace('name="Shape"', 'name="Shape" hidden="1"');
    const hiddenGroup = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="3" name="G" hidden="true"/></p:nvGrpSpPr>${sp("INGROUP")}</p:grpSp>`;
    const cell = (text: string, attrs = "") =>
      `<a:tc${attrs}><a:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></a:txBody></a:tc>`;
    const table = `<p:graphicFrame><a:graphic><a:graphicData><a:tbl><a:tr>${cell("a", ' gridSpan="2"')}${cell("GHOSTMERGED", ' hMerge="true"')}${cell("b")}</a:tr><a:tr>${cell("c")}${cell("GHOSTV", ' vMerge="true"')}${cell("d", ' hMerge="false"')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    const bytes = zip({
      "ppt/presentation.xml": `<p:presentation ${P}><p:sldIdLst><p:sldId r:id="s1"/></p:sldIdLst></p:presentation>`,
      "ppt/_rels/presentation.xml.rels": rels([["s1", "slide", "slides/slide1.xml"]]),
      "ppt/slides/slide1.xml": `<p:sld ${P}><p:cSld><p:spTree>${sp("Shown")}${hiddenShape}${hiddenGroup}${table}</p:spTree></p:cSld></p:sld>`,
    });
    const doc = await office(bytes);
    expect(doc.sections[0].text).toBe("Shown\na\tb\nc\td");
  });

  it("keeps the default when a limit is undefined or not a number", async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 4001; i++) files[`word/x${i}.xml`] = "<x/>";
    const many = docx(p("Hello"), files);
    for (const maxEntries of [undefined, Number.NaN, -1, "9999" as unknown as number]) {
      await expect(openDocument(many, { officeLimits: { maxEntries } })).rejects.toMatchObject({
        code: "LIMIT_EXCEEDED",
      });
    }
    expect((await office(many, { officeLimits: { maxEntries: 5000 } })).format).toBe("docx");
  });
});

describe("limits and damaged files", () => {
  const minimal = () => docx(p("Hello"));

  it("refuses files, entries and archives over the limits", async () => {
    const limit = (officeLimits: object) => openDocument(minimal(), { officeLimits });
    await expect(limit({ maxFileBytes: 10 })).rejects.toMatchObject({ code: "LIMIT_EXCEEDED" });
    await expect(limit({ maxEntries: 0 })).rejects.toMatchObject({ code: "LIMIT_EXCEEDED" });
    await expect(limit({ maxPartBytes: 10 })).rejects.toMatchObject({ code: "LIMIT_EXCEEDED" });
    await expect(limit({ maxXmlDepth: 2 })).rejects.toMatchObject({ code: "LIMIT_EXCEEDED" });
    const twoParts = docx(p("Hello"), { "word/other.xml": "<x/>" });
    const sizes = new Uint8Array(twoParts);
    await expect(
      openDocument(sizes, { officeLimits: { maxTotalBytes: 150 } }),
    ).rejects.toMatchObject({ code: "LIMIT_EXCEEDED" });
    expect(DEFAULT_OFFICE_LIMITS.maxEntries).toBe(4000);
  });

  it("refuses a ZIP bomb by its compression ratio, quickly", async () => {
    const bomb = docx(p("Hello"), { "word/media/bomb.xml": "a".repeat(4 * 1024 * 1024) });
    const started = Date.now();
    await expect(openDocument(bomb)).rejects.toMatchObject({ code: "LIMIT_EXCEEDED" });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("stops inflating an entry that is larger than its header says", async () => {
    const big = `<w:document ${W}><w:body>${p("x".repeat(2 * 1024 * 1024))}</w:body></w:document>`;
    const bytes = zip({ "word/document.xml": big });
    lieAboutSize(bytes, "word/document.xml", 100);
    const started = Date.now();
    await expect(openDocument(bytes)).rejects.toMatchObject({ code: "DAMAGED_FILE" });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("reports damaged archives and XML", async () => {
    const damaged = { code: "DAMAGED_FILE" };
    const good = minimal();
    // No end of central directory: only the local header that detection reads.
    const noDirectory = good.slice(0, centralDirectoryOffset(good));
    await expect(openDocument(noDirectory)).rejects.toMatchObject(damaged);
    // Central directory cut short.
    const truncated = new Uint8Array(good);
    new DataView(truncated.buffer).setUint16(eocd(truncated) + 10, 5, true);
    await expect(openDocument(truncated)).rejects.toMatchObject(damaged);
    // A second entry whose name runs past the directory.
    const longName = docx(p("Hello"), { "word/other.xml": "<x/>" });
    const second = centralDirectoryOffset(longName) + 46 + "word/document.xml".length;
    new DataView(longName.buffer).setUint16(second + 28, 60000, true);
    await expect(openDocument(longName)).rejects.toMatchObject(damaged);
    // ZIP64 marker.
    const zip64 = new Uint8Array(good);
    new DataView(zip64.buffer).setUint16(eocd(zip64) + 10, 0xffff, true);
    await expect(openDocument(zip64)).rejects.toMatchObject(damaged);
    // Local header missing, data truncated, unknown method, stored size mismatch, bad deflate.
    const noLocal = new Uint8Array(good);
    new DataView(noLocal.buffer).setUint32(centralDirectoryOffset(noLocal) + 42, 3, true);
    await expect(openDocument(noLocal)).rejects.toMatchObject(damaged);
    const pastEnd = new Uint8Array(good);
    new DataView(pastEnd.buffer).setUint32(centralDirectoryOffset(pastEnd) + 20, 1e6, true);
    await expect(openDocument(pastEnd)).rejects.toMatchObject(damaged);
    const method = new Uint8Array(good);
    new DataView(method.buffer).setUint16(centralDirectoryOffset(method) + 10, 12, true);
    await expect(openDocument(method)).rejects.toMatchObject(damaged);
    const stored = zip({ "word/document.xml": `<w:document ${W}/>` }, 0);
    expect((await office(stored)).sections).toEqual([]);
    lieAboutSize(stored, "word/document.xml", 5);
    await expect(openDocument(stored)).rejects.toMatchObject(damaged);
    const garbage = new Uint8Array(good);
    const data = localDataOffset(garbage);
    garbage.fill(0xff, data, data + 8);
    await expect(openDocument(garbage)).rejects.toMatchObject(damaged);
    // Malformed XML and a missing main part behind a matching name.
    await expect(openDocument(zip({ "word/document.xml": "<w:document" }))).rejects.toMatchObject(
      damaged,
    );
    await expect(openDocument(zip({ "xl/workbook.xml": "" }))).rejects.toMatchObject(damaged);
  });

  it("refuses encrypted entries and other files", async () => {
    const encrypted = minimal();
    new DataView(encrypted.buffer).setUint16(centralDirectoryOffset(encrypted) + 8, 1, true);
    await expect(openDocument(encrypted)).rejects.toMatchObject({ code: "UNSUPPORTED_FILE" });
    const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);
    await expect(openDocument(ole)).rejects.toMatchObject({ code: "UNSUPPORTED_FILE" });
    await expect(openDocument(zip({ "content.xml": "<x/>" }))).rejects.toMatchObject({
      code: "UNSUPPORTED_FILE",
    });
  });
});

function eocd(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = bytes.length - 22; i >= 0; i--) if (view.getUint32(i, true) === 0x06054b50) return i;
  throw new Error("no EOCD");
}

function centralDirectoryOffset(bytes: Uint8Array): number {
  return new DataView(bytes.buffer, bytes.byteOffset).getUint32(eocd(bytes) + 16, true);
}

function localDataOffset(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  return 30 + view.getUint16(26, true) + view.getUint16(28, true);
}

/** Writes a smaller uncompressed size into an entry's central directory record. */
function lieAboutSize(bytes: Uint8Array, name: string, size: number): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  let offset = centralDirectoryOffset(bytes);
  const decoder = new TextDecoder();
  while (view.getUint32(offset, true) === 0x02014b50) {
    const nameLength = view.getUint16(offset + 28, true);
    if (decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength)) === name) {
      view.setUint32(offset + 24, size, true);
      return;
    }
    offset +=
      46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
  }
  throw new Error(`no entry ${name}`);
}
