/**
 * spec html-live-preview B3, AC3 (document prefix) and AC4 (sanitiser vectors, fixpoint).
 * Every assertion runs on the output parsed again with `DOMParser`, i.e. on the document the
 * preview frame actually receives, never on the output string.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildHtmlPreviewDocument, countAttributes, isHtmlPreviewable } from "./htmlPreview";

const CSP =
  "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-src 'none'";

/** The fixed prefix: charset, referrer, CSP meta and the base style. */
const PREFIX_LENGTH = 4;

const REMOVED_ELEMENTS = new Set(
  [
    "script",
    "noscript",
    "iframe",
    "frame",
    "frameset",
    "object",
    "embed",
    "applet",
    "base",
    "meta",
    "link",
    "portal",
    "template",
    "animate",
    "set",
    "animateMotion",
    "animateTransform",
    "marquee",
    "filter",
    "pattern",
    "marker",
    "mask",
    "clippath",
    "math",
    // Unwrapped, so it never survives either.
    "form",
  ].map((name) => name.toLowerCase()),
);

const REMOVED_ATTRIBUTES = new Set([
  "href",
  "action",
  "formaction",
  "ping",
  "srcset",
  "srcdoc",
  "target",
  "background",
]);

const DATA_IMAGE_ONLY_ATTRIBUTES = new Set(["src", "poster", "data"]);

const PNG = "data:image/png;base64,iVBORw0KGgo=";

/** Builds the preview document of `source` and parses it the way the frame does. */
function preview(source: string): Document {
  return new DOMParser().parseFromString(buildHtmlPreviewDocument(source), "text/html");
}

/** Every element of the document except the fixed head prefix. */
function contentElements(doc: Document): Element[] {
  const prefix = new Set(Array.from(doc.head.children).slice(0, PREFIX_LENGTH));
  return Array.from(doc.getElementsByTagName("*")).filter((el) => !prefix.has(el));
}

/** Whether the document carries the fixed CSP prefix, i.e. is a preview document at all. */
const hasCspPrefix = (doc: Document) => doc.head.children[2]?.getAttribute("content") === CSP;

/**
 * What the sanitiser would still remove from the re-parsed output; empty when it is clean. A
 * document without the CSP prefix is reported too, so an empty output never counts as clean.
 */
function leftovers(doc: Document): string[] {
  const found: string[] = hasCspPrefix(doc) ? [] : ["missing CSP prefix"];
  for (const el of contentElements(doc)) {
    if (REMOVED_ELEMENTS.has(el.localName.toLowerCase())) found.push(`<${el.localName}>`);
    for (const attr of Array.from(el.attributes)) {
      const name = attr.localName.toLowerCase();
      if (name.startsWith("on") || REMOVED_ATTRIBUTES.has(name))
        found.push(`${el.localName}[${attr.name}]`);
      else if (DATA_IMAGE_ONLY_ATTRIBUTES.has(name) && !isImageDataUrl(attr.value))
        found.push(`${el.localName}[${attr.name}=${attr.value}]`);
    }
  }
  return found;
}

/** The browser's reading of a URL start: no tabs/newlines, leading C0 controls and spaces skipped. */
function isImageDataUrl(value: string): boolean {
  const url = value.replace(/[\t\n\r]/g, "");
  let start = 0;
  while (start < url.length && url.charCodeAt(start) <= 0x20) start++;
  return /^data:image\/(?:png|jpeg|gif|webp|avif|bmp)[;,]/.test(url.slice(start).toLowerCase());
}

/** The head's child nodes after the fixed prefix (file styles). */
const fileStyles = (doc: Document) => Array.from(doc.head.childNodes).slice(PREFIX_LENGTH);

describe("buildHtmlPreviewDocument", () => {
  describe("AC3 document prefix", () => {
    it("is a standards-mode HTML document", () => {
      const doc = preview("<p>hello</p>");

      expect(doc.doctype?.name).toBe("html");
      expect(doc.compatMode).toBe("CSS1Compat");
    });

    it("starts the head with charset, referrer and CSP meta, in this order, before file content", () => {
      const doc = preview("<!-- note -->text<title>T</title><meta charset=latin1><p>x</p>");
      const [charset, referrer, csp] = Array.from(doc.head.childNodes) as Element[];

      expect(charset.localName).toBe("meta");
      expect(charset.getAttribute("charset")).toBe("utf-8");
      expect(referrer.localName).toBe("meta");
      expect(referrer.getAttribute("name")).toBe("referrer");
      expect(referrer.getAttribute("content")).toBe("no-referrer");
      expect(csp.localName).toBe("meta");
      expect(csp.getAttribute("http-equiv")).toBe("Content-Security-Policy");
      expect(csp.getAttribute("content")).toBe(CSP);
    });

    it("follows the metas with the base style: light colour scheme", () => {
      const doc = preview("<p>x</p>");
      const base = doc.head.childNodes[3] as Element;

      expect(base.localName).toBe("style");
      expect(base.textContent).toMatch(/color-scheme:\s*light/);
    });

    it("drops the file's own meta elements (CSP, refresh)", () => {
      const doc = preview(
        '<head><meta http-equiv="Content-Security-Policy" content="default-src *">' +
          '<meta http-equiv="refresh" content="0;url=http://canary.invalid/"></head><body>x</body>',
      );
      const metas = Array.from(doc.querySelectorAll("meta"));

      expect(metas).toHaveLength(3);
      expect(metas.map((m) => m.getAttribute("http-equiv"))).toEqual([
        null,
        null,
        "Content-Security-Policy",
      ]);
      expect(metas[2].getAttribute("content")).toBe(CSP);
    });

    it("puts the file's HTML styles after the base style, each once and in source order", () => {
      const doc = preview(
        "<head><style>.a{color:red}</style></head><body><style>.b{color:blue}</style><p>x</p></body>",
      );

      expect(fileStyles(doc).map((n) => (n as Element).localName)).toEqual(["style", "style"]);
      expect(fileStyles(doc).map((n) => n.textContent)).toEqual([
        ".a{color:red}",
        ".b{color:blue}",
      ]);
      expect(doc.body.querySelectorAll("style")).toHaveLength(0);
    });

    it("keeps an SVG style inside its SVG", () => {
      const doc = preview('<svg><style>.c{fill:red}</style><rect class="c"/></svg>');

      expect(fileStyles(doc)).toHaveLength(0);
      expect(doc.body.querySelector("svg > style")?.textContent).toBe(".c{fill:red}");
    });

    it("drops the title", () => {
      const doc = preview("<head><title>Secret title</title></head><body>x</body>");

      expect(doc.querySelector("title")).toBeNull();
      expect(doc.body.textContent).toBe("x");
    });

    it("does not carry over attributes of html and body", () => {
      const doc = preview(
        '<html class="c" lang="fr" dir="rtl" style="color:red"><body class="b" style="color:red"><p>x</p></body></html>',
      );

      expect(doc.documentElement.getAttributeNames()).toEqual([]);
      expect(doc.body.getAttributeNames()).toEqual([]);
      expect(doc.body.querySelector("p")?.textContent).toBe("x");
    });

    it("keeps the body content", () => {
      const doc = preview("<p>hello</p>");

      expect(doc.body.querySelector("p")?.textContent).toBe("hello");
    });
  });

  describe("AC4 the re-parsed output is clean", () => {
    it.each([
      ["script", "<script>document.body.append('SCRIPT-RAN')</script><p>x</p>"],
      ["img onerror", "<img src=x onerror=alert(1)>"],
      ["javascript: link", "<a href=javascript:alert(1)>click</a>"],
      ["iframe srcdoc", '<iframe srcdoc="<script>alert(1)</script>"></iframe>'],
      ["object", '<object data="http://canary.invalid/x.swf"></object>'],
      ["embed", '<embed src="http://canary.invalid/x.swf">'],
      ["meta refresh", '<meta http-equiv="refresh" content="0;url=http://canary.invalid/">'],
      ["base", '<base href="http://canary.invalid/"><img src="a.png">'],
      ["link stylesheet", '<link rel="stylesheet" href="http://canary.invalid/s.css">'],
      [
        "form action",
        '<form action="http://canary.invalid/"><input name="q"><button>Go</button></form>',
      ],
      ["body wrapped in form", "<form><h1>Title</h1><p>text</p></form>"],
      ["svg script", "<svg><script>alert(1)</script></svg>"],
      ["svg xlink:href", '<svg><a xlink:href="http://canary.invalid/"><text>t</text></a></svg>'],
      [
        "svg SMIL set href",
        '<svg><a><set attributeName="href" to="http://canary.invalid/"/><text>t</text></a></svg>',
      ],
      [
        "svg SMIL animate href",
        '<svg><a><animate attributeName="href" values="http://canary.invalid/"/><text>t</text></a></svg>',
      ],
      ["svg animateMotion", "<svg><animateMotion/><animateTransform/></svg>"],
      ["remote img", '<img src="http://canary.invalid/i.png">'],
      [
        "input type=image data:text/html",
        '<input type="image" src="data:text/html,<script>alert(1)</script>">',
      ],
      [
        "table background",
        '<table background="http://canary.invalid/b.png"><tr><td>x</td></tr></table>',
      ],
      [
        "video data:video/mpegurl",
        '<video src="data:video/mpegurl,http://canary.invalid/s.ts"></video>',
      ],
      [
        "audio data:audio/mpegurl",
        '<audio src="data:audio/mpegurl,http://canary.invalid/s.ts"></audio>',
      ],
      ["video poster", '<video poster="http://canary.invalid/p.png"></video>'],
      ["srcset", `<img src="${PNG}" srcset="http://canary.invalid/a.png 2x">`],
      ["ping and target", '<a ping="http://canary.invalid/" target="_blank">x</a>'],
      ["formaction", '<button formaction="http://canary.invalid/">x</button>'],
      ["data attribute", '<div data="http://canary.invalid/">x</div>'],
      [
        "applet and portal",
        '<applet code="x"></applet><portal src="http://canary.invalid/"></portal>',
      ],
      ["template", "<template><img src=x onerror=alert(1)></template>"],
      ["svg style mXSS", "<svg><style>&lt;/style&gt;&lt;img src=x onerror=1&gt;</style></svg>"],
      ["noscript title mXSS", '<noscript><p title="</noscript><img src=x onerror=1>"></noscript>'],
      ["svg p style mXSS", '<svg></p><style><a title="</style><img src=x onerror=1>">'],
      ["math p style mXSS", '<math></p><style><a title="</style><img src=x onerror=1>">'],
      [
        "math mglyph style mXSS",
        '<math><mtext><table><mglyph><style><a title="</style><img src=x onerror=1>">',
      ],
      ["frameset", "<frameset><frame src=x></frameset>"],
      [
        "math xmp mXSS",
        "<math><mtext><table><mglyph><xmp></math><a href=http://canary.invalid/>CLICK</a></xmp>",
      ],
      [
        "math noembed mXSS",
        "<math><mtext><table><mglyph><noembed></math><a href=http://canary.invalid/>CLICK</a></noembed>",
      ],
      [
        "math noframes mXSS",
        "<math><mtext><table><mglyph><noframes></math><a href=http://canary.invalid/>CLICK</a></noframes>",
      ],
      [
        "form math mglyph style",
        "<form id=x><math><mtext></form><form><mglyph><style></math><img src onerror=alert(1)>",
      ],
      [
        "meta after HTML style",
        "<style>p{color:red}</style><meta http-equiv=refresh content=0;url=http://canary.invalid/>",
      ],
      ["pre with newlines", "<pre>\n\n\n\n\n\ntext</pre>"],
      ["plaintext", "<plaintext>x"],
      ["empty string", ""],
      ["binary-like", "\u0000\u0001�<\u0000>\u0007\uDC00"],
      ["unbalanced tags", "<div><span></div></p></table><td>x</tr>"],
    ])("%s", (_name, source) => {
      expect(leftovers(preview(source))).toEqual([]);
    });

    it.each([
      ["math xmp", "xmp"],
      ["math noembed", "noembed"],
      ["math noframes", "noframes"],
    ])("a %s link that only appears on re-parse has no href", (_name, tag) => {
      const doc = preview(
        `<math><mtext><table><mglyph><${tag}></math><a href=http://canary.invalid/>CLICK</a></${tag}>`,
      );

      expect(hasCspPrefix(doc)).toBe(true);
      expect(doc.querySelectorAll("[href]")).toHaveLength(0);
    });

    it("keeps a data:image/png source", () => {
      const doc = preview(`<img alt="dot" src="${PNG}">`);

      expect(doc.body.querySelector("img")?.getAttribute("src")).toBe(PNG);
    });

    it("keeps the image but drops its remote source", () => {
      const doc = preview('<img alt="remote" src="http://canary.invalid/i.png">');

      expect(doc.body.querySelector("img")?.hasAttribute("src")).toBe(false);
    });

    it("unwraps a form and keeps its fields", () => {
      const doc = preview(
        '<form action="http://canary.invalid/"><input name="q"><button>Go</button></form>',
      );

      expect(doc.body.querySelector("input[name=q]")).not.toBeNull();
      expect(doc.body.querySelector("button")?.textContent).toBe("Go");
    });

    it("keeps the page when its body is wrapped in a form", () => {
      const doc = preview("<form><h1>Title</h1><p>text</p></form>");

      expect(doc.body.querySelector("h1")?.textContent).toBe("Title");
      expect(doc.body.querySelector("p")?.textContent).toBe("text");
    });

    it("keeps inline style attributes", () => {
      const doc = preview('<p style="color: red">x</p>');

      expect(doc.body.querySelector("p")?.getAttribute("style")).toBe("color: red");
    });
  });

  describe("AC4 fixpoint does not empty stable content", () => {
    it("keeps a pre whose leading newline changes on every parse", () => {
      const doc = preview("<pre>\n\n\n\n\n\ntext</pre>");

      expect(doc.body.querySelector("pre")?.textContent).toContain("text");
    });

    it("keeps plaintext, which grows on every parse", () => {
      const doc = preview("<plaintext>x");

      expect(doc.body.textContent).toContain("x");
    });

    it("keeps a plain paragraph", () => {
      const doc = preview("<p>hello</p>");

      expect(doc.body.textContent).toBe("hello");
    });
  });

  describe("never throws", () => {
    it.each([
      ["an empty string", ""],
      ["binary-like text", "\u0000\u0001�<\u0000>\u0007\uDC00"],
      ["unbalanced tags", "<div><span></div></p></table><td>x</tr>"],
      ["a frameset document (no body)", "<frameset><frame src=x></frameset>"],
    ])("returns a document with the prefix for %s", (_name, source) => {
      const doc = preview(source);

      expect(doc.head.querySelector('meta[http-equiv="Content-Security-Policy"]')).not.toBeNull();
      expect(doc.body).not.toBeNull();
    });
  });
});

describe("buildHtmlPreviewDocument hardening", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    // trim() would strip these and read a data URL; the URL parser keeps them, so it is a path.
    ["no-break space", `&#xA0;${PNG}`],
    ["line separator", `&#x2028;${PNG}`],
    ["byte order mark", `&#xFEFF;${PNG}`],
    ["relative path", "/api/v1/x"],
  ])("drops an image source that is not a data URL for the URL parser: %s", (_name, value) => {
    const doc = preview(`<img src="${value}">`);

    expect(doc.body.querySelector("img")?.hasAttribute("src")).toBe(false);
  });

  it("keeps an image data URL written with leading spaces, tabs and capitals", () => {
    const doc = preview('<img src=" \tDA\tTA:image/png;base64,iVBORw0KGgo=">');

    expect(doc.body.querySelector("img")?.hasAttribute("src")).toBe(true);
  });

  it("removes nested marquee elements, which crash a Chrome tab", () => {
    expect(preview(`${"<marquee>".repeat(300)}kept`).body.textContent).toBe("");

    // Removed with its content, not unwrapped (unwrapping nested ones moves the subtree each time).
    const doc = preview("<marquee><marquee>gone</marquee></marquee><p>kept</p>");
    expect(doc.body.querySelectorAll("marquee")).toHaveLength(0);
    expect(doc.body.textContent).toBe("kept");
  });

  it.each(["video", "audio"])("removes %s, which WebKit streams from any playlist", (tag) => {
    const doc = preview(
      `<${tag} src="data:image/png,#EXTM3U http://canary.invalid/s.ts"><source src="${PNG}"><track src="${PNG}"></${tag}><p>kept</p>`,
    );

    expect(doc.body.querySelectorAll("video, audio, source, track")).toHaveLength(0);
    expect(doc.body.querySelector("p")?.textContent).toBe("kept");
  });

  it("empties the body when cleaning never converges", () => {
    const parse = DOMParser.prototype.parseFromString;
    // Every parse of the marked page brings a script back, as an endless mutation would.
    vi.spyOn(DOMParser.prototype, "parseFromString").mockImplementation(function (
      this: DOMParser,
      html: string,
      type: DOMParserSupportedType,
    ) {
      const doc = parse.call(this, html, type);
      if (html.includes("MARKER")) doc.body.append(doc.createElement("script"));
      return doc;
    });

    const output = buildHtmlPreviewDocument("<p>MARKER</p>");
    vi.restoreAllMocks();
    const doc = new DOMParser().parseFromString(output, "text/html");

    expect(hasCspPrefix(doc)).toBe(true);
    expect(doc.body.children).toHaveLength(0);
    expect(doc.body.textContent).toBe("");
  });

  it.each([
    ["filter", '<svg><filter id="f"><feGaussianBlur/></filter><rect filter="url(#f)"/></svg>'],
    ["pattern", '<svg><pattern id="p"><rect/></pattern><rect fill="url(#p)"/></svg>'],
    ["marker", '<svg><marker id="m"><path/></marker><path marker-mid="url(#m)"/></svg>'],
    ["mask", '<svg><mask id="m"><rect/></mask><rect mask="url(#m)"/></svg>'],
    ["clipPath", '<svg><clipPath id="c"><rect/></clipPath><rect clip-path="url(#c)"/></svg>'],
    ["math", "<math><menclose><mi>x</mi></menclose></math>"],
  ])(
    "removes %s with its content: nested or repeated references freeze or crash a tab",
    (tag, html) => {
      const doc = preview(`${html}<p>kept</p>`);

      expect(doc.body.querySelectorAll(tag)).toHaveLength(0);
      expect(doc.body.querySelector("p")?.textContent).toBe("kept");
    },
  );

  it.each([
    "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
    "data:image/svg+xml,%3Csvg%3E%3C/svg%3E",
    "data:image/x-icon;base64,AAAA",
    "data:image/png",
  ])("drops an image source that is not a raster data URL: %s", (value) => {
    const doc = preview(`<img src="${value}">`);

    expect(doc.body.querySelector("img")?.hasAttribute("src")).toBe(false);
  });

  it.each(["png", "jpeg", "gif", "webp", "avif", "bmp"])("keeps a %s data URL", (type) => {
    const doc = preview(`<img src="data:image/${type};base64,AAAA">`);

    expect(doc.body.querySelector("img")?.hasAttribute("src")).toBe(true);
  });

  describe("limits", () => {
    it("refuses more than 40 formatting tags with attributes and counts every one", () => {
      expect(isHtmlPreviewable('<b class="x">'.repeat(40))).toBe(true);
      expect(isHtmlPreviewable('<b class="x">'.repeat(41))).toBe(false);
      expect(isHtmlPreviewable("<B\tx=1><Code\nx=1><i/>".repeat(14))).toBe(false);
      // nobr stays in the parser's list of formatting elements when an svg ends its scope.
      expect(isHtmlPreviewable("<nobr t=1><svg><desc>".repeat(41))).toBe(false);
      // A `>` inside an attribute value must not hide a tag from the count.
      expect(isHtmlPreviewable('<b x=">" i=1>'.repeat(41))).toBe(false);
    });

    it("does not count plain b tags, other tags that start with the same letter, or a", () => {
      expect(isHtmlPreviewable("<b>x</b>".repeat(300))).toBe(true);
      expect(
        isHtmlPreviewable('<br class="x"><bdi class="x"><a class="x"><body class="x">'.repeat(50)),
      ).toBe(true);
    });

    it("refuses a file over 500,000 characters", () => {
      expect(isHtmlPreviewable("x".repeat(500_000))).toBe(true);
      expect(isHtmlPreviewable("x".repeat(500_001))).toBe(false);
    });

    it("returns an empty page for an element with more than 256 attributes", () => {
      const attributes = Array.from({ length: 257 }, (_, i) => `a${i}=x`).join(" ");

      const doc = preview(`<p ${attributes}>kept?</p>`);

      expect(hasCspPrefix(doc)).toBe(true);
      expect(doc.body.children).toHaveLength(0);
      expect(
        preview(`<p ${attributes.split(" ").slice(0, 256).join(" ")}>kept</p>`).body.textContent,
      ).toBe("kept");
    });

    it("returns an empty page when the parser copies a long attribute value over and over", () => {
      // Each `<p>` makes the parser rebuild the open <b> with its title: 601 copies of 1,000 characters.
      const doc = preview(`<p><b title="${"A".repeat(1000)}">${"<p>x".repeat(600)}`);

      expect(hasCspPrefix(doc)).toBe(true);
      expect(doc.body.children).toHaveLength(0);
    });

    it("returns an empty page when only the frame's re-parse copies the attribute", () => {
      // Without a doctype the first parse is in quirks mode and keeps one <b>; the output has a
      // doctype, where every <table> closes the <p> and the next text rebuilds the <b> again.
      const doc = preview(`<p><b title="${"A".repeat(1000)}">${"<table><p>x".repeat(600)}`);

      expect(hasCspPrefix(doc)).toBe(true);
      expect(doc.body.children).toHaveLength(0);
    });

    it("returns an empty page when the parser builds more than 10,000 elements", () => {
      const parse = DOMParser.prototype.parseFromString;
      vi.spyOn(DOMParser.prototype, "parseFromString").mockImplementation(function (
        this: DOMParser,
        html: string,
        type: DOMParserSupportedType,
      ) {
        const doc = parse.call(this, html, type);
        // As if the page amplified into many elements while parsing.
        if (html.includes("AMPLIFY")) {
          for (let i = 0; i < 10_001; i++) doc.body.append(doc.createElement("i"));
        }
        return doc;
      });

      const output = buildHtmlPreviewDocument("<p>AMPLIFY</p>");
      vi.restoreAllMocks();
      const doc = new DOMParser().parseFromString(output, "text/html");

      expect(hasCspPrefix(doc)).toBe(true);
      expect(doc.body.children).toHaveLength(0);
    });

    describe("total attributes", () => {
      const names = (count: number) => Array.from({ length: count }, (_, i) => `a${i}`).join(" ");

      it("refuses more than 10,240 attributes on one tag and accepts exactly 10,240", () => {
        expect(isHtmlPreviewable(`<p><a ${names(10_240)}>${"<p>x".repeat(100)}`)).toBe(true);
        expect(isHtmlPreviewable(`<p><a ${names(10_241)}>${"<p>x".repeat(100)}`)).toBe(false);
      });

      it("counts the attributes of body, which the parser merges at quadratic cost", () => {
        expect(isHtmlPreviewable(`x<body ${names(10_241)}>`)).toBe(false);
      });

      it("adds up the attributes of all tags", () => {
        expect(isHtmlPreviewable(`<p ${names(200)}>`.repeat(52))).toBe(false);
        expect(isHtmlPreviewable(`<p ${names(200)}>`.repeat(51))).toBe(true);
      });

      it("counts attributes after a quote that closes late or hides the tag end", () => {
        // `>` inside a quoted value, then names separated by `/` or by nothing at all.
        expect(isHtmlPreviewable(`<p x=">"/${names(10_300).replaceAll(" ", "/")}>`)).toBe(false);
        // A fake tag inside a real quoted value must not take over the quoting.
        expect(isHtmlPreviewable(`<p y="<a b='" ${names(10_300)} '>`)).toBe(false);
        // An unquoted value may start with `/` and holds on to the quotes after it.
        expect(isHtmlPreviewable(`<p x=/"${names(10_300)}">`)).toBe(false);
        expect(isHtmlPreviewable(`x<body x=">"/${names(10_300).replaceAll(" ", "/")}>`)).toBe(
          false,
        );
      });

      it("counts attributes written with slashes, equals signs and unusual quoting", () => {
        // A quote in an attribute name is not a quote; `>` inside the real value must not end the tag.
        expect(isHtmlPreviewable(`<b x"y=">" ${names(10_241)}>`)).toBe(false);
        expect(isHtmlPreviewable(`<a x="1"/${names(10_241).replaceAll(" ", "/")}>`)).toBe(false);
        expect(isHtmlPreviewable(`<a =x ${names(10_241)}>`)).toBe(false);
      });

      it.each([
        ["a comment", `<!-- <a x=" --><p ${names(10_241)}>"`],
        ["a script in html", `<script>"<a x='"</script><p ${names(10_241)}>'`],
        ["a quote that closes inside another tag", `<a x="<b q="${names(10_241)}>"`],
        ["a quoted value with a `>`", `<a title=">" ${names(10_241)}>`],
      ])("does not let %s hide attributes from the count", (_name, html) => {
        expect(isHtmlPreviewable(html)).toBe(false);
      });

      it("still accepts ordinary markup with quoted values, spaces and a `>` in a title", () => {
        expect(
          isHtmlPreviewable(
            `${'<div class="a b c" id="x">t</div>'.repeat(1500)}<a title="a > b">x</a>`,
          ),
        ).toBe(true);
      });
    });

    describe("table and text layout", () => {
      const refused = (html: string) => preview(html).body.textContent === "";

      it.each([
        ["one huge spanning cell", "<table><tr><td colspan=1000 rowspan=65534>x</table>"],
        ["rowspan alone", "<table><tr><td rowspan=65534>x</table>"],
        ["spanning cells, repeated", "<table>" + "<tr><td colspan=1000 rowspan=65534>x".repeat(4)],
        [
          "a wide row under a rowspan",
          `<table><tr><td rowspan=100>x${"<td colspan=1000>x".repeat(2400)}`,
        ],
        ["col spans", `<table>${"<col span=1000>".repeat(16)}${"<tr><td>x".repeat(60)}`],
      ])("refuses a table grid over 100,000 slots: %s", (_name, html) => {
        expect(refused(html)).toBe(true);
      });

      it("keeps a grid of exactly 100,000 slots and refuses one more row", () => {
        const rows = (count: number) =>
          `<table>${"<tr><td colspan=1000>x".repeat(count)}</table>kept`;

        expect(preview(rows(99)).body.textContent).toContain("kept");
        expect(refused(rows(100))).toBe(true);
      });

      it("keeps a large ordinary table", () => {
        const row = `<tr>${"<td>cell</td>".repeat(10)}</tr>`;

        expect(preview(`<table>${row.repeat(150)}</table>kept`).body.textContent).toContain("kept");
        expect(
          preview(
            "<table><tr><th colspan=3>head<tr><td rowspan=2>a<td>b<td>c<tr><td>d<td>e</table>kept",
          ).body.textContent,
        ).toContain("kept");
      });

      it("keeps tables whose rowspan cells only group rows", () => {
        const grouped = (rows: number, spans: number) =>
          `<table>${`<tr>${"<td rowspan=2>g".repeat(spans)}${"<td>c".repeat(6)}`.repeat(rows)}</table>kept`;

        expect(preview(grouped(250, 3)).body.textContent).toContain("kept");
        expect(preview(grouped(400, 1)).body.textContent).toContain("kept");
      });

      it("refuses rowspan=0 cells, which reach the end of the row group", () => {
        expect(refused(`<table>${"<tr><td rowspan=0 colspan=1000>x".repeat(60)}</table>`)).toBe(
          true,
        );
      });

      it("keeps tables nested 10 deep and refuses 11", () => {
        const nested = (count: number) => `${"<table><tr><td>".repeat(count)}kept`;

        expect(preview(nested(10)).body.textContent).toBe("kept");
        expect(refused(nested(11))).toBe(true);
        // Sibling tables are not nested.
        expect(preview("<table><tr><td>a</table>".repeat(30)).body.textContent).toBe(
          "a".repeat(30),
        );
      });

      it("refuses more than 20,000 characters of SVG text, added up over all text elements", () => {
        const text = (count: number) =>
          `<svg><text rotate=45>${"x".repeat(count)}</text></svg>kept`;

        expect(preview(text(20_000)).body.textContent).toContain("kept");
        expect(refused(text(20_001))).toBe(true);
        // Under the tag limit (2 x 2,400 `<`), so only the running total can refuse it: 21,600.
        const many = (count: number) => `<svg>${"<text>xxxxxxxxx</text>".repeat(count)}</svg>kept`;
        expect(preview(many(2200)).body.textContent).toContain("kept");
        expect(refused(many(2400))).toBe(true);
        // Text in the HTML namespace is not SVG text.
        expect(preview(`<text>${"x".repeat(30_000)}</text>kept`).body.textContent).toContain(
          "kept",
        );
      });
    });

    describe("element depth and filters", () => {
      it("keeps elements nested 128 deep (html and body included) and refuses 129", () => {
        const doc = preview(`${"<div>".repeat(126)}kept`);
        expect(doc.body.textContent).toBe("kept");

        const refused = preview(`${"<div>".repeat(127)}kept`);
        expect(hasCspPrefix(refused)).toBe(true);
        expect(refused.body.textContent).toBe("");
      });

      it("refuses deep dialog nesting, which crashes a Chromium tab", () => {
        expect(preview(`${"<dialog open>x".repeat(400)}`).body.textContent).toBe("");
      });

      it("checks the depth on the re-parse of the output too", () => {
        // Table markup moves out of the table when parsed again in standards mode.
        const parse = DOMParser.prototype.parseFromString;
        vi.spyOn(DOMParser.prototype, "parseFromString").mockImplementation(function (
          this: DOMParser,
          html: string,
          type: DOMParserSupportedType,
        ) {
          const doc = parse.call(this, html, type);
          if (html.includes("<!doctype") && html.includes("DEEP")) {
            let el: Element = doc.body;
            for (let i = 0; i < 130; i++) el = el.appendChild(doc.createElement("div"));
          }
          return doc;
        });

        const output = buildHtmlPreviewDocument("<p>DEEP</p>");
        vi.restoreAllMocks();
        const doc = new DOMParser().parseFromString(output, "text/html");

        expect(doc.body.children).toHaveLength(0);
      });
    });
  });

  describe("tag limit", () => {
    it("previews a file with 5000 tags and refuses 5001", () => {
      expect(isHtmlPreviewable("<p>".repeat(5000))).toBe(true);
      expect(isHtmlPreviewable("<p>".repeat(5001))).toBe(false);
      expect(isHtmlPreviewable("")).toBe(true);
    });

    it("returns an empty page for a file over the limit without parsing it", () => {
      const spy = vi.spyOn(DOMParser.prototype, "parseFromString");

      const doc = new DOMParser().parseFromString(
        buildHtmlPreviewDocument("<form><input></form>".repeat(10000)),
        "text/html",
      );

      expect(hasCspPrefix(doc)).toBe(true);
      expect(doc.body.children).toHaveLength(0);
      expect(spy.mock.calls.every(([html]) => !String(html).includes("<form>"))).toBe(true);
    });
  });
});

describe("countAttributes", () => {
  const PIECES = [
    "<p ",
    "<span ",
    "<li ",
    "<body ",
    "<div ",
    "<td ",
    "</p ",
    "<",
    ">",
    " ",
    "  ",
    "\n",
    "/",
    "=",
    '"',
    "'",
    "x",
    "y",
    "a1",
    "a2",
    "a3",
    "q=",
    'v="',
    "v='",
    "<!--",
    "-->",
    "<script>",
    "</script>",
    "<style>",
    "</style>",
    "<textarea>",
    "</textarea>",
    "<title>",
    "<svg>",
    "<math>",
    "<noscript>",
    "<xmp>",
    "<![CDATA[",
    "]]>",
    "<select>",
    "<table>",
    "<plaintext>",
    "\t",
    "\f",
    "`",
    "&gt;",
  ];

  /**
   * Attributes the parser built. The pieces avoid `<a>` and formatting tags: the parser copies those
   * with their attributes after a paragraph, which is the cost the limit exists for, not a count.
   */
  const built = (source: string) =>
    Array.from(
      new DOMParser().parseFromString(source, "text/html").getElementsByTagName("*"),
    ).reduce((sum, el) => sum + el.attributes.length, 0);

  it("counts the attributes of plain markup exactly", () => {
    expect(countAttributes('<p class="a" id=b hidden data-x = "y">t</p>')).toBe(4);
    expect(countAttributes("")).toBe(0);
    // Separators and tag ends in the tokenizer's odd corners; each of these once passed unnoticed.
    expect(countAttributes("<p a /b>")).toBe(2);
    expect(countAttributes("<p/a>")).toBe(1);
    expect(countAttributes('<br a="1" />')).toBe(1);
    expect(countAttributes("<p a b=>")).toBe(2);
    expect(countAttributes('<p a="1"=b>')).toBe(2);
    expect(countAttributes("<P A B>")).toBe(2);
    expect(countAttributes("no tags at all")).toBe(0);
  });

  it("never counts fewer attributes than the parser builds", () => {
    // Seeded, so a failure is reproducible; the pieces are the characters that move a tag's end.
    let seed = 20_261_112;
    const random = () => (seed = (seed * 1_103_515_245 + 12_345) & 0x7fff_ffff) / 0x7fff_ffff;
    for (let i = 0; i < 6000; i++) {
      let source = "";
      for (let n = 3 + Math.floor(random() * 40); n > 0; n--)
        source += PIECES[Math.floor(random() * PIECES.length)];

      expect(countAttributes(source), JSON.stringify(source)).toBeGreaterThanOrEqual(built(source));
    }
  });

  it("does not take long for a file of the size limit that tries to confuse it", () => {
    const start = performance.now();
    for (const piece of ['<a x=">"/', "<a <a ", "<a x='\" ", '<!-- <a x=" -->', 'x="><a ']) {
      countAttributes(piece.repeat(Math.floor(500_000 / piece.length)));
    }

    expect(performance.now() - start).toBeLessThan(3000);
  });
});
