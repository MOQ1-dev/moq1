package dev.moq1.whitelabel.device

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.withTimeout
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * the twin's GATT-over-websocket endpoint as a [Link]. the twin is a simulator on the builder's
 * computer: this link only ever talks to a local address. on a phone, `adb reverse tcp:4242
 * tcp:4242` makes the first address work; in the android emulator the second one reaches the host.
 */
class TwinSocketLink(
    /** the notify characteristics to subscribe to (from [LinkSpec]). */
    private val notify: List<UUID>,
    private val urls: List<String> = DEFAULT_URLS,
    private val connectTimeoutMs: Long = 2500,
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(connectTimeoutMs, TimeUnit.MILLISECONDS)
        .pingInterval(20, TimeUnit.SECONDS)
        .build(),
) : Link {
    private var socket: WebSocket? = null
    private val incoming = MutableSharedFlow<Pair<UUID, ByteArray>>(extraBufferCapacity = 256)
    private val lost = MutableSharedFlow<String>(extraBufferCapacity = 4)
    private val reads = ConcurrentHashMap<UUID, CompletableDeferred<ByteArray>>()

    /** the address that answered, once open. */
    var url: String? = null
        private set

    override val failures: Flow<String> get() = lost.asSharedFlow()

    override suspend fun open() {
        var last: Throwable? = null
        for (candidate in urls) {
            try {
                socket = connect(candidate)
                url = candidate
                for (characteristic in notify) socket?.send(TwinMessages.subscribe(characteristic))
                return
            } catch (e: Exception) {
                last = e
            }
        }
        throw LinkException("the twin is not reachable at ${urls.joinToString(" or ")}", last)
    }

    private suspend fun connect(url: String): WebSocket {
        val opened = CompletableDeferred<Unit>()
        val listener = object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                opened.complete(Unit)
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                when (val m = TwinMessages.decode(text)) {
                    is TwinMessage.Notify -> incoming.tryEmit(m.characteristic to m.bytes)
                    is TwinMessage.ReadReply -> reads.remove(m.characteristic)?.complete(m.bytes)
                    is TwinMessage.LinkChange -> if (!m.up) lost.tryEmit(m.reason.ifEmpty { "the simulated link dropped" })
                    is TwinMessage.Error -> lost.tryEmit(m.message)
                    else -> Unit
                }
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                lost.tryEmit(reason.ifEmpty { "the twin closed the connection" })
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (!opened.isCompleted) opened.completeExceptionally(t) else lost.tryEmit(t.message ?: "the connection failed")
            }
        }
        val ws = client.newWebSocket(Request.Builder().url(url).build(), listener)
        try {
            withTimeout(connectTimeoutMs) { opened.await() }
        } catch (e: Exception) {
            ws.cancel()
            throw e
        }
        return ws
    }

    private fun requireSocket(): WebSocket = socket ?: throw LinkException("the link is not open")

    override suspend fun write(characteristic: UUID, bytes: ByteArray, withResponse: Boolean) {
        val ws = requireSocket()
        // the twin takes whole writes; a real link cuts them at 20 bytes
        if (!ws.send(TwinMessages.write(characteristic, bytes))) throw LinkException("could not send the write")
    }

    override suspend fun read(characteristic: UUID): ByteArray {
        val ws = requireSocket()
        val reply = CompletableDeferred<ByteArray>()
        reads[characteristic] = reply
        if (!ws.send(TwinMessages.read(characteristic))) {
            reads.remove(characteristic)
            throw LinkException("could not send the read")
        }
        return try {
            withTimeout(READ_TIMEOUT_MS) { reply.await() }
        } finally {
            reads.remove(characteristic)
        }
    }

    override fun notifications(): Flow<Pair<UUID, ByteArray>> = incoming.asSharedFlow()

    override suspend fun close() {
        socket?.close(1000, "bye")
        socket = null
    }

    companion object {
        /** phone with `adb reverse tcp:4242 tcp:4242`, then the emulator's address of the host. */
        val DEFAULT_URLS = listOf("ws://127.0.0.1:4242/ble", "ws://10.0.2.2:4242/ble")
        private const val READ_TIMEOUT_MS = 5000L
    }
}
