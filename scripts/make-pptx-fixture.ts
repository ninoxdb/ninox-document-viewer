/**
 * Writes `tests/fixtures/documents/sample.pptx`, a synthetic three-slide presentation used by the
 * PPTX viewer tests: text and a picture, a table and a shape, and a bar chart. Everything is
 * generated here (text, XML parts, the PNG image), so the fixture contains no real data and can
 * be rebuilt byte-for-byte.
 *
 * Run from the repo root: `node scripts/make-pptx-fixture.ts` (Node 24 strips the types).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import JSZip from "jszip";

const OUTPUT = resolve(import.meta.dirname, "../tests/fixtures/documents/sample.pptx");
// Fixed timestamp so regenerating the fixture produces identical bytes.
const FIXED_DATE = new Date("2026-01-01T00:00:00Z");

const EMU_PER_PIXEL = 9525; // 914400 EMU per inch / 96 px per inch
// 16:9, 1280 × 720 px (960 × 540 pt).
const SLIDE_WIDTH = 1280 * EMU_PER_PIXEL;
const SLIDE_HEIGHT = 720 * EMU_PER_PIXEL;
const IMAGE_WIDTH = 240;
const IMAGE_HEIGHT = 160;

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS_A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
const NS_R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const NS_P = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const NS_C = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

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

/** Position and size in pixels. */
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function xfrm(box: Box, prefix: "a" | "p"): string {
  return (
    `<${prefix}:xfrm><a:off x="${box.x * EMU_PER_PIXEL}" y="${box.y * EMU_PER_PIXEL}"/>` +
    `<a:ext cx="${box.width * EMU_PER_PIXEL}" cy="${box.height * EMU_PER_PIXEL}"/></${prefix}:xfrm>`
  );
}

interface Paragraph {
  text: string;
  sizePt: number;
  bold?: boolean;
  color?: string;
  bullet?: boolean;
}

function paragraphXml(p: Paragraph): string {
  const bullet = p.bullet
    ? '<a:pPr marL="342900" indent="-342900"><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr>'
    : "<a:pPr><a:buNone/></a:pPr>";
  const runProps =
    `<a:rPr lang="en-US" sz="${p.sizePt * 100}"${p.bold ? ' b="1"' : ""} dirty="0">` +
    `<a:solidFill><a:srgbClr val="${p.color ?? "1F1F1F"}"/></a:solidFill>` +
    '<a:latin typeface="Arial"/></a:rPr>';
  return `<a:p>${bullet}<a:r>${runProps}<a:t>${escapeXml(p.text)}</a:t></a:r></a:p>`;
}

function textBox(id: number, name: string, box: Box, paragraphs: Paragraph[]): string {
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr>${xfrm(box, "a")}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
    '<p:txBody><a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720"><a:noAutofit/></a:bodyPr><a:lstStyle/>' +
    `${paragraphs.map(paragraphXml).join("")}</p:txBody></p:sp>`
  );
}

function roundedRectangle(id: number, box: Box, text: string): string {
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Callout"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr>${xfrm(box, "a")}<a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom>` +
    '<a:solidFill><a:srgbClr val="2E75B6"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="1F4E79"/></a:solidFill></a:ln></p:spPr>' +
    '<p:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/>' +
    `<a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="en-US" sz="2000" b="1" dirty="0"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:latin typeface="Arial"/></a:rPr><a:t>${escapeXml(text)}</a:t></a:r></a:p>` +
    "</p:txBody></p:sp>"
  );
}

function picture(id: number, box: Box, relId: string): string {
  return (
    `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Gradient picture" descr="Synthetic gradient"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
    `<p:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr>${xfrm(box, "a")}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
  );
}

function tableCell(text: string, header: boolean): string {
  const fill = header ? "1F4E79" : "EAF1FB";
  const color = header ? "FFFFFF" : "1F1F1F";
  return (
    `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1800"${header ? ' b="1"' : ""} dirty="0">` +
    `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:latin typeface="Arial"/></a:rPr><a:t>${escapeXml(text)}</a:t></a:r></a:p></a:txBody>` +
    `<a:tcPr><a:solidFill><a:srgbClr val="${fill}"/></a:solidFill></a:tcPr></a:tc>`
  );
}

function table(id: number, box: Box, rows: string[][]): string {
  const columnWidth = Math.round((box.width / rows[0].length) * EMU_PER_PIXEL);
  const rowHeight = Math.round((box.height / rows.length) * EMU_PER_PIXEL);
  const grid = rows[0].map(() => `<a:gridCol w="${columnWidth}"/>`).join("");
  const body = rows
    .map(
      (cells, r) =>
        `<a:tr h="${rowHeight}">${cells.map((cell) => tableCell(cell, r === 0)).join("")}</a:tr>`,
    )
    .join("");
  return (
    `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Region table"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>` +
    `${xfrm(box, "p")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">` +
    `<a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid>${grid}</a:tblGrid>${body}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
  );
}

function chartFrame(id: number, box: Box, relId: string): string {
  return (
    `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Shipments chart"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>` +
    `${xfrm(box, "p")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">` +
    `<c:chart ${NS_C} r:id="${relId}"/></a:graphicData></a:graphic></p:graphicFrame>`
  );
}

function slideXml(shapes: string): string {
  return (
    `${XML_HEADER}<p:sld ${NS_A} ${NS_R} ${NS_P}><p:cSld><p:spTree>` +
    '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
    `${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
  );
}

const TITLE_BOX: Box = { x: 80, y: 48, width: 1120, height: 96 };

const slides = [
  slideXml(
    textBox(2, "Title", TITLE_BOX, [
      { text: "Quarterly Widget Review", sizePt: 40, bold: true, color: "1F4E79" },
    ]) +
      textBox(3, "Subtitle", { x: 80, y: 160, width: 760, height: 200 }, [
        { text: "Synthetic presentation for the NinoxDocumentViewer tests.", sizePt: 24 },
        { text: "All names and figures are fictional.", sizePt: 18, color: "595959" },
      ]) +
      picture(4, { x: 900, y: 180, width: IMAGE_WIDTH, height: IMAGE_HEIGHT }, "rIdImage1"),
  ),
  slideXml(
    textBox(2, "Title", TITLE_BOX, [
      { text: "Units shipped per region", sizePt: 36, bold: true, color: "1F4E79" },
    ]) +
      table(3, { x: 80, y: 180, width: 640, height: 240 }, [
        ["Region", "Units"],
        ["North", "1,200"],
        ["South", "950"],
        ["East", "1,430"],
      ]) +
      roundedRectangle(4, { x: 820, y: 220, width: 360, height: 160 }, "Fictional figures"),
  ),
  slideXml(
    textBox(2, "Title", TITLE_BOX, [
      { text: "Shipments by quarter", sizePt: 36, bold: true, color: "1F4E79" },
    ]) +
      chartFrame(3, { x: 80, y: 160, width: 720, height: 440 }, "rIdChart1") +
      textBox(4, "Notes", { x: 840, y: 200, width: 380, height: 300 }, [
        { text: "Growth in every quarter", sizePt: 20, bullet: true },
        { text: "No real data", sizePt: 20, bullet: true },
        { text: "Closing remarks for the synthetic presentation.", sizePt: 16, color: "595959" },
      ]),
  ),
];

const chartXml = `${XML_HEADER}<c:chartSpace ${NS_C} ${NS_A} ${NS_R}><c:roundedCorners val="0"/><c:chart>
<c:autoTitleDeleted val="1"/><c:plotArea><c:layout/>
<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>
<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>Units</c:v></c:tx>
<c:spPr><a:solidFill><a:srgbClr val="2E75B6"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/>
<c:cat><c:strLit><c:ptCount val="4"/><c:pt idx="0"><c:v>Q1</c:v></c:pt><c:pt idx="1"><c:v>Q2</c:v></c:pt><c:pt idx="2"><c:v>Q3</c:v></c:pt><c:pt idx="3"><c:v>Q4</c:v></c:pt></c:strLit></c:cat>
<c:val><c:numLit><c:formatCode>General</c:formatCode><c:ptCount val="4"/><c:pt idx="0"><c:v>320</c:v></c:pt><c:pt idx="1"><c:v>410</c:v></c:pt><c:pt idx="2"><c:v>480</c:v></c:pt><c:pt idx="3"><c:v>560</c:v></c:pt></c:numLit></c:val>
</c:ser><c:gapWidth val="80"/><c:axId val="1001"/><c:axId val="1002"/></c:barChart>
<c:catAx><c:axId val="1001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="0"/><c:tickLblPos val="nextTo"/><c:crossAx val="1002"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/></c:catAx>
<c:valAx><c:axId val="1002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines/><c:numFmt formatCode="General" sourceLinked="0"/><c:tickLblPos val="nextTo"/><c:crossAx val="1001"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>
</c:plotArea><c:plotVisOnly val="1"/></c:chart></c:chartSpace>`;

const themeXml = `${XML_HEADER}<a:theme ${NS_A} name="Fixture"><a:themeElements>
<a:clrScheme name="Fixture"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F4E79"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>
<a:accent1><a:srgbClr val="2E75B6"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6>
<a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme>
<a:fontScheme name="Fixture"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>
<a:fmtScheme name="Fixture">
<a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
<a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>
</a:fmtScheme></a:themeElements></a:theme>`;

const emptyTree =
  '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree>';

const slideMasterXml = `${XML_HEADER}<p:sldMaster ${NS_A} ${NS_R} ${NS_P}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>${emptyTree}</p:cSld>
<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`;

const slideLayoutXml = `${XML_HEADER}<p:sldLayout ${NS_A} ${NS_R} ${NS_P} type="blank" preserve="1"><p:cSld name="Blank">${emptyTree}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;

const presentationXml = `${XML_HEADER}<p:presentation ${NS_A} ${NS_R} ${NS_P}>
<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rIdMaster1"/></p:sldMasterIdLst>
<p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rIdSlide${i + 1}"/>`).join("")}</p:sldIdLst>
<p:sldSz cx="${SLIDE_WIDTH}" cy="${SLIDE_HEIGHT}"/><p:notesSz cx="${SLIDE_HEIGHT}" cy="${SLIDE_WIDTH}"/></p:presentation>`;

function relationships(entries: Array<[id: string, type: string, target: string]>): string {
  return (
    `${XML_HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    entries
      .map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`)
      .join("") +
    "</Relationships>"
  );
}

const presentationRelsXml = relationships([
  ["rIdMaster1", `${REL}/slideMaster`, "slideMasters/slideMaster1.xml"],
  ["rIdTheme1", `${REL}/theme`, "theme/theme1.xml"],
  ...slides.map(
    (_, i) =>
      [`rIdSlide${i + 1}`, `${REL}/slide`, `slides/slide${i + 1}.xml`] as [string, string, string],
  ),
]);

const layoutRel: [string, string, string] = [
  "rId1",
  `${REL}/slideLayout`,
  "../slideLayouts/slideLayout1.xml",
];

const contentTypesXml = `${XML_HEADER}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
${slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join("\n")}
<Override PartName="/ppt/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`;

const rootRelsXml = relationships([
  ["rId1", `${REL}/officeDocument`, "ppt/presentation.xml"],
  [
    "rId2",
    "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties",
    "docProps/core.xml",
  ],
]);

const coreXml = `${XML_HEADER}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Synthetic PPTX fixture</dc:title><dc:creator>NinoxDocumentViewer fixture script</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">2026-01-01T00:00:00Z</dcterms:created></cp:coreProperties>`;

async function main(): Promise<void> {
  const zip = new JSZip();
  const files: Record<string, string | Buffer> = {
    "[Content_Types].xml": contentTypesXml,
    "_rels/.rels": rootRelsXml,
    "docProps/core.xml": coreXml,
    "ppt/presentation.xml": presentationXml,
    "ppt/_rels/presentation.xml.rels": presentationRelsXml,
    "ppt/slideMasters/slideMaster1.xml": slideMasterXml,
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": relationships([
      ["rId1", `${REL}/slideLayout`, "../slideLayouts/slideLayout1.xml"],
      ["rId2", `${REL}/theme`, "../theme/theme1.xml"],
    ]),
    "ppt/slideLayouts/slideLayout1.xml": slideLayoutXml,
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": relationships([
      ["rId1", `${REL}/slideMaster`, "../slideMasters/slideMaster1.xml"],
    ]),
    "ppt/theme/theme1.xml": themeXml,
    "ppt/slides/slide1.xml": slides[0],
    "ppt/slides/_rels/slide1.xml.rels": relationships([
      layoutRel,
      ["rIdImage1", `${REL}/image`, "../media/image1.png"],
    ]),
    "ppt/slides/slide2.xml": slides[1],
    "ppt/slides/_rels/slide2.xml.rels": relationships([layoutRel]),
    "ppt/slides/slide3.xml": slides[2],
    "ppt/slides/_rels/slide3.xml.rels": relationships([
      layoutRel,
      ["rIdChart1", `${REL}/chart`, "../charts/chart1.xml"],
    ]),
    "ppt/charts/chart1.xml": chartXml,
    "ppt/media/image1.png": makePng(IMAGE_WIDTH, IMAGE_HEIGHT),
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
