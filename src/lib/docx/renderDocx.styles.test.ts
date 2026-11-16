/**
 * S2 (hardening spec): docx-preview writes font names from the document into CSS unescaped. The
 * generated CSS must be rendered into a detached style container, reduced to rules scoped to the
 * class prefix (plus `@font-face` with `data:` sources) and only then reach the host document.
 */
import JSZip from "jszip";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadSampleDocx } from "../../../tests/fixtures/docx/factories";
import { DEFAULT_DOCX_CLASS_PREFIX, renderDocx } from "./renderDocx";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const OFFICE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const EXTERNAL_URL = "https://t.example/p";

// Font names as an attacker would write them (XML-escaped in the attribute, raw once parsed).
// docx-preview quotes names that contain whitespace, so the first two have none and reach the CSS
// raw; the third breaks out of the quoting with its own quote.
const BREAKOUT_FONT = "x;}</style><script>window.__fontxss=1</script>";
const URL_FONT = `x;}body{background:url(${EXTERNAL_URL})}`;
const QUOTE_FONT = `x' ;} body{background:url(${EXTERNAL_URL}?q)} p{font-family:'y`;
// CSS escapes hide unscoped selectors from a bracket-matching scope check (no whitespace: unquoted).
const ESCAPED_PAREN_FONT = `x;}.${DEFAULT_DOCX_CLASS_PREFIX}\\(,body,x\\){color:red}`;
const ESCAPED_BRACKET_FONT = `x;}.${DEFAULT_DOCX_CLASS_PREFIX}\\[,html,x\\]{color:red}`;
/** A url( hidden in an escaped custom property and used through var() (security re-check N1). */
const VAR_ESCAPE_FONT = "a;--e:\\75rl(https://t.example/v.png);background:var(--e)";
const escapeAttr = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function paragraphStyle(id: string, font: string): string {
  return (
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${id}"/>` +
    `<w:rPr><w:rFonts w:ascii="${escapeAttr(font)}"/></w:rPr></w:style>`
  );
}

/**
 * A DOCX with hostile font names in its styles, optionally with an embedded (obfuscated) font,
 * escaped selectors or extra body XML.
 */
async function makeHostileFontDocx(
  options: { embeddedFont?: boolean; hostile?: boolean; escapes?: boolean; body?: string } = {},
): Promise<Uint8Array> {
  const hostile = options.hostile ?? true;
  const parts: Record<string, string | Uint8Array> = {
    "[Content_Types].xml":
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${REL_NS}"><Relationship Id="rId1" Type="${OFFICE_REL}/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/_rels/document.xml.rels":
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${REL_NS}">` +
      `<Relationship Id="rId1" Type="${OFFICE_REL}/styles" Target="styles.xml"/>` +
      (options.embeddedFont
        ? `<Relationship Id="rId2" Type="${OFFICE_REL}/fontTable" Target="fontTable.xml"/>`
        : "") +
      "</Relationships>",
    "word/styles.xml":
      `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}>` +
      (hostile
        ? `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${escapeAttr(BREAKOUT_FONT)}"/></w:rPr></w:rPrDefault></w:docDefaults>` +
          paragraphStyle("Breakout", BREAKOUT_FONT) +
          paragraphStyle("External", URL_FONT) +
          paragraphStyle("Quoted", QUOTE_FONT)
        : "") +
      (options.escapes
        ? paragraphStyle("Paren", ESCAPED_PAREN_FONT) +
          paragraphStyle("Bracket", ESCAPED_BRACKET_FONT) +
          paragraphStyle("VarEscape", VAR_ESCAPE_FONT)
        : "") +
      "</w:styles>",
    "word/document.xml":
      `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>` +
      '<w:p><w:pPr><w:pStyle w:val="Breakout"/></w:pPr><w:r><w:t>first styled</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:pStyle w:val="External"/></w:pPr><w:r><w:t>second styled</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:pStyle w:val="Quoted"/></w:pPr><w:r><w:t>third styled</w:t></w:r></w:p>' +
      (options.escapes
        ? '<w:p><w:pPr><w:pStyle w:val="Paren"/></w:pPr><w:r><w:t>paren</w:t></w:r></w:p>' +
          '<w:p><w:pPr><w:pStyle w:val="Bracket"/></w:pPr><w:r><w:t>bracket</w:t></w:r></w:p>' +
          '<w:p><w:pPr><w:pStyle w:val="VarEscape"/></w:pPr><w:r><w:t>var</w:t></w:r></w:p>'
        : "") +
      (options.body ?? "") +
      '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>',
  };
  if (options.embeddedFont) {
    parts["word/fontTable.xml"] =
      `<?xml version="1.0" encoding="UTF-8"?><w:fonts ${W} ${R}><w:font w:name="Embedded Test Font">` +
      '<w:embedRegular r:id="rId1" w:fontKey="{00112233-4455-6677-8899-AABBCCDDEEFF}"/></w:font></w:fonts>';
    parts["word/fonts/font1.odttf"] = new Uint8Array(64);
    parts["word/_rels/fontTable.xml.rels"] =
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${REL_NS}"><Relationship Id="rId1" Type="${OFFICE_REL}/font" Target="fonts/font1.odttf"/></Relationships>`;
  }
  const zip = new JSZip();
  for (const [path, content] of Object.entries(parts)) zip.file(path, content);
  return zip.generateAsync({ type: "uint8array", compression: "STORE" });
}

function makeContainer(): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container);
  return container;
}

/** Text of every node that is ever added to the document, recorded as it happens. */
function recordInsertedText(): { texts: string[]; stop(): void } {
  const texts: string[] = [];
  const text = (node: Node): string =>
    node.nodeType === Node.ELEMENT_NODE ? (node as Element).outerHTML : (node.textContent ?? "");
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      record.addedNodes.forEach((node) => texts.push(text(node)));
      if (record.type === "characterData") texts.push(record.target.textContent ?? "");
    }
  });
  observer.observe(document, { childList: true, subtree: true, characterData: true });
  return {
    texts,
    stop() {
      // takeRecords delivers what is still queued, so nothing is lost when the test stops early.
      for (const record of observer.takeRecords()) {
        record.addedNodes.forEach((node) => texts.push(text(node)));
      }
      observer.disconnect();
    },
  };
}

/** Every CSS rule of every stylesheet in the document, flattened out of media/supports groups. */
function documentRules(): CSSRule[] {
  const rules: CSSRule[] = [];
  const walk = (list: CSSRuleList) => {
    for (const rule of list) {
      rules.push(rule);
      if ("cssRules" in rule) walk((rule as CSSGroupingRule).cssRules);
    }
  };
  for (const sheet of document.styleSheets) walk(sheet.cssRules);
  return rules;
}

let fetchSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  delete (window as unknown as Record<string, unknown>).__fontxss;
  fetchSpy = vi.fn(async () => {
    throw new Error("network is not available in tests");
  });
  vi.stubGlobal("fetch", fetchSpy);
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("renderDocx style isolation", () => {
  it("never inserts the raw generated CSS or a script into the document", async () => {
    const recorder = recordInsertedText();

    await renderDocx(await makeHostileFontDocx(), makeContainer(), { tabStopSettleMs: 0 });
    recorder.stop();

    const everything = recorder.texts.join("\n");
    expect(everything).not.toContain(EXTERNAL_URL);
    expect(everything).not.toContain("<script");
    expect(everything).not.toContain("__fontxss");
    expect(document.querySelectorAll("script")).toHaveLength(0);
    expect(document.documentElement.outerHTML).not.toContain("t.example");
    expect((window as unknown as Record<string, unknown>).__fontxss).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps only rules scoped to the class prefix in the document", async () => {
    const container = makeContainer();

    const { pages } = await renderDocx(await makeHostileFontDocx(), container, {
      tabStopSettleMs: 0,
    });

    const rules = documentRules();
    const scoped = `.${DEFAULT_DOCX_CLASS_PREFIX}`;
    const styleRules = rules.filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule);
    expect(pages[0].element.textContent).toContain("first styled");
    expect(styleRules.length).toBeGreaterThan(0);
    for (const rule of styleRules) {
      for (const selector of rule.selectorText.split(",")) {
        expect(selector.includes(scoped), `unscoped selector "${selector}"`).toBe(true);
      }
    }
    expect(rules.some((rule) => rule instanceof CSSImportRule)).toBe(false);
    for (const rule of rules) expect(rule.cssText).not.toContain("t.example");
  });

  it("does not turn a font name into a rule for the host page", async () => {
    await renderDocx(await makeHostileFontDocx(), makeContainer(), { tabStopSettleMs: 0 });

    const hostBackground = getComputedStyle(document.body).backgroundImage;
    expect(hostBackground === "" || hostBackground === "none").toBe(true);
    const styleText = [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n");
    expect(styleText).not.toMatch(/(^|[}\s])body\s*\{/);
  });

  it("drops rules whose selectors hide behind CSS escapes", async () => {
    await renderDocx(
      await makeHostileFontDocx({ hostile: false, escapes: true }),
      makeContainer(),
      {
        tabStopSettleMs: 0,
      },
    );

    const styleText = [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n");
    expect(styleText).not.toContain("\\");
    expect(styleText).not.toMatch(/[,\s]body\b/);
    expect(styleText).not.toMatch(/[,\s]html\b/);
    expect(styleText).not.toContain("t.example");
  });

  it('keeps list markers, whose content strings carry escapes (tab suffix: "•\\9")', async () => {
    await renderDocx(loadSampleDocx(), makeContainer(), { tabStopSettleMs: 0 });

    const styleText = [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n");
    expect(styleText).toMatch(/-num-[^{]*\{[^}]*content:/);
  });

  it("drops inline styles of VML shapes that load external resources", async () => {
    const vml = (style: string) =>
      '<w:p><w:r><w:pict><v:rect xmlns:v="urn:schemas-microsoft-com:vml" ' +
      `style="width:10pt;height:10pt;${style}"/></w:pict></w:r></w:p>`;
    // jsdom has no SVG layout; docx-preview sizes VML from getBBox after the next frame.
    const proto = SVGElement.prototype as SVGElement & { getBBox?: () => DOMRect };
    proto.getBBox = () => ({ x: 0, y: 0, width: 1, height: 1 }) as DOMRect;
    try {
      const container = makeContainer();
      await renderDocx(
        await makeHostileFontDocx({
          hostile: false,
          body:
            vml(`background:url(${EXTERNAL_URL})`) +
            vml("background:url(/same-origin.png)") +
            vml("fill:red") +
            // VML colours become SVG fill/stroke attributes, which load url(…) paints (re-check N2).
            '<w:p><w:r><w:pict><v:rect xmlns:v="urn:schemas-microsoft-com:vml" ' +
            `style="width:10pt;height:10pt" fillcolor="url(${EXTERNAL_URL}#p)" strokecolor="red"/></w:pict></w:r></w:p>`,
        }),
        container,
        { tabStopSettleMs: 0 },
      );

      const svgs = [...container.querySelectorAll("svg")];
      expect(svgs).toHaveLength(4);
      expect(svgs.map((svg) => svg.getAttribute("style"))).toEqual([
        null,
        null,
        "width:10pt;height:10pt;fill:red",
        "width:10pt;height:10pt",
      ]);
      const paints = [...container.querySelectorAll("svg [fill], svg [stroke]")].flatMap((e) => [
        e.getAttribute("fill"),
        e.getAttribute("stroke"),
      ]);
      expect(paints.join(" ")).not.toContain("url(");
      expect(document.documentElement.outerHTML).not.toContain("t.example");
    } finally {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      delete proto.getBBox;
    }
  });

  it("maps a stylesheet the browser cannot build to a corrupt-document error", async () => {
    vi.stubGlobal(
      "CSSStyleSheet",
      class {
        replaceSync(): void {
          throw new DOMException("not allowed", "NotAllowedError");
        }
      },
    );

    await expect(
      renderDocx(await makeHostileFontDocx({ hostile: false }), makeContainer(), {
        tabStopSettleMs: 0,
      }),
    ).rejects.toMatchObject({ name: "DocxRenderError", code: "corrupt" });
  });

  it("generated rules never match the viewer's own Office view markup", async () => {
    const chrome = makeContainer();
    chrome.className = "nxdv-docx";
    chrome.innerHTML =
      '<div class="nxdv-docx-bar"></div><div class="nxdv-docx-scroller"><div class="nxdv-docx-container"></div></div>';

    await renderDocx(loadSampleDocx(), chrome.querySelector<HTMLElement>(".nxdv-docx-container")!, {
      tabStopSettleMs: 0,
    });

    const chromeElements = [chrome, ...chrome.querySelectorAll("[class^='nxdv-docx']")];
    const styleRules = documentRules().filter(
      (rule): rule is CSSStyleRule => rule instanceof CSSStyleRule,
    );
    expect(styleRules.length).toBeGreaterThan(0);
    for (const rule of styleRules) {
      for (const element of chromeElements) {
        expect(
          element.matches(rule.selectorText),
          `${rule.selectorText} on ${element.className}`,
        ).toBe(false);
      }
    }
  });

  it("keeps the scoped styles of a normal document", async () => {
    const container = makeContainer();

    const { pages } = await renderDocx(loadSampleDocx(), container, { tabStopSettleMs: 0 });

    expect(pages).toHaveLength(3);
    const text = [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n");
    expect(text).toContain(`.${DEFAULT_DOCX_CLASS_PREFIX}`);
    expect(documentRules().some((rule) => rule instanceof CSSStyleRule)).toBe(true);
  });

  it("keeps @font-face rules of embedded fonts", async () => {
    await renderDocx(
      await makeHostileFontDocx({ embeddedFont: true, hostile: false }),
      makeContainer(),
      {
        tabStopSettleMs: 0,
      },
    );

    const text = [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n");
    expect(text).toContain("@font-face");
    expect(text).toContain("Embedded Test Font");
    // jsdom's CSSOM drops `src`, so the `data:` source itself is checked in the browser specs.
    expect(text).not.toContain("http");
  });
});
