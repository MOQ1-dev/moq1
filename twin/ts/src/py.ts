// Python semantics the twin's output depends on, ported so the TypeScript twin produces the same
// numbers and the same text as the Python twin: the Mersenne Twister behind random.Random,
// round() (half to even, correctly rounded for digits), repr() / str() / format() of the values
// that reach log text, and the integer division and modulo rules.
//
// Python keeps int and float apart; a JavaScript number does not. Where the difference shows in
// text, the caller says which one it means (floatRepr, repr of an integer-valued number is an int).

// --------------------------------------------------------------------------- random.Random

const N = 624;
const M = 397;
const MATRIX_A = 0x9908b0df;
const UPPER_MASK = 0x80000000;
const LOWER_MASK = 0x7fffffff;

/** Python's random.Random for the calls the twin uses: MT19937 seeded with an int the way
 *  CPython does (init_by_array over the 32-bit words of abs(seed)). */
export class PyRandom {
  private readonly mt = new Uint32Array(N);
  private index = N + 1;

  constructor(seed: number | bigint) {
    let n = typeof seed === "bigint" ? seed : BigInt(seed);
    if (n < 0n) n = -n;
    const key: number[] = [];
    while (n > 0n) {
      key.push(Number(n & 0xffffffffn));
      n >>= 32n;
    }
    if (key.length === 0) key.push(0);
    this.initByArray(key);
  }

  private initGenrand(s: number): void {
    const mt = this.mt;
    mt[0] = s >>> 0;
    for (let i = 1; i < N; i++) {
      const prev = mt[i - 1] as number;
      mt[i] = (Math.imul(1812433253, prev ^ (prev >>> 30)) + i) >>> 0;
    }
    this.index = N;
  }

  private initByArray(key: readonly number[]): void {
    const mt = this.mt;
    this.initGenrand(19650218);
    let i = 1;
    let j = 0;
    for (let k = Math.max(N, key.length); k > 0; k--) {
      const prev = mt[i - 1] as number;
      mt[i] = ((mt[i] as number) ^ Math.imul(prev ^ (prev >>> 30), 1664525)) + (key[j] as number) + j;
      i++;
      j++;
      if (i >= N) {
        mt[0] = mt[N - 1] as number;
        i = 1;
      }
      if (j >= key.length) j = 0;
    }
    for (let k = N - 1; k > 0; k--) {
      const prev = mt[i - 1] as number;
      mt[i] = ((mt[i] as number) ^ Math.imul(prev ^ (prev >>> 30), 1566083941)) - i;
      i++;
      if (i >= N) {
        mt[0] = mt[N - 1] as number;
        i = 1;
      }
    }
    mt[0] = UPPER_MASK;
    this.index = N;
  }

  /** The next 32 random bits (genrand_uint32). */
  genrand(): number {
    const mt = this.mt;
    if (this.index >= N) {
      let kk = 0;
      let y: number;
      for (; kk < N - M; kk++) {
        y = ((mt[kk] as number) & UPPER_MASK) | ((mt[kk + 1] as number) & LOWER_MASK);
        mt[kk] = (mt[kk + M] as number) ^ (y >>> 1) ^ (y & 1 ? MATRIX_A : 0);
      }
      for (; kk < N - 1; kk++) {
        y = ((mt[kk] as number) & UPPER_MASK) | ((mt[kk + 1] as number) & LOWER_MASK);
        mt[kk] = (mt[kk + (M - N)] as number) ^ (y >>> 1) ^ (y & 1 ? MATRIX_A : 0);
      }
      y = ((mt[N - 1] as number) & UPPER_MASK) | ((mt[0] as number) & LOWER_MASK);
      mt[N - 1] = (mt[M - 1] as number) ^ (y >>> 1) ^ (y & 1 ? MATRIX_A : 0);
      this.index = 0;
    }
    let y = mt[this.index++] as number;
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }

  /** A float in [0, 1) with 53 random bits. */
  random(): number {
    const a = this.genrand() >>> 5;
    const b = this.genrand() >>> 6;
    return (a * 67108864 + b) / 9007199254740992;
  }

  /** `k` random bits as an int, for 1 <= k <= 32. */
  getrandbits(k: number): number {
    if (!Number.isInteger(k) || k < 1) throw new ValueError("number of bits must be greater than zero");
    if (k > 32) throw new ValueError("getrandbits: more than 32 bits is not ported");
    return this.genrand() >>> (32 - k);
  }

  /** An int in [0, n), for 1 <= n <= 2**32 (random.Random._randbelow). */
  randbelow(n: number): number {
    if (!Number.isInteger(n) || n < 1) throw new ValueError("randbelow needs n >= 1");
    const k = n === 4294967296 ? 33 : 32 - Math.clz32(n);
    let r = this.getrandbits(k);
    while (r >= n) r = this.getrandbits(k);
    return r;
  }

  /** An int in [a, b], both ends included. */
  randint(a: number, b: number): number {
    return a + this.randbelow(b - a + 1);
  }

  /** A float between a and b (random.Random.uniform). */
  uniform(a: number, b: number): number {
    return a + (b - a) * this.random();
  }
}

// --------------------------------------------------------------------------- errors

/** Python's ValueError (the name shows in logged text). */
export class ValueError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValueError";
  }
}

/** Python's KeyError: str() of it is the repr of its argument. */
export class KeyError extends Error {
  constructor(key: string) {
    super(repr(key));
    this.name = "KeyError";
  }
}

// --------------------------------------------------------------------------- numbers

/** Round half to even to an int, like round(x) with one argument. */
export function pyRound(x: number): number;
/** Round to `ndigits` decimals like round(x, ndigits): the exact binary value is rounded, half to
 *  even on an exact tie (round(33.25, 1) is 33.2, round(2.675, 2) is 2.67). */
export function pyRound(x: number, ndigits: number): number;
export function pyRound(x: number, ndigits?: number): number {
  if (ndigits === undefined) {
    const lower = Math.floor(x);
    const diff = x - lower;
    if (diff < 0.5) return lower;
    if (diff > 0.5) return lower + 1;
    return lower % 2 === 0 ? lower : lower + 1;
  }
  if (!Number.isFinite(x) || x === 0) return x;
  if (ndigits > 323) return x;
  if (ndigits < -323) return x < 0 ? -0 : 0;
  const negative = x < 0;
  const [mantissa, exponent] = decompose(Math.abs(x));
  // |x| = mantissa * 2**exponent exactly; scale by 10**ndigits and round half to even.
  let scaledNum = mantissa;
  let scaledDen = 1n;
  if (exponent >= 0) scaledNum <<= BigInt(exponent);
  else scaledDen <<= BigInt(-exponent);
  if (ndigits >= 0) scaledNum *= 10n ** BigInt(ndigits);
  else scaledDen *= 10n ** BigInt(-ndigits);
  let q = scaledNum / scaledDen;
  const twiceRest = (scaledNum % scaledDen) * 2n;
  if (twiceRest > scaledDen || (twiceRest === scaledDen && q % 2n === 1n)) q += 1n;
  const result = Number(`${q}e${-ndigits}`);
  return negative ? -result : result;
}

/** A positive finite double as an integer mantissa and a power of two. */
function decompose(x: number): [bigint, number] {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  const rawExponent = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & 0xfffffffffffffn;
  if (rawExponent === 0) return [fraction, -1074];
  return [fraction | (1n << 52n), rawExponent - 1075];
}

/** Python's a // b for integers (rounds toward minus infinity). */
export function floorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}

/** Python's a % b (the result has the sign of b). */
export function pyMod(a: number, b: number): number {
  const r = a % b;
  return r !== 0 && r < 0 !== b < 0 ? r + b : r;
}

// --------------------------------------------------------------------------- text

/** repr() of a float: shortest digits that read back the same, `300.0`, `1e-05`, `1e+16`. */
export function floatRepr(x: number): string {
  if (Number.isNaN(x)) return "nan";
  if (x === Infinity) return "inf";
  if (x === -Infinity) return "-inf";
  if (x === 0) return Object.is(x, -0) ? "-0.0" : "0.0";
  const sign = x < 0 ? "-" : "";
  const [mantissa, exponent] = Math.abs(x).toExponential().split("e") as [string, string];
  const digits = mantissa.replace(".", "");
  const exp10 = Number(exponent);
  const decpt = exp10 + 1;
  if (decpt > -4 && decpt <= 16) {
    if (decpt <= 0) return `${sign}0.${"0".repeat(-decpt)}${digits}`;
    if (digits.length <= decpt) return `${sign}${digits}${"0".repeat(decpt - digits.length)}.0`;
    return `${sign}${digits.slice(0, decpt)}.${digits.slice(decpt)}`;
  }
  const lead = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
  const pad = String(Math.abs(exp10)).padStart(2, "0");
  return `${sign}${lead}e${exp10 < 0 ? "-" : "+"}${pad}`;
}

/** format(x, "g"): six significant digits, trailing zeros dropped (`0`, `1`, `60000`, `1e+06`). */
export function formatG(x: number): string {
  if (Number.isNaN(x)) return "nan";
  if (!Number.isFinite(x)) return x < 0 ? "-inf" : "inf";
  if (x === 0) return Object.is(x, -0) ? "-0" : "0";
  const precision = 6;
  const [mantissa, exponent] = x.toExponential(precision - 1).split("e") as [string, string];
  const exp10 = Number(exponent);
  const strip = (s: string): string => (s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s);
  if (exp10 < -4 || exp10 >= precision) {
    return `${strip(mantissa)}e${exp10 < 0 ? "-" : "+"}${String(Math.abs(exp10)).padStart(2, "0")}`;
  }
  return strip(x.toFixed(precision - 1 - exp10));
}

// A character Python's str.isprintable() rejects (other, separator), except the plain space.
const NOT_PRINTABLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]/u;

/** repr() of a str. */
export function strRepr(s: string): string {
  const quote = s.includes("'") && !s.includes('"') ? '"' : "'";
  let out = quote;
  for (const ch of s) {
    const code = ch.codePointAt(0) as number;
    if (ch === quote || ch === "\\") out += `\\${ch}`;
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (ch !== " " && NOT_PRINTABLE.test(ch)) {
      if (code < 256) out += `\\x${code.toString(16).padStart(2, "0")}`;
      else if (code < 65536) out += `\\u${code.toString(16).padStart(4, "0")}`;
      else out += `\\U${code.toString(16).padStart(8, "0")}`;
    } else out += ch;
  }
  return out + quote;
}

/** repr() of a bytes object (`b'\x80\x1a'`). */
export function bytesRepr(data: ArrayLike<number>): string {
  let text = "";
  for (let i = 0; i < data.length; i++) text += String.fromCharCode(data[i] as number);
  const quote = text.includes("'") && !text.includes('"') ? '"' : "'";
  let out = `b${quote}`;
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (ch === quote || ch === "\\") out += `\\${ch}`;
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (code < 32 || code >= 127) out += `\\x${code.toString(16).padStart(2, "0")}`;
    else out += ch;
  }
  return `${out}${quote}`;
}

/** repr() of a set of strings (`{'a', 'b'}`, `set()`), sorted. */
export function setRepr(items: Iterable<string>): string {
  const sorted = [...items].sort();
  return sorted.length === 0 ? "set()" : `{${sorted.map(strRepr).join(", ")}}`;
}

/** repr() of a JSON-like value. A number with no fraction is an int; use floatRepr for a float
 *  that happens to be whole. A Set is a Python set, a Uint8Array is bytes. */
export function repr(value: unknown): string {
  if (value === null || value === undefined) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number") {
    if (Number.isInteger(value)) return BigInt(value).toString();
    return floatRepr(value);
  }
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "string") return strRepr(value);
  if (value instanceof Uint8Array) return bytesRepr(value);
  if (value instanceof Set) return setRepr(value as Set<string>);
  if (Array.isArray(value)) return `[${value.map(repr).join(", ")}]`;
  if (typeof value === "object") {
    const items = Object.entries(value as Record<string, unknown>).map(
      ([k, v]) => `${strRepr(k)}: ${repr(v)}`,
    );
    return `{${items.join(", ")}}`;
  }
  return String(value);
}

/** str() of a JSON-like value: text as it is, everything else as its repr. */
export function str(value: unknown): string {
  return typeof value === "string" ? value : repr(value);
}

/** Python truthiness of a JSON-like value. */
export function truthy(value: unknown): boolean {
  if (value === null || value === undefined || value === false || value === 0 || value === "") return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object" && !(value instanceof Set)) return Object.keys(value).length > 0;
  return true;
}

/** float(x) for the kinds of value a control message can carry. */
export function toFloat(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string") {
    const text = value.trim();
    if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(text)) return Number(text);
    throw new ValueError(`could not convert string to float: ${strRepr(value)}`);
  }
  const type = value === null || value === undefined ? "NoneType" : Array.isArray(value) ? "list" : "dict";
  const error = new Error(`float() argument must be a string or a real number, not '${type}'`);
  error.name = "TypeError";
  throw error;
}

/** The bytes as upper-case hex pairs separated by one space, like data.hex(" ").upper(). */
export function hexText(data: ArrayLike<number>): string {
  const parts: string[] = [];
  for (let i = 0; i < data.length; i++) parts.push((data[i] as number).toString(16).padStart(2, "0"));
  return parts.join(" ").toUpperCase();
}
