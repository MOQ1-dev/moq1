// Python semantics the twin's output depends on, ported so the TypeScript twin produces the same
// numbers and the same text as the Python twin: the Mersenne Twister behind random.Random,
// round() (half to even, correctly rounded for digits), repr() / str() / format() of the values
// that reach log text, and the integer division and modulo rules.
//
// Python keeps int and float apart; a JavaScript number does not. Where the difference shows in
// text, the caller says which one it means (floatRepr, repr of an integer-valued number is an int).

// --------------------------------------------------------------------------- random.Random

const SHA512_K = [
  "428a2f98d728ae22", "7137449123ef65cd", "b5c0fbcfec4d3b2f", "e9b5dba58189dbbc", "3956c25bf348b538",
  "59f111f1b605d019", "923f82a4af194f9b", "ab1c5ed5da6d8118", "d807aa98a3030242", "12835b0145706fbe",
  "243185be4ee4b28c", "550c7dc3d5ffb4e2", "72be5d74f27b896f", "80deb1fe3b1696b1", "9bdc06a725c71235",
  "c19bf174cf692694", "e49b69c19ef14ad2", "efbe4786384f25e3", "0fc19dc68b8cd5b5", "240ca1cc77ac9c65",
  "2de92c6f592b0275", "4a7484aa6ea6e483", "5cb0a9dcbd41fbd4", "76f988da831153b5", "983e5152ee66dfab",
  "a831c66d2db43210", "b00327c898fb213f", "bf597fc7beef0ee4", "c6e00bf33da88fc2", "d5a79147930aa725",
  "06ca6351e003826f", "142929670a0e6e70", "27b70a8546d22ffc", "2e1b21385c26c926", "4d2c6dfc5ac42aed",
  "53380d139d95b3df", "650a73548baf63de", "766a0abb3c77b2a8", "81c2c92e47edaee6", "92722c851482353b",
  "a2bfe8a14cf10364", "a81a664bbc423001", "c24b8b70d0f89791", "c76c51a30654be30", "d192e819d6ef5218",
  "d69906245565a910", "f40e35855771202a", "106aa07032bbd1b8", "19a4c116b8d2d0c8", "1e376c085141ab53",
  "2748774cdf8eeb99", "34b0bcb5e19b48a8", "391c0cb3c5c95a63", "4ed8aa4ae3418acb", "5b9cca4f7763e373",
  "682e6ff3d6b2b8a3", "748f82ee5defb2fc", "78a5636f43172f60", "84c87814a1f0ab72", "8cc702081a6439ec",
  "90befffa23631e28", "a4506cebde82bde9", "bef9a3f7b2c67915", "c67178f2e372532b", "ca273eceea26619c",
  "d186b8c721c0c207", "eada7dd6cde0eb1e", "f57d4f7fee6ed178", "06f067aa72176fba", "0a637dc5a2c898a6",
  "113f9804bef90dae", "1b710b35131c471b", "28db77f523047d84", "32caab7b40c72493", "3c9ebe0a15c9bebc",
  "431d67c49c100d4c", "4cc5d4becb3e42b6", "597f299cfc657e2a", "5fcb6fab3ad6faec", "6c44198c4a475817",
].map((h) => BigInt(`0x${h}`));

const MASK64 = (1n << 64n) - 1n;
const rotr = (x: bigint, n: bigint): bigint => ((x >> n) | (x << (64n - n))) & MASK64;

/** SHA-512 of `data` (needed by CPython's string seeding; the browser's crypto is async). */
function sha512(data: Uint8Array): Uint8Array {
  const h = [
    "6a09e667f3bcc908", "bb67ae8584caa73b", "3c6ef372fe94f82b", "a54ff53a5f1d36f1",
    "510e527fade682d1", "9b05688c2b3e6c1f", "1f83d9abfb41bd6b", "5be0cd19137e2179",
  ].map((x) => BigInt(`0x${x}`));
  const padLen = (data.length + 17 + 127) & ~127;
  const msg = new Uint8Array(padLen);
  msg.set(data);
  msg[data.length] = 0x80;
  const bits = BigInt(data.length) * 8n;
  for (let i = 0; i < 16; i++) msg[padLen - 1 - i] = Number((bits >> BigInt(8 * i)) & 0xffn);
  for (let off = 0; off < padLen; off += 128) {
    const w: bigint[] = [];
    for (let i = 0; i < 16; i++) {
      let v = 0n;
      for (let b = 0; b < 8; b++) v = (v << 8n) | BigInt(msg[off + i * 8 + b] as number);
      w.push(v);
    }
    for (let i = 16; i < 80; i++) {
      const w15 = w[i - 15] as bigint;
      const w2 = w[i - 2] as bigint;
      const s0 = rotr(w15, 1n) ^ rotr(w15, 8n) ^ (w15 >> 7n);
      const s1 = rotr(w2, 19n) ^ rotr(w2, 61n) ^ (w2 >> 6n);
      w.push((((w[i - 16] as bigint) + s0 + (w[i - 7] as bigint) + s1) & MASK64));
    }
    let [a, b, c, d, e, f, g, hh] = h as [bigint, bigint, bigint, bigint, bigint, bigint, bigint, bigint];
    for (let i = 0; i < 80; i++) {
      const S1 = rotr(e, 14n) ^ rotr(e, 18n) ^ rotr(e, 41n);
      const ch = (e & f) ^ (~e & MASK64 & g);
      const t1 = (hh + S1 + ch + (SHA512_K[i] as bigint) + (w[i] as bigint)) & MASK64;
      const S0 = rotr(a, 28n) ^ rotr(a, 34n) ^ rotr(a, 39n);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) & MASK64;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) & MASK64;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) & MASK64;
    }
    [a, b, c, d, e, f, g, hh].forEach((v, i) => {
      h[i] = ((h[i] as bigint) + v) & MASK64;
    });
  }
  const out = new Uint8Array(64);
  h.forEach((v, i) => {
    for (let b = 0; b < 8; b++) out[i * 8 + b] = Number((v >> BigInt(8 * (7 - b))) & 0xffn);
  });
  return out;
}

/** CPython's integer seed for a str: its UTF-8 bytes then their SHA-512, big-endian. */
function stringSeed(text: string): bigint {
  const bytes = new TextEncoder().encode(text);
  const all = new Uint8Array(bytes.length + 64);
  all.set(bytes);
  all.set(sha512(bytes), bytes.length);
  let n = 0n;
  for (const b of all) n = (n << 8n) | BigInt(b);
  return n;
}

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

  /** A number, a bigint, or a string (CPython seeds a str with its UTF-8 bytes followed by their
   *  SHA-512 digest, read as one big-endian integer). */
  constructor(seed: number | bigint | string) {
    let n = typeof seed === "string" ? stringSeed(seed) : typeof seed === "bigint" ? seed : BigInt(seed);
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
