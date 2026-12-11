package dev.moq1.sample

/**
 * the few protocol values this sample needs, copied from the qc-wireless platform spec
 * (platforms/qc-wireless/platform.yaml). the protocol values (uuids, packets, commands) are not
 * verified on a real device yet: to be checked on the real device. the advertising values were
 * seen on real units (see below), but what a phone's scan does with them is also to be checked on
 * the real device. a python test compares these constants with the merged spec, so keep one
 * `const val NAME = value` per line.
 */
object Protocol {
    /** gatt service `uart`. confidence: vendor-doc. */
    const val UART_SERVICE = "6e40fff0-b5a3-f393-e0a9-e50e24dcca9e"

    /**
     * advertising: manufacturer data company id a real unit sends. confidence: verified on one
     * band and two rings (the platform service above is not advertised by real units, only by the
     * twin); a phone's scan filter on these is to be checked on the real device.
     */
    const val ADV_COMPANY_ID = 0x1234

    /** advertising: first byte of the manufacturer data payload. */
    const val ADV_PREFIX_0 = 0xFE

    /** advertising: second byte of the manufacturer data payload. */
    const val ADV_PREFIX_1 = 0xE7

    /** advertising: 16-bit service of a band (category band). */
    const val ADV_SERVICE_BAND = "0000fe00-0000-1000-8000-00805f9b34fb"

    /** advertising: 16-bit service of a ring (category ring). */
    const val ADV_SERVICE_RING = "0000fee7-0000-1000-8000-00805f9b34fb"

    /** characteristic `uart.write` (app writes 16-byte packets). confidence: vendor-doc. */
    const val UART_WRITE = "6e400002-b5a3-f393-e0a9-e50e24dcca9e"

    /** characteristic `uart.notify` (device answers and reports). confidence: vendor-doc. */
    const val UART_NOTIFY = "6e400003-b5a3-f393-e0a9-e50e24dcca9e"

    /** standard client characteristic configuration descriptor (bluetooth standard, not in the spec). */
    const val CCCD = "00002902-0000-1000-8000-00805f9b34fb"

    /** gatt service `device_information`. confidence: vendor-doc. */
    const val DEVICE_INFORMATION_SERVICE = "0000180a-0000-1000-8000-00805f9b34fb"

    /** characteristic `device_information.firmware_revision` (read, utf-8). confidence: vendor-doc. */
    const val FIRMWARE_REVISION = "00002a26-0000-1000-8000-00805f9b34fb"

    /** framing `packet16`: packet length. confidence: vendor-doc. */
    const val PACKET_LENGTH = 16

    /** command `battery`, id. confidence: vendor-doc. */
    const val CMD_BATTERY = 0x03

    /** command `realtime_start`, id. confidence: vendor-doc. */
    const val CMD_REALTIME_START = 0x69

    /** `realtime_start` field `data_type`, value heart_rate. confidence: vendor-doc. */
    const val DATA_TYPE_HEART_RATE = 1

    /**
     * `realtime_start` field `action`, value start. confidence: vendor-doc.
     * conflict C02: the vendor app starts heart rate with action 0 and never sends 1. this sample
     * uses 1, the spec's primary value; whether a real band accepts it is to be checked on the
     * real device.
     */
    const val ACTION_START = 1

    /** `realtime_start` field `action`, value stop. confidence: vendor-doc. */
    const val ACTION_STOP = 4

    /**
     * framing `packet16`, `error_flag` mask: the bit of the command byte a device may set on an
     * answer. confidence: unknown (what it means is not documented; one ring answered its first
     * live start with it and streamed after a second start).
     */
    const val ERROR_FLAG_MASK = 0x80

    data class Battery(val level: Int, val charging: Boolean)

    /** `error` is the answer's `error_code` field (0 ok, 1 not worn, 2 temporary error; confidence: unknown). */
    data class Realtime(val dataType: Int, val error: Int, val value: Int)

    /** checksum of `packet16`: sum of bytes 0..14, low 8 bits. confidence: vendor-doc. */
    fun checksum(bytes: ByteArray): Int {
        var sum = 0
        for (i in 0 until PACKET_LENGTH - 1) sum += bytes[i].toInt() and 0xFF
        return sum and 0xFF
    }

    /** builds a 16-byte packet: command id, payload (at most 14 bytes, zero padded), checksum. */
    fun packet(id: Int, payload: ByteArray = ByteArray(0)): ByteArray {
        require(payload.size <= PACKET_LENGTH - 2) { "payload too long" }
        val out = ByteArray(PACKET_LENGTH)
        out[0] = id.toByte()
        payload.copyInto(out, destinationOffset = 1)
        out[PACKET_LENGTH - 1] = checksum(out).toByte()
        return out
    }

    fun batteryRequest(): ByteArray = packet(CMD_BATTERY)

    fun realtimeRequest(dataType: Int, action: Int): ByteArray =
        packet(CMD_REALTIME_START, byteArrayOf(dataType.toByte(), action.toByte()))

    /** true when the packet has the right length and checksum. */
    fun isValid(bytes: ByteArray): Boolean =
        bytes.size == PACKET_LENGTH && checksum(bytes) == (bytes[PACKET_LENGTH - 1].toInt() and 0xFF)

    /**
     * answer of `battery`: byte 1 level (percent), byte 2 charging.
     * conflict C01: one vendor guide describes a 0-8 scale; the spec says percent.
     * returns null for a wrong length, a bad checksum or another command.
     */
    fun parseBattery(bytes: ByteArray): Battery? {
        if (!isValid(bytes) || (bytes[0].toInt() and 0xFF) != CMD_BATTERY) return null
        return Battery(level = bytes[1].toInt() and 0xFF, charging = bytes[2].toInt() != 0)
    }

    /**
     * true for a valid packet whose command byte is `realtime_start` with the error flag set. such a
     * packet is not parsed by [parseRealtime] (its payload means nothing documented).
     */
    fun isErrorAnswerToRealtime(bytes: ByteArray): Boolean {
        if (!isValid(bytes)) return false
        val command = bytes[0].toInt() and 0xFF
        return (command and ERROR_FLAG_MASK) != 0 && (command and ERROR_FLAG_MASK.inv()) == CMD_REALTIME_START
    }

    /**
     * answer of `realtime_start`: byte 1 data_type, byte 2 error_code, byte 3 value (bpm for heart
     * rate, 0 means no reading yet). an answer with the error flag on the command byte is not
     * parsed here, see [isErrorAnswerToRealtime]. returns null for a wrong length, a bad checksum or
     * another command.
     */
    fun parseRealtime(bytes: ByteArray): Realtime? {
        if (!isValid(bytes) || (bytes[0].toInt() and 0xFF) != CMD_REALTIME_START) return null
        return Realtime(
            dataType = bytes[1].toInt() and 0xFF,
            error = bytes[2].toInt() and 0xFF,
            value = bytes[3].toInt() and 0xFF,
        )
    }
}
