// Hand-written. Generic spec interpreter: encode and decode packets for one merged spec. Mirrors the
// typescript runtime (codec.ts) and twin/core/codec.py. Command ids, field offsets, consts,
// packet-kind matches, checksum rules and characteristic UUIDs all come from the spec object; none
// are defined here.
package dev.moq1.sdk

private class Layout(val fields: List<FieldSpec>, val kind: String, val packet: PacketKindSpec?)

/**
 * Encodes and decodes the packets of one device (or platform) spec.
 *
 * Value mapping, both ways: integers as [Long] (a [Double] when the field has a `scale`), bool as
 * [Boolean], enum as the name [String] when the byte is listed else the number as [Long], flags as
 * `List<String>`, bytes as [ByteArray], utf8 as [String], arrays as `List<Any?>`, records as
 * `List<Map<String, Any?>>`. When encoding, any [Number] is accepted for a number field.
 */
class Codec(val spec: Spec) {
    val defaultFraming: String = spec.defaultFraming
    val framings: Map<String, Framing> = spec.framings.mapValues { (name, f) -> makeFraming(name, f) }
    val commands: Map<String, CommandSpec> = spec.commands.associateBy { it.name }
    val notifications: Map<String, CommandSpec> = spec.notifications.associateBy { it.name }
    val chars: Map<String, Characteristic>
    private val byId = HashMap<String, MutableList<CommandSpec>>()
    private val notificationById = HashMap<String, MutableList<CommandSpec>>()

    init {
        val found = LinkedHashMap<String, Characteristic>()
        for (svc in spec.services) {
            for (ch in svc.characteristics) {
                val ref = "${svc.name}.${ch.name}"
                found[ref] = Characteristic(ref, svc.name, svc.uuid.lowercase(), ch.name, ch.uuid.lowercase(), ch.role)
            }
        }
        chars = found
        for (c in commands.values) {
            if ((c.transport ?: "packet") == "packet") byId.getOrPut(key(c)) { ArrayList() }.add(c)
        }
        for (n in notifications.values) notificationById.getOrPut(key(n)) { ArrayList() }.add(n)
    }

    // --- lookups

    private fun key(cmd: CommandSpec): String = "${framingName(cmd)}:${cmd.id}"

    private fun framingName(cmd: CommandSpec): String = cmd.framing ?: defaultFraming

    /** A framing by name; throws [CodecError] when the spec has none. */
    fun framing(name: String): Framing =
        framings[name] ?: throw CodecError("no framing ${jsonQuote(name)} in the spec")

    /** The framing a command is sent and answered in. */
    fun framingOf(commandName: String): Framing = framing(framingName(command(commandName)))

    /** The spec of a command or notification by name. */
    fun command(name: String): CommandSpec =
        commands[name] ?: notifications[name]
            ?: throw CodecError("no command or notification ${jsonQuote(name)} in the spec")

    /**
     * A characteristic by "service.name" (e.g. the write characteristic of the main command
     * service) or by UUID. Throws [CodecError] when the spec has none.
     */
    fun characteristic(refOrUuid: String): Characteristic =
        findCharacteristic(refOrUuid)
            ?: throw CodecError("no characteristic ${jsonQuote(refOrUuid)} in the spec")

    fun findCharacteristic(refOrUuid: String): Characteristic? = chars[refOrUuid] ?: charByUuid(refOrUuid)

    fun charByUuid(uuid: String): Characteristic? {
        val lower = uuid.lowercase()
        return chars.values.firstOrNull { it.uuid == lower }
    }

    /** The characteristic a read command (transport `gatt-read`) is read from. */
    fun characteristicOf(commandName: String): Characteristic {
        val cmd = command(commandName)
        val ref = cmd.characteristic ?: throw CodecError("$commandName is not read from a characteristic")
        return characteristic(ref)
    }

    /** The framing whose write characteristic is `refOrUuid`. */
    fun framingForWrite(refOrUuid: String): Framing? {
        val ch = findCharacteristic(refOrUuid) ?: return null
        return framings.values.firstOrNull { it.writeRef == ch.ref }
    }

    /** The framing whose notify characteristic is `refOrUuid`. */
    fun framingForNotify(refOrUuid: String): Framing? {
        val ch = findCharacteristic(refOrUuid) ?: return null
        return framings.values.firstOrNull { it.notifyRef == ch.ref }
    }

    /** The characteristic a framing's answers arrive on (subscribe to it). */
    fun notifyCharacteristic(framing: Framing): Characteristic {
        val ref = framing.notifyRef ?: throw CodecError("framing ${jsonQuote(framing.name)} has no notify characteristic")
        return characteristic(ref)
    }

    fun notifyCharacteristic(framing: String): Characteristic = notifyCharacteristic(framing(framing))

    /** The characteristic a framing's requests are written to. */
    fun writeCharacteristic(framing: Framing): Characteristic {
        val ref = framing.writeRef ?: throw CodecError("framing ${jsonQuote(framing.name)} has no write characteristic")
        return characteristic(ref)
    }

    fun writeCharacteristic(framing: String): Characteristic = writeCharacteristic(framing(framing))

    /** Field spec by name; `section` is request or response, `kind` a packet kind. */
    fun fieldSpec(command: String, section: Direction, name: String, kind: String? = null): FieldSpec {
        val fields = layout(command(command), section, kind).fields
        return fields.firstOrNull { it.name == name }
            ?: throw CodecError(
                "$command.${section.label()}${if (kind != null) ".$kind" else ""} has no field ${jsonQuote(name)}",
            )
    }

    /** Byte value of an enum name, from the spec (for u8 fields that echo an enum). */
    fun enumCode(command: String, section: Direction, name: String, value: String, kind: String? = null): Int {
        val f = fieldSpec(command, section, name, kind)
        for ((byte, label) in f.values ?: emptyMap()) {
            if (label == value) byte.toIntOrNull()?.let { return it }
        }
        throw CodecError("$command.$name has no enum value ${jsonQuote(value)}")
    }

    // --- layouts

    private fun layout(cmd: CommandSpec, section: Direction, kind: String? = null, data: ByteArray? = null): Layout {
        if (section == Direction.REQUEST) return Layout(cmd.requestFields ?: emptyList(), "request", null)
        val block = cmd.response ?: ResponseSpec()
        if (block.none) throw CodecError("${cmd.name} has no answer packet")
        val packets = block.packets
        if (packets.isNullOrEmpty()) return Layout(block.fields ?: emptyList(), "response", null)
        if (kind != null) {
            val p = packets.firstOrNull { it.kind == kind } ?: throw CodecError("${cmd.name}: no packet kind ${pyQuote(kind)}")
            return Layout(p.fields, kind, p)
        }
        if (data == null) throw CodecError("${cmd.name}: a packet kind is needed")
        var fallback: PacketKindSpec? = null
        for (p in packets) {
            val m = p.match
            if (m.default) {
                fallback = p
            } else if (m.offset != null && data.size > m.offset && data.u(m.offset).toLong() == m.equalsValue) {
                return Layout(p.fields, p.kind, p)
            }
        }
        val fb = fallback ?: throw CodecError("${cmd.name}: packet matches no kind")
        return Layout(fb.fields, fb.kind, fb)
    }

    /** Names of `confidence: unknown` things a packet of this layout relies on. */
    fun unknownFields(cmd: CommandSpec, section: Direction, kind: String? = null): List<String> {
        val out = ArrayList<String>()
        val name = cmd.name
        if (cmd.confidence == "unknown") out.add(name)
        val fields: List<FieldSpec>
        val label: String
        var packet: PacketKindSpec? = null
        if (section == Direction.REQUEST) {
            fields = cmd.requestFields ?: emptyList()
            label = "request"
        } else {
            val block = cmd.response ?: ResponseSpec()
            if (block.none) {
                if (block.confidence == "unknown") out.add("$name.response")
                return out
            }
            if (block.packets != null && kind == null) return out
            val layout = layout(cmd, Direction.RESPONSE, kind)
            fields = layout.fields
            label = layout.kind
            packet = layout.packet
            if (packet == null && block.confidence == "unknown") out.add("$name.response")
        }
        if (packet != null && packet.confidence == "unknown") out.add("$name.$label")
        for (f in fields) if (f.confidence == "unknown") out.add("$name.$label.${f.name}")
        return out
    }

    // --- encode

    private fun build(cmd: CommandSpec, fields: List<FieldSpec>, values: Map<String, Any?>, match: MatchSpec?): ByteArray {
        val fr = framing(framingName(cmd))
        val sub = cmd.subcommand
        val id = cmd.id ?: throw CodecError("${cmd.name} has no command id")
        if (fr is LengthPrefixedFraming) {
            val payload = fr.blank(id)
            encodeFieldsInto(fields, values, payload, fr.byteOrder, 0, null)
            return fr.frame(id, sub?.value ?: 0, payload)
        }
        if (fr !is FixedFraming) throw CodecError("framing ${fr.name}: cannot encode")
        val buf = fr.blank(id)
        if (sub != null) buf[sub.offset] = sub.value
        if (match != null && match.offset != null) buf[match.offset] = (match.equalsValue ?: 0L).toInt()
        encodeFieldsInto(fields, values, buf, fr.byteOrder, 0, fr.payloadLimit())
        return fr.seal(buf)
    }

    /**
     * Request bytes for a command: fills fixed values and the checksum. Fields left out are written
     * as zero.
     */
    fun encodeRequest(command: String, fields: Map<String, Any?> = emptyMap()): ByteArray {
        val cmd = command(command)
        val layout = layout(cmd, Direction.REQUEST)
        return build(cmd, layout.fields, fields, null)
    }

    /**
     * What a device would send back (the twin side; also used to build test packets). `kind` names
     * the packet kind of a multi-packet answer.
     */
    fun encodeResponse(command: String, fields: Map<String, Any?> = emptyMap(), kind: String? = null): ByteArray {
        val cmd = command(command)
        val layout = layout(cmd, Direction.RESPONSE, kind)
        return build(cmd, layout.fields, fields, layout.packet?.match)
    }

    // --- decode

    /**
     * Decode a packet. Throws [FramingError] (length, checksum), [UnknownCommand] or [CodecError]. A
     * const that differs from the spec is accepted and reported in `warnings`. `framing` names the
     * framing (default: the spec's default framing); to let a characteristic decide direction and
     * framing, use [decodeFrom].
     */
    fun decode(bytes: ByteArray, direction: Direction = Direction.RESPONSE, framing: String? = null): Decoded {
        val data = bytes.copyOf()
        val fr = framing(framing ?: defaultFraming)
        fr.check(data)
        val cid = fr.commandOf(data)
        val cmd = find(fr.name, cid, data, direction)
        val layout = layout(cmd, direction, null, data)
        val fields = layout.fields
        val kind = layout.kind
        val body = fr.body(data)
        val values = decodeFields(
            fields,
            body,
            fr.byteOrder,
            fr.endOfPayload(body),
            0,
            direction == Direction.REQUEST && fr is LengthPrefixedFraming,
        )
        val warnings = ArrayList<String>()
        if (fr is LengthPrefixedFraming) fr.checkWarning(data)?.let { warnings.add(it) }
        for (f in fields) {
            val want = f.constValue ?: continue
            if (!values.containsKey(f.name)) continue
            val got = values[f.name]
            val same = got is Number && got.toDouble() == want.toDouble()
            if (!same) {
                warnings.add("${f.name}=${messageRepr(got)} differs from const ${messageRepr(want)} (accepted)")
            }
        }
        return Decoded(
            command = cmd.name,
            kind = kind,
            fields = values,
            warnings = warnings,
            unknownFields = fr.unknownFields() +
                unknownFields(cmd, direction, if (kind != "response" && kind != "request") kind else null),
            raw = data,
        )
    }

    /**
     * Never throws. Tells whether a packet is an answer whose command byte carries the spec's error
     * flag: returns the command id with the flag cleared and the name of that command (null when no
     * command has the id). Returns null for any other packet, damaged ones included, and for a
     * packet whose command byte is itself a command of the spec. [decode] does not read such a
     * packet (it throws [UnknownCommand]); use this first.
     */
    fun errorAnswer(bytes: ByteArray, framing: String? = null): ErrorAnswer? {
        try {
            val fr = framing(framing ?: defaultFraming) as? FixedFraming ?: return null
            if (fr.errorFlagMask == 0) return null
            val data = bytes.copyOf()
            fr.check(data)
            val raw = fr.commandOf(data)
            if ((raw and fr.errorFlagMask) == 0) return null
            if (!byId["${fr.name}:$raw"].isNullOrEmpty()) return null
            val id = raw and fr.errorFlagMask.inv()
            val pool = (byId["${fr.name}:$id"] ?: emptyList<CommandSpec>()) +
                (notificationById["${fr.name}:$id"] ?: emptyList<CommandSpec>())
            return ErrorAnswer(id, pool.firstOrNull()?.name, data)
        } catch (e: CodecError) {
            return null
        }
    }

    /**
     * Decode bytes that arrived on, or are written to, a characteristic ("service.name" or UUID).
     * The characteristic picks the framing and, unless `direction` is given, the direction (notify
     * = response, write = request).
     */
    fun decodeFrom(
        characteristic: String,
        bytes: ByteArray,
        direction: Direction? = null,
        framing: String? = null,
    ): Decoded {
        val ch = characteristic(characteristic)
        val dir = direction ?: if (ch.role == "write") Direction.REQUEST else Direction.RESPONSE
        var name = framing ?: defaultFraming
        if (framing == null) {
            val fr = if (ch.role == "write") framingForWrite(ch.ref) else framingForNotify(ch.ref)
            if (fr != null) name = fr.name
        }
        return decode(bytes, dir, name)
    }

    /** Decode the bytes of a command read from a characteristic (transport `gatt-read`). */
    fun decodeRead(command: String, bytes: ByteArray): Decoded {
        val cmd = command(command)
        if (cmd.transport != "gatt-read") throw CodecError("$command is not a read command")
        val data = bytes.copyOf()
        val values = decodeFields(cmd.response?.fields ?: emptyList(), data, "little", data.size)
        return Decoded(
            command = cmd.name,
            kind = "response",
            fields = values,
            warnings = emptyList(),
            unknownFields = unknownFields(cmd, Direction.RESPONSE),
            raw = data,
        )
    }

    private fun find(framing: String, cid: Int, data: ByteArray, direction: Direction): CommandSpec {
        val k = "$framing:$cid"
        val pools = ArrayList<List<CommandSpec>>()
        pools.add(byId[k] ?: emptyList())
        if (direction != Direction.REQUEST) pools.add(notificationById[k] ?: emptyList())
        for (pool in pools) {
            val exact = pool.firstOrNull { c ->
                val s = c.subcommand
                s != null && data.size > s.offset && data.u(s.offset) == s.value
            }
            val pick = exact ?: pool.firstOrNull { it.subcommand == null }
            if (pick != null) return pick
        }
        throw UnknownCommand("unknown command byte ${hex0x(cid)}")
    }

    // --- multi-packet

    /** Assembler for a multi-packet answer of one command. */
    fun assembler(command: String, framing: String? = null): Assembler = Assembler(this, command, framing)

    /** The reassembler for a length-prefixed framing (the only one when `framing` is omitted). */
    fun reassembler(framing: String? = null, maxPayload: Int? = null): Reassembler {
        val fr: Framing =
            if (framing != null) {
                framing(framing)
            } else {
                val all = framings.values.filter { it.kind == "length-prefixed" }
                if (all.size != 1) throw CodecError("name the length-prefixed framing to reassemble")
                all[0]
            }
        if (fr !is LengthPrefixedFraming) throw CodecError("framing ${fr.name} is not length-prefixed")
        return fr.reassembler(maxPayload)
    }

    /** Join complete chunks into messages; throws [AssemblyError] if bytes are left over. */
    fun reassemble(chunks: List<ByteArray>, framing: String? = null): List<ByteArray> = reassemble(this, chunks, framing)

    /** Feed a whole multi-packet answer and return it assembled. */
    fun assemble(command: String, packets: List<ByteArray>, framing: String? = null): Assembled {
        val asm = assembler(command, framing)
        for (p in packets) asm.feed(p)
        return asm.result()
    }
}

private fun Direction.label(): String = if (this == Direction.REQUEST) "request" else "response"

/** Text in double quotes, like JSON.stringify for a plain string. */
private fun jsonQuote(s: String): String = "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\""
