package dev.moq1.whitelabel

import dev.moq1.sdk.Moq1Sdk
import dev.moq1.whitelabel.device.TwinMessage
import dev.moq1.whitelabel.device.TwinMessages
import dev.moq1.whitelabel.device.chunkBytes
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.UUID

class TwinMessagesTest {
    // the characteristics come from the SDK (the specs), never from a literal here
    private val codec = Moq1Sdk.codec("band-qc-01")
    private val UART_NOTIFY = codec.characteristic("uart.notify").uuid
    private val FIRMWARE_REVISION = codec.characteristic("device_information.firmware_revision").uuid
    private val uart = UUID.fromString(UART_NOTIFY)

    @Test
    fun encodesWriteReadAndSubscribeAsTheTwinExpects() {
        val write = JSONObject(TwinMessages.write(uart, byteArrayOf(0x03, 0x00, 0xFF.toByte())))
        assertEquals("write", write.getString("op"))
        assertEquals(UART_NOTIFY, write.getString("char"))
        assertEquals("03 00 ff", write.getString("hex"))
        assertEquals("read", JSONObject(TwinMessages.read(uart)).getString("op"))
        val sub = JSONObject(TwinMessages.subscribe(uart))
        assertEquals("subscribe", sub.getString("op"))
        assertEquals(UART_NOTIFY, sub.getString("char"))
    }

    @Test
    fun decodesNotifyWithOrWithoutSpacesInTheHex() {
        val spaced = TwinMessages.decode("""{"op":"notify","char":"${UART_NOTIFY}","hex":"03 40 00 43"}""")
        assertEquals(TwinMessage.Notify(uart, byteArrayOf(0x03, 0x40, 0x00, 0x43)), spaced)
        val packed = TwinMessages.decode("""{"op":"notify","char":"${UART_NOTIFY}","hex":"03400043"}""")
        assertEquals(spaced, packed)
    }

    @Test
    fun decodesReadLinkSubscribedAndError() {
        val read = TwinMessages.decode("""{"op":"read","char":"${FIRMWARE_REVISION}","hex":"56 31"}""")
        assertTrue(read is TwinMessage.ReadReply)
        assertArrayEquals(byteArrayOf(0x56, 0x31), (read as TwinMessage.ReadReply).bytes)
        assertEquals(TwinMessage.LinkChange(false, "disconnect"), TwinMessages.decode("""{"op":"link","up":false,"reason":"disconnect"}"""))
        assertEquals(TwinMessage.LinkChange(true, ""), TwinMessages.decode("""{"op":"link","up":true,"reason":""}"""))
        assertEquals(TwinMessage.Subscribed(uart), TwinMessages.decode("""{"op":"subscribed","char":"${UART_NOTIFY}"}"""))
        assertEquals(TwinMessage.Error("bad hex"), TwinMessages.decode("""{"op":"error","message":"bad hex"}"""))
        assertEquals(TwinMessage.Unknown("other"), TwinMessages.decode("""{"op":"other"}"""))
    }

    @Test
    fun badInputIsIgnoredNotFatal() {
        assertNull(TwinMessages.decode("not json"))
        assertNull(TwinMessages.decode("[1,2]"))
        assertNull(TwinMessages.decode("""{"nothing":1}"""))
        assertNull(TwinMessages.decode("""{"op":"notify","char":"${UART_NOTIFY}","hex":"zz"}"""))
        assertNull(TwinMessages.decode("""{"op":"notify","char":"not-a-uuid","hex":"00"}"""))
        assertNull(TwinMessages.decode("""{"op":"notify","hex":"00"}"""))
    }

    @Test
    fun hexRoundTrips() {
        val bytes = ByteArray(16) { (it * 17).toByte() }
        assertArrayEquals(bytes, TwinMessages.parseHex(TwinMessages.hex(bytes)))
    }

    @Test
    fun writesAreCutAtTwentyBytes() {
        assertEquals(1, chunkBytes(ByteArray(16)).size)
        assertEquals(1, chunkBytes(ByteArray(20)).size)
        val pieces = chunkBytes(ByteArray(45) { it.toByte() })
        assertEquals(listOf(20, 20, 5), pieces.map { it.size })
        assertArrayEquals(ByteArray(45) { it.toByte() }, pieces.reduce { a, b -> a + b })
    }
}
