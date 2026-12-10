package dev.moq1.whitelabel

import dev.moq1.whitelabel.config.AppSetup
import dev.moq1.whitelabel.config.ConfigLoader
import dev.moq1.whitelabel.device.FoundDevice
import dev.moq1.whitelabel.device.Link
import dev.moq1.whitelabel.device.LinkException
import dev.moq1.whitelabel.device.LinkFactory
import dev.moq1.whitelabel.device.ScanOutcome
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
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

class FakeLink(private val opens: Boolean = true) : Link {
    var opened = false
    @Volatile
    var closed = false

    override suspend fun open() {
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
    var scan: ScanOutcome = ScanOutcome.NotFound,
    var realOpens: Boolean = true,
    var twinOpens: Boolean = true,
) : LinkFactory {
    var scans = 0

    /** every link handed out, in order. */
    val made = mutableListOf<FakeLink>()

    override suspend fun findRealDevice(timeoutMs: Long): ScanOutcome {
        scans++
        return scan
    }

    override fun realLink(device: FoundDevice): Link = FakeLink(realOpens).also { made += it }

    override fun twinLink(): Link = FakeLink(twinOpens).also { made += it }

    override fun hasPermission(): Boolean = permission
}
