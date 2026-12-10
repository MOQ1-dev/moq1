// Hand-written. Small byte and text helpers (port of the typescript runtime's bytes.ts).
package dev.moq1.sdk

import java.math.BigDecimal

/** The byte at `i` as 0..255. */
internal fun ByteArray.u(i: Int): Int = this[i].toInt() and 0xFF

internal fun ByteArray.toInts(): IntArray = IntArray(size) { u(it) }

internal fun Iterable<Int>.toByteArrayOfInts(): ByteArray {
    val list = this.toList()
    return ByteArray(list.size) { list[it].toByte() }
}

/** Parse hex text ("01 AB 02" or "01AB02") into bytes. */
fun hexToBytes(text: String): ByteArray {
    val clean = text.filterNot { it.isWhitespace() }
    require(clean.length % 2 == 0 && clean.all { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' }) {
        "not hex text: ${pyQuote(text)}"
    }
    return ByteArray(clean.length / 2) { clean.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
}

/** Bytes as upper-case hex text separated by spaces. */
fun bytesToHex(data: ByteArray): String =
    data.joinToString(" ") { "%02X".format(it.toInt() and 0xFF) }

/** One byte as two lower-case hex digits (for messages). */
internal fun hex2(n: Int): String = n.toString(16).padStart(2, '0')

/**
 * `0x` and at least two lower-case hex digits, the way Python's `format(n, "#04x")` writes them
 * (for messages that must read the same in every SDK).
 */
internal fun hex0x(n: Int): String = "0x${hex2(n)}"

private fun notPrintable(cp: Int): Boolean =
    when (Character.getType(cp).toByte()) {
        Character.CONTROL,
        Character.FORMAT,
        Character.SURROGATE,
        Character.PRIVATE_USE,
        Character.UNASSIGNED,
        Character.LINE_SEPARATOR,
        Character.PARAGRAPH_SEPARATOR,
        Character.SPACE_SEPARATOR,
        -> true
        else -> false
    }

/**
 * Quote text the way Python's repr() does for a str or, with `prefix` "b", for bytes: single
 * quotes, or double quotes when the text holds a single quote and no double quote; backslash, the
 * quote, \n \r \t escaped; other non-printable characters as \xNN, \uNNNN or \UNNNNNNNN.
 */
private fun quoteWith(s: String, prefix: String, escapeAll: Boolean): String {
    val quote = if (s.contains('\'') && !s.contains('"')) '"' else '\''
    val out = StringBuilder(prefix).append(quote)
    var i = 0
    while (i < s.length) {
        val cp = s.codePointAt(i)
        i += Character.charCount(cp)
        val ch = String(Character.toChars(cp))
        fun digits(n: Int) = cp.toString(16).padStart(n, '0')
        when {
            ch == quote.toString() || ch == "\\" -> out.append('\\').append(ch)
            ch == "\n" -> out.append("\\n")
            ch == "\r" -> out.append("\\r")
            ch == "\t" -> out.append("\\t")
            (if (escapeAll) cp < 0x20 || cp > 0x7E else cp != 0x20 && notPrintable(cp)) ->
                when {
                    cp <= 255 -> out.append("\\x").append(digits(2))
                    cp <= 65535 -> out.append("\\u").append(digits(4))
                    else -> out.append("\\U").append(digits(8))
                }
            else -> out.append(ch)
        }
    }
    return out.append(quote).toString()
}

/** A string quoted the way Python's repr() quotes a str. */
internal fun pyQuote(s: String): String = quoteWith(s, "", false)

/** repr() of a Python float: shortest digits that read back, `300.0`, `1e-05`, `1e+16`. */
private fun floatRepr(x: Double): String {
    if (x.isNaN()) return "nan"
    if (x.isInfinite()) return if (x < 0) "-inf" else "inf"
    if (x == 0.0) return if (1.0 / x < 0) "-0.0" else "0.0"
    val shortest = BigDecimal(kotlin.math.abs(x).toString()).stripTrailingZeros()
    val digits = shortest.unscaledValue().toString()
    val exp10 = digits.length - 1 - shortest.scale()
    val point = exp10 + 1
    val sign = if (x < 0) "-" else ""
    if (point > -4 && point <= 16) {
        if (point <= 0) return sign + "0." + "0".repeat(-point) + digits
        if (digits.length <= point) return sign + digits + "0".repeat(point - digits.length) + ".0"
        return sign + digits.substring(0, point) + "." + digits.substring(point)
    }
    val lead = if (digits.length > 1) digits[0] + "." + digits.substring(1) else digits
    val expSign = if (exp10 < 0) "-" else "+"
    return sign + lead + "e" + expSign + kotlin.math.abs(exp10).toString().padStart(2, '0')
}

/**
 * A value the way Python's repr() writes it, for the kinds a message shows: text, True/False,
 * None, ints, floats, bytes, lists and maps. A whole-number float reads as an int.
 */
internal fun messageRepr(value: Any?): String =
    when (value) {
        null -> "None"
        is String -> pyQuote(value)
        is Boolean -> if (value) "True" else "False"
        is Long, is Int, is Short, is Byte -> value.toString()
        is Number -> {
            val d = value.toDouble()
            if (d.isFinite() && d == Math.rint(d)) BigDecimal(d).toBigInteger().toString() else floatRepr(d)
        }
        is ByteArray -> quoteWith(String(CharArray(value.size) { value.u(it).toChar() }), "b", true)
        is List<*> -> value.joinToString(", ", "[", "]") { messageRepr(it) }
        is Map<*, *> ->
            value.entries.joinToString(", ", "{", "}") { (k, v) -> "${messageRepr(k)}: ${messageRepr(v)}" }
        else -> value.toString()
    }

/** A number the way a message shows it: a whole value without a fraction, else the shortest digits. */
internal fun jsNumber(d: Double): String =
    if (d.isFinite() && d == Math.rint(d) && kotlin.math.abs(d) < 1e15) d.toLong().toString() else d.toString()
