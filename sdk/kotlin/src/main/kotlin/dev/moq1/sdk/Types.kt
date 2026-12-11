// Hand-written. Types of the spec (platform.yaml / device.yaml merged, as JSON) and the results of
// the codec. No protocol constants live in the runtime: everything comes from a spec.
package dev.moq1.sdk

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

// ------------------------------------------------------------------------------ errors

/** A packet or value cannot be encoded or decoded against the spec. */
open class CodecError(message: String) : RuntimeException(message)

/** Wrong length or bad checksum. */
open class FramingError(message: String) : CodecError(message)

/** No command in the spec matches the command byte (and subcommand). */
open class UnknownCommand(message: String) : CodecError(message)

/** Packets arrived out of order, were missing, or do not belong to the command. */
open class AssemblyError(message: String) : CodecError(message)

// ------------------------------------------------------------------------------ spec model

/**
 * One field of a layout. `type` is one of the spec schema's type names: `u8`, `u16`, `u24`, `u32`,
 * `i8`, `i16`, `i32`, `bcd`, `bool`, `enum`, `flags`, `bytes`, `utf8`, `array`, `records`.
 */
data class FieldSpec(
    val name: String,
    val offset: Int,
    val type: String,
    val unit: String? = null,
    val range: List<Double>? = null,
    val scale: Double? = null,
    /** The spec's `const`: a fixed value filled in on encode and checked on decode. */
    val constValue: Long? = null,
    /** Enum values: byte (as text) to name. */
    val values: Map<String, String>? = null,
    /** Flag bits: bit number (as text) to name. */
    val bits: Map<String, String>? = null,
    val endian: String? = null,
    val length: Int? = null,
    val item: String? = null,
    val count: Int? = null,
    val countFrom: String? = null,
    val fields: List<FieldSpec>? = null,
    val recordSize: Int? = null,
    val recordSizeFrom: String? = null,
    val recordSizeAdjust: Int? = null,
    val lengthFrom: String? = null,
    val lengthAdjust: Int? = null,
    val description: String? = null,
    val confidence: String? = null,
)

/** How a packet kind is recognised: the byte at `offset` equals `equalsValue`, or it is the default. */
data class MatchSpec(val offset: Int? = null, val equalsValue: Long? = null, val default: Boolean = false)

data class PacketKindSpec(
    val kind: String,
    val match: MatchSpec,
    val fields: List<FieldSpec>,
    val description: String? = null,
    val confidence: String? = null,
)

data class MultiPacketSpec(
    val mode: String,
    val indexField: String? = null,
    val countField: String? = null,
    val endCondition: String? = null,
    val confidence: String? = null,
)

data class ResponseSpec(
    val none: Boolean = false,
    val stream: Boolean = false,
    val fields: List<FieldSpec>? = null,
    val packets: List<PacketKindSpec>? = null,
    val multiPacket: MultiPacketSpec? = null,
    val confidence: String? = null,
)

data class SubcommandSpec(val offset: Int, val value: Int)

data class CommandSpec(
    val name: String,
    val id: Int? = null,
    val subcommand: SubcommandSpec? = null,
    val framing: String? = null,
    /** `packet` (the default when absent) or `gatt-read`. */
    val transport: String? = null,
    val characteristic: String? = null,
    val summary: String? = null,
    val direction: String? = null,
    val requestFields: List<FieldSpec>? = null,
    val response: ResponseSpec? = null,
    val confidence: String? = null,
)

data class ChecksumSpec(
    val algorithm: String,
    val offset: Int? = null,
    /** Header field that holds the checksum (length-prefixed framing). */
    val field: String? = null,
    /** `[first, last]` byte range of a fixed framing. */
    val covers: List<Int>? = null,
    /** The text form of `covers` (`payload` for a length-prefixed framing). */
    val coversText: String? = null,
)

data class FramingSpec(
    /** `fixed` or `length-prefixed`. */
    val kind: String,
    val packetLength: Int? = null,
    val commandOffset: Int? = null,
    val payloadOffset: Int? = null,
    val payloadLength: Int? = null,
    val padding: Int? = null,
    val byteOrder: String? = null,
    val magic: Int? = null,
    val header: List<FieldSpec>? = null,
    val lengthField: String? = null,
    val headerLength: Int? = null,
    val write: String? = null,
    val notify: String? = null,
    val checksum: ChecksumSpec? = null,
    /** Mask of the error flag on the command byte, when the spec names one. */
    val errorFlagMask: Int? = null,
)

data class CharacteristicSpec(val name: String, val uuid: String, val role: String)

data class ServiceSpec(val name: String, val uuid: String, val characteristics: List<CharacteristicSpec>)

/** A merged device spec or a platform spec. */
data class Spec(
    val id: String,
    val name: String?,
    val defaultFraming: String,
    val framings: Map<String, FramingSpec>,
    val commands: List<CommandSpec>,
    val notifications: List<CommandSpec>,
    val services: List<ServiceSpec>,
    val features: List<String> = emptyList(),
) {
    companion object {
        /** Read a spec from JSON text (an object in the shape of a merged `device.yaml`). */
        fun fromJson(text: String): Spec = fromJson(Json.parseToJsonElement(text))

        fun fromJson(element: JsonElement): Spec = SpecReader.spec(element.obj("spec"))
    }
}

// ------------------------------------------------------------------------------ results

/** Which way a packet travels: written to the device, or sent by it. */
enum class Direction { REQUEST, RESPONSE }

/**
 * A decoded packet.
 *
 * Field values: integers as [Long] (a [Double] when the field has a `scale`), bool as [Boolean],
 * enum as the name [String] when the byte is listed, else the number as [Long], flags as a sorted
 * `List<String>`, bytes as [ByteArray], utf8 as [String], arrays as `List<Any?>`, records as
 * `List<Map<String, Any?>>`.
 */
data class Decoded(
    val command: String,
    /** "request", "response", or the packet kind name of a multi-packet answer. */
    val kind: String,
    val fields: Map<String, Any?>,
    val warnings: List<String>,
    /** Things this packet relies on whose confidence is unknown in the spec. */
    val unknownFields: List<String> = emptyList(),
    val raw: ByteArray = ByteArray(0),
)

/** An answer with the error flag set on its command byte (see `Codec.errorAnswer`). */
data class ErrorAnswer(
    /** The command id with the flag cleared. */
    val id: Int,
    /** The command that id belongs to, when the spec has one. */
    val command: String?,
    val raw: ByteArray = ByteArray(0),
)

/** A characteristic of the spec, looked up by name (service.characteristic) or UUID. */
data class Characteristic(
    /** "service.characteristic", e.g. the write characteristic of the main command service. */
    val ref: String,
    val service: String,
    val serviceUuid: String,
    val name: String,
    /** Lower case. */
    val uuid: String,
    /** `write`, `notify` or `read`. */
    val role: String,
)

// ------------------------------------------------------------------------------ JSON reading

internal fun JsonElement.obj(what: String): JsonObject =
    this as? JsonObject ?: throw CodecError("$what: expected a JSON object")

private fun JsonObject.prim(key: String): JsonPrimitive? =
    (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }

private fun JsonPrimitive.whole(key: String): Long =
    content.toLongOrNull()
        ?: content.toDoubleOrNull()?.takeIf { it == Math.rint(it) }?.toLong()
        ?: throw CodecError("spec: $key is not a whole number: ${pyQuote(content)}")

internal fun JsonObject.str(key: String): String? = prim(key)?.takeIf { it.isString }?.content

internal fun JsonObject.long(key: String): Long? = prim(key)?.takeIf { !it.isString }?.whole(key)

internal fun JsonObject.int(key: String): Int? = long(key)?.toInt()

internal fun JsonObject.double(key: String): Double? =
    prim(key)?.takeIf { !it.isString }?.content?.toDoubleOrNull()

internal fun JsonObject.bool(key: String): Boolean? = prim(key)?.booleanOrNull

internal fun JsonObject.list(key: String): List<JsonElement>? = (this[key] as? JsonArray)?.toList()

internal fun JsonObject.sub(key: String): JsonObject? = this[key] as? JsonObject

internal fun JsonObject.strings(key: String): List<String>? =
    list(key)?.map { (it as? JsonPrimitive)?.content ?: throw CodecError("spec: $key holds a non-text entry") }

private fun JsonObject.textMap(key: String): Map<String, String>? =
    sub(key)?.let { o -> o.entries.associate { (k, v) -> k to ((v as? JsonPrimitive)?.content ?: "") } }

/** Turns the generated JSON into the spec model. Public only through [Spec.fromJson]. */
internal object SpecReader {
    fun spec(o: JsonObject): Spec {
        val gatt = o.sub("gatt")
        return Spec(
            id = o.str("id") ?: throw CodecError("spec: no id"),
            name = o.str("name"),
            defaultFraming = o.str("default_framing") ?: throw CodecError("spec ${o.str("id")}: no default_framing"),
            framings = (o.sub("framings") ?: JsonObject(emptyMap())).entries.associate { (k, v) ->
                k to framing(v.obj("framing $k"))
            },
            commands = (o.list("commands") ?: emptyList()).map { command(it.obj("command")) },
            notifications = (o.list("notifications") ?: emptyList()).map { command(it.obj("notification")) },
            services = (gatt?.list("services") ?: emptyList()).map { service(it.obj("service")) },
            features = o.strings("features") ?: emptyList(),
        )
    }

    private fun service(o: JsonObject) =
        ServiceSpec(
            name = o.str("name") ?: throw CodecError("spec: a service has no name"),
            uuid = o.str("uuid") ?: throw CodecError("spec: service ${o.str("name")} has no uuid"),
            characteristics = (o.list("characteristics") ?: emptyList()).map {
                val c = it.obj("characteristic")
                CharacteristicSpec(
                    name = c.str("name") ?: throw CodecError("spec: a characteristic has no name"),
                    uuid = c.str("uuid") ?: throw CodecError("spec: characteristic ${c.str("name")} has no uuid"),
                    role = c.str("role") ?: throw CodecError("spec: characteristic ${c.str("name")} has no role"),
                )
            },
        )

    private fun framing(o: JsonObject): FramingSpec {
        val payload = o.sub("payload")
        return FramingSpec(
            kind = o.str("kind") ?: throw CodecError("spec: a framing has no kind"),
            packetLength = o.int("packet_length"),
            commandOffset = o.int("command_offset"),
            payloadOffset = payload?.int("offset"),
            payloadLength = payload?.int("length"),
            padding = o.int("padding"),
            byteOrder = o.str("byte_order"),
            magic = o.int("magic"),
            header = o.list("header")?.map { field(it.obj("header field")) },
            lengthField = o.str("length_field"),
            headerLength = o.int("header_length"),
            write = o.str("write"),
            notify = o.str("notify"),
            errorFlagMask = o.sub("error_flag")?.int("mask"),
            checksum = o.sub("checksum")?.let { c ->
                val covers = c["covers"]
                ChecksumSpec(
                    algorithm = c.str("algorithm") ?: throw CodecError("spec: a checksum has no algorithm"),
                    offset = c.int("offset"),
                    field = c.str("field"),
                    covers = (covers as? JsonArray)?.map { (it as JsonPrimitive).content.toDouble().toInt() },
                    coversText = (covers as? JsonPrimitive)?.takeIf { it.isString }?.content,
                )
            },
        )
    }

    fun field(o: JsonObject): FieldSpec =
        FieldSpec(
            name = o.str("name") ?: throw CodecError("spec: a field has no name"),
            offset = o.int("offset") ?: 0,
            type = o.str("type") ?: throw CodecError("spec: field ${o.str("name")} has no type"),
            unit = o.str("unit"),
            range = o.list("range")?.map { (it as JsonPrimitive).content.toDouble() },
            scale = o.double("scale"),
            constValue = o.long("const"),
            values = o.textMap("values"),
            bits = o.textMap("bits"),
            endian = o.str("endian"),
            length = o.int("length"),
            item = o.str("item"),
            count = o.int("count"),
            countFrom = o.str("count_from"),
            fields = o.list("fields")?.map { field(it.obj("field")) },
            recordSize = o.int("record_size"),
            recordSizeFrom = o.str("record_size_from"),
            recordSizeAdjust = o.int("record_size_adjust"),
            lengthFrom = o.str("length_from"),
            lengthAdjust = o.int("length_adjust"),
            description = o.str("description"),
            confidence = o.str("confidence"),
        )

    private fun fields(o: JsonObject?): List<FieldSpec>? = o?.list("fields")?.map { field(it.obj("field")) }

    private fun response(o: JsonObject): ResponseSpec =
        ResponseSpec(
            none = o.bool("none") ?: false,
            stream = o.bool("stream") ?: false,
            fields = fields(o),
            packets = o.list("packets")?.map { p ->
                val po = p.obj("packet kind")
                val m = po.sub("match") ?: JsonObject(emptyMap())
                PacketKindSpec(
                    kind = po.str("kind") ?: throw CodecError("spec: a packet kind has no name"),
                    match = MatchSpec(m.int("offset"), m.long("equals"), m.bool("default") ?: false),
                    fields = fields(po) ?: emptyList(),
                    description = po.str("description"),
                    confidence = po.str("confidence"),
                )
            },
            multiPacket = o.sub("multi_packet")?.let { m ->
                MultiPacketSpec(
                    mode = m.str("mode") ?: throw CodecError("spec: multi_packet has no mode"),
                    indexField = m.str("index_field"),
                    countField = m.str("count_field"),
                    endCondition = m.str("end_condition"),
                    confidence = m.str("confidence"),
                )
            },
            confidence = o.str("confidence"),
        )

    private fun command(o: JsonObject): CommandSpec =
        CommandSpec(
            name = o.str("name") ?: throw CodecError("spec: a command has no name"),
            id = o.int("id"),
            subcommand = o.sub("subcommand")?.let {
                SubcommandSpec(
                    it.int("offset") ?: throw CodecError("spec: a subcommand has no offset"),
                    it.int("value") ?: throw CodecError("spec: a subcommand has no value"),
                )
            },
            framing = o.str("framing"),
            transport = o.str("transport"),
            characteristic = o.str("characteristic"),
            summary = o.str("summary"),
            direction = o.str("direction"),
            requestFields = fields(o.sub("request")),
            response = o.sub("response")?.let { response(it) },
            confidence = o.str("confidence"),
        )
}
