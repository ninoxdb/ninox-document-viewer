/**
 * Writes `tests/fixtures/documents/sample.docx`, a synthetic three-page Word document used by
 * the DOCX viewer tests. Everything is generated here (text, XML parts, the PNG image), so the
 * fixture contains no real data and can be rebuilt byte-for-byte.
 *
 * Run from the repo root: `node scripts/make-docx-fixture.ts` (Node 24 strips the types).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import JSZip from "jszip";

const OUTPUT = resolve(import.meta.dirname, "../tests/fixtures/documents/sample.docx");
// Fixed timestamp so regenerating the fixture produces identical bytes.
const FIXED_DATE = new Date("2026-01-01T00:00:00Z");

const IMAGE_WIDTH = 240;
const IMAGE_HEIGHT = 160;
const EMU_PER_PIXEL = 9525; // 914400 EMU per inch / 96 px per inch

const NS = [
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"',
].join(" ");

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, crc]);
}

/** A colour gradient with a dark diagonal band and a red disc, so it is easy to spot. */
function makePng(width: number, height: number): Buffer {
  const rowLength = 1 + width * 3;
  const raw = Buffer.alloc(rowLength * height);
  for (let y = 0; y < height; y++) {
    raw[y * rowLength] = 0; // filter type "none"
    for (let x = 0; x < width; x++) {
      const offset = y * rowLength + 1 + x * 3;
      const inDisc = (x - width * 0.7) ** 2 + (y - height * 0.5) ** 2 < (height * 0.25) ** 2;
      const onBand = Math.abs(x - y * (width / height)) < 6;
      const rgb = inDisc
        ? [220, 40, 40]
        : onBand
          ? [20, 20, 20]
          : [Math.round((x / width) * 255), Math.round((y / height) * 255), 200];
      raw.set(rgb, offset);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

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
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Synthetic gradient"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="gradient.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

const filler = [
  "The widget assembly line processed a steady volume of synthetic orders throughout the period. ",
  "Each figure in this document is invented for testing and does not describe any real company. ",
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt. ",
].join("");

function documentXml(): string {
  const body = [
    heading("Quarterly Widget Report", 1),
    paragraph(
      run("This synthetic report mixes ") +
        run("bold", { bold: true }) +
        run(", ") +
        run("italic", { italic: true }) +
        run(" and ") +
        run("coloured", { color: "C00000" }) +
        run(" text, plus ") +
        run("bold blue italic", { bold: true, italic: true, color: "1F4E79" }) +
        run(" runs."),
    ),
    heading("Highlights", 2),
    bullet("Output of model A widgets rose by twelve percent."),
    bullet("The blue gadget line was retired as planned."),
    bullet("Average delivery time stayed below three days."),
    paragraph(run("Status:") + "<w:r><w:tab/></w:r>" + run("on track")),
    heading("Production chart", 2),
    paragraph(inlineImage("rIdImage1", IMAGE_WIDTH, IMAGE_HEIGHT)),
    paragraph(run("Figure 1: synthetic gradient image.", { italic: true })),
    paragraph(run(filler)),
    pageBreak,
    heading("Data Table", 1),
    paragraph(run("Units shipped per region (fictional figures):")),
    table([
      ["Region", "Units", "Change"],
      ["North", "1,200", "+4%"],
      ["South", "980", "-2%"],
      ["East", "1,430", "+9%"],
    ]),
    paragraph(run("")),
    ...Array.from({ length: 4 }, () => paragraph(run(filler))),
    pageBreak,
    heading("Notes", 1),
    paragraph(run("Closing remarks for the synthetic report.", { bold: true })),
    ...Array.from({ length: 3 }, () => paragraph(run(filler))),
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

const coreXml = `${XML_HEADER}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Synthetic DOCX fixture</dc:title><dc:creator>NinoxDocumentViewer fixture script</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">2026-01-01T00:00:00Z</dcterms:created></cp:coreProperties>`;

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
    "word/header1.xml": headerFooterXml("hdr", "NinoxDocumentViewer synthetic fixture – header"),
    "word/footer1.xml": headerFooterXml("ftr", "Example Widgets Ltd. (fictional) – footer"),
    "word/_rels/document.xml.rels": documentRelsXml,
    "word/media/image1.png": makePng(IMAGE_WIDTH, IMAGE_HEIGHT),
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
