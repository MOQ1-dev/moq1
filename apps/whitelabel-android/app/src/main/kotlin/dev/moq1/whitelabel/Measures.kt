package dev.moq1.whitelabel

import dev.moq1.sdk.Measure
import dev.moq1.whitelabel.device.DeviceClient
import dev.moq1.whitelabel.device.MeasureValue
import kotlinx.coroutines.CancellationException

/**
 * which measures the measurements screen lists. [supported] is the set of support flags the
 * device's set_time answer set (null until it arrived: nothing is hidden then). a measure is
 * hidden when its support flag is known and was not set; medical and sensitive ones are hidden
 * unless [medical] (the config's `medicalMeasures`) is on.
 */
fun visibleMeasures(all: List<Measure>, supported: Set<String>?, medical: Boolean): List<Measure> =
    all.filter { m ->
        val flagged = m.supportFlag?.let { supported == null || it in supported } ?: true
        val allowed = medical || !(m.tags.medical || m.tags.sensitive)
        flagged && allowed
    }

/** one row of the screen. [enabled] is null until the device answered a read. */
data class MeasureRow(
    val measure: Measure,
    val enabled: Boolean? = null,
    val intervalMin: Int? = null,
    /** a read or write is under way. */
    val busy: Boolean = false,
    /** the last read or write did not work. */
    val failed: Boolean = false,
)

data class MeasuresUi(
    val rows: List<MeasureRow> = emptyList(),
    /** the visitor's "try on a real device" switch; off whenever the screen opens. */
    val tryReal: Boolean = false,
    /** the device is a real one (not the twin and not the offline demo). */
    val real: Boolean = false,
) {
    /** writes go to the twin freely; to a real device only after the switch. */
    val writesAllowed: Boolean get() = !real || tryReal

    /** true when a row carries the estimate tag: the disclaimer shows above the rows. */
    val showsEstimates: Boolean get() = rows.any { it.measure.tags.estimate }
}

/**
 * the read and write logic of the screen, over a [DeviceClient]. it holds no state: it turns one
 * row into the next, so a test can drive it with a fake link. nothing is stored; the menstruation
 * row only switches the device's own setting.
 */
object MeasuresLogic {
    /** the rows for a device: filtered, nothing read yet. */
    fun rows(all: List<Measure>, supported: Set<String>?, medical: Boolean): List<MeasureRow> =
        visibleMeasures(all, supported, medical).map { MeasureRow(it) }

    /** reads the row's setting; a row without settings is returned as it is (no bytes are known). */
    suspend fun read(client: DeviceClient, row: MeasureRow): MeasureRow {
        val settings = row.measure.settings ?: return row
        return try {
            val v: MeasureValue = client.readMeasure(settings)
            row.copy(enabled = v.enabled, intervalMin = v.intervalMin ?: row.intervalMin, busy = false, failed = false)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            row.copy(busy = false, failed = true)
        }
    }

    /**
     * writes the setting and reads it back; the row shows what the device says, not what was asked.
     * the interval is the one given, else the one last read, else the first choice.
     */
    suspend fun write(client: DeviceClient, row: MeasureRow, on: Boolean, intervalMin: Int? = null): MeasureRow {
        val settings = row.measure.settings ?: return row
        val interval = if (settings.intervalField == null) null else intervalMin ?: row.intervalMin ?: settings.intervalChoices?.firstOrNull()
        try {
            client.writeMeasure(settings, on, interval)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            return row.copy(busy = false, failed = true)
        }
        return read(client, row)
    }
}
