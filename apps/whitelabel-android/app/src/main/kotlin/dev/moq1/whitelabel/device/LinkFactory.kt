package dev.moq1.whitelabel.device

import android.Manifest
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.pm.PackageManager

/** what the scan for a real device found out. */
sealed interface ScanOutcome {
    data class Found(val device: FoundDevice) : ScanOutcome
    data object NotFound : ScanOutcome
    data object BluetoothOff : ScanOutcome
    data object NoPermission : ScanOutcome
}

/** makes the links the app can use; the view model decides which one to try, in which order. */
interface LinkFactory {
    /** scans for a band or ring for at most [timeoutMs]. never throws. */
    suspend fun findRealDevice(timeoutMs: Long): ScanOutcome

    fun realLink(device: FoundDevice): Link

    fun twinLink(): Link

    /** true when the android 12 bluetooth permissions are granted. */
    fun hasPermission(): Boolean
}

class AndroidLinkFactory(private val context: Context, private val spec: LinkSpec) : LinkFactory {
    override fun hasPermission(): Boolean =
        context.checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN) == PackageManager.PERMISSION_GRANTED &&
            context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

    override suspend fun findRealDevice(timeoutMs: Long): ScanOutcome {
        if (!hasPermission()) return ScanOutcome.NoPermission
        val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter
        if (adapter == null || !adapter.isEnabled) return ScanOutcome.BluetoothOff
        return try {
            BleScanner(context, spec.scanService).find(timeoutMs)?.let { ScanOutcome.Found(it) } ?: ScanOutcome.NotFound
        } catch (_: SecurityException) {
            ScanOutcome.NoPermission
        }
    }

    override fun realLink(device: FoundDevice): Link = BleLink(context, device.address, spec.notifyCharacteristics)

    override fun twinLink(): Link = TwinSocketLink(spec.notifyCharacteristics)
}
