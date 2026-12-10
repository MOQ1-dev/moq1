package dev.moq1.whitelabel.device

import android.Manifest
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.pm.PackageManager
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.flow

/** what a scan reports: every advertisement heard, or why it cannot run. */
sealed interface ScanEvent {
    data class Seen(val device: FoundDevice, val rssi: Int) : ScanEvent
    data object BluetoothOff : ScanEvent
    data object NoPermission : ScanEvent
    data class Failed(val code: Int) : ScanEvent
}

/** makes the links the app can use; the view model decides which one to try, in which order. */
interface LinkFactory {
    /**
     * a cold flow: collecting starts a continuous scan, cancelling stops it. when the scan cannot
     * run it emits one of the failure events and ends. never throws.
     */
    fun scan(): Flow<ScanEvent>

    fun realLink(device: FoundDevice): Link

    fun twinLink(): Link

    /** true when the android 12 bluetooth permissions are granted. */
    fun hasPermission(): Boolean
}

class AndroidLinkFactory(private val context: Context, private val spec: LinkSpec) : LinkFactory {
    override fun hasPermission(): Boolean =
        context.checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN) == PackageManager.PERMISSION_GRANTED &&
            context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

    override fun scan(): Flow<ScanEvent> = flow {
        if (!hasPermission()) {
            emit(ScanEvent.NoPermission)
            return@flow
        }
        val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter
        if (adapter == null || !adapter.isEnabled) {
            emit(ScanEvent.BluetoothOff)
            return@flow
        }
        emitAll(BleScanner(context, spec.scanService).scan())
    }

    override fun realLink(device: FoundDevice): Link = BleLink(context, device.address, spec.notifyCharacteristics)

    override fun twinLink(): Link = TwinSocketLink(spec.notifyCharacteristics)
}
