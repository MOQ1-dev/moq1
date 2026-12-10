// Test helpers: a synthetic spec (not any real device) proves the runtime is generic, and small
// utilities shared by the tests, among them the loader of the shared golden vectors.
package dev.moq1.sdk

import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

fun field(
    name: String,
    offset: Int,
    type: String,
    unit: String? = null,
    range: List<Double>? = null,
    scale: Double? = null,
    constValue: Long? = null,
    values: Map<String, String>? = null,
    bits: Map<String, String>? = null,
    endian: String? = null,
    length: Int? = null,
    item: String? = null,
    count: Int? = null,
    countFrom: String? = null,
    fields: List<FieldSpec>? = null,
    recordSize: Int? = null,
    recordSizeFrom: String? = null,
    recordSizeAdjust: Int? = null,
    lengthFrom: String? = null,
    lengthAdjust: Int? = null,
): FieldSpec =
    FieldSpec(
        name, offset, type, unit, range, scale, constValue, values, bits, endian, length, item, count,
        countFrom, fields, recordSize, recordSizeFrom, recordSizeAdjust, lengthFrom, lengthAdjust,
        confidence = "community",
    )

fun command(name: String, id: Int, request: List<FieldSpec>, response: List<FieldSpec>?): CommandSpec =
    CommandSpec(
        name = name,
        id = id,
        requestFields = request,
        response = if (response != null) ResponseSpec(fields = response) else ResponseSpec(none = true),
        confidence = "community",
    )

/** A made-up device: 12-byte fixed packets, big-endian by default, sum8 in the last byte. */
fun syntheticSpec(
    commands: List<CommandSpec>,
    notifications: List<CommandSpec> = emptyList(),
    checksumAlgorithm: String = "sum8",
): Spec =
    Spec(
        id = "synthetic-01",
        name = null,
        defaultFraming = "main",
        framings =
            mapOf(
                "main" to
                    FramingSpec(
                        kind = "fixed",
                        packetLength = 12,
                        commandOffset = 0,
                        payloadOffset = 1,
                        payloadLength = 10,
                        padding = 0,
                        byteOrder = "big",
                        write = "svc.write",
                        notify = "svc.notify",
                        checksum = ChecksumSpec(checksumAlgorithm, offset = 11, covers = listOf(0, 10)),
                    ),
            ),
        commands = commands,
        notifications = notifications,
        services =
            listOf(
                ServiceSpec(
                    "svc",
                    "00000000-0000-4000-8000-000000000001",
                    listOf(
                        CharacteristicSpec("write", "00000000-0000-4000-8000-000000000002", "write"),
                        CharacteristicSpec("notify", "00000000-0000-4000-8000-000000000003", "notify"),
                    ),
                ),
            ),
    )

/** Make a packet's last byte the sum8 checksum of the bytes before it. */
fun withChecksum(vararg bytes: Int): ByteArray {
    val out = ByteArray(bytes.size) { bytes[it].toByte() }
    var sum = 0
    for (i in 0 until out.size - 1) sum += out.u(i)
    out[out.size - 1] = (sum % 256).toByte()
    return out
}

fun bytesOf(vararg bytes: Int): ByteArray = ByteArray(bytes.size) { bytes[it].toByte() }

/** Make decoded values comparable with the JSON vectors: bytes become hex text. */
fun plain(value: Any?): JsonElement =
    when (value) {
        null -> JsonNull
        is Boolean -> JsonPrimitive(value)
        is Long -> JsonPrimitive(value)
        is Int -> JsonPrimitive(value)
        is Double -> JsonPrimitive(value)
        is String -> JsonPrimitive(value)
        is ByteArray -> JsonPrimitive(bytesToHex(value))
        is List<*> -> JsonArray(value.map { plain(it) })
        is Map<*, *> -> JsonObject(value.entries.associate { (k, v) -> k as String to plain(v) })
        else -> throw AssertionError("unexpected value type ${value::class}")
    }

/** Names of the `bytes` fields anywhere in the layouts of a command (the vectors show them as hex). */
fun bytesFieldNames(spec: Spec, command: String): Set<String> {
    val out = HashSet<String>()

    fun walk(fields: List<FieldSpec>?) {
        for (f in fields ?: emptyList()) {
            if (f.type == "bytes") out.add(f.name)
            walk(f.fields)
        }
    }
    for (c in spec.commands + spec.notifications) {
        if (c.name != command) continue
        walk(c.requestFields)
        walk(c.response?.fields)
        for (p in c.response?.packets ?: emptyList()) walk(p.fields)
    }
    return out
}

/** The inverse of [plain] for encoding: hex text in the named fields becomes bytes again. */
fun unplain(value: JsonElement, bytesNames: Set<String>, key: String? = null): Any? =
    when (value) {
        is JsonNull -> null
        is JsonArray -> value.map { unplain(it, bytesNames) }
        is JsonObject -> value.entries.associate { (k, v) -> k to unplain(v, bytesNames, k) }
        is JsonPrimitive ->
            when {
                value.isString -> if (key != null && key in bytesNames) hexToBytes(value.content) else value.content
                value.content == "true" -> true
                value.content == "false" -> false
                value.content.toLongOrNull() != null -> value.content.toLong()
                else -> value.content.toDouble()
            }
    }

/** Equal as JSON, numbers by value (1 equals 1.0). */
fun jsonEquals(a: JsonElement, b: JsonElement): Boolean =
    when {
        a is JsonObject && b is JsonObject ->
            a.keys == b.keys && a.keys.all { jsonEquals(a.getValue(it), b.getValue(it)) }
        a is JsonArray && b is JsonArray -> a.size == b.size && a.indices.all { jsonEquals(a[it], b[it]) }
        a is JsonPrimitive && b is JsonPrimitive ->
            if (!a.isString && !b.isString && a.content.toDoubleOrNull() != null && b.content.toDoubleOrNull() != null) {
                a.content.toDouble() == b.content.toDouble()
            } else {
                a.isString == b.isString && a.content == b.content
            }
        else -> false
    }

/** The shared golden vectors, `sdk/vectors/examples.json` (the tests run in `sdk/kotlin`). */
object Vectors {
    val file = File("../vectors/examples.json")

    val all: List<JsonObject> by lazy {
        (Json.parseToJsonElement(file.readText()) as JsonArray).map { it as JsonObject }
    }

    fun label(v: JsonObject): String = "${v.str("device")} ${v.str("command")}: ${v.str("example")}"
}
