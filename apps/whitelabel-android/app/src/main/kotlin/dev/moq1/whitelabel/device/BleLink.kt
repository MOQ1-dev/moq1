package dev.moq1.whitelabel.device

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.os.Build
import android.os.ParcelUuid
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.cancel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeout
import java.util.UUID

/** the result of one gatt operation. */
private class GattResult(val status: Int, val value: ByteArray? = null)

/**
 * a BLE connection to a band or ring as a [Link] (android 12+: needs BLUETOOTH_CONNECT, which the
 * caller has checked). gatt operations run one at a time: each waits for its callback before the
 * next starts. a connection that drops is retried [maxReconnects] times; after that [failures]
 * reports it. only a few commands are verified on a real device so far.
 */
@SuppressLint("MissingPermission") // permissions are checked by AndroidLinkFactory before a link is made
class BleLink(
    private val context: Context,
    private val address: String,
    /** the notify characteristics to subscribe to (from [LinkSpec]). */
    private val notify: List<UUID>,
    private val maxReconnects: Int = 3,
) : Link {
    private val incoming = MutableSharedFlow<Pair<UUID, ByteArray>>(extraBufferCapacity = 256)
    private val lost = MutableSharedFlow<String>(extraBufferCapacity = 4)
    private val opLock = Mutex()
    // written from the binder callbacks, read from coroutines
    @Volatile private var gatt: BluetoothGatt? = null
    @Volatile private var pending: CompletableDeferred<GattResult>? = null
    @Volatile private var servicesReady: CompletableDeferred<Unit>? = null
    @Volatile private var closedByUs = false
    @Volatile private var reconnecting = false

    /** true once open() (or a reconnect) has finished: only then does a disconnect start the reconnect path. */
    @Volatile private var opened = false

    /** a disconnect arrived while a connect attempt was still setting up. */
    @Volatile private var droppedWhileOpening = false
    private val reconnected = MutableSharedFlow<Unit>(extraBufferCapacity = 4)

    override val failures: Flow<String> get() = lost.asSharedFlow()

    override val reconnects: Flow<Unit> get() = reconnected.asSharedFlow()

    override suspend fun open() {
        closedByUs = false
        reconnecting = false
        scope = newScope() // close() cancels the scope for good, so every open gets its own
        connectWithRetries(maxReconnects)
    }

    private suspend fun connectWithRetries(retries: Int) {
        var attempt = 0
        while (true) {
            try {
                connectOnce()
                opened = true
                return
            } catch (e: CancellationException) {
                // a timeout of one attempt is a failed attempt; a cancelled caller is not
                if (e !is TimeoutCancellationException) throw e
                currentCoroutineContext().ensureActive()
                if (!failedAttempt(attempt, retries, e)) throw LinkException("could not connect to $address: ${e.message}", e)
                attempt++
                delay(RETRY_DELAY_MS)
            } catch (e: Exception) {
                if (!failedAttempt(attempt, retries, e)) throw LinkException("could not connect to $address: ${e.message}", e)
                attempt++
                delay(RETRY_DELAY_MS)
            }
        }
    }

    /** cleans up after a failed attempt; true when another attempt may follow. */
    private fun failedAttempt(attempt: Int, retries: Int, e: Exception): Boolean {
        closeGatt()
        return attempt < retries && !closedByUs
    }

    private suspend fun connectOnce() {
        opened = false
        droppedWhileOpening = false
        val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter
            ?: throw LinkException("this phone has no bluetooth")
        if (!adapter.isEnabled) throw LinkException("bluetooth is off")
        val ready = CompletableDeferred<Unit>()
        servicesReady = ready
        val device = adapter.getRemoteDevice(address)
        gatt = device.connectGatt(context, false, callback, BluetoothDevice.TRANSPORT_LE)
        withTimeout(CONNECT_TIMEOUT_MS) { ready.await() }
        // notifications on every notify characteristic, one descriptor write at a time
        for (uuid in notify) enableNotifications(uuid)
        // a drop that came between the last write and here would otherwise go unseen
        if (droppedWhileOpening) throw LinkException("disconnected while opening")
    }

    private fun closeGatt() {
        gatt?.close()
        gatt = null
    }

    private fun findCharacteristic(uuid: UUID): BluetoothGattCharacteristic? =
        gatt?.services?.firstNotNullOfOrNull { s -> s.getCharacteristic(uuid) }

    /** runs one gatt operation and waits for its callback. */
    private suspend fun operation(start: (BluetoothGatt) -> Boolean): GattResult = opLock.withLock {
        val g = gatt ?: throw LinkException("the link is not open")
        val done = CompletableDeferred<GattResult>()
        pending = done
        if (!start(g)) {
            pending = null
            throw LinkException("the operation could not start")
        }
        try {
            withTimeout(OP_TIMEOUT_MS) { done.await() }
        } finally {
            pending = null
        }
    }

    private suspend fun enableNotifications(uuid: UUID) {
        val ch = findCharacteristic(uuid) ?: return // a device may lack one of them
        val cccd = ch.getDescriptor(LinkSpec.CCCD) ?: throw LinkException("no notification descriptor on $uuid")
        val r = operation { g ->
            g.setCharacteristicNotification(ch, true)
            if (Build.VERSION.SDK_INT >= 33) {
                g.writeDescriptor(cccd, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE) == BluetoothGatt.GATT_SUCCESS
            } else {
                @Suppress("DEPRECATION")
                run {
                    cccd.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                    g.writeDescriptor(cccd)
                }
            }
        }
        if (r.status != BluetoothGatt.GATT_SUCCESS) throw LinkException("could not enable notifications on $uuid (status ${r.status})")
    }

    override suspend fun write(characteristic: UUID, bytes: ByteArray, withResponse: Boolean) {
        val ch = findCharacteristic(characteristic) ?: throw LinkException("characteristic $characteristic not found")
        val wanted = if (withResponse) BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT else BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
        val supportsDefault = ch.properties and BluetoothGattCharacteristic.PROPERTY_WRITE != 0
        val type = if (wanted == BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT && !supportsDefault) {
            BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
        } else {
            wanted
        }
        for (chunk in chunks(bytes)) {
            val r = operation { g ->
                if (Build.VERSION.SDK_INT >= 33) {
                    g.writeCharacteristic(ch, chunk, type) == BluetoothGatt.GATT_SUCCESS
                } else {
                    @Suppress("DEPRECATION")
                    run {
                        ch.writeType = type
                        ch.value = chunk
                        g.writeCharacteristic(ch)
                    }
                }
            }
            if (r.status != BluetoothGatt.GATT_SUCCESS) throw LinkException("write failed (status ${r.status})")
        }
    }

    override suspend fun read(characteristic: UUID): ByteArray {
        val ch = findCharacteristic(characteristic) ?: throw LinkException("characteristic $characteristic not found")
        val r = operation { g -> g.readCharacteristic(ch) }
        if (r.status != BluetoothGatt.GATT_SUCCESS) throw LinkException("read failed (status ${r.status})")
        return r.value ?: ByteArray(0)
    }

    override fun notifications(): Flow<Pair<UUID, ByteArray>> = incoming.asSharedFlow()

    override suspend fun close() {
        closedByUs = true
        opened = false
        scope.cancel()
        // anyone waiting on the link is released now, not after the timeout
        val closed = LinkException("the link was closed")
        servicesReady?.let { if (!it.isCompleted) it.completeExceptionally(closed) }
        pending?.complete(GattResult(-1))
        val g = gatt
        gatt = null
        g?.disconnect()
        g?.close()
    }

    private val callback = object : BluetoothGattCallback() {
        override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
            if (newState == BluetoothProfile.STATE_CONNECTED) {
                g.discoverServices()
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                val ready = servicesReady
                if (ready != null && !ready.isCompleted) {
                    ready.completeExceptionally(LinkException("disconnected (status $status)"))
                    return
                }
                pending?.complete(GattResult(-1))
                if (!opened) {
                    // still inside open() or a reconnect: that attempt fails and its retry loop decides
                    droppedWhileOpening = true
                    return
                }
                onLinkDropped(status)
            }
        }

        override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
            val ready = servicesReady ?: return
            if (status == BluetoothGatt.GATT_SUCCESS) ready.complete(Unit) else ready.completeExceptionally(LinkException("service discovery failed (status $status)"))
        }

        override fun onDescriptorWrite(g: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) {
            pending?.complete(GattResult(status))
        }

        override fun onCharacteristicWrite(g: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) {
            pending?.complete(GattResult(status))
        }

        @Deprecated("used on api 31 and 32 only")
        override fun onCharacteristicRead(g: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) {
            if (Build.VERSION.SDK_INT < 33) {
                @Suppress("DEPRECATION")
                pending?.complete(GattResult(status, characteristic.value))
            }
        }

        override fun onCharacteristicRead(g: BluetoothGatt, characteristic: BluetoothGattCharacteristic, value: ByteArray, status: Int) {
            pending?.complete(GattResult(status, value))
        }

        @Deprecated("used on api 31 and 32 only")
        override fun onCharacteristicChanged(g: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
            if (Build.VERSION.SDK_INT < 33) {
                @Suppress("DEPRECATION")
                incoming.tryEmit(characteristic.uuid to (characteristic.value ?: ByteArray(0)))
            }
        }

        override fun onCharacteristicChanged(g: BluetoothGatt, characteristic: BluetoothGattCharacteristic, value: ByteArray) {
            incoming.tryEmit(characteristic.uuid to value)
        }
    }

    /** the connection dropped on its own: try again a few times, then say it is lost. */
    private fun onLinkDropped(status: Int) {
        if (closedByUs || reconnecting) return
        reconnecting = true
        opened = false
        closeGatt()
        scope.launch {
            try {
                connectWithRetries(maxReconnects)
                // the band does not resume what it was doing (live heart rate, say): tell the client
                reconnected.tryEmit(Unit)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (!closedByUs) lost.tryEmit("the link dropped (status $status) and ${e.message}")
            } finally {
                reconnecting = false
            }
        }
    }

    @Volatile private var scope = newScope()

    private fun newScope() = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    companion object {
        private const val CONNECT_TIMEOUT_MS = 15_000L
        private const val OP_TIMEOUT_MS = 10_000L
        private const val RETRY_DELAY_MS = 1_000L

        fun chunks(bytes: ByteArray): List<ByteArray> = chunkBytes(bytes)
    }
}

/**
 * scans with the SDK's filters: a real unit's manufacturer data, its 16-bit category services and
 * the platform service (what the twin advertises). a result is kept only when the SDK matches it,
 * and carries the category the advertisement names. a cold flow of every advertisement heard:
 * collecting starts the scan, cancelling the collection stops it. what a phone does with these
 * filters on a real unit is to be checked on the real device.
 */
@SuppressLint("MissingPermission") // the caller has checked BLUETOOTH_SCAN
class BleScanner(private val context: Context, private val spec: LinkSpec) {
    private fun filters(): List<ScanFilter> {
        val out = ArrayList<ScanFilter>()
        for (m in spec.scan.manufacturerData) {
            val prefix = m.prefixBytes()
            val mask = ByteArray(prefix.size) { 0xFF.toByte() }
            out.add(ScanFilter.Builder().setManufacturerData(m.companyIdentifier, prefix, mask).build())
        }
        for (service in spec.categoryServices + spec.scanService) {
            out.add(ScanFilter.Builder().setServiceUuid(ParcelUuid(service)).build())
        }
        return out
    }

    private fun toEvent(result: ScanResult): ScanEvent? {
        val record = result.scanRecord
        val uuids = record?.serviceUuids?.map { it.uuid } ?: emptyList()
        val data = HashMap<Int, ByteArray>()
        val sparse = record?.manufacturerSpecificData
        if (sparse != null) for (i in 0 until sparse.size()) data[sparse.keyAt(i)] = sparse.valueAt(i)
        val match = spec.match(uuids, data) ?: return null
        val name = try {
            record?.deviceName ?: result.device.name ?: "unknown"
        } catch (_: SecurityException) {
            "unknown"
        }
        return ScanEvent.Seen(FoundDevice(result.device.address, name, match.category), result.rssi)
    }

    fun scan(): Flow<ScanEvent> = callbackFlow {
        val scanner = context.getSystemService(BluetoothManager::class.java)?.adapter?.bluetoothLeScanner
        if (scanner == null) {
            trySend(ScanEvent.BluetoothOff)
            close()
            return@callbackFlow
        }
        val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
        val cb = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult) {
                toEvent(result)?.let { trySend(it) }
            }

            override fun onScanFailed(errorCode: Int) {
                trySend(ScanEvent.Failed(errorCode))
                close()
            }
        }
        try {
            scanner.startScan(filters(), settings, cb)
        } catch (_: SecurityException) {
            trySend(ScanEvent.NoPermission)
            close()
            return@callbackFlow
        }
        awaitClose {
            try {
                scanner.stopScan(cb)
            } catch (_: SecurityException) {
                // the permission was taken away: the scan stops with it
            }
        }
    }
}
