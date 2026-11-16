import { strToU8, zipSync } from "fflate";
import { files } from "./support/files";
import { expect, test } from "./fixtures";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const OFFICE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const HOST = "attacker.invalid";

/** A DOCX whose font name hides a url( in an escaped custom property used through var(). */
function hostileDocx(): Buffer {
  const font = `a;--e:\\75rl(https://${HOST}/v.png);background:var(--e)`;
  const attr = font.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const parts = {
    "[Content_Types].xml":
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${REL_NS}"><Relationship Id="rId1" Type="${OFFICE_REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/_rels/document.xml.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${REL_NS}"><Relationship Id="rId1" Type="${OFFICE_REL}/styles" Target="styles.xml"/></Relationships>`,
    "word/styles.xml":
      `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}>` +
      `<w:style w:type="paragraph" w:styleId="Var"><w:name w:val="Var"/><w:rPr><w:rFonts w:ascii="${attr}"/></w:rPr></w:style></w:styles>`,
    "word/document.xml":
      `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>` +
      '<w:p><w:pPr><w:pStyle w:val="Var"/></w:pPr><w:r><w:t>hostile paragraph</w:t></w:r></w:p>' +
      '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>',
  };
  return Buffer.from(
    zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)]))),
  );
}

test("a DOCX cannot make the browser load a URL through an escaped custom property", async ({
  viewer,
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes(HOST)) requests.push(request.url());
  });
  await viewer.open({
    name: "hostile.docx",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: hostileDocx(),
  });
  await expect(page.getByText("hostile paragraph")).toBeVisible();
  // Give a background image load a chance to start.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  expect(requests).toEqual([]);
  const styleText = await page.evaluate(() =>
    [...document.querySelectorAll("style")].map((s) => s.textContent ?? "").join("\n"),
  );
  expect(styleText).not.toContain(HOST);
});

test("list markers of a normal DOCX survive the style filter", async ({ viewer, page }) => {
  await viewer.open(files.docx);
  await expect(page.getByText("Quarterly Widget Report")).toBeVisible();
  const markers = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("p[class*='-num-']")].map(
      (p) => getComputedStyle(p, "::before").content,
    ),
  );
  expect(markers.length).toBeGreaterThan(0);
  expect(markers.every((content) => content.includes("•"))).toBe(true);
});
