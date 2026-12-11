// Hand-written. Framings: how a command or answer is laid out on the wire. Every number comes
// from the framing spec; the only thing defined here is how to compute a checksum by NAME.
package dev.moq1.sdk

/**
 * Checksum algorithms by the name the spec uses. An algorithm the spec marks as unknown is simply
 * not here: the check is then neither written nor verified.
 */
private val CHECKSUMS: Map<String, (IntArray, Int, Int) -> Int> =
    mapOf(
        "sum8" to { data, first, last ->
            var sum = 0
            var i = first
            while (i <= last && i < data.size) {
                sum += data[i]
                i++
            }
            sum % 256
        },
        // CRC-16/MODBUS: the standard parameters of that named algorithm (initial value 65535,
        // reflected polynomial 40961, no final XOR), not protocol constants.
        "crc16-modbus" to { data, first, last ->
            var crc = 65535
            var i = first
            while (i <= last && i < data.size) {
                crc = crc xor data[i]
                for (bit in 0 until 8) crc = if (crc and 1 != 0) (crc ushr 1) xor 40961 else crc ushr 1
                i++
            }
            crc
        },
    )

internal fun checksumOf(data: IntArray, algorithm: String, first: Int, last: Int): Int? =
    CHECKSUMS[algorithm]?.invoke(data, first, last)

/**
 * Checksum of the covered bytes (inclusive range); null when the algorithm is unknown. For a
 * length-prefixed framing whose spec says `covers: payload`, pass the payload and the range
 * `0` to `length - 1`.
 */
fun checksum(data: ByteArray, algorithm: String, first: Int, last: Int): Int? =
    checksumOf(data.toInts(), algorithm, first, last)

/** How a command or answer is laid out on the wire. */
sealed class Framing(val name: String, val spec: FramingSpec) {
    abstract val kind: String
    val writeRef: String? = spec.write
    val notifyRef: String? = spec.notify
    val byteOrder: String = spec.byteOrder ?: "little"

    /** A packet with nothing in it but the command id: the buffer fields are written into. */
    internal abstract fun blank(commandId: Int): MutableList<Int>

    abstract fun check(data: ByteArray)

    abstract fun commandOf(data: ByteArray): Int

    /** Highest usable byte index + 1 for fields, or null when unbounded. */
    internal open fun payloadLimit(): Int? = null

    internal open fun endOfPayload(data: ByteArray): Int = data.size

    /** The part field offsets count from (the whole packet for fixed framing). */
    internal open fun body(data: ByteArray): ByteArray = data

    internal open fun unknownFields(): List<String> = emptyList()
}

class FixedFraming(name: String, spec: FramingSpec) : Framing(name, spec) {
    override val kind: String = "fixed"
    val length: Int = spec.packetLength ?: throw CodecError("framing '$name': a fixed framing needs packet_length")
    val commandOffset: Int = spec.commandOffset ?: 0
    val payloadOffset: Int = spec.payloadOffset ?: 1
    val payloadLength: Int = spec.payloadLength ?: (length - 2)
    val padding: Int = spec.padding ?: 0
    val checksumAlgorithm: String = spec.checksum?.algorithm ?: "unknown"
    val checksumOffset: Int? = spec.checksum?.offset
    val checksumCovers: Pair<Int, Int> =
        spec.checksum?.covers?.takeIf { it.size >= 2 }?.let { it[0] to it[1] } ?: (0 to 0)
    val checksumKnown: Boolean = checksumAlgorithm in CHECKSUMS && checksumOffset != null

    /** The error flag of the command byte from the spec; 0 when the spec names none. */
    val errorFlagMask: Int = spec.errorFlagMask ?: 0

    override fun blank(commandId: Int): MutableList<Int> {
        val buf = MutableList(length) { padding }
        buf[commandOffset] = commandId
        return buf
    }

    fun computeChecksum(data: IntArray): Int? =
        checksumOf(data, checksumAlgorithm, checksumCovers.first, checksumCovers.second)

    /** Fill in the checksum (when known) and return the finished packet. */
    internal fun seal(buf: MutableList<Int>): ByteArray {
        if (checksumKnown) {
            val value = computeChecksum(buf.toIntArray())
            if (value != null) buf[checksumOffset!!] = value
        }
        return buf.toByteArrayOfInts()
    }

    override fun check(data: ByteArray) {
        if (data.size != length) {
            throw FramingError("wrong length: ${data.size} bytes, expected $length")
        }
        if (checksumKnown) {
            val expected = computeChecksum(data.toInts())!!
            val actual = data.u(checksumOffset!!)
            if (expected != actual) {
                throw FramingError("bad checksum: got ${hex0x(actual)}, expected ${hex0x(expected)}")
            }
        }
    }

    override fun commandOf(data: ByteArray): Int = data.u(commandOffset)

    override fun payloadLimit(): Int = payloadOffset + payloadLength

    override fun endOfPayload(data: ByteArray): Int = payloadLimit()
}

/** Joins chunks (notifications) into complete length-prefixed messages. */
class Reassembler internal constructor(val framing: LengthPrefixedFraming, maxPayload: Int? = null) {
    val maxPayload: Int = maxPayload ?: MAX_PAYLOAD
    private var buf = ArrayList<Int>()

    /** Headers rejected for an absurd declared length. */
    var dropped: Int = 0
        private set

    fun reset() {
        buf = ArrayList()
    }

    /** Bytes held back until the rest of their message arrives. */
    val pending: Int get() = buf.size

    /**
     * Append a chunk; return every message that is now complete (bytes before a magic byte are
     * dropped).
     */
    fun feed(chunk: ByteArray): List<ByteArray> {
        val fr = framing
        for (b in chunk) buf.add(b.toInt() and 255)
        val out = ArrayList<ByteArray>()
        while (true) {
            while (buf.isNotEmpty() && buf[0] != fr.magic) buf.removeAt(0)
            if (buf.size < fr.headerLength) break
            val declared = fr.payloadLength(buf.toByteArrayOfInts())
            if (declared > maxPayload) {
                dropped++
                buf.removeAt(0) // resync on the next magic byte
                continue
            }
            val total = fr.headerLength + declared
            if (buf.size < total) break
            out.add(buf.subList(0, total).toByteArrayOfInts())
            buf = ArrayList(buf.subList(total, buf.size))
        }
        return out
    }

    companion object {
        /** A declared length above this is treated as garbage and resynced. */
        const val MAX_PAYLOAD: Int = 4096
    }
}

/**
 * Variable-size messages split over several notifications. Layout from the spec: `header` (a list
 * of fields), `header_length` bytes long, then the payload. Command field offsets count from the
 * start of the payload. The command id is the magic byte; a `subcommand` offset counts from the
 * start of the whole message. When the spec's checksum is `crc16-modbus` the named header field
 * holds the CRC of the payload; a wrong value is never rejected on decode ([checkWarning] reports
 * it). A check field whose algorithm the spec marks as unknown is written as zero.
 */
class LengthPrefixedFraming(name: String, spec: FramingSpec) : Framing(name, spec) {
    override val kind: String = "length-prefixed"
    val magic: Int = spec.magic ?: throw CodecError("framing '$name': a length-prefixed framing needs magic")
    val header: List<FieldSpec> = spec.header ?: emptyList()
    val lengthField: String = spec.lengthField ?: "length"
    val headerLength: Int = spec.headerLength ?: 0
    val checksumAlgorithm: String = spec.checksum?.algorithm ?: "unknown"
    val checksumField: String? = spec.checksum?.field
    private val hf: Map<String, FieldSpec> = header.associateBy { it.name }
    val checksumKnown: Boolean = checksumAlgorithm in CHECKSUMS && checksumField != null && checksumField in hf

    /** CRC (or other named checksum) of a payload, or null when not known. */
    private fun payloadChecksum(payload: IntArray): Int? = checksumOf(payload, checksumAlgorithm, 0, payload.size - 1)

    /**
     * Describes a check field that differs from the payload's checksum; null when it matches or the
     * spec has no known algorithm.
     */
    fun checkWarning(data: ByteArray): String? {
        if (!checksumKnown) return null
        val f = field(checksumField!!)
        val got = (decodeScalar(f.type, f, data, f.offset, byteOrder) as Number).toInt()
        val want = payloadChecksum(data.copyOfRange(headerLength, data.size).toInts()) ?: return null
        if (got == want) return null
        fun x(n: Int) = "0x" + n.toString(16).padStart(4, '0')
        return "$checksumField=${x(got)} differs from $checksumAlgorithm ${x(want)} of the payload (accepted)"
    }

    private fun field(name: String): FieldSpec =
        hf[name] ?: throw CodecError("framing ${this.name}: header has no field ${pyQuote(name)}")

    private val magicOffset: Int get() = hf["magic"]?.offset ?: 0

    fun payloadLength(data: ByteArray): Int {
        val f = field(lengthField)
        return (decodeScalar(f.type, f, data, f.offset, byteOrder) as Number).toInt()
    }

    fun reassembler(maxPayload: Int? = null): Reassembler = Reassembler(this, maxPayload)

    override fun blank(commandId: Int): MutableList<Int> = ArrayList() // the payload; `frame` adds the header

    /** Header plus payload. */
    fun frame(commandId: Int, dataId: Int, payload: List<Int>): ByteArray {
        val hdr = MutableList(headerLength) { 0 }
        val values = LinkedHashMap<String, Any?>()
        values["magic"] = commandId.toLong()
        values["data_id"] = dataId.toLong()
        values[lengthField] = payload.size.toLong()
        if (checksumKnown) {
            val value = payloadChecksum(payload.toIntArray())
            if (value != null) values[checksumField!!] = value.toLong()
        } else if ("check" in hf) {
            values["check"] = 0L // algorithm unknown in the spec: written as zero
        }
        val used = header.filter { it.name in values }
        encodeFieldsInto(used, values, hdr, byteOrder, 0, null)
        return (hdr + payload).toByteArrayOfInts()
    }

    override fun check(data: ByteArray) {
        if (data.size < headerLength) {
            throw FramingError("wrong length: ${data.size} bytes, header needs $headerLength")
        }
        if (data.u(magicOffset) != magic) {
            throw FramingError("bad magic: ${hex0x(data.u(magicOffset))}")
        }
        val want = headerLength + payloadLength(data)
        if (data.size != want) {
            throw FramingError("wrong length: ${data.size} bytes, header says $want")
        }
    }

    override fun commandOf(data: ByteArray): Int = data.u(magicOffset)

    override fun body(data: ByteArray): ByteArray = data.copyOfRange(headerLength, data.size)

    /** Header fields that are `confidence: unknown`: every message relies on them. */
    override fun unknownFields(): List<String> =
        header.filter { it.confidence == "unknown" }.map { "${this.name}.${it.name}" }
}

internal fun makeFraming(name: String, spec: FramingSpec): Framing =
    when (spec.kind) {
        "fixed" -> FixedFraming(name, spec)
        "length-prefixed" -> LengthPrefixedFraming(name, spec)
        else -> throw CodecError("framing ${pyQuote(name)}: unknown kind ${pyQuote(spec.kind)}")
    }
