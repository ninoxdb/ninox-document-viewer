import { describe, expect, it } from "vitest";
import { builtInFormatCode, createNumberFormatter } from "./numberFormat";

const en = createNumberFormatter("en-US", false);
const de = createNumberFormatter("de-DE", false);
const gb = createNumberFormatter("en-GB", false);
const es = createNumberFormatter("es-ES", false);
const it_ = createNumberFormatter("it-IT", false);
const fr = createNumberFormatter("fr-FR", false);
const text = (value: number, code: string) => en.formatNumber(value, code).text;

// 2026-03-14 14:05:09 in the 1900 date system.
const SERIAL = 46095 + (14 * 3600 + 5 * 60 + 9) / 86400;

describe("builtInFormatCode", () => {
  it("returns the codes of common built-in formats", () => {
    expect(builtInFormatCode(0, "en-US")).toBe("General");
    expect(builtInFormatCode(4, "en-US")).toBe("#,##0.00");
    expect(builtInFormatCode(49, "de-DE")).toBe("@");
  });

  it("returns locale-specific short date formats", () => {
    expect(builtInFormatCode(14, "en-US")).toBe("m/d/yyyy");
    expect(builtInFormatCode(14, "de-DE")).toBe("dd.mm.yyyy");
    expect(builtInFormatCode(22, "de-DE")).toBe("dd.mm.yyyy hh:mm");
  });

  it("puts the day first in British, Spanish, French and Italian short dates", () => {
    expect(builtInFormatCode(14, "en-GB")).toBe("dd/mm/yyyy");
    expect(builtInFormatCode(14, "es-ES")).toBe("dd/mm/yyyy");
    expect(builtInFormatCode(14, "it-IT")).toBe("dd/mm/yyyy");
    expect(builtInFormatCode(22, "en-GB")).toBe("dd/mm/yyyy hh:mm");
    expect(builtInFormatCode(22, "es-ES")).toBe("dd/mm/yyyy h:mm");
    expect(builtInFormatCode(22, "it-IT")).toBe("dd/mm/yyyy hh:mm");
    expect(builtInFormatCode(14, "fr-FR")).toBe("dd/mm/yyyy");
    expect(builtInFormatCode(22, "fr-FR")).toBe("dd/mm/yyyy hh:mm");
  });

  it("falls back to General for unknown ids", () => {
    expect(builtInFormatCode(163, "en-US")).toBe("General");
  });
});

describe("createNumberFormatter: General", () => {
  it("shows integers and up to ten significant digits", () => {
    expect(text(0, "General")).toBe("0");
    expect(text(42, "General")).toBe("42");
    expect(text(-7, "General")).toBe("-7");
    expect(text(1234.5678, "General")).toBe("1234.5678");
    expect(text(0.1 + 0.2, "General")).toBe("0.3");
    expect(text(123456789.123, "General")).toBe("123456789.1");
  });

  it("switches to scientific notation for very large and very small values", () => {
    expect(text(123456789012, "General")).toBe("1.23457E+11");
    expect(text(1e-10, "General")).toBe("1E-10");
    expect(text(1e20, "General")).toBe("1E+20");
  });

  it("uses the locale's decimal separator", () => {
    expect(de.formatNumber(1.5, "General").text).toBe("1,5");
    expect(de.formatNumber(1.5e12, "General").text).toBe("1,5E+12");
  });

  it("keeps literals around General", () => {
    expect(text(5, 'General" kg"')).toBe("5 kg");
    expect(text(5, "General%")).toBe("5%");
  });

  it("prints non-finite values as is", () => {
    expect(text(Number.NaN, "0.00").length).toBeGreaterThan(0);
  });
});

describe("createNumberFormatter: numbers", () => {
  it("rounds to the decimal placeholders, half away from zero", () => {
    expect(text(1.005, "0.00")).toBe("1.01");
    expect(text(2.5, "0")).toBe("3");
    expect(text(-2.5, "0")).toBe("-3");
    expect(text(999.5, "0")).toBe("1000");
    expect(text(0.004, "0.00")).toBe("0.00");
    expect(text(0.005, "0.00")).toBe("0.01");
  });

  it("groups thousands", () => {
    expect(text(1234567.891, "#,##0.00")).toBe("1,234,567.89");
    expect(de.formatNumber(1234567.891, "#,##0.00").text).toBe("1.234.567,89");
    expect(text(999, "#,##0")).toBe("999");
    expect(text(1e20, "#,##0")).toBe("100,000,000,000,000,000,000");
  });

  it.each([
    [gb, "1,234,567.89"],
    [es, "1.234.567,89"],
    [it_, "1.234.567,89"],
    [fr, "1\u00a0234\u00a0567,89"],
  ])("uses the British, Spanish, French and Italian separators (%#)", (formatter, expected) => {
    expect(formatter.formatNumber(1234567.891, "#,##0.00").text).toBe(expected);
  });

  it("scales by a thousand per trailing comma", () => {
    expect(text(1234567, '#,##0,"K"')).toBe("1,235K");
    expect(text(1234567, '0.0,,"M"')).toBe("1.2M");
  });

  it("pads with zeros, drops with # and spaces with ?", () => {
    expect(text(5, "000")).toBe("005");
    expect(text(0.5, "#.##")).toBe(".5");
    expect(text(1, "0.#")).toBe("1.");
    expect(text(1.5, "0.0?")).toBe("1.5 ");
    expect(text(5, "??0")).toBe("  5");
    expect(text(1.5, ".00")).toBe("1.50");
  });

  it("keeps literals between placeholders", () => {
    expect(text(123456789, "000-00-0000")).toBe("123-45-6789");
    expect(text(12.3, '0.0 "°C"')).toBe("12.3 °C");
    expect(text(-5, "$#,##0")).toBe("-$5");
    expect(text(5, "\\+0")).toBe("+5");
  });

  it("formats percentages", () => {
    expect(text(0.256, "0.0%")).toBe("25.6%");
    expect(de.formatNumber(0.256, "0.0%").text).toBe("25,6%");
  });

  it("shows currency symbols from locale brackets and ignores bare locale ids", () => {
    expect(text(18750.5, "#,##0.00\\ [$€-407]")).toBe("18,750.50 €");
    expect(text(5, "[$-407]0")).toBe("5");
  });

  it("turns _x into a space and ignores * fill characters", () => {
    expect(text(5, "0_)")).toBe("5 ");
    expect(text(5, "* 0")).toBe("5");
  });

  it("drops the minus sign when rounding gives zero", () => {
    expect(text(-0.001, "0.00")).toBe("0.00");
  });
});

describe("createNumberFormatter: sections", () => {
  const code = '#,##0;[Red]-#,##0;"zero";"text: "@';

  it("uses the positive, negative and zero sections", () => {
    expect(en.formatNumber(5, code)).toEqual({ text: "5", color: null });
    expect(en.formatNumber(-5, code)).toEqual({ text: "-5", color: "#FF0000" });
    expect(en.formatNumber(0, code)).toEqual({ text: "zero", color: null });
  });

  it("shows negatives without a minus in a parenthesised second section", () => {
    expect(text(-1234, "#,##0;(#,##0)")).toBe("(1,234)");
    expect(text(0, "#,##0;(#,##0)")).toBe("0");
  });

  it("hides values with an empty section", () => {
    expect(text(0, "0;-0;;@")).toBe("");
  });

  it("evaluates conditions", () => {
    const conditional = '[<1000]0" small";[>=1000]#,##0" big"';

    expect(text(5, conditional)).toBe("5 small");
    expect(text(5000, conditional)).toBe("5,000 big");
    expect(text(-5, conditional)).toBe("-5 small");
    expect(text(5, '[=5]"five";0')).toBe("five");
    expect(text(6, '[=5]"five";0')).toBe("6");
    expect(text(5, '[<>5]0;"five"')).toBe("five");
    expect(text(5, '[<=5]"low";0')).toBe("low");
    expect(text(5, '[>5]"high";0')).toBe("5");
    expect(text(5, '[>9]"a";[>7]"b"')).toBe("b");
  });

  it("reads colour names and palette colours", () => {
    expect(en.formatNumber(1, "[Blue]0").color).toBe("#0000FF");
    expect(en.formatNumber(1, "[color10]0").color).toBe("#008000");
    expect(en.formatNumber(1, "[Color99]0").color).toBeNull();
    expect(en.formatNumber(1, "[Unknown]0").text).toBe("1");
  });

  it("keeps semicolons inside quotes, escapes and brackets", () => {
    expect(text(1, '0";x"')).toBe("1;x");
    expect(text(1, "0\\;")).toBe("1;");
    expect(text(1, '"unterminated')).toBe("unterminated");
  });
});

describe("createNumberFormatter: scientific and fractions", () => {
  it("formats scientific notation", () => {
    expect(text(12345, "0.00E+00")).toBe("1.23E+04");
    expect(text(0.00012, "0.0E+0")).toBe("1.2E-4");
    expect(text(0.00012, "0.0E-0")).toBe("1.2E-4");
    expect(text(12345, "0.0E-0")).toBe("1.2E4");
    expect(text(0, "0.00E+00")).toBe("0.00E+00");
    expect(text(9.999, "0.00E+00")).toBe("1.00E+01");
    expect(text(5, '0E+0" x"')).toBe("5E+0 x");
  });

  it("uses exponents in multiples of the integer placeholders (engineering)", () => {
    expect(text(12345, "##0.0E+0")).toBe("12.3E+3");
    expect(text(999999, "##0.0E+0")).toBe("1.0E+6");
  });

  it("formats fractions with a whole part", () => {
    expect(text(1.5, "# ?/?")).toBe("1 1/2");
    expect(text(0.75, "# ?/?")).toBe(" 3/4");
    expect(text(3, "# ?/?")).toBe("3");
    expect(text(2.99, "# ?/?")).toBe("3");
    expect(text(0.3333, "# ??/??")).toBe("  1/3 ");
  });

  it("formats fractions without a whole part and with fixed denominators", () => {
    expect(text(1.25, "?/?")).toBe("5/4");
    expect(text(0.3, "# ?/8")).toBe(" 2/8");
    expect(text(0.5, '?/?" in"')).toBe("1/2 in");
  });

  it("treats a slash without placeholders on both sides as text", () => {
    expect(text(5, '0/"x"')).toBe("5/x");
  });
});

describe("createNumberFormatter: dates and times", () => {
  it("formats dates", () => {
    expect(text(SERIAL, "yyyy-mm-dd")).toBe("2026-03-14");
    expect(text(SERIAL, "d/m/yy")).toBe("14/3/26");
    expect(text(SERIAL, "ddd, mmm d")).toBe("Sat, Mar 14");
    expect(text(SERIAL, "dddd mmmm")).toBe("Saturday March");
    expect(text(SERIAL, "mmmmm")).toBe("M");
    expect(text(SERIAL, "yyy")).toBe("2026");
  });

  it("names months and days in German", () => {
    expect(de.formatNumber(SERIAL, "dddd, d. mmmm yyyy").text).toBe("Samstag, 14. März 2026");
    expect(de.formatNumber(SERIAL, "ddd mmm").text).toBe("Sa Mrz");
  });

  it("names months and days in British English like in American English", () => {
    expect(gb.formatNumber(SERIAL, "dddd d mmmm, ddd mmm").text).toBe("Saturday 14 March, Sat Mar");
  });

  it("names months and days in Spanish", () => {
    expect(es.formatNumber(SERIAL, "dddd mmmm, ddd mmm").text).toBe("sábado marzo, sáb mar");
  });

  it("names months and days in French", () => {
    expect(fr.formatNumber(SERIAL, "dddd mmmm, ddd mmm").text).toBe("samedi mars, sam. mars");
  });

  it("names months and days in Italian", () => {
    expect(it_.formatNumber(SERIAL, "dddd mmmm, ddd mmm").text).toBe("sabato marzo, sab mar");
  });

  it("formats times and tells minutes from months", () => {
    expect(text(SERIAL, "h:mm:ss")).toBe("14:05:09");
    expect(text(SERIAL, "hh:mm AM/PM")).toBe("02:05 PM");
    expect(text(SERIAL, "h:mm am/pm")).toBe("2:05 pm");
    expect(text(SERIAL, "h A/P")).toBe("2 P");
    expect(text(46095.25, "h a/p")).toBe("6 a");
    expect(text(46095, "h AM/PM")).toBe("12 AM");
    expect(text(SERIAL, "mm:ss")).toBe("05:09");
    expect(text(SERIAL, "yyyy-mm-dd hh:mm")).toBe("2026-03-14 14:05");
  });

  it("rounds to the second and shows fractions of seconds", () => {
    expect(text(46095 + 59.6 / 86400, "h:mm:ss")).toBe("0:01:00");
    expect(text(46095 + 1.25 / 86400, "ss.00")).toBe("01.25");
    expect(de.formatNumber(46095 + 1.5 / 86400, "ss.0").text).toBe("01,5");
  });

  it("formats elapsed time", () => {
    expect(text(1.5, "[h]:mm")).toBe("36:00");
    expect(text(1.5, "[mm]:ss")).toBe("2160:00");
    expect(text(0.5, "[ss]")).toBe("43200");
  });

  it("reproduces Excel's 1900 leap year bug and day zero", () => {
    expect(text(60, "yyyy-mm-dd")).toBe("1900-02-29");
    expect(text(59, "yyyy-mm-dd")).toBe("1900-02-28");
    expect(text(61, "yyyy-mm-dd")).toBe("1900-03-01");
    expect(text(0, "yyyy-mm-dd")).toBe("1900-01-00");
    expect(text(1, "dddd")).toBe("Monday");
  });

  it("counts from 1904 in the 1904 date system", () => {
    const formatter = createNumberFormatter("en-US", true);

    expect(formatter.formatNumber(0, "yyyy-mm-dd").text).toBe("1904-01-01");
  });

  it("shows hashes for dates outside Excel's range", () => {
    expect(text(-1, "yyyy-mm-dd")).toBe("########");
    expect(text(3_000_000, "yyyy-mm-dd")).toBe("########");
  });

  it("uses abs values for a negative date section", () => {
    expect(text(-0.5, 'h:mm;"-"h:mm')).toBe("-12:00");
  });

  it("expands the system long date and long time formats", () => {
    expect(text(SERIAL, "[$-F800]dddd, mmmm dd, yyyy")).toBe("Saturday, March 14, 2026");
    expect(de.formatNumber(SERIAL, "[$-F800]dddd").text).toBe("Samstag, 14. März 2026");
    expect(text(SERIAL, "[$-F400]h:mm:ss AM/PM")).toBe("2:05:09 PM");
    expect(de.formatNumber(SERIAL, "[$-F400]h:mm").text).toBe("14:05:09");
  });

  it("expands the system long date and long time formats in British English", () => {
    expect(gb.formatNumber(SERIAL, "[$-F800]dddd").text).toBe("14 March 2026");
    expect(gb.formatNumber(SERIAL, "[$-F400]h:mm").text).toBe("14:05:09");
  });

  it("expands the system long date and long time formats in Spanish", () => {
    expect(es.formatNumber(SERIAL, "[$-F800]dddd").text).toBe("sábado, 14 de marzo de 2026");
    expect(es.formatNumber(SERIAL, "[$-F400]h:mm").text).toBe("14:05:09");
  });

  it("expands the system long date and long time formats in French", () => {
    expect(fr.formatNumber(SERIAL, "[$-F800]dddd").text).toBe("samedi 14 mars 2026");
    expect(fr.formatNumber(SERIAL, "[$-F400]h:mm").text).toBe("14:05:09");
  });

  it("expands the system long date and long time formats in Italian", () => {
    expect(it_.formatNumber(SERIAL, "[$-F800]dddd").text).toBe("sabato 14 marzo 2026");
    expect(it_.formatNumber(SERIAL, "[$-F400]h:mm").text).toBe("14:05:09");
  });

  it("keeps number tokens inside dates as text", () => {
    expect(text(SERIAL, 'yyyy "Q"0, %')).toBe("2026 Q0, %");
  });
});

describe("createNumberFormatter: text", () => {
  it("applies the fourth section to text", () => {
    expect(en.formatText("abc", '0;-0;0;"[" @ "]"')).toEqual({ text: "[ abc ]", color: null });
    expect(en.formatText("abc", '0;0;0;[Red]@" !"')).toEqual({ text: "abc !", color: "#FF0000" });
  });

  it("applies a single section with @", () => {
    expect(en.formatText("abc", '"Item: "@')).toEqual({ text: "Item: abc", color: null });
  });

  it("shows text unchanged when the format has no text section", () => {
    expect(en.formatText("abc", "0.00")).toEqual({ text: "abc", color: null });
    expect(en.formatText("abc", "0;-0")).toEqual({ text: "abc", color: null });
  });
});
