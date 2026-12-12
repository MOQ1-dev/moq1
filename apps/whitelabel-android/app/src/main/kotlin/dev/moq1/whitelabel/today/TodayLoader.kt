package dev.moq1.whitelabel.today

import dev.moq1.whitelabel.config.DeviceCapabilities
import dev.moq1.whitelabel.device.DeviceClient
import dev.moq1.whitelabel.device.SamplesDay
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.withTimeout

/**
 * reads the week for the today screen, one card at a time and one request at a time (the protocol
 * allows one), each card with its own timeout. a card that fails is reported on that card and the
 * next one is still read: nothing here throws except a cancellation.
 */
class TodayLoader(
    /** how long one card's read may take in all (several requests for the heart card). */
    private val cardTimeoutMs: Long = 60_000,
    private val log: (String) -> Unit = {},
) {
    /**
     * reads every card the device supports. [report] is called as each card starts and ends, with the
     * data gathered so far; the last call carries all of it.
     */
    suspend fun read(
        client: DeviceClient,
        caps: DeviceCapabilities,
        report: (CardId, CardLoad, TodayData) -> Unit,
    ): TodayData {
        var data = TodayData()

        suspend fun step(card: CardId, needs: String, run: suspend (TodayData) -> TodayData) {
            if (!caps.has(needs)) return
            report(card, CardLoad(LoadStatus.LOADING), data)
            try {
                data = withTimeout(cardTimeoutMs) { run(data) }
                report(card, CardLoad(LoadStatus.DONE), data)
            } catch (e: CancellationException) {
                // a timeout is a failed read of this card; a cancelled read (the screen or link is gone) stops here
                if (e !is kotlinx.coroutines.TimeoutCancellationException) throw e
                log("${card.id} not read: no answer in ${cardTimeoutMs / 1000} s")
                report(card, CardLoad(LoadStatus.FAILED, "timeout"), data)
            } catch (e: Exception) {
                log("${card.id} not read: ${e.message}")
                report(card, CardLoad(LoadStatus.FAILED, e.message ?: "failed"), data)
            }
        }

        step(CardId.ACTIVITY, "steps_history") { it.copy(activity = client.activityHistory(TodayLogic.DAYS)) }
        step(CardId.SLEEP, "sleep_history") { it.copy(nights = client.sleepNights(TodayLogic.DAYS)) }
        step(CardId.HEART, "heart_rate_history") { d ->
            val heart = days { client.heartRateSamples(it) }
            // the HRV log only feeds the recovery score: without it the heart card is still good
            val hrv = if (caps.has("hrv_history")) {
                try {
                    days { client.hrvSamples(it) }
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    log("hrv not read: ${e.message}")
                    emptyList()
                }
            } else {
                emptyList()
            }
            d.copy(heart = heart, hrv = hrv)
        }
        step(CardId.SPO2, "spo2_history") { it.copy(spo2 = client.spo2History(TodayLogic.DAYS)) }
        step(CardId.TEMPERATURE, "temperature") { it.copy(temperature = client.temperatureHistory(TodayLogic.DAYS)) }
        return data
    }

    /** one request per day, newest first; days with nothing are left out; a failure with nothing read yet is thrown. */
    private suspend fun days(one: suspend (Int) -> SamplesDay?): List<SamplesDay> {
        val out = ArrayList<SamplesDay>()
        var answered = false
        for (offset in 0 until TodayLogic.DAYS) {
            try {
                one(offset)?.let { out += it }
                answered = true
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (!answered) throw e
                log("a log stopped at day $offset: ${e.message}")
                break
            }
        }
        return out
    }
}
