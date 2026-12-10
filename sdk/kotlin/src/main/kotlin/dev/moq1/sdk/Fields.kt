// Hand-written. Field codec: turns field specs into values and back. Mirrors the typescript
// runtime (fields.ts) and the twin's Python codec. Everything specific to a protocol comes from the
// field specs; nothing is defined here except what the spec schema itself defines (type names).
//
// Values: Long for integer types (a Double when the spec gives a `scale`), Long (decimal value) for
// bcd, Boolean for bool, the enum NAME (String) for enum when the byte is listed (else the number
// as Long), a sorted List<String> of bit names for flags (an unnamed set bit shows as bitN),
// ByteArray for bytes, String for utf8, List for array, List of Map for records.
package dev.moq1.sdk

private class IntType(val size: Int, val signed: Boolean)

private val INT_TYPES: Map<String, IntType> =
    mapOf(
        "u8" to IntType(1, false),
        "u16" to IntType(2, false),
        "u24" to IntType(3, false),
        "u32" to IntType(4, false),
        "i8" to IntType(1, true),
        "i16" to IntType(2, true),
        "i32" to IntType(4, true),
    )
private val ONE_BYTE_TYPES = listOf("bcd", "bool", "enum", "flags")

internal fun isIntType(t: String): Boolean = t in INT_TYPES

internal fun scalarSize(t: String): Int =
    INT_TYPES[t]?.size
        ?: if (t in ONE_BYTE_TYPES) 1 else throw CodecError("type ${pyQuote(t)} is not a scalar type")

private fun numberMap(source: Map<String, String>?): Map<Int, String> {
    val out = LinkedHashMap<Int, String>()
    for ((k, v) in source ?: emptyMap()) k.toIntOrNull()?.let { out[it] = v }
    return out
}

private fun orderOf(f: FieldSpec, fallback: String): String = f.endian ?: fallback

/** Read an unsigned or signed integer of `size` bytes. */
internal fun readInt(data: ByteArray, off: Int, size: Int, order: String, signed: Boolean): Long {
    var value = 0L
    for (i in 0 until size) {
        val byte = data.u(if (order == "little") off + size - 1 - i else off + i)
        value = value * 256 + byte
    }
    val span = 1L shl (8 * size)
    if (signed && value >= span / 2) value -= span
    return value
}

internal fun decodeScalar(
    t: String,
    f: FieldSpec,
    data: ByteArray,
    off: Int,
    order: String,
): Any {
    val size = scalarSize(t)
    if (off < 0 || off + size > data.size) {
        throw CodecError("field ${pyQuote(f.name)} at $off runs past the end of the packet")
    }
    INT_TYPES[t]?.let { return readInt(data, off, size, order, it.signed) }
    val b = data.u(off)
    return when (t) {
        "bcd" -> {
            val hi = b shr 4
            val lo = b and 15
            if (hi > 9 || lo > 9) {
                throw CodecError("field ${pyQuote(f.name)}: ${hex0x(b)} is not valid BCD")
            }
            (hi * 10 + lo).toLong()
        }
        "bool" -> b != 0
        "enum" -> numberMap(f.values)[b] ?: b.toLong()
        "flags" -> {
            val bits = numberMap(f.bits)
            val names = ArrayList<String>()
            for (i in 0 until 8) {
                if (b and (1 shl i) != 0) names.add(bits[i] ?: "bit$i")
            }
            names.sorted()
        }
        else -> throw CodecError("unsupported scalar type ${pyQuote(t)}")
    }
}

/** Round half to even, like Python's round(). */
private fun roundHalfEven(x: Double): Double = Math.rint(x)

private fun intBytes(value: Number, size: Int, order: String, signed: Boolean, name: String, t: String): List<Int> {
    val span = 1L shl (8 * size)
    val min = if (signed) -span / 2 else 0L
    val max = if (signed) span / 2 - 1 else span - 1
    val n: Long =
        when (value) {
            is Long, is Int, is Short, is Byte -> value.toLong()
            else -> {
                val d = value.toDouble()
                val whole = if (d < 0) Math.ceil(d) else Math.floor(d)
                if (!whole.isFinite() || whole < min.toDouble() || whole > max.toDouble()) {
                    throw CodecError("field ${pyQuote(name)}: ${jsNumber(whole)} does not fit $t")
                }
                whole.toLong()
            }
        }
    if (n < min || n > max) throw CodecError("field ${pyQuote(name)}: $n does not fit $t")
    var rest = if (n < 0) n + span else n
    val bigEndian = ArrayList<Int>()
    for (i in 0 until size) {
        bigEndian.add(0, (rest % 256).toInt())
        rest /= 256
    }
    return if (order == "big") bigEndian else bigEndian.reversed()
}

private fun truthy(value: Any?): Boolean =
    when (value) {
        null -> false
        is Boolean -> value
        is Number -> value.toDouble() != 0.0
        is String -> value.isNotEmpty()
        else -> true
    }

internal fun encodeScalar(t: String, f: FieldSpec, value: Any?, order: String): List<Int> {
    val name = f.name
    INT_TYPES[t]?.let { info ->
        if (value !is Number) {
            throw CodecError("field ${pyQuote(name)}: expected a number, got ${messageRepr(value)}")
        }
        return intBytes(value, info.size, order, info.signed, name, t)
    }
    return when (t) {
        "bcd" -> {
            val d = (value as? Number)?.toDouble()
            if (d == null || d != Math.rint(d) || d < 0 || d > 99) {
                throw CodecError("field ${pyQuote(name)}: ${messageRepr(value)} is not a BCD value (0-99)")
            }
            val n = d.toInt()
            listOf(n / 10 * 16 + n % 10)
        }
        "bool" -> listOf(if (truthy(value)) 1 else 0)
        "enum" -> {
            if (value is String) {
                for ((byte, label) in numberMap(f.values)) if (label == value) return listOf(byte)
                val known = messageRepr(numberMap(f.values).values.sorted())
                throw CodecError("field ${pyQuote(name)}: ${pyQuote(value)} is not one of $known")
            }
            val d = (value as? Number)?.toDouble()
            if (d != null && d == Math.rint(d) && d >= 0 && d <= 255) return listOf(d.toInt())
            throw CodecError("field ${pyQuote(name)}: bad enum value ${messageRepr(value)}")
        }
        "flags" -> {
            val reverse = LinkedHashMap<String, Int>()
            for ((bit, label) in numberMap(f.bits)) reverse[label] = bit
            val names = value as? Iterable<*> ?: throw CodecError("field ${pyQuote(name)}: flags need a list of names, got ${messageRepr(value)}")
            var b = 0L
            for (n in names) {
                val bit = (n as? String)?.let { reverse[it] }
                if (bit != null) {
                    b = b or (1L shl bit)
                } else if (n is String && Regex("^bit\\d+$").matches(n)) {
                    val index = n.substring(3).toLongOrNull()
                    if (index == null || index > 62) {
                        throw CodecError("field ${pyQuote(name)}: flag bit out of range")
                    }
                    b = b or (1L shl index.toInt())
                } else {
                    throw CodecError("field ${pyQuote(name)}: unknown flag ${messageRepr(n)}")
                }
            }
            if (b > 255) throw CodecError("field ${pyQuote(name)}: flag bit out of range")
            listOf(b.toInt())
        }
        else -> throw CodecError("unsupported scalar type ${pyQuote(t)}")
    }
}

private fun checkRange(f: FieldSpec, value: Any?) {
    val range = f.range
    if (range != null && value is Number) {
        val low = range[0]
        val high = range[1]
        val v = value.toDouble()
        if (!(low <= v && v <= high)) {
            val shown = if (value is Double || value is Float) jsNumber(v) else value.toString()
            throw CodecError(
                "field ${pyQuote(f.name)}: $shown outside range [${range.joinToString(", ") { jsNumber(it) }}]",
            )
        }
    }
}

// --------------------------------------------------------------------------- decoding

/**
 * Decode every field of a layout from `data` (offsets relative to `base`). `lenient` leaves out a
 * field that starts past the end (a short request).
 */
internal fun decodeFields(
    fields: List<FieldSpec>,
    data: ByteArray,
    order: String,
    end: Int,
    base: Int = 0,
    lenient: Boolean = false,
): Map<String, Any?> {
    val out = LinkedHashMap<String, Any?>()
    for (f in fields) {
        if (lenient && base + f.offset >= data.size) continue
        out[f.name] = decodeField(f, data, order, end, base, out)
    }
    return out
}

private fun number(value: Any?): Int = (value as? Number)?.toInt() ?: 0

private fun Map<String, Any?>.at(key: String?): Any? = if (key == null) null else this[key]

private fun decodeField(
    f: FieldSpec,
    data: ByteArray,
    order: String,
    end: Int,
    base: Int,
    ctx: Map<String, Any?>,
): Any? {
    val t = f.type
    val off = base + f.offset
    val ord = orderOf(f, order)
    if (isIntType(t) || t in ONE_BYTE_TYPES) {
        val value = decodeScalar(t, f, data, off, ord)
        val scale = f.scale
        if (scale != null && isIntType(t)) return (value as Long).toDouble() * scale
        return value
    }
    if (t == "bytes" || t == "utf8") {
        val length = f.length ?: (end - off)
        if (off < 0 || length < 0 || off + length > data.size) {
            throw CodecError("field ${pyQuote(f.name)} runs past the end of the packet")
        }
        val raw = data.copyOfRange(off, off + length)
        if (t == "bytes") return raw
        var stop = raw.size
        while (stop > 0 && raw[stop - 1].toInt() == 0) stop--
        return String(raw, 0, stop, Charsets.UTF_8)
    }
    if (t == "array") {
        val count = f.count ?: number(ctx.at(f.countFrom))
        val item = f.item ?: throw CodecError("field ${pyQuote(f.name)}: an array needs an item type")
        val size = scalarSize(item)
        val out = ArrayList<Any?>()
        for (i in 0 until count) out.add(decodeScalar(item, f, data, off + i * size, ord))
        return out
    }
    if (t == "records") return decodeRecords(f, data, ord, end, off, ctx)
    throw CodecError("field ${pyQuote(f.name)}: unknown type ${pyQuote(t)}")
}

private fun recordCount(f: FieldSpec, ctx: Map<String, Any?>, size: Int?, room: Int): Int {
    f.count?.let { return it }
    f.countFrom?.let { return number(ctx[it]) }
    var space = room
    f.lengthFrom?.let { space = number(ctx[it]) + (f.lengthAdjust ?: 0) }
    return if (size != null && size != 0) maxOf(0, Math.floorDiv(space, size)) else 0
}

private fun decodeRecords(
    f: FieldSpec,
    data: ByteArray,
    order: String,
    end: Int,
    off: Int,
    ctx: Map<String, Any?>,
): List<Map<String, Any?>> {
    val inner = f.fields ?: throw CodecError("field ${pyQuote(f.name)}: records need fields")
    val fixed = f.recordSize
    val n = recordCount(f, ctx, fixed, end - off)
    val out = ArrayList<Map<String, Any?>>()
    var pos = off
    for (i in 0 until n) {
        val size: Int =
            if (fixed != null) {
                fixed
            } else {
                val src = f.recordSizeFrom
                val sub = inner.find { it.name == src }
                val raw = if (sub != null) decodeField(sub, data, order, end, pos, emptyMap()) else ctx.at(src)
                number(raw) + (f.recordSizeAdjust ?: 0)
            }
        out.add(decodeFields(inner, data, order, end, pos))
        pos += size
    }
    return out
}

// --------------------------------------------------------------------------- encoding

private fun asList(value: Any?): List<*>? =
    when (value) {
        is List<*> -> value
        is Array<*> -> value.toList()
        is IntArray -> value.toList()
        is LongArray -> value.toList()
        else -> null
    }

@Suppress("UNCHECKED_CAST")
private fun encodeRecords(f: FieldSpec, value: Any?, order: String, ctx: Map<String, Any?>): List<Int> {
    val records = asList(value) ?: throw CodecError("field ${pyQuote(f.name)}: records need a list, got ${messageRepr(value)}")
    val inner = f.fields ?: throw CodecError("field ${pyQuote(f.name)}: records need fields")
    val out = ArrayList<Int>()
    var pos = 0
    for (rec in records) {
        val values = rec as? Map<String, Any?> ?: throw CodecError("field ${pyQuote(f.name)}: a record must be a map, got ${messageRepr(rec)}")
        val size: Int =
            f.recordSize
                ?: run {
                    val src = f.recordSizeFrom
                    number(values.at(src) ?: ctx.at(src)) + (f.recordSizeAdjust ?: 0)
                }
        while (out.size < pos + size) out.add(0)
        encodeFieldsInto(inner, values, out, order, pos, null)
        pos += size
    }
    return out
}

private fun fieldBytes(f: FieldSpec, value: Any?, order: String, ctx: Map<String, Any?>): List<Int> {
    val t = f.type
    val ord = orderOf(f, order)
    checkRange(f, value)
    if (isIntType(t) || t in ONE_BYTE_TYPES) {
        var v: Any? = value
        val scale = f.scale
        if (scale != null && isIntType(t)) {
            val d = (value as? Number)?.toDouble()
                ?: throw CodecError("field ${pyQuote(f.name)}: expected a number, got ${messageRepr(value)}")
            v = roundHalfEven(d / scale)
        }
        return encodeScalar(t, f, v, ord)
    }
    val raw: MutableList<Int>
    when (t) {
        "bytes" -> {
            raw =
                when (value) {
                    is ByteArray -> value.toInts().toMutableList()
                    is List<*> -> value.map { number(it) and 255 }.toMutableList()
                    else -> throw CodecError("field ${pyQuote(f.name)}: bytes need a byte array, got ${messageRepr(value)}")
                }
        }
        "utf8" -> raw = value.toString().toByteArray(Charsets.UTF_8).toInts().toMutableList()
        "array" -> {
            val items = asList(value) ?: throw CodecError("field ${pyQuote(f.name)}: an array needs a list, got ${messageRepr(value)}")
            val count = f.count ?: (ctx.at(f.countFrom) as? Number)?.toInt() ?: items.size
            if (items.size != count) {
                throw CodecError("field ${pyQuote(f.name)}: needs $count items, got ${items.size}")
            }
            val item = f.item ?: throw CodecError("field ${pyQuote(f.name)}: an array needs an item type")
            return items.flatMap { encodeScalar(item, f, it, ord) }
        }
        "records" -> return encodeRecords(f, value, ord, ctx)
        else -> throw CodecError("field ${pyQuote(f.name)}: unknown type ${pyQuote(t)}")
    }
    val length = f.length
    if (length != null) {
        if (raw.size > length) {
            throw CodecError("field ${pyQuote(f.name)}: ${raw.size} bytes exceed length $length")
        }
        while (raw.size < length) raw.add(0)
    }
    return raw
}

/**
 * Write `values` into `buf` (grown with zeros as needed). A field without a value takes its
 * `const`; count fields of arrays and records are filled from the data when absent. `limit` is the
 * end of the payload in a fixed packet (null when unbounded).
 */
internal fun encodeFieldsInto(
    fields: List<FieldSpec>,
    values: Map<String, Any?>,
    buf: MutableList<Int>,
    order: String,
    base: Int,
    limit: Int?,
) {
    val names = fields.map { it.name }.toSet()
    val extra = values.keys.filter { it !in names }
    if (extra.isNotEmpty()) {
        throw CodecError(
            "unknown field(s) ${messageRepr(extra.sorted())}; layout has ${messageRepr(names.sorted())}",
        )
    }
    val ctx = LinkedHashMap(values)
    for (f in fields) {
        val src = f.countFrom
        if (src != null && !ctx.containsKey(src) && values.containsKey(f.name)) {
            asList(values[f.name])?.let { ctx[src] = it.size.toLong() }
        }
    }
    for (f in fields) {
        val v: Any? =
            when {
                values.containsKey(f.name) -> values[f.name]
                f.constValue != null -> f.constValue
                ctx.containsKey(f.name) -> ctx[f.name]
                else -> continue
            }
        val raw = fieldBytes(f, v, order, ctx)
        val off = base + f.offset
        if (limit != null && off + raw.size > limit) {
            throw CodecError(
                "field ${pyQuote(f.name)} does not fit in the payload (ends at ${off + raw.size})",
            )
        }
        while (buf.size < off + raw.size) buf.add(0)
        for (i in raw.indices) buf[off + i] = raw[i]
    }
}
