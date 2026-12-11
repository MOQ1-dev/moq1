package dev.moq1.sample

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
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
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import android.os.SystemClock
import android.util.Log
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.util.UUID

/**
 * scans for one kind of device (a band by default, see [ScanKind]), connects to the first one found,
 * reads battery and shows heart rate.
 * all protocol values come from [Protocol] and are to be checked on the real device.
 * gatt operations run one at a time: each waits for its callback before the next starts.
 */
@SuppressLint("MissingPermission") // permissions are checked in hasPermissions() before any bluetooth call
class MainActivity : Activity() {
    private val main = Handler(Looper.getMainLooper())
    private lateinit var scanButton: Button
    private lateinit var statusView: TextView
    private lateinit var batteryView: TextView
    private lateinit var heartView: TextView
    private lateinit var firmwareView: TextView
    private lateinit var logView: TextView

    private var gatt: BluetoothGatt? = null
    private var scanning = false

    // the kind to look for: band by default, `--es kind ring` or `--es kind any` on launch
    private val kind: String by lazy { ScanKind.parse(intent?.getStringExtra("kind")) }
    private var scanCallback: ScanCallback? = null
    private val stopScanRunnable = Runnable { stopScan(timedOut = true) }

    // serialized gatt operations: an operation returns true when it was started and its callback
    // will call opDone(); false when it could not start (then the next one runs right away).
    private val queue = ArrayDeque<() -> Boolean>()
    private var busy = false
    private var heartStarted = false
    private var heartRetried = false
    private var heartStartedAt = 0L
    private val retryHeartRunnable = Runnable { if (gatt != null) sendHeartStart() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pad = (16 * resources.displayMetrics.density).toInt()
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad, pad, pad)
        }
        scanButton = Button(this).apply {
            setText(R.string.scan)
            setOnClickListener { startScan() }
        }
        statusView = TextView(this)
        batteryView = TextView(this)
        heartView = TextView(this).apply { textSize = 24f }
        firmwareView = TextView(this)
        val unchecked = TextView(this).apply { setText(R.string.unchecked) }
        logView = TextView(this).apply { textSize = 12f }
        val scroll = ScrollView(this).apply { addView(logView) }
        for (v in listOf(scanButton, statusView, batteryView, heartView, firmwareView, unchecked)) {
            root.addView(v)
        }
        root.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(root)
        startScan()
    }

    override fun onDestroy() {
        main.removeCallbacks(stopScanRunnable)
        main.removeCallbacks(retryHeartRunnable)
        stopScan(timedOut = false)
        val g = gatt
        gatt = null
        if (g != null && heartStarted) {
            // stop the live measurement so a real band does not keep measuring after the app
            // is gone (best effort: the write gets a moment before the link closes)
            writePacket(g, Protocol.realtimeRequest(Protocol.DATA_TYPE_HEART_RATE, Protocol.ACTION_STOP))
            main.postDelayed({
                g.disconnect()
                g.close()
            }, 300)
        } else {
            g?.close()
        }
        super.onDestroy()
    }

    // ---- logging ----

    private fun log(line: String) {
        Log.i(TAG, line)
        runOnUiThread { logView.append(line + "\n") }
    }

    private fun logError(message: String) {
        Log.e(TAG, "error $message")
        runOnUiThread {
            logView.append("error $message\n")
            statusView.text = getString(R.string.error_value, message)
        }
    }

    // ---- permissions and scanning ----

    private fun hasPermissions(): Boolean =
        checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN) == PackageManager.PERMISSION_GRANTED &&
            checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

    @Deprecated("kept simple: this sample uses the framework activity")
    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQUEST_PERMISSIONS) {
            if (hasPermissions()) startScan() else statusView.setText(R.string.permission_needed)
        }
    }

    private fun startScan() {
        if (!hasPermissions()) {
            requestPermissions(
                arrayOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT),
                REQUEST_PERMISSIONS,
            )
            return
        }
        if (scanning) return
        val adapter = getSystemService(BluetoothManager::class.java)?.adapter
        if (adapter == null || !adapter.isEnabled) {
            statusView.setText(R.string.bluetooth_off)
            logError("bluetooth is off")
            return
        }
        // a new scan starts from a clean state
        gatt?.close()
        gatt = null
        queue.clear()
        busy = false
        heartStarted = false
        heartRetried = false
        main.removeCallbacks(retryHeartRunnable)
        batteryView.text = ""
        heartView.text = ""
        firmwareView.text = ""

        // one kind of device by default (the launch extra `kind`: band, ring or any): real units
        // advertise the manufacturer data and a 16-bit service, not the uart service
        val prefix = byteArrayOf(Protocol.ADV_PREFIX_0.toByte(), Protocol.ADV_PREFIX_1.toByte())
        val filters = ScanKind.specs(kind).map { spec ->
            val b = ScanFilter.Builder()
            if (spec.withData) b.setManufacturerData(Protocol.ADV_COMPANY_ID, prefix, byteArrayOf(0xFF.toByte(), 0xFF.toByte()))
            spec.service?.let { b.setServiceUuid(ParcelUuid(UUID.fromString(it))) }
            b.build()
        }
        val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
        val callback = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult) {
                if (!scanning) return // only the first result is used
                val seen = result.scanRecord?.serviceUuids?.map { it.uuid.toString() } ?: emptyList()
                if (!ScanKind.accepts(kind, seen, result.scanRecord?.getManufacturerSpecificData(Protocol.ADV_COMPANY_ID))) return
                stopScan(timedOut = false)
                // the friendly name (stand name map): the advertised name is never shown or logged
                val advertised = result.scanRecord?.deviceName ?: result.device.name
                val services = result.scanRecord?.serviceUuids?.map { it.uuid.toString() } ?: emptyList()
                val category = when {
                    Protocol.ADV_SERVICE_BAND in services -> "band"
                    Protocol.ADV_SERVICE_RING in services -> "ring"
                    else -> null
                }
                val name = StandNames.displayName(advertised, category)
                log("found name=$name address=${result.device.address}")
                runOnUiThread { statusView.text = getString(R.string.found, name) }
                connect(result.device)
            }

            override fun onScanFailed(errorCode: Int) {
                scanning = false
                logError("scan failed code=$errorCode")
            }
        }
        scanCallback = callback
        scanning = true
        statusView.setText(R.string.scanning)
        adapter.bluetoothLeScanner?.startScan(filters, settings, callback)
            ?: run {
                scanning = false
                logError("no ble scanner")
            }
        main.postDelayed(stopScanRunnable, SCAN_TIMEOUT_MS)
    }

    private fun stopScan(timedOut: Boolean) {
        main.removeCallbacks(stopScanRunnable)
        val wasScanning = scanning
        scanning = false
        val callback = scanCallback ?: return
        scanCallback = null
        if (hasPermissions()) {
            getSystemService(BluetoothManager::class.java)?.adapter?.bluetoothLeScanner?.stopScan(callback)
        }
        if (timedOut && wasScanning) {
            statusView.setText(R.string.not_found)
            logError("no band or ring found")
        }
    }

    private fun connect(device: BluetoothDevice) {
        heartStarted = false
        heartRetried = false
        main.removeCallbacks(retryHeartRunnable)
        gatt = device.connectGatt(this, false, gattCallback, BluetoothDevice.TRANSPORT_LE)
    }

    // ---- serialized gatt operations ----

    private fun enqueue(op: () -> Boolean) {
        main.post {
            queue.addLast(op)
            pump()
        }
    }

    private fun opDone() {
        main.post {
            busy = false
            pump()
        }
    }

    private fun pump() {
        while (!busy && queue.isNotEmpty()) {
            val op = queue.removeFirst()
            busy = op()
        }
    }

    private fun characteristic(service: String, uuid: String): BluetoothGattCharacteristic? =
        gatt?.getService(UUID.fromString(service))?.getCharacteristic(UUID.fromString(uuid))

    private fun enableNotifications(): Boolean {
        val g = gatt ?: return false
        val ch = characteristic(Protocol.UART_SERVICE, Protocol.UART_NOTIFY)
        if (ch == null) {
            logError("uart notify characteristic not found")
            return false
        }
        g.setCharacteristicNotification(ch, true)
        val cccd = ch.getDescriptor(UUID.fromString(Protocol.CCCD))
        if (cccd == null) {
            logError("notification descriptor not found")
            return false
        }
        val ok = if (Build.VERSION.SDK_INT >= 33) {
            g.writeDescriptor(cccd, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE) == BluetoothGatt.GATT_SUCCESS
        } else {
            @Suppress("DEPRECATION")
            run {
                cccd.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                g.writeDescriptor(cccd)
            }
        }
        if (!ok) logError("could not write notification descriptor")
        return ok
    }

    private fun writePacket(packet: ByteArray): Boolean {
        val g = gatt ?: return false
        return writePacket(g, packet)
    }

    private fun writePacket(g: BluetoothGatt, packet: ByteArray): Boolean {
        val ch = g.getService(UUID.fromString(Protocol.UART_SERVICE))
            ?.getCharacteristic(UUID.fromString(Protocol.UART_WRITE))
        if (ch == null) {
            logError("uart write characteristic not found")
            return false
        }
        val type = if (ch.properties and BluetoothGattCharacteristic.PROPERTY_WRITE != 0) {
            BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
        } else {
            BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
        }
        val ok = if (Build.VERSION.SDK_INT >= 33) {
            g.writeCharacteristic(ch, packet, type) == BluetoothGatt.GATT_SUCCESS
        } else {
            @Suppress("DEPRECATION")
            run {
                ch.writeType = type
                ch.value = packet
                g.writeCharacteristic(ch)
            }
        }
        if (!ok) logError("could not write packet")
        return ok
    }

    private fun readFirmware(): Boolean {
        val g = gatt ?: return false
        val ch = characteristic(Protocol.DEVICE_INFORMATION_SERVICE, Protocol.FIRMWARE_REVISION) ?: return false
        return g.readCharacteristic(ch)
    }

    // ---- gatt callbacks ----

    private val gattCallback = object : BluetoothGattCallback() {
        override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
            if (newState == BluetoothProfile.STATE_CONNECTED) {
                log("connected")
                runOnUiThread { statusView.setText(R.string.connected) }
                g.discoverServices()
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                log("disconnected")
                g.close()
                runOnUiThread {
                    main.removeCallbacks(retryHeartRunnable) // a stale retry must not fire on a new link
                    if (gatt === g) gatt = null
                    queue.clear()
                    busy = false
                    statusView.setText(R.string.disconnected)
                    scanButton.setText(R.string.scan) // scanning again is one tap away
                }
            }
        }

        override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
            if (status != BluetoothGatt.GATT_SUCCESS) {
                logError("service discovery failed status=$status")
                return
            }
            enqueue { enableNotifications() }
        }

        override fun onDescriptorWrite(g: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) {
            if (status != BluetoothGatt.GATT_SUCCESS) logError("descriptor write failed status=$status")
            // notifications are on: ask for the battery first
            if (descriptor.uuid == UUID.fromString(Protocol.CCCD)) enqueue { writePacket(Protocol.batteryRequest()) }
            opDone()
        }

        override fun onCharacteristicWrite(g: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) {
            if (status != BluetoothGatt.GATT_SUCCESS) logError("write failed status=$status")
            opDone()
        }

        @Deprecated("used on api 31 and 32 only")
        override fun onCharacteristicRead(g: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) {
            if (Build.VERSION.SDK_INT < 33) {
                @Suppress("DEPRECATION")
                handleRead(characteristic, characteristic.value, status)
            }
        }

        override fun onCharacteristicRead(g: BluetoothGatt, characteristic: BluetoothGattCharacteristic, value: ByteArray, status: Int) {
            handleRead(characteristic, value, status)
        }

        @Deprecated("used on api 31 and 32 only")
        override fun onCharacteristicChanged(g: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
            if (Build.VERSION.SDK_INT < 33) {
                @Suppress("DEPRECATION")
                handleNotification(characteristic.value ?: ByteArray(0))
            }
        }

        override fun onCharacteristicChanged(g: BluetoothGatt, characteristic: BluetoothGattCharacteristic, value: ByteArray) {
            handleNotification(value)
        }
    }

    private fun handleRead(characteristic: BluetoothGattCharacteristic, value: ByteArray?, status: Int) {
        if (status == BluetoothGatt.GATT_SUCCESS && value != null && characteristic.uuid == UUID.fromString(Protocol.FIRMWARE_REVISION)) {
            val text = String(value, Charsets.UTF_8)
            log("firmware revision=$text")
            runOnUiThread { firmwareView.text = getString(R.string.firmware_value, text) }
        }
        opDone()
    }

    private fun sendHeartStart() {
        heartStartedAt = SystemClock.elapsedRealtime()
        // action 1 is the spec's primary value; see conflict C02 in Protocol.
        enqueue { writePacket(Protocol.realtimeRequest(Protocol.DATA_TYPE_HEART_RATE, Protocol.ACTION_START)) }
    }

    /**
     * one error answer to the first start is tolerated: in the first seconds after the start, send
     * it again once, 2 s later. a second error answer is only logged.
     */
    private fun retryHeartStartOnce() {
        if (!heartStarted || heartRetried) return
        if (SystemClock.elapsedRealtime() - heartStartedAt > START_RETRY_WINDOW_MS) return
        heartRetried = true
        main.postDelayed(retryHeartRunnable, START_RETRY_DELAY_MS)
    }

    private fun handleNotification(bytes: ByteArray) {
        Protocol.parseBattery(bytes)?.let { battery ->
            log("battery level=${battery.level} charging=${battery.charging}")
            runOnUiThread {
                batteryView.text = if (battery.charging) {
                    getString(R.string.battery_charging, battery.level)
                } else {
                    getString(R.string.battery_value, battery.level)
                }
            }
            if (!heartStarted) {
                heartStarted = true
                runOnUiThread { heartView.text = getString(R.string.heart_rate_measuring) }
                sendHeartStart()
                enqueue { readFirmware() }
            }
            return
        }
        // only realtime_start is checked: this sample sends no keep-alive, so none can be answered
        if (Protocol.isErrorAnswerToRealtime(bytes)) {
            logError("error answer to the live start")
            retryHeartStartOnce()
            return
        }
        Protocol.parseRealtime(bytes)?.let { rt ->
            if (rt.dataType != Protocol.DATA_TYPE_HEART_RATE) return
            if (rt.error != 0) {
                logError("heart rate error_code=${rt.error}")
            } else if (rt.value > 0) { // 0 means no reading yet
                log("heart_rate bpm=${rt.value}")
                runOnUiThread { heartView.text = getString(R.string.heart_rate_value, rt.value) }
            }
            return
        }
        logError("unexpected packet of ${bytes.size} bytes")
    }

    companion object {
        private const val TAG = "MOQ1Sample"
        private const val REQUEST_PERMISSIONS = 1
        private const val SCAN_TIMEOUT_MS = 20_000L
        private const val START_RETRY_DELAY_MS = 2_000L
        private const val START_RETRY_WINDOW_MS = 5_000L
    }
}
