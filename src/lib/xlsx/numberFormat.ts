import type { Locale } from "../i18n/locales";
import { DEFAULT_INDEXED_COLORS } from "./colors";

/** Locales the formatter knows separators and month/day names for: every UI language. */
export type FormatLocale = Locale;

/** A cell value as displayed: text plus the colour a `[Red]`-style section asks for. */
export interface FormattedValue {
  text: string;
  /** `#RRGGBB` from the format code, or `null` to keep the cell's font colour. */
  color: string | null;
}

/** Formats cell values with Excel number format codes. Caches parsed codes. */
export interface NumberFormatter {
  /**
   * Formats a number.
   *
   * @param value - The cell value (a date serial for date formats).
   * @param code - Excel format code, e.g. `#,##0.00;[Red]-#,##0.00`.
   * @returns The display text and colour.
   */
  formatNumber(value: number, code: string): FormattedValue;
  /**
   * Formats text with the text section of a format code (`@`).
   *
   * @param text - The cell text.
   * @param code - Excel format code.
   * @returns The display text and colour.
   */
  formatText(text: string, code: string): FormattedValue;
}

interface Separators {
  decimal: string;
  group: string;
}

const SEPARATORS: Record<FormatLocale, Separators> = {
  "en-US": { decimal: ".", group: "," },
  "en-GB": { decimal: ".", group: "," },
  "de-DE": { decimal: ",", group: "." },
  "es-ES": { decimal: ",", group: "." },
  // Excel groups French numbers with a no-break space.
  "fr-FR": { decimal: ",", group: "\u00a0" },
  "it-IT": { decimal: ",", group: "." },
  "ca-ES": { decimal: ",", group: "." },
  "pl-PL": { decimal: ",", group: "\u00a0" },
  "ru-RU": { decimal: ",", group: "\u00a0" },
  "zh-CN": { decimal: ".", group: "," },
  "zh-TW": { decimal: ".", group: "," },
};

const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]; // prettier-ignore
const MONTHS_SHORT_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]; // prettier-ignore
const DAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]; // prettier-ignore
const DAYS_SHORT_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// shortcut: nominative month names for every format (Polish and Russian dates such as "d mmmm" want the genitive), upgrade when users report it.
const MONTHS_ZH = ["一月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "十一月", "十二月"]; // prettier-ignore
const MONTHS_SHORT_ZH = ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"]; // prettier-ignore
const DAYS_ZH = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];

const MONTHS: Record<FormatLocale, string[]> = {
  "en-US": MONTHS_EN,
  "en-GB": MONTHS_EN,
  "de-DE": ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"],
  "es-ES": ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"],
  "fr-FR": ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"],
  "it-IT": ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"],
  "ca-ES": ["gener", "febrer", "març", "abril", "maig", "juny", "juliol", "agost", "setembre", "octubre", "novembre", "desembre"],
  "pl-PL": ["styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"],
  "ru-RU": ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"],
  "zh-CN": MONTHS_ZH,
  "zh-TW": MONTHS_ZH,
}; // prettier-ignore

const MONTHS_SHORT: Record<FormatLocale, string[]> = {
  "en-US": MONTHS_SHORT_EN,
  "en-GB": MONTHS_SHORT_EN,
  "de-DE": ["Jan", "Feb", "Mrz", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"],
  "es-ES": ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"],
  "fr-FR": ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."],
  "it-IT": ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"],
  "ca-ES": ["gen.", "febr.", "març", "abr.", "maig", "juny", "jul.", "ag.", "set.", "oct.", "nov.", "des."],
  "pl-PL": ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"],
  "ru-RU": ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"],
  "zh-CN": MONTHS_SHORT_ZH,
  "zh-TW": MONTHS_SHORT_ZH,
}; // prettier-ignore

const DAYS: Record<FormatLocale, string[]> = {
  "en-US": DAYS_EN,
  "en-GB": DAYS_EN,
  "de-DE": ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"],
  "es-ES": ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"],
  "fr-FR": ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"],
  "it-IT": ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"],
  "ca-ES": ["diumenge", "dilluns", "dimarts", "dimecres", "dijous", "divendres", "dissabte"],
  "pl-PL": ["niedziela", "poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota"],
  "ru-RU": ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"],
  "zh-CN": DAYS_ZH,
  "zh-TW": DAYS_ZH,
}; // prettier-ignore

const DAYS_SHORT: Record<FormatLocale, string[]> = {
  "en-US": DAYS_SHORT_EN,
  "en-GB": DAYS_SHORT_EN,
  "de-DE": ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"],
  "es-ES": ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"],
  "fr-FR": ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."],
  "it-IT": ["dom", "lun", "mar", "mer", "gio", "ven", "sab"],
  "ca-ES": ["dg.", "dl.", "dt.", "dc.", "dj.", "dv.", "ds."],
  "pl-PL": ["niedz.", "pon.", "wt.", "śr.", "czw.", "pt.", "sob."],
  "ru-RU": ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"],
  "zh-CN": ["周日", "周一", "周二", "周三", "周四", "周五", "周六"],
  "zh-TW": ["週日", "週一", "週二", "週三", "週四", "週五", "週六"],
}; // prettier-ignore

// Built-in formats whose code is not stored in the file. 14 and 22 follow the reader's locale in
// Excel; 5–8 and 41–44 carry the creator's currency, which the file does not record.
const BUILT_IN: Record<number, string> = {
  0: "General", 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00",
  5: "#,##0;-#,##0", 6: "#,##0;[Red]-#,##0", 7: "#,##0.00;-#,##0.00", 8: "#,##0.00;[Red]-#,##0.00",
  9: "0%", 10: "0.00%", 11: "0.00E+00", 12: "# ?/?", 13: "# ??/??",
  15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM", 19: "h:mm:ss AM/PM", 20: "h:mm", 21: "h:mm:ss",
  37: "#,##0 ;(#,##0)", 38: "#,##0 ;[Red](#,##0)", 39: "#,##0.00;(#,##0.00)", 40: "#,##0.00;[Red](#,##0.00)",
  41: '_-* #,##0_-;-* #,##0_-;_-* "-"_-;_-@_-', 42: '_-* #,##0_-;-* #,##0_-;_-* "-"_-;_-@_-',
  43: '_-* #,##0.00_-;-* #,##0.00_-;_-* "-"??_-;_-@_-', 44: '_-* #,##0.00_-;-* #,##0.00_-;_-* "-"??_-;_-@_-',
  45: "mm:ss", 46: "[h]:mm:ss", 47: "mm:ss.0", 48: "##0.0E+0", 49: "@",
}; // prettier-ignore

const LOCALE_BUILT_IN: Record<FormatLocale, Record<number, string>> = {
  "en-US": { 14: "m/d/yyyy", 22: "m/d/yyyy h:mm" },
  "en-GB": { 14: "dd/mm/yyyy", 22: "dd/mm/yyyy hh:mm" },
  "de-DE": { 14: "dd.mm.yyyy", 22: "dd.mm.yyyy hh:mm" },
  "es-ES": { 14: "dd/mm/yyyy", 22: "dd/mm/yyyy h:mm" },
  "fr-FR": { 14: "dd/mm/yyyy", 22: "dd/mm/yyyy hh:mm" },
  "it-IT": { 14: "dd/mm/yyyy", 22: "dd/mm/yyyy hh:mm" },
  "ca-ES": { 14: "dd/mm/yyyy", 22: "dd/mm/yyyy h:mm" },
  "pl-PL": { 14: "dd.mm.yyyy", 22: "dd.mm.yyyy hh:mm" },
  "ru-RU": { 14: "dd.mm.yyyy", 22: "dd.mm.yyyy h:mm" },
  "zh-CN": { 14: "yyyy/m/d", 22: "yyyy/m/d h:mm" },
  "zh-TW": { 14: "yyyy/m/d", 22: "yyyy/m/d h:mm" },
};

// Windows "system long date / long time" formats ([$-F800], [$-F400]).
const SYSTEM_LONG_DATE: Record<FormatLocale, string> = {
  "en-US": "dddd, mmmm d, yyyy",
  "en-GB": "dd mmmm yyyy",
  "de-DE": "dddd, d. mmmm yyyy",
  "es-ES": 'dddd, d "de" mmmm "de" yyyy',
  "fr-FR": "dddd d mmmm yyyy",
  "it-IT": "dddd d mmmm yyyy",
  "ca-ES": 'dddd, d "de" mmmm "de" yyyy',
  "pl-PL": "d mmmm yyyy",
  "ru-RU": 'd mmmm yyyy "г."',
  "zh-CN": 'yyyy"年"m"月"d"日"',
  "zh-TW": 'yyyy"年"m"月"d"日"',
};
const SYSTEM_LONG_TIME: Record<FormatLocale, string> = {
  "en-US": "h:mm:ss AM/PM",
  "en-GB": "hh:mm:ss",
  "de-DE": "hh:mm:ss",
  "es-ES": "h:mm:ss",
  "fr-FR": "hh:mm:ss",
  "it-IT": "hh:mm:ss",
  "ca-ES": "h:mm:ss",
  "pl-PL": "hh:mm:ss",
  "ru-RU": "h:mm:ss",
  "zh-CN": "h:mm:ss",
  "zh-TW": "h:mm:ss",
};

const NAMED_COLORS: Record<string, string> = {
  black: "#000000",
  blue: "#0000FF",
  cyan: "#00FFFF",
  green: "#00FF00",
  magenta: "#FF00FF",
  red: "#FF0000",
  white: "#FFFFFF",
  yellow: "#FFFF00",
};

/** Last serial day Excel can display (9999-12-31). */
const MAX_DATE_SERIAL = 2_958_466;

/**
 * The format code of a built-in number format id.
 *
 * @param id - `numFmtId` from a cell style.
 * @param locale - Reader locale; ids 14 and 22 (short date, date and time) depend on it.
 * @returns The format code; `General` for unknown ids.
 */
export function builtInFormatCode(id: number, locale: FormatLocale): string {
  return LOCALE_BUILT_IN[locale][id] ?? BUILT_IN[id] ?? "General";
}

// ------------------------------------------------------------------ tokens

type DatePart = "y" | "m" | "d" | "h" | "minute" | "s";

type Token =
  | { kind: "literal"; text: string }
  | { kind: "digit"; char: "0" | "#" | "?" }
  | { kind: "point" }
  | { kind: "comma" }
  | { kind: "percent" }
  | { kind: "exponent"; plus: boolean }
  | { kind: "slash" }
  | { kind: "text" }
  | { kind: "general" }
  | { kind: "date"; part: DatePart; length: number }
  | { kind: "ampm"; short: boolean; lower: boolean }
  | { kind: "elapsed"; unit: "h" | "m" | "s"; length: number }
  | { kind: "subsecond"; digits: number };

interface Condition {
  op: string;
  value: number;
}

interface Section {
  tokens: Token[];
  color: string | null;
  condition: Condition | null;
  isDate: boolean;
}

const RAW: Partial<Record<Token["kind"], string>> = {
  point: ".",
  comma: ",",
  percent: "%",
  slash: "/",
};

function splitSections(code: string): string[] {
  const parts: string[] = [];
  let current = "";
  for (let i = 0; i < code.length; i++) {
    const char = code[i];
    if (char === '"') {
      const end = code.indexOf('"', i + 1);
      const stop = end < 0 ? code.length - 1 : end;
      current += code.slice(i, stop + 1);
      i = stop;
    } else if (char === "\\" || char === "_" || char === "*") {
      current += char + (code[i + 1] ?? "");
      i++;
    } else if (char === "[") {
      const end = code.indexOf("]", i);
      const stop = end < 0 ? code.length - 1 : end;
      current += code.slice(i, stop + 1);
      i = stop;
    } else if (char === ";") {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts.slice(0, 4);
}

interface BracketResult {
  token?: Token;
  color?: string;
  condition?: Condition;
}

function readBracket(content: string): BracketResult {
  const lower = content.toLowerCase();
  if (NAMED_COLORS[lower]) return { color: NAMED_COLORS[lower] };
  const indexed = /^color(\d{1,2})$/.exec(lower);
  if (indexed) {
    const hex = DEFAULT_INDEXED_COLORS[Number(indexed[1]) + 7];
    return hex && Number(indexed[1]) >= 1 ? { color: `#${hex}` } : {};
  }
  const condition = /^(<=|>=|<>|<|>|=)\s*(-?\d+(?:\.\d+)?)$/.exec(content);
  if (condition) return { condition: { op: condition[1], value: Number(condition[2]) } };
  if (content.startsWith("$")) {
    // [$€-407]: currency symbol plus locale id; [$-407]: locale id only.
    const symbol = content.slice(1).split("-")[0];
    return symbol ? { token: { kind: "literal", text: symbol } } : {};
  }
  const elapsed = /^(h+|m+|s+)$/i.exec(content);
  if (elapsed) {
    const unit = elapsed[1][0].toLowerCase() as "h" | "m" | "s";
    return { token: { kind: "elapsed", unit, length: elapsed[1].length } };
  }
  return {};
}

const DATE_LETTERS: Record<string, DatePart> = { y: "y", m: "m", d: "d", h: "h", s: "s" };

function tokenize(text: string): Omit<Section, "isDate"> {
  const tokens: Token[] = [];
  let color: string | null = null;
  let condition: Condition | null = null;
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    const rest = text.slice(i).toUpperCase();
    if (char === '"') {
      const end = text.indexOf('"', i + 1);
      const stop = end < 0 ? text.length : end;
      tokens.push({ kind: "literal", text: text.slice(i + 1, stop) });
      i = stop + 1;
    } else if (char === "\\") {
      tokens.push({ kind: "literal", text: text[i + 1] ?? "" });
      i += 2;
    } else if (char === "_") {
      // Space as wide as the next character; a plain space is close enough.
      tokens.push({ kind: "literal", text: " " });
      i += 2;
    } else if (char === "*") {
      // Repeat the next character to fill the cell; not reproduced.
      i += 2;
    } else if (char === "[") {
      const end = text.indexOf("]", i);
      const stop = end < 0 ? text.length : end;
      const result = readBracket(text.slice(i + 1, stop));
      if (result.token) tokens.push(result.token);
      color = result.color ?? color;
      condition = result.condition ?? condition;
      i = stop + 1;
    } else if (rest.startsWith("GENERAL")) {
      tokens.push({ kind: "general" });
      i += 7;
    } else if (rest.startsWith("AM/PM")) {
      tokens.push({ kind: "ampm", short: false, lower: char === "a" });
      i += 5;
    } else if (rest.startsWith("A/P")) {
      tokens.push({ kind: "ampm", short: true, lower: char === "a" });
      i += 3;
    } else if (char === "0" || char === "#" || char === "?") {
      tokens.push({ kind: "digit", char });
      i++;
    } else if ((char === "E" || char === "e") && (text[i + 1] === "+" || text[i + 1] === "-")) {
      tokens.push({ kind: "exponent", plus: text[i + 1] === "+" });
      i += 2;
    } else if (DATE_LETTERS[char.toLowerCase()]) {
      let length = 1;
      while (text[i + length]?.toLowerCase() === char.toLowerCase()) length++;
      tokens.push({ kind: "date", part: DATE_LETTERS[char.toLowerCase()], length });
      i += length;
    } else {
      const simple: Record<string, Token> = {
        ".": { kind: "point" },
        ",": { kind: "comma" },
        "%": { kind: "percent" },
        "/": { kind: "slash" },
        "@": { kind: "text" },
      };
      tokens.push(simple[char] ?? { kind: "literal", text: char });
      i++;
    }
  }
  return { tokens, color, condition };
}

const isTimeAnchor = (token: Token | undefined, part: "h" | "s") =>
  (token?.kind === "date" && token.part === part) ||
  (token?.kind === "elapsed" && token.unit === part);

/** Re-reads number tokens inside date sections: `.0` after seconds, `m` as minutes, `/` as text. */
function finishDateTokens(tokens: Token[]): Token[] {
  const result: Token[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.kind === "point" && tokens[i + 1]?.kind === "digit") {
      let digits = 0;
      while (tokens[i + 1 + digits]?.kind === "digit") digits++;
      result.push({ kind: "subsecond", digits });
      i += digits;
    } else if (token.kind === "digit") {
      result.push({ kind: "literal", text: token.char });
    } else if (RAW[token.kind]) {
      result.push({ kind: "literal", text: RAW[token.kind] ?? "" });
    } else {
      result.push(token);
    }
  }
  const timeTokens = result.filter((t) => t.kind === "date" || t.kind === "elapsed");
  return result.map((token) => {
    if (token.kind !== "date" || token.part !== "m" || token.length > 2) return token;
    const at = timeTokens.indexOf(token);
    const minute = isTimeAnchor(timeTokens[at - 1], "h") || isTimeAnchor(timeTokens[at + 1], "s");
    return minute ? { ...token, part: "minute" } : token;
  });
}

function parseSection(text: string, locale: FormatLocale): Section {
  const source = /\[\$-F800\]/i.test(text)
    ? SYSTEM_LONG_DATE[locale]
    : /\[\$-F400\]/i.test(text)
      ? SYSTEM_LONG_TIME[locale]
      : text;
  const { tokens, color, condition } = tokenize(source);
  const isDate = tokens.some((t) => t.kind === "date" || t.kind === "ampm" || t.kind === "elapsed");
  return { tokens: isDate ? finishDateTokens(tokens) : tokens, color, condition, isDate };
}

// ------------------------------------------------------------------ numbers

function incrementDigits(digits: string): string {
  const chars = digits.split("");
  for (let i = chars.length - 1; i >= 0; i--) {
    if (chars[i] !== "9") {
      chars[i] = String(Number(chars[i]) + 1);
      return chars.join("");
    }
    chars[i] = "0";
  }
  return `1${chars.join("")}`;
}

/**
 * Decimal digits of `round(value × 10^decimals)`, rounding half away from zero on the value's
 * 15 significant digits (Excel's precision), so 1.005 rounds to 1.01 as in Excel.
 */
function scaledDigits(value: number, decimals: number): string {
  if (value === 0 || !Number.isFinite(value)) return "0";
  const [mantissa, exponent] = value.toExponential(14).split("e");
  const digits = mantissa.replace(".", "");
  const point = Number(exponent) + 1 + decimals;
  if (point < 0) return "0";
  let head = digits.slice(0, point).padEnd(point, "0");
  if (point < digits.length && digits[point] >= "5") head = incrementDigits(head);
  return head.replace(/^0+(?=\d)/, "") || "0";
}

function splitDigits(value: number, decimals: number): { whole: string; fraction: string } {
  const digits = scaledDigits(value, decimals).padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals).replace(/^0+/, "");
  return { whole, fraction: digits.slice(digits.length - decimals) };
}

/** Fills integer placeholders right to left; the leftmost one takes any extra digits. */
function renderWhole(tokens: Token[], whole: string, separators: Separators, grouping: boolean) {
  const placeholders = tokens.filter((t) => t.kind === "digit");
  const count = placeholders.length;
  const pieces = placeholders.map((token, k) => {
    const index = whole.length - count + k;
    const own = k === 0 ? whole.slice(0, Math.max(0, index + 1)) : (whole[index] ?? "");
    if (own) return own;
    return token.char === "0" ? "0" : token.char === "?" ? " " : "";
  });
  const totalDigits = pieces.join("").replace(/ /g, "").length;
  let emitted = 0;
  let placeholder = 0;
  let out = "";
  for (const token of tokens) {
    if (token.kind === "digit") {
      for (const char of pieces[placeholder++]) {
        if (char !== " ") {
          const remaining = totalDigits - emitted;
          if (grouping && emitted > 0 && remaining % 3 === 0) out += separators.group;
          emitted++;
        }
        out += char;
      }
    } else if (token.kind === "literal") out += token.text;
    else if (token.kind === "percent") out += "%";
  }
  return out;
}

/** Fills decimal placeholders; trailing zeros vanish for `#` and become spaces for `?`. */
function renderFraction(tokens: Token[], fraction: string): string {
  const placeholders = tokens.filter((t) => t.kind === "digit");
  const shown = fraction.split("");
  for (let i = shown.length - 1; i >= 0 && shown[i] === "0"; i--) {
    const char = placeholders[i].char;
    if (char === "0") break;
    shown[i] = char === "?" ? " " : "";
  }
  let placeholder = 0;
  let out = "";
  for (const token of tokens) {
    if (token.kind === "digit") out += shown[placeholder++];
    else if (token.kind === "literal") out += token.text;
    else if (token.kind === "percent") out += "%";
  }
  return out;
}

interface Decimal {
  integerTokens: Token[];
  fractionTokens: Token[];
  hasPoint: boolean;
}

function splitAtPoint(tokens: Token[]): Decimal {
  const point = tokens.findIndex((t) => t.kind === "point");
  if (point < 0) return { integerTokens: tokens, fractionTokens: [], hasPoint: false };
  return {
    integerTokens: tokens.slice(0, point),
    fractionTokens: tokens.slice(point + 1),
    hasPoint: true,
  };
}

const digitCount = (tokens: Token[]) => tokens.filter((t) => t.kind === "digit").length;

function formatPlain(tokens: Token[], value: number, separators: Separators): string {
  const { integerTokens, fractionTokens, hasPoint } = splitAtPoint(tokens);
  const digitIndexes = integerTokens.flatMap((t, i) => (t.kind === "digit" ? [i] : []));
  const first = digitIndexes[0] ?? -1;
  const last = digitIndexes[digitIndexes.length - 1] ?? -1;
  let thousands = 0;
  let grouping = false;
  integerTokens.forEach((token, i) => {
    if (token.kind !== "comma") return;
    if (i > last) thousands++;
    else if (i > first) grouping = true;
  });
  // Commas after the last decimal placeholder ("0.0,,") scale as well.
  const lastFraction = fractionTokens.findLastIndex((t) => t.kind === "digit");
  thousands += fractionTokens.filter((t, i) => t.kind === "comma" && i > lastFraction).length;
  const decimals = digitCount(fractionTokens);
  const { whole, fraction } = splitDigits(value / 1000 ** thousands, decimals);
  const head = renderWhole(integerTokens, whole, separators, grouping);
  if (!hasPoint) return head;
  // Formats without integer placeholders (".00") still show the integer digits.
  const integer = digitIndexes.length === 0 ? whole : "";
  return integer + head + separators.decimal + renderFraction(fractionTokens, fraction);
}

function formatScientific(tokens: Token[], value: number, separators: Separators): string {
  const at = tokens.findIndex((t) => t.kind === "exponent");
  const exponentToken = tokens[at] as Extract<Token, { kind: "exponent" }>;
  const after = tokens.slice(at + 1);
  const exponentDigits = Math.max(1, digitCount(after));
  const { integerTokens, fractionTokens, hasPoint } = splitAtPoint(tokens.slice(0, at));
  const integerPlaces = Math.max(1, digitCount(integerTokens));
  const decimals = digitCount(fractionTokens);
  let exponent = value === 0 ? 0 : Math.floor(Math.log10(value));
  // With several integer placeholders ("##0.0E+0") the exponent is a multiple of their count.
  if (integerPlaces > 1) exponent = Math.floor(exponent / integerPlaces) * integerPlaces;
  let parts = splitDigits(value / 10 ** exponent, decimals);
  if (parts.whole.length > integerPlaces) {
    exponent += integerPlaces;
    parts = splitDigits(value / 10 ** exponent, decimals);
  }
  const mantissa =
    renderWhole(integerTokens, parts.whole, separators, false) +
    (hasPoint ? separators.decimal + renderFraction(fractionTokens, parts.fraction) : "");
  const sign = exponent < 0 ? "-" : exponentToken.plus ? "+" : "";
  const trailing = after
    .filter((t) => t.kind === "literal")
    .map((t) => (t.kind === "literal" ? t.text : ""))
    .join("");
  return `${mantissa}E${sign}${String(Math.abs(exponent)).padStart(exponentDigits, "0")}${trailing}`;
}

function bestFraction(value: number, maxDenominator: number): [number, number] {
  let best: [number, number] = [Math.round(value), 1];
  let bestError = Math.abs(value - best[0]);
  for (let d = 2; d <= maxDenominator && bestError > 0; d++) {
    const n = Math.round(value * d);
    const error = Math.abs(value - n / d);
    if (error < bestError - 1e-12) {
      best = [n, d];
      bestError = error;
    }
  }
  return best;
}

function formatFraction(tokens: Token[], value: number): string | null {
  const slash = tokens.findIndex((t) => t.kind === "slash");
  let numeratorStart = slash;
  while (tokens[numeratorStart - 1]?.kind === "digit") numeratorStart--;
  let denominatorEnd = slash + 1;
  let fixed = "";
  while (true) {
    const token = tokens[denominatorEnd];
    if (token?.kind === "digit") denominatorEnd++;
    else if (token?.kind === "literal" && /^\d$/.test(token.text)) {
      fixed += token.text;
      denominatorEnd++;
    } else break;
  }
  const numeratorTokens = tokens.slice(numeratorStart, slash);
  const denominatorTokens = tokens.slice(slash + 1, denominatorEnd);
  if (numeratorTokens.length === 0 || denominatorTokens.length === 0) return null;
  const wholeTokens = tokens.slice(0, numeratorStart);
  const hasWhole = digitCount(wholeTokens) > 0;
  let whole = hasWhole ? Math.floor(value) : 0;
  const rest = value - whole;
  const denominatorPlaces = digitCount(denominatorTokens);
  const [approximation, denominator] =
    fixed && denominatorPlaces === 0
      ? [Math.round(rest * Number(fixed)), Number(fixed)]
      : bestFraction(rest, Math.min(9999, 10 ** denominatorPlaces - 1));
  let numerator = approximation;
  if (hasWhole && numerator === denominator) {
    whole++;
    numerator = 0;
  }
  const literalText = (list: Token[]) =>
    list.map((t) => (t.kind === "literal" ? t.text : "")).join("");
  const tail = literalText(tokens.slice(denominatorEnd));
  if (numerator === 0) return `${whole}${tail}`;
  const wholeText = hasWhole
    ? whole === 0
      ? wholeTokens.map((t) => (t.kind === "literal" ? t.text : "")).join("")
      : `${whole}${literalText(wholeTokens.filter((t) => t.kind === "literal"))}`
    : "";
  const numeratorText = String(numerator).padStart(digitCount(numeratorTokens), " ");
  const denominatorText = String(denominator).padEnd(denominatorPlaces, " ");
  return `${wholeText}${numeratorText}/${denominatorText}${tail}`;
}

/**
 * Excel's "General": integers as is, up to ten significant digits otherwise, scientific
 * notation for very large or very small values.
 */
function formatGeneral(value: number, separators: Separators): string {
  if (value === 0) return "0";
  if (value >= 1e11 || value < 1e-9) {
    const [mantissa, exponent] = value.toExponential(5).split("e");
    const trimmed = mantissa.replace(/\.?0+$/, "").replace(".", separators.decimal);
    const power = Number(exponent);
    return `${trimmed}E${power < 0 ? "-" : "+"}${String(Math.abs(power)).padStart(2, "0")}`;
  }
  const integerDigits = Math.max(0, Math.floor(Math.log10(value)) + 1);
  const text = value.toFixed(Math.min(20, Math.max(0, 10 - integerDigits)));
  const trimmed = text.includes(".") ? text.replace(/\.?0+$/, "") : text;
  return trimmed.replace(".", separators.decimal);
}

function formatNumeric(tokens: Token[], value: number, separators: Separators): string {
  if (tokens.some((t) => t.kind === "general")) {
    return tokens
      .map((t) =>
        t.kind === "general"
          ? formatGeneral(value, separators)
          : t.kind === "literal"
            ? t.text
            : (RAW[t.kind] ?? ""),
      )
      .join("");
  }
  const scaled = value * 100 ** tokens.filter((t) => t.kind === "percent").length;
  if (tokens.some((t) => t.kind === "exponent"))
    return formatScientific(tokens, scaled, separators);
  const slash = tokens.findIndex((t) => t.kind === "slash");
  if (slash > 0) {
    const fraction = formatFraction(tokens, scaled);
    if (fraction !== null) return fraction;
  }
  return formatPlain(
    tokens.map((t) => (t.kind === "slash" ? { kind: "literal", text: "/" } : t)),
    scaled,
    separators,
  );
}

// ------------------------------------------------------------------ dates

interface DateParts {
  year: number;
  month: number;
  day: number;
  weekday: number;
  hours: number;
  minutes: number;
  seconds: number;
  subseconds: number;
  totalSeconds: number;
}

function serialToParts(serial: number, date1904: boolean, digits: number): DateParts | null {
  if (serial < 0 || serial >= MAX_DATE_SERIAL) return null;
  const perSecond = 10 ** digits;
  const perDay = 86_400 * perSecond;
  const units = Math.round(serial * perDay);
  const days = Math.floor(units / perDay);
  const dayUnits = units - days * perDay;
  const secondOfDay = Math.floor(dayUnits / perSecond);
  const time = {
    hours: Math.floor(secondOfDay / 3600),
    minutes: Math.floor(secondOfDay / 60) % 60,
    seconds: secondOfDay % 60,
    subseconds: dayUnits % perSecond,
    totalSeconds: Math.floor(units / perSecond),
  };
  // Excel's 1900 system counts the non-existent 1900-02-29 (serial 60) and shows serial 0 as
  // 1900-01-00.
  if (!date1904 && days === 60) return { year: 1900, month: 2, day: 29, weekday: 3, ...time };
  if (!date1904 && days === 0) return { year: 1900, month: 1, day: 0, weekday: 6, ...time };
  const epoch = date1904
    ? Date.UTC(1904, 0, 1)
    : days < 60
      ? Date.UTC(1899, 11, 31)
      : Date.UTC(1899, 11, 30);
  const date = new Date(epoch + days * 86_400_000);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    weekday: date.getUTCDay(),
    ...time,
  };
}

const pad = (value: number, length: number) => String(value).padStart(length, "0");

function formatDate(
  tokens: Token[],
  serial: number,
  date1904: boolean,
  locale: FormatLocale,
): string {
  const subsecond = tokens.find((t) => t.kind === "subsecond");
  const digits = subsecond?.kind === "subsecond" ? Math.min(3, subsecond.digits) : 0;
  const parts = serialToParts(serial, date1904, digits);
  if (!parts) return "########";
  const twelveHour = tokens.some((t) => t.kind === "ampm");
  return tokens
    .map((token): string => {
      switch (token.kind) {
        case "date":
          return formatDatePart(token.part, token.length, parts, twelveHour, locale);
        case "elapsed": {
          const total =
            token.unit === "h"
              ? Math.floor(parts.totalSeconds / 3600)
              : token.unit === "m"
                ? Math.floor(parts.totalSeconds / 60)
                : parts.totalSeconds;
          return pad(total, token.length);
        }
        case "ampm": {
          const text = parts.hours < 12 ? (token.short ? "A" : "AM") : token.short ? "P" : "PM";
          return token.lower ? text.toLowerCase() : text;
        }
        case "subsecond":
          return (
            SEPARATORS[locale].decimal + pad(parts.subseconds, digits).padEnd(token.digits, "0")
          );
        case "literal":
          return token.text;
        default:
          return "";
      }
    })
    .join("");
}

function formatDatePart(
  part: DatePart,
  length: number,
  parts: DateParts,
  twelveHour: boolean,
  locale: FormatLocale,
): string {
  switch (part) {
    case "y":
      return length <= 2 ? pad(parts.year % 100, 2) : pad(parts.year, 4);
    case "m":
      if (length <= 2) return pad(parts.month, length);
      if (length === 3) return MONTHS_SHORT[locale][parts.month - 1];
      return length === 5 ? MONTHS[locale][parts.month - 1][0] : MONTHS[locale][parts.month - 1];
    case "d":
      if (length <= 2) return pad(parts.day, length);
      return length === 3 ? DAYS_SHORT[locale][parts.weekday] : DAYS[locale][parts.weekday];
    case "h":
      return pad(twelveHour ? parts.hours % 12 || 12 : parts.hours, Math.min(2, length));
    case "minute":
      return pad(parts.minutes, Math.min(2, length));
    case "s":
      return pad(parts.seconds, Math.min(2, length));
  }
}

// ------------------------------------------------------------------ sections

function matches(condition: Condition, value: number): boolean {
  switch (condition.op) {
    case "<":
      return value < condition.value;
    case "<=":
      return value <= condition.value;
    case ">":
      return value > condition.value;
    case ">=":
      return value >= condition.value;
    case "=":
      return value === condition.value;
    default:
      return value !== condition.value;
  }
}

/** Picks the section for a number; `owned` means the section itself expresses the sign. */
function pickSection(sections: Section[], value: number): { section: Section; owned: boolean } {
  const numeric = sections.slice(0, 3);
  if (numeric.some((s) => s.condition)) {
    const section = numeric.find((s) => !s.condition || matches(s.condition, value));
    return { section: section ?? numeric[numeric.length - 1], owned: false };
  }
  if (numeric.length === 1) return { section: numeric[0], owned: false };
  if (value < 0) return { section: numeric[1], owned: true };
  if (value === 0 && numeric.length >= 3) return { section: numeric[2], owned: false };
  return { section: numeric[0], owned: false };
}

const hasNumber = (tokens: Token[]) =>
  tokens.some((t) => t.kind === "digit" || t.kind === "general");

/**
 * Creates a formatter for one workbook.
 *
 * @param locale - Reader locale: decimal and group separators, month and day names, and the
 *   locale-dependent built-in date formats.
 * @param date1904 - Whether the workbook uses the 1904 date system.
 * @returns The formatter.
 * @example
 * ```ts
 * const format = createNumberFormatter("de-DE", false);
 * format.formatNumber(1234.5, "#,##0.00").text; // "1.234,50"
 * format.formatNumber(46096, "dd.mm.yyyy").text; // "14.03.2026"
 * ```
 */
export function createNumberFormatter(locale: FormatLocale, date1904: boolean): NumberFormatter {
  const separators = SEPARATORS[locale];
  const cache = new Map<string, Section[]>();
  const sectionsOf = (code: string) => {
    let sections = cache.get(code);
    if (!sections) {
      sections = splitSections(code).map((text) => parseSection(text, locale));
      cache.set(code, sections);
    }
    return sections;
  };

  return {
    formatNumber(value, code) {
      if (!Number.isFinite(value)) return { text: String(value), color: null };
      const { section, owned } = pickSection(sectionsOf(code), value);
      const magnitude = owned ? Math.abs(value) : value;
      if (section.isDate) {
        return {
          text: formatDate(section.tokens, magnitude, date1904, locale),
          color: section.color,
        };
      }
      let text = formatNumeric(section.tokens, Math.abs(magnitude), separators);
      // Only a section with placeholders shows the sign, and not when rounding gave zero.
      if (magnitude < 0 && hasNumber(section.tokens) && /[1-9]/.test(text)) text = `-${text}`;
      return { text, color: section.color };
    },
    formatText(text, code) {
      const sections = sectionsOf(code);
      const section =
        sections[3] ??
        (sections.length === 1 && sections[0].tokens.some((t) => t.kind === "text")
          ? sections[0]
          : null);
      if (!section) return { text, color: null };
      const out = section.tokens
        .map((t) => (t.kind === "text" ? text : t.kind === "literal" ? t.text : ""))
        .join("");
      return { text: out, color: section.color };
    },
  };
}
