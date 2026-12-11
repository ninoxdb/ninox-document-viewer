import { describe, expect, it, vi } from "vitest";
import { customData, xfdfElement } from "../../../tests/fixtures/xfdf/xfdf";
import {
  childElement,
  iconFromStampLabel,
  readAnnotationElement,
  readBaseAnnotation,
  readBaseReply,
  readCustomData,
  readReplyElement,
  readReviewState,
  stampFromIcon,
} from "./readElement";

const COMMON = `page="0" rect="10,20,110,70" color="#e44234" flags="print" name="a1" title="Test User" subject="Subject" date="D:20260102030405Z" creationdate="D:20260101000000Z"`;

function read(xml: string, warn = vi.fn()) {
  return readBaseAnnotation(xfdfElement(xml), "page-1", warn);
}

describe("stampFromIcon", () => {
  it("splits camel case into an upper-case label", () => {
    expect(stampFromIcon("NotForPublicRelease").label).toBe("NOT FOR PUBLIC RELEASE");
    expect(stampFromIcon("AsIs").label).toBe("AS IS");
  });

  it("drops the SB and SH stamp prefixes", () => {
    expect(stampFromIcon("SBApproved").label).toBe("APPROVED");
    expect(stampFromIcon("SHSignHere").label).toBe("SIGN HERE");
  });

  it("colours stamps by meaning", () => {
    expect(stampFromIcon("NotApproved").color).toBe("#D0021B");
    expect(stampFromIcon("Approved").color).toBe("#2E7D32");
    expect(stampFromIcon("Draft").color).toBe("#1F4E9E");
  });
});

describe("iconFromStampLabel", () => {
  it("maps standard labels back to icon names regardless of case and spacing", () => {
    expect(iconFromStampLabel("NOT APPROVED")).toBe("NotApproved");
    expect(iconFromStampLabel("draft")).toBe("Draft");
  });

  it("returns null for custom labels", () => {
    expect(iconFromStampLabel("PAID")).toBeNull();
  });
});

describe("childElement", () => {
  it("finds a child by local name", () => {
    const element = xfdfElement("<ink><contents>a</contents><inklist/></ink>");
    expect(childElement(element, "inklist")?.localName).toBe("inklist");
  });

  it("returns null when there is no such child", () => {
    expect(childElement(xfdfElement("<ink/>"), "inklist")).toBeNull();
  });
});

describe("readCustomData", () => {
  it("parses the JSON object in trn-custom-data", () => {
    const element = xfdfElement(`<square>${customData({ a: "1" })}</square>`);
    expect(readCustomData(element)).toEqual({ a: "1" });
  });

  it("returns an empty object when absent, malformed or not an object", () => {
    expect(readCustomData(xfdfElement("<square/>"))).toEqual({});
    expect(
      readCustomData(xfdfElement('<square><trn-custom-data bytes="{oops"/></square>')),
    ).toEqual({});
    expect(readCustomData(xfdfElement('<square><trn-custom-data bytes="[1]"/></square>'))).toEqual(
      {},
    );
  });
});

describe("readBaseAnnotation", () => {
  it("reads common attributes", () => {
    expect(
      read(`<square ${COMMON} opacity="0.5"><contents>Note &amp; more</contents></square>`),
    ).toEqual({
      id: "a1",
      pageId: "page-1",
      rect: [10, 20, 110, 70],
      color: "#E44234",
      opacity: 0.5,
      author: "Test User",
      subject: "Subject",
      contents: "Note & more",
      createdAt: "2026-01-01T00:00:00.000Z",
      modifiedAt: "2026-01-02T03:04:05.000Z",
      status: "none",
      replies: [],
      locked: false,
      type: "square",
      strokeWidth: 1,
      fillColor: null,
      dash: [],
    });
  });

  it("falls back to defaults for missing optional attributes", () => {
    const annotation = read('<circle rect="0,0,10,10" opacity="7"/>');
    expect(annotation).toMatchObject({
      color: "#000000",
      opacity: 1,
      author: "",
      subject: "",
      contents: "",
      createdAt: "",
      modifiedAt: "",
      locked: false,
    });
    expect(annotation?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("uses the modification date when the creation date is missing", () => {
    expect(read('<square rect="0,0,1,1" date="D:2026"/>')?.createdAt).toBe(
      "2026-01-01T00:00:00.000Z",
    );
  });

  it("reads the locked flag", () => {
    expect(read('<square rect="0,0,1,1" flags="print, Locked"/>')?.locked).toBe(true);
  });

  it("reads text markup quads in TL, TR, BL, BR order and the stored preview text", () => {
    const annotation = read(
      `<squiggly ${COMMON} coords="1,9,5,9,1,7,5,7">${customData({ "trn-annot-preview": "word" })}</squiggly>`,
    );
    expect(annotation).toMatchObject({
      type: "squiggly",
      quadPoints: [1, 9, 5, 9, 1, 7, 5, 7],
      text: "word",
    });
  });

  it("derives one quad from the rect when coords are missing or invalid", () => {
    const annotation = read('<highlight rect="0,0,10,5" coords="1,2,3"/>');
    expect(annotation).toMatchObject({ color: "#FFFF00", quadPoints: [0, 5, 10, 5, 0, 0, 10, 0] });
    expect(annotation).not.toHaveProperty("text");
  });

  it("reads ink gestures and derives the rect from them when it is missing", () => {
    const annotation = read(
      '<ink width="3"><inklist><gesture>1,2;3,4</gesture><gesture></gesture><gesture>5,6</gesture></inklist></ink>',
    );
    expect(annotation).toMatchObject({
      type: "ink",
      rect: [1, 2, 5, 6],
      strokeWidth: 3,
      strokes: [
        [
          { x: 1, y: 2 },
          { x: 3, y: 4 },
        ],
        [{ x: 5, y: 6 }],
      ],
    });
  });

  it("keeps ink without gestures when it has a rect", () => {
    expect(read('<ink rect="0,0,1,1" name="i1"/>')).toMatchObject({ type: "ink", strokes: [] });
  });

  it("skips ink without gestures and rect", () => {
    const warn = vi.fn();
    expect(read('<ink name="i1"><inklist/></ink>', warn)).toBeNull();
    expect(warn).toHaveBeenCalledWith('Skipped ink annotation "i1" without a valid rect.');
  });

  it("reads lines with endings, fill and dash pattern", () => {
    expect(
      read(
        '<line start="1,2" end="30,40" head="OpenArrow" tail="Bogus" width="2" interior-color="#00ff00" style="dash" dashes="3,2"/>',
      ),
    ).toMatchObject({
      type: "line",
      rect: [1, 2, 30, 40],
      start: { x: 1, y: 2 },
      end: { x: 30, y: 40 },
      lineStart: "OpenArrow",
      lineEnd: "None",
      strokeWidth: 2,
      fillColor: "#00FF00",
      dash: [3, 2],
    });
  });

  it("ignores dashes when the style is solid", () => {
    expect(read('<square rect="0,0,1,1" style="solid" dashes="3,2"/>')).toMatchObject({ dash: [] });
  });

  it("skips a line without start or end", () => {
    const warn = vi.fn();
    expect(read('<line rect="0,0,1,1" name="l1" start="1,2"/>', warn)).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      'Skipped line annotation "l1" with missing or invalid geometry.',
    );
  });

  it("reads polygon vertices from a child element or an attribute", () => {
    expect(read("<polygon><vertices>0,0;10,0;5,8</vertices></polygon>")).toMatchObject({
      type: "polygon",
      rect: [0, 0, 10, 8],
      vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 5, y: 8 },
      ],
    });
    expect(read('<polyline vertices="0,0;10,10"/>')).toMatchObject({ type: "polyline" });
  });

  it("keeps polygons with fewer than two vertices when they have a rect", () => {
    expect(read('<polygon rect="0,0,1,1"><vertices>1,1</vertices></polygon>')).toMatchObject({
      vertices: [{ x: 1, y: 1 }],
    });
  });

  it("reads free text from the stored attributes, default style and default appearance", () => {
    const annotation = read(
      `<freetext ${COMMON} width="1" TextColor="#E44234" FontSize="12" interior-color="#FFFFFF">` +
        "<contents>Hello\nWorld</contents>" +
        "<defaultappearance>/Helv 12 Tf 1 0 0 rg</defaultappearance>" +
        "<defaultstyle>font: Times 12pt; font-weight:bold; text-align:center; color:#E44234</defaultstyle>" +
        "</freetext>",
    );
    expect(annotation).toMatchObject({
      type: "freetext",
      text: "Hello\nWorld",
      contents: "",
      font: { family: "Times", size: 12, bold: true, italic: false },
      textColor: "#E44234",
      align: "center",
      fillColor: "#FFFFFF",
      borderWidth: 1,
    });
  });

  it("falls back to the default appearance and XFDF justification for free text", () => {
    expect(
      read(
        '<freetext rect="0,0,1,1" defaultappearance="/CoBo 9 Tf 0 0 1 rg" justification="right" FontSize="-1"/>',
      ),
    ).toMatchObject({
      font: { family: "Courier", size: 12, bold: true, italic: false },
      textColor: "#0000FF",
      align: "right",
      fillColor: null,
      borderWidth: 0,
    });
    expect(read('<freetext rect="0,0,1,1"/>')).toMatchObject({
      font: { family: "Helvetica", size: 12, bold: false, italic: false },
      textColor: "#000000",
      align: "left",
    });
  });

  it("reads sticky note icons, defaulting to Note", () => {
    expect(read('<text rect="0,0,1,1" icon="Help"/>')).toMatchObject({
      type: "note",
      icon: "Help",
    });
    expect(read('<text rect="0,0,1,1" icon="Star"/>')).toMatchObject({ icon: "Note" });
  });

  it("reads image stamps from imagedata", () => {
    expect(
      read(
        '<stamp rect="0,0,1,1" rotation="90"><imagedata>data:image/png;base64,AAAA</imagedata></stamp>',
      ),
    ).toMatchObject({
      type: "stamp",
      appearance: { kind: "image", dataUrl: "data:image/png;base64,AAAA" },
      isSignature: false,
      rotation: 270,
    });
  });

  it("reads standard stamps from the icon and signatures from the subject", () => {
    expect(
      read('<stamp rect="0,0,1,1" icon="Approved" subject="Signature" color="#112233"/>'),
    ).toMatchObject({
      appearance: { kind: "text", label: "APPROVED", color: "#112233" },
      isSignature: true,
      rotation: 0,
    });
    expect(read('<stamp rect="0,0,1,1" icon="Void"/>')).toMatchObject({
      appearance: { kind: "text", label: "VOID", color: "#D0021B" },
    });
  });

  it("shows stamps without image or icon as text stamps", () => {
    expect(read('<stamp rect="0,0,1,1" name="s1" subject="Custom"/>')).toMatchObject({
      appearance: { kind: "text", label: "CUSTOM", color: "#1F4E9E" },
    });
    expect(read('<stamp rect="0,0,1,1" color="#010203"/>')).toMatchObject({
      appearance: { kind: "text", label: "STAMP", color: "#010203" },
    });
  });

  it("skips unsupported elements with a warning", () => {
    const warn = vi.fn();
    expect(read('<sound rect="0,0,1,1" name="c1"/>', warn)).toBeNull();
    expect(warn).toHaveBeenCalledWith('Skipped unsupported annotation type "sound" (c1).');
  });

  // spec AP3.5: carets are read now (was "Skipped unsupported annotation type caret").
  it("reads caret elements with symbol and comment", () => {
    const warn = vi.fn();
    expect(
      read(
        '<caret rect="0,0,10,12" name="c1" symbol="P"><contents>insert me</contents></caret>',
        warn,
      ),
    ).toMatchObject({ type: "caret", id: "c1", contents: "insert me" });
    expect(warn).not.toHaveBeenCalled();
  });

  it("skips annotations without rect or geometry", () => {
    const warn = vi.fn();
    expect(read('<square name="s1" rect="a,b,c,d"/>', warn)).toBeNull();
    expect(warn).toHaveBeenCalledWith('Skipped square annotation "s1" without a valid rect.');
  });
});

describe("readAnnotationElement", () => {
  it("applies ndv-data overrides", () => {
    const xml = `<square ${COMMON}>${customData({ "ndv-data": JSON.stringify({ sourceId: "5R", dash: [1] }) })}</square>`;
    expect(readAnnotationElement(xfdfElement(xml), "page-1", vi.fn())).toMatchObject({
      sourceId: "5R",
      dash: [1],
    });
  });

  it("warns about invalid and malformed ndv-data and keeps the standard values", () => {
    const warn = vi.fn();
    const invalid = `<square ${COMMON}>${customData({ "ndv-data": JSON.stringify({ strokeWidth: "x" }) })}</square>`;
    expect(readAnnotationElement(xfdfElement(invalid), "page-1", warn)).toMatchObject({
      strokeWidth: 1,
    });
    expect(warn).toHaveBeenCalledWith('Ignored invalid ndv-data properties on "a1": strokeWidth.');
    const malformed = `<square ${COMMON}>${customData({ "ndv-data": "{" })}</square>`;
    expect(readAnnotationElement(xfdfElement(malformed), "page-1", warn)).not.toBeNull();
    expect(warn).toHaveBeenCalledWith('Ignored malformed ndv-data on "a1".');
  });

  it("warns about stamps without image, icon or ndv-data appearance", () => {
    const warn = vi.fn();
    readAnnotationElement(xfdfElement('<stamp rect="0,0,1,1" name="s1"/>'), "page-1", warn);
    expect(warn).toHaveBeenCalledWith('Stamp "s1" has no image or icon; shown as text stamp.');
    warn.mockClear();
    const appearance = { kind: "text", label: "PAID", color: "#000000" };
    const withData = `<stamp rect="0,0,1,1">${customData({ "ndv-data": JSON.stringify({ appearance }) })}</stamp>`;
    expect(readAnnotationElement(xfdfElement(withData), "page-1", warn)).toMatchObject({
      appearance,
    });
    readAnnotationElement(xfdfElement('<stamp rect="0,0,1,1" icon="Draft"/>'), "page-1", warn);
    expect(warn).not.toHaveBeenCalled();
  });

  it("returns null for unreadable elements", () => {
    expect(readAnnotationElement(xfdfElement("<sound/>"), "page-1", vi.fn())).toBeNull();
    // A caret without rect is still unreadable.
    expect(readAnnotationElement(xfdfElement("<caret/>"), "page-1", vi.fn())).toBeNull();
  });
});

describe("readBaseReply", () => {
  it("reads id, author, contents and creation date", () => {
    expect(
      readBaseReply(
        xfdfElement(
          '<text name="r1" title="Reviewer" creationdate="D:20260101000000Z"><contents>Ok</contents></text>',
        ),
      ),
    ).toEqual({
      id: "r1",
      author: "Reviewer",
      contents: "Ok",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
  });

  it("falls back to the date attribute, a contents attribute and a generated id", () => {
    const reply = readBaseReply(xfdfElement('<text date="D:2026" contents="inline"/>'));
    expect(reply).toMatchObject({
      author: "",
      contents: "inline",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    expect(reply.id).not.toBe("");
    expect(readBaseReply(xfdfElement("<text/>")).createdAt).toBe("");
  });
});

describe("readReplyElement", () => {
  it("applies ndv-data overrides to replies", () => {
    const xml = `<text name="r1">${customData({ "ndv-data": JSON.stringify({ createdAt: "2026-01-01T00:00:00.123Z" }) })}</text>`;
    expect(readReplyElement(xfdfElement(xml), vi.fn()).createdAt).toBe("2026-01-01T00:00:00.123Z");
  });

  it("warns about invalid reply overrides", () => {
    const warn = vi.fn();
    const xml = `<text name="r1">${customData({ "ndv-data": JSON.stringify({ author: 1 }) })}</text>`;
    expect(readReplyElement(xfdfElement(xml), warn).author).toBe("");
    expect(warn).toHaveBeenCalledWith('Ignored invalid ndv-data properties on reply "r1": author.');
  });

  it("returns the base reply without ndv-data", () => {
    expect(readReplyElement(xfdfElement('<text name="r2"/>'), vi.fn()).id).toBe("r2");
  });
});

describe("readReviewState", () => {
  it("maps review states case-insensitively", () => {
    expect(readReviewState(xfdfElement('<text statemodel="Review" state="Completed"/>'))).toBe(
      "completed",
    );
    expect(readReviewState(xfdfElement('<text statemodel="review" state="NONE"/>'))).toBe("none");
  });

  it("returns null for other state models and unknown states", () => {
    expect(readReviewState(xfdfElement('<text statemodel="Marked" state="Marked"/>'))).toBeNull();
    expect(readReviewState(xfdfElement('<text statemodel="Review" state="Maybe"/>'))).toBeNull();
    expect(readReviewState(xfdfElement('<text statemodel="Review"/>'))).toBeNull();
    expect(readReviewState(xfdfElement("<text/>"))).toBeNull();
  });
});
