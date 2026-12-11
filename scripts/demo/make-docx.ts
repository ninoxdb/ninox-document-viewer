/**
 * Writes `samples/documents/newsletter.docx`, a two-page fictional club newsletter for the demo:
 * headings, mixed text formatting, a bullet list, a picture, a table, a header and a footer.
 * Everything is generated here, so the file contains no real data and can be rebuilt
 * byte-for-byte.
 *
 * Run from the repo root: `node scripts/demo/make-docx.ts` (Node 24 strips the types).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import JSZip from "jszip";
import { CLUB, FIXED_DATE, makeLandscapePng } from "./art.ts";

const OUTPUT = resolve(import.meta.dirname, "../../samples/documents/newsletter.docx");
const IMAGE_WIDTH = 450;
const IMAGE_HEIGHT = 200;
const EMU_PER_PIXEL = 9525; // 914400 EMU per inch / 96 px per inch

const NS = [
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"',
].join(" ");

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

interface RunFormat {
  bold?: boolean;
  italic?: boolean;
  color?: string;
}

function run(text: string, format: RunFormat = {}): string {
  const props = [
    format.bold ? "<w:b/>" : "",
    format.italic ? "<w:i/>" : "",
    format.color ? `<w:color w:val="${format.color}"/>` : "",
  ].join("");
  const rPr = props ? `<w:rPr>${props}</w:rPr>` : "";
  return `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
}

function paragraph(content: string, style?: string, extraProps = ""): string {
  const pPr =
    style || extraProps
      ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${extraProps}</w:pPr>`
      : "";
  return `<w:p>${pPr}${content}</w:p>`;
}

function heading(text: string, level: 1 | 2): string {
  return paragraph(run(text), `Heading${level}`);
}

function bullet(text: string): string {
  return paragraph(
    run(text),
    "ListParagraph",
    '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>',
  );
}

const pageBreak = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';

function tableCell(text: string, widthTwips: number, header: boolean): string {
  const shading = header ? '<w:shd w:val="clear" w:color="auto" w:fill="1F4E79"/>' : "";
  const content = header ? run(text, { bold: true, color: "FFFFFF" }) : run(text);
  return `<w:tc><w:tcPr><w:tcW w:w="${widthTwips}" w:type="dxa"/>${shading}</w:tcPr>${paragraph(content)}</w:tc>`;
}

function table(rows: string[][]): string {
  const widths = [3000, 3000, 3026];
  const border = (side: string) =>
    `<w:${side} w:val="single" w:sz="8" w:space="0" w:color="404040"/>`;
  const borders = ["top", "left", "bottom", "right", "insideH", "insideV"].map(border).join("");
  const grid = widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("");
  const body = rows
    .map((cells, rowIndex) => {
      const tcs = cells
        .map((cell, i) => tableCell(cell, widths[i] ?? 3000, rowIndex === 0))
        .join("");
      return `<w:tr>${tcs}</w:tr>`;
    })
    .join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="9026" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl>`;
}

function inlineImage(relId: string, widthPx: number, heightPx: number): string {
  const cx = widthPx * EMU_PER_PIXEL;
  const cy = heightPx * EMU_PER_PIXEL;
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Mountain lake at dusk"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="lake.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

function documentXml(): string {
  const body = [
    heading(`${CLUB} Newsletter`, 1),
    paragraph(
      run("Spring edition  ·  ", { color: "595959" }) +
        run("a fictional sample document for NinoxDocumentViewer", {
          italic: true,
          color: "595959",
        }),
    ),
    paragraph(
      run("Welcome back! The snow is ") +
        run("finally", { italic: true }) +
        run(" off the lower trails, the huts are opening, and the ") +
        run("2026 season", { bold: true }) +
        run(" starts this month. Here is what is planned, what has changed, and how to join."),
    ),
    heading("Season highlights", 2),
    bullet(
      "Eleven guided day hikes, three of them new: the Lake Circuit, the Larch Ridge and the Old Mill Trail.",
    ),
    bullet("Two overnight trips with a hut stay; places are limited to twelve people each."),
    bullet("A free first-aid refresher on the first Saturday of the season."),
    bullet("New member rate for under-26s: half price, same trips."),
    paragraph(
      run("Registration opens: ") +
        "<w:r><w:tab/></w:r>" +
        run("1 April", { bold: true, color: "1F4E79" }),
    ),
    heading("Picture of the month", 2),
    paragraph(inlineImage("rIdImage1", IMAGE_WIDTH, IMAGE_HEIGHT)),
    paragraph(
      run("Figure 1: the lake at dusk, seen from the viewpoint on the Lake Circuit.", {
        italic: true,
      }),
    ),
    paragraph(
      run(
        "Thank you to everyone who sent photos this winter. The best one is printed on the cover of the " +
          "season programme, and the runners-up will hang in the club room.",
      ),
    ),
    pageBreak,
    heading("Trip calendar", 1),
    paragraph(run("The first four trips of the season. All start at the main car park at 07:30.")),
    table([
      ["Trip", "Date", "Level"],
      ["Lake Circuit", "Sat 11 April", "Easy"],
      ["Old Mill Trail", "Sat 25 April", "Easy"],
      ["Larch Ridge", "Sat 9 May", "Moderate"],
      ["Hut weekend", "23 – 24 May", "Moderate"],
    ]),
    paragraph(run("")),
    heading("Safety first", 2),
    paragraph(
      run(
        "Every trip leader carries a first-aid kit and a group shelter, and every trip has a turn-back " +
          "time that is announced at the start. If the weather turns, we turn around: ",
      ) +
        run("no summit is worth a bad evening", { bold: true }) +
        run("."),
    ),
    paragraph(
      run(
        "New this year: a short safety briefing at the start of each trip, led by a different member " +
          "each time. If you would like to try it, tell the trip leader in advance.",
      ),
    ),
    heading("How to join", 2),
    paragraph(
      run(
        "Membership runs from April to March. Fill in the membership form, pick the Basic plan for " +
          "guided day hikes or the Pro plan to add overnight trips, and bring it to any trip. " +
          "Questions are always welcome at the club room on Wednesday evenings.",
      ),
    ),
    paragraph(run("See you on the trail!", { bold: true, color: "1F4E79" })),
  ].join("");

  const sectPr =
    '<w:sectPr><w:headerReference w:type="default" r:id="rIdHeader1"/><w:footerReference w:type="default" r:id="rIdFooter1"/>' +
    '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>';

  return `${XML_HEADER}<w:document ${NS}><w:body>${body}${sectPr}</w:body></w:document>`;
}

function headerFooterXml(tag: "hdr" | "ftr", text: string): string {
  return `${XML_HEADER}<w:${tag} ${NS}>${paragraph(run(text, { color: "595959" }), undefined, '<w:jc w:val="center"/>')}</w:${tag}>`;
}

const stylesXml = `${XML_HEADER}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr><w:rPr><w:b/><w:color w:val="1F4E79"/><w:sz w:val="36"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="200" w:after="80"/></w:pPr><w:rPr><w:b/><w:color w:val="2E75B6"/><w:sz w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr></w:style>
</w:styles>`;

const numberingXml = `${XML_HEADER}<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/></w:rPr></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
</w:numbering>`;

const settingsXml = `${XML_HEADER}<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:defaultTabStop w:val="1440"/></w:settings>`;

const contentTypesXml = `${XML_HEADER}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>
<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`;

const rootRelsXml = `${XML_HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`;

const documentRelsXml = `${XML_HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rIdNumbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
<Relationship Id="rIdSettings" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
<Relationship Id="rIdHeader1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>
<Relationship Id="rIdFooter1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
<Relationship Id="rIdImage1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>
</Relationships>`;

const coreXml = `${XML_HEADER}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Club newsletter</dc:title><dc:creator>NinoxDocumentViewer demo samples</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">2026-01-01T00:00:00Z</dcterms:created></cp:coreProperties>`;

async function main(): Promise<void> {
  const zip = new JSZip();
  const files: Record<string, string | Buffer> = {
    "[Content_Types].xml": contentTypesXml,
    "_rels/.rels": rootRelsXml,
    "docProps/core.xml": coreXml,
    "word/document.xml": documentXml(),
    "word/styles.xml": stylesXml,
    "word/numbering.xml": numberingXml,
    "word/settings.xml": settingsXml,
    "word/header1.xml": headerFooterXml("hdr", `${CLUB} · Newsletter · Spring 2026`),
    "word/footer1.xml": headerFooterXml("ftr", `${CLUB} (fictional)`),
    "word/_rels/document.xml.rels": documentRelsXml,
    "word/media/image1.png": makeLandscapePng(IMAGE_WIDTH, IMAGE_HEIGHT),
  };
  for (const [path, content] of Object.entries(files)) {
    zip.file(path, content, { date: FIXED_DATE, createFolders: false });
  }
  const bytes = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, bytes);
  console.warn(`Wrote ${OUTPUT} (${bytes.length} bytes)`);
}

await main();
