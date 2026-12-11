package dev.moq1.whitelabel

import dev.moq1.whitelabel.config.AppSetup
import dev.moq1.whitelabel.config.ConfigLoader
import dev.moq1.whitelabel.device.FoundDevice
import dev.moq1.whitelabel.device.HeldDevice
import dev.moq1.whitelabel.device.Link
import dev.moq1.whitelabel.device.LinkException
import dev.moq1.whitelabel.device.LinkFactory
import dev.moq1.whitelabel.device.ScanEvent
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.flow
import java.io.File
import java.util.UUID

/** assets and test resources are read from the project folder (the unit tests run in `app/`). */
object TestFiles {
    fun asset(name: String): String = File("src/main/assets/$name").readText(Charsets.UTF_8)

    fun resource(name: String): String = File("src/test/resources/$name").readText(Charsets.UTF_8)

    /** the app's setup for a studio config given as JSON text. */
    fun setup(configJson: String): AppSetup = ConfigLoader.load { name ->
        if (name == ConfigLoader.CONFIG_FILE) configJson else asset(name)
    }
}

class FakeLink(private val opens: Boolean = true, private val gate: CompletableDeferred<Unit>? = null) : Link {
    var opened = false
    @Volatile
    var closed = false

    override suspend fun open() {
        // a slow link: open() waits until the test completes the gate
        gate?.await()
        if (!opens) throw LinkException("nothing answers")
        opened = true
    }

    override suspend fun write(characteristic: UUID, bytes: ByteArray, withResponse: Boolean) = Unit

    override suspend fun read(characteristic: UUID): ByteArray = ByteArray(0)

    override fun notifications(): Flow<Pair<UUID, ByteArray>> = emptyFlow()

    override suspend fun close() {
        closed = true
    }
}

class FakeLinks(
    var permission: Boolean = true,
    var realOpens: Boolean = true,
    var twinOpens: Boolean = true,
) : LinkFactory {
    /** what the scan hears: a test emits events here while the scan is collected. */
    val events = MutableSharedFlow<ScanEvent>(extraBufferCapacity = 64)

    /** how many scans were started, and how many are being collected now. */
    var scans = 0
    var collecting = 0

    /** every link handed out, in order. */
    val made = mutableListOf<FakeLink>()

    /** the addresses real links were made for. */
    val realAddresses = mutableListOf<String>()

    /** the `everyDevice` flag of each scan started, in order. */
    val scanModes = mutableListOf<Boolean>()

    /** what the phone holds (connected or paired): what `heldDevices` answers. */
    var held: List<HeldDevice> = emptyList()

    override fun heldDevices(everyDevice: Boolean): List<HeldDevice> = held

    override fun scan(everyDevice: Boolean): Flow<ScanEvent> = flow {
        scanModes += everyDevice
        scans++
        collecting++
        try {
            emitAll(events)
        } finally {
            collecting--
        }
    }

    /** the device id a picked category maps to; empty keeps the app's own device. */
    val devicesByCategory = mutableMapOf<String, String>()

    override fun deviceFor(category: String?): String? = category?.let { devicesByCategory[it] }

    override fun realLink(device: FoundDevice): Link {
        realAddresses += device.address
        return FakeLink(realOpens).also { made += it }
    }

    /** when set, the twin's open() waits for it: a twin that is slow to answer. */
    var twinGate: CompletableDeferred<Unit>? = null

    override fun twinLink(): Link = FakeLink(twinOpens, twinGate).also { made += it }

    override fun hasPermission(): Boolean = permission
}
