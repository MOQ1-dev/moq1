// Hand-written. Small byte helpers.

/** Parse hex text ("01 AB 02" or "01AB02") into bytes. */
export function hexToBytes(text: string): Uint8Array {
  const clean = text.replace(/\s+/g, "");
  if (clean.length % 2 !== 0 || /[^0-9a-fA-F]/.test(clean)) {
    throw new Error(`not hex text: ${JSON.stringify(text)}`);
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/** Bytes as upper-case hex text separated by spaces. */
export function bytesToHex(data: ArrayLike<number>): string {
  const parts: string[] = [];
  for (let i = 0; i < data.length; i++) {
    parts.push((data[i] as number).toString(16).padStart(2, "0").toUpperCase());
  }
  return parts.join(" ");
}

/** One byte as two lower-case hex digits (for messages). */
export function hex2(n: number): string {
  return n.toString(16).padStart(2, "0");
}

/** `0x` and at least two lower-case hex digits, the way Python's `format(n, "#04x")` writes
 *  them (for messages that must read the same in both twins). */
export function hex0x(n: number): string {
  return `0x${hex2(n)}`;
}

// What Python's str.isprintable() rejects: control, format, surrogate, private-use, unassigned,
// and separator characters (the plain space is fine).
const NOT_PRINTABLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]/u;

/** Quote text the way Python's repr() does for a str or, with `prefix` "b", for bytes: single
 *  quotes, or double quotes when the text holds a single quote and no double quote; backslash,
 *  the quote, \n \r \t escaped; other non-printable characters as \xNN, \uNNNN or \UNNNNNNNN. */
function quoteWith(s: string, prefix: string, escapeAll: boolean): string {
  const quote = s.includes("'") && !s.includes('"') ? '"' : "'";
  let out = prefix + quote;
  for (const ch of s) {
    const code = ch.codePointAt(0) as number;
    const digits = (n: number): string => code.toString(16).padStart(n, "0");
    if (ch === quote || ch === "\\") out += `\\${ch}`;
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (escapeAll ? /[^ -~]/.test(ch) : ch !== " " && NOT_PRINTABLE.test(ch)) {
      if (code <= 255) out += `\\x${digits(2)}`;
      else if (code <= 65535) out += `\\u${digits(4)}`;
      else out += `\\U${digits(8)}`;
    } else out += ch;
  }
  return out + quote;
}

/** A string quoted the way Python's repr() quotes a str (see quoteWith). */
export function pyQuote(s: string): string {
  return quoteWith(s, "", false);
}

/** repr() of a Python float: shortest digits that read back, `300.0`, `1e-05`, `1e+16`. */
function floatRepr(x: number): string {
  if (Number.isNaN(x)) return "nan";
  if (!Number.isFinite(x)) return x < 0 ? "-inf" : "inf";
  if (x === 0) return Object.is(x, -0) ? "-0.0" : "0.0";
  const [mantissa, exponent] = Math.abs(x).toExponential().split("e") as [string, string];
  const digits = mantissa.replace(".", "");
  const exp10 = Number(exponent);
  const point = exp10 + 1;
  const sign = x < 0 ? "-" : "";
  if (point > -4 && point <= 16) {
    if (point <= 0) return `${sign}0.${"0".repeat(-point)}${digits}`;
    if (digits.length <= point) return `${sign}${digits}${"0".repeat(point - digits.length)}.0`;
    return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
  }
  const lead = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
  return `${sign}${lead}e${exp10 < 0 ? "-" : "+"}${String(Math.abs(exp10)).padStart(2, "0")}`;
}

/** A value the way Python's repr() writes it, for the kinds a message shows: text, True/False,
 *  None, ints (a whole number), floats (a number with a fraction, or non-finite), bytes
 *  (Uint8Array), lists and plain objects (dicts). A whole-number float cannot be told from an
 *  int here and reads as an int. */
export function messageRepr(value: unknown): string {
  if (typeof value === "string") return pyQuote(value);
  if (typeof value === "boolean") return value ? "True" : "False";
  if (value === null || value === undefined) return "None";
  if (typeof value === "number") return Number.isInteger(value) ? BigInt(value).toString() : floatRepr(value);
  if (value instanceof Uint8Array) return quoteWith(String.fromCharCode(...value), "b", true);
  if (Array.isArray(value)) return `[${value.map(messageRepr).join(", ")}]`;
  if (typeof value === "object") {
    const items = Object.entries(value).map(([k, v]) => `${pyQuote(k)}: ${messageRepr(v)}`);
    return `{${items.join(", ")}}`;
  }
  return String(value);
}
