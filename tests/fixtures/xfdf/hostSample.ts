/**
 * Synthetic XFDF in the exact shape a host has stored for annotated files:
 * pdf-info header, a squiggly with five quads and a text preview in
 * trn-custom-data, a two-stroke ink annotation and a thick circle, plus the
 * page matrix. Names, text and coordinates are invented.
 */

const gesture = (points: number, x0: number, y0: number, dx: number, dy: number) =>
  Array.from({ length: points }, (_, i) => `${x0 + i * dx},${y0 + Math.sin(i / 3) * dy}`).join(";");

const quads = [0, 1, 2, 3, 4]
  .map((line) => {
    const top = 700 - line * 12;
    const right = 290 - line * 30;
    return `85,${top},${right},${top},85,${top - 9},${right},${top - 9}`;
  })
  .join(",");

const preview = JSON.stringify({
  "trn-annot-preview": "Example Street 1\nSample Company Ltd\n12345 Testville",
})
  .replace(/&/g, "&amp;")
  .replace(/"/g, "&quot;");

/** XFDF as stored by the host, with a squiggly, an ink and a circle annotation on page 0. */
export const HOST_SAMPLE_XFDF =
  '<?xml version="1.0" encoding="UTF-8" ?><xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve">' +
  '<pdf-info version="2" import-version="4" /><fields /><annots>' +
  `<squiggly page="0" rect="85,643,290,700" color="#E44234" flags="print" name="sq-1" title="Test Reviewer" subject="Squiggly" date="D:20261018173216+02'00'" creationdate="D:20261018173216+02'00'" coords="${quads}">` +
  `<trn-custom-data bytes="${preview}"/></squiggly>` +
  `<ink page="0" rect="119,294,430,600" color="#E44234" flags="print" name="ink-1" title="Test Reviewer" subject="Free Hand" date="D:20261018173447+02'00'" creationdate="D:20261018173218+02'00'">` +
  `<inklist><gesture>${gesture(28, 121, 592, 8, 20)}</gesture><gesture>${gesture(39, 143, 298, 7, 15)}</gesture></inklist></ink>` +
  `<circle page="0" rect="165,350,477,668" color="#25D2D1" flags="print" name="circle-1" title="Test Reviewer" subject="Ellipse" date="D:20261018173254+02'00'" width="15" creationdate="D:20261018173243+02'00'"/>` +
  '</annots><pages><defmtx matrix="1,0,0,-1,0,841.889" /></pages></xfdf>';
