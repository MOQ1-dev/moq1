package dev.moq1.whitelabel.device

import org.json.JSONObject
import java.util.UUID

/** a message of the twin's GATT-over-websocket endpoint (`twin/transports/README.md`, "/ble"). */
sealed interface TwinMessage {
    data class Notify(val characteristic: UUID, val bytes: ByteArray) : TwinMessage {
        override fun equals(other: Any?) =
            other is Notify && other.characteristic == characteristic && other.bytes.contentEquals(bytes)

        override fun hashCode() = 31 * characteristic.hashCode() + bytes.contentHashCode()
    }

    data class ReadReply(val characteristic: UUID, val bytes: ByteArray) : TwinMessage {
        override fun equals(other: Any?) =
            other is ReadReply && other.characteristic == characteristic && other.bytes.contentEquals(bytes)

        override fun hashCode() = 31 * characteristic.hashCode() + bytes.contentHashCode()
    }

    data class LinkChange(val up: Boolean, val reason: String) : TwinMessage
    data class Subscribed(val characteristic: UUID) : TwinMessage
    data class Error(val message: String) : TwinMessage
    data class Unknown(val op: String) : TwinMessage
}

/** encoding and decoding of the twin's JSON text frames. */
object TwinMessages {
    fun hex(bytes: ByteArray): String = bytes.joinToString(" ") { "%02x".format(it.toInt() and 0xFF) }

    fun parseHex(text: String): ByteArray {
        val digits = text.filterNot { it.isWhitespace() }
        require(digits.length % 2 == 0 && digits.all { it.isDigit() || it.lowercaseChar() in 'a'..'f' }) { "bad hex" }
        return ByteArray(digits.length / 2) { digits.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
    }

    fun write(characteristic: UUID, bytes: ByteArray): String =
        JSONObject().put("op", "write").put("char", characteristic.toString()).put("hex", hex(bytes)).toString()

    fun read(characteristic: UUID): String =
        JSONObject().put("op", "read").put("char", characteristic.toString()).toString()

    fun subscribe(characteristic: UUID): String =
        JSONObject().put("op", "subscribe").put("char", characteristic.toString()).toString()

    /** returns null for text that is not a JSON object with an `op`; the connection carries on. */
    fun decode(text: String): TwinMessage? {
        val o = try {
            JSONObject(text)
        } catch (_: Exception) {
            return null
        }
        val op = o.optString("op", "")
        if (op.isEmpty()) return null
        return try {
            when (op) {
                "notify" -> TwinMessage.Notify(UUID.fromString(o.getString("char")), parseHex(o.getString("hex")))
                "read" -> TwinMessage.ReadReply(UUID.fromString(o.getString("char")), parseHex(o.getString("hex")))
                "link" -> TwinMessage.LinkChange(o.optBoolean("up", false), o.optString("reason", ""))
                "subscribed" -> TwinMessage.Subscribed(UUID.fromString(o.getString("char")))
                "error" -> TwinMessage.Error(o.optString("message", ""))
                else -> TwinMessage.Unknown(op)
            }
        } catch (_: Exception) {
            null
        }
    }
}
