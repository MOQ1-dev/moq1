// Hand-written. Client-side assembly of multi-packet answers, driven by the spec's `multi_packet`
// block (mirrors assembler.ts and twin/core/assembler.py).
//
// Rules read from the spec (mode: sequence):
// - `index_field` "kind.field": the packets that carry an index count up by one;
// - `count_field` "kind.field": how many packets there are; when that kind is also the index kind,
//   the count covers the indexed packets only (first index zero); otherwise it counts every packet
//   before and including the indexed ones (a header takes index zero);
// - end condition "packet_index == packet_count - 1": the last packet ends the answer;
// - a `no_data` packet kind as the first packet is a complete, empty answer.
package dev.moq1.sdk

private const val END_CONDITION = "packet_index == packet_count - 1"
private val FIXED_END = Regex("^packet_index == (\\d+)\\b")

/** A multi-packet answer put together. */
data class Assembled(
    val command: String,
    val noData: Boolean,
    val packets: List<Decoded>,
    val byKind: Map<String, List<Map<String, Any?>>>,
    /** Array fields concatenated in packet order; scalar fields of kinds that occur once. */
    val merged: Map<String, Any?>,
)

private fun split(ref: String): Pair<String, String> {
    val at = ref.indexOf('.')
    return if (at < 0) ref to "" else ref.substring(0, at) to ref.substring(at + 1)
}

/** Feed packets one at a time; [feed] returns true when the answer is complete. */
class Assembler internal constructor(
    private val codec: Codec,
    val command: String,
    private val framing: String? = null,
) {
    val packets: MutableList<Decoded> = ArrayList()
    var noData: Boolean = false
        private set
    var done: Boolean = false
        private set
    private val indexKind: String
    private val indexName: String
    private val countKind: String
    private val countName: String
    private val indexedKinds: Set<String>
    private val leadKinds: Set<String>
    private var endIndex: Int? = null
    private var count: Int? = null
    private var expected: Int? = null

    init {
        val cmd = codec.command(command)
        val resp = cmd.response ?: ResponseSpec()
        val mp = resp.multiPacket
        val kinds = resp.packets
        if (kinds.isNullOrEmpty() || mp == null) {
            throw AssemblyError("$command does not have a multi-packet answer")
        }
        if (mp.mode != "sequence") {
            throw AssemblyError("$command: multi_packet mode \"${mp.mode}\" is not supported")
        }
        val cond = mp.endCondition ?: ""
        if (cond != END_CONDITION) {
            val m = FIXED_END.find(cond) // e.g. "packet_index == 4 (one client stops there)"
            if (m == null || mp.countField != null) {
                throw AssemblyError("$command: unsupported end_condition \"$cond\"")
            }
            endIndex = m.groupValues[1].toInt()
        }
        val (ik, iname) = split(mp.indexField ?: "")
        val (ck, cname) = split(mp.countField ?: "")
        indexKind = ik
        indexName = iname
        countKind = ck
        countName = cname
        indexedKinds = kinds.filter { p -> p.fields.any { it.name == indexName } }.map { it.kind }.toSet()
        // kinds that open an answer (a header): not indexed and not no_data
        leadKinds = kinds.filter { it.kind !in indexedKinds && it.kind != "no_data" }.map { it.kind }.toSet()
    }

    /** Add one packet; true when the answer is now complete. */
    fun feed(packet: ByteArray): Boolean {
        if (done) throw AssemblyError("$command: packet after the end of the answer")
        val d = codec.decode(packet, Direction.RESPONSE, framing)
        if (d.command != command) throw AssemblyError("expected $command packet, got ${d.command}")
        if (d.kind == "no_data") {
            if (packets.isNotEmpty()) throw AssemblyError("$command: no_data packet in the middle of an answer")
            packets.add(d)
            noData = true
            done = true
            return true
        }
        if (packets.isEmpty() && leadKinds.isNotEmpty() && d.kind !in leadKinds) {
            throw AssemblyError(
                "$command: answer must start with one of ${leadKinds.sorted().joinToString(", ")}, " +
                    "got \"${d.kind}\" (missing header?)",
            )
        }
        val before = packets.size
        packets.add(d)
        if (d.kind == countKind && d.fields.containsKey(countName)) {
            count = (d.fields[countName] as? Number)?.toInt()
        }
        if (d.kind in indexedKinds) {
            val idx = (d.fields[indexName] as? Number)?.toInt() ?: -1
            val want = expected ?: (if (countKind == indexKind) 0 else before)
            expected = want
            if (idx != want) {
                throw AssemblyError("$command: out of order, expected packet index $want, got $idx")
            }
            expected = want + 1
            val last = count?.let { it - 1 } ?: endIndex
            if (last != null && idx == last) done = true
        }
        return done
    }

    /** The assembled answer; throws [AssemblyError] while it is incomplete. */
    fun result(): Assembled {
        if (!done) {
            val got = expected ?: 0
            throw AssemblyError(
                "$command: incomplete, got ${packets.size} packet(s), next index $got, expected count ${count ?: "null"}",
            )
        }
        val byKind = LinkedHashMap<String, MutableList<Map<String, Any?>>>()
        val kindCounts = HashMap<String, Int>()
        for (d in packets) {
            kindCounts[d.kind] = (kindCounts[d.kind] ?: 0) + 1
            byKind.getOrPut(d.kind) { ArrayList() }.add(d.fields)
        }
        val merged = LinkedHashMap<String, Any?>()
        for (d in packets) {
            for ((k, v) in d.fields) {
                if (v is List<*>) {
                    if (v.isNotEmpty() && v[0] is Map<*, *>) continue
                    @Suppress("UNCHECKED_CAST")
                    val list = merged.getOrPut(k) { ArrayList<Any?>() } as MutableList<Any?>
                    list.addAll(v)
                } else if (kindCounts[d.kind] == 1 && k !in merged) {
                    merged[k] = v
                }
            }
        }
        return Assembled(command, noData, packets.toList(), byKind, merged)
    }
}

/** Assemble a complete answer; throws [AssemblyError] when it is wrong or incomplete. */
fun assemble(codec: Codec, command: String, packets: List<ByteArray>, framing: String? = null): Assembled {
    val asm = Assembler(codec, command, framing)
    for (p in packets) asm.feed(p)
    return asm.result()
}

/**
 * Join notification chunks of a length-prefixed framing into complete messages. Throws
 * [AssemblyError] when bytes are left over (a chunk is missing) or nothing completes.
 */
fun reassemble(codec: Codec, chunks: List<ByteArray>, framing: String? = null): List<ByteArray> {
    val asm = codec.reassembler(framing)
    val out = ArrayList<ByteArray>()
    for (c in chunks) out.addAll(asm.feed(c))
    if (asm.pending > 0 || out.isEmpty()) {
        throw AssemblyError("incomplete message, ${asm.pending} byte(s) left over")
    }
    return out
}
