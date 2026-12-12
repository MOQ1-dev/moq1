package dev.moq1.whitelabel.ui

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.moq1.sdk.analytics.ScoreResult
import dev.moq1.sdk.analytics.ScoreStrings
import dev.moq1.whitelabel.LiveText
import dev.moq1.whitelabel.PrefsState
import dev.moq1.whitelabel.R
import dev.moq1.whitelabel.UiState
import dev.moq1.whitelabel.config.ResolvedConfig
import dev.moq1.whitelabel.device.Phase
import dev.moq1.whitelabel.device.Source
import dev.moq1.whitelabel.formatElapsed
import dev.moq1.whitelabel.formatMinutes
import dev.moq1.whitelabel.isSimulated
import dev.moq1.whitelabel.theme.LocalPageBrush
import dev.moq1.whitelabel.theme.MoqTheme
import dev.moq1.whitelabel.today.Alert
import dev.moq1.whitelabel.today.CardId
import dev.moq1.whitelabel.today.CardLoad
import dev.moq1.whitelabel.today.CardOrder
import dev.moq1.whitelabel.today.GoalLogic
import dev.moq1.whitelabel.today.LoadStatus
import dev.moq1.whitelabel.today.Sparkline
import dev.moq1.whitelabel.today.TodayLogic
import dev.moq1.whitelabel.today.TodayUi
import dev.moq1.whitelabel.today.textRes
import kotlin.math.max

/** what the today screen can do; the screen holds no logic of its own beyond how things look. */
class TodayActions(
    val onRequestReal: () -> Unit,
    val onBackToTwin: () -> Unit,
    val onSwitchDevice: () -> Unit,
    val onPick: (String) -> Unit,
    val onClosePicker: () -> Unit,
    val onToggleAllDevices: () -> Unit,
    val onNoticeContinue: () -> Unit,
    val onNoticeCancel: () -> Unit,
    val onOpenSystemSettings: () -> Unit,
    val onRead: () -> Unit,
    val onMoveCard: (CardId, Int) -> Unit,
    val onStartWorkout: () -> Unit,
    val onStopWorkout: () -> Unit,
    val onDismissExpect: () -> Unit,
    val onOpen: (Route) -> Unit,
    val onOpenMeasures: () -> Unit,
)

/** the language the score strings are asked in: the config's, with `pt` meaning brazilian portuguese. */
private fun scoreLanguage(config: ResolvedConfig): String = if (config.language == "pt") "pt-BR" else config.language

private fun LazyGridScope.full(key: Any? = null, content: @Composable () -> Unit) {
    item(key = key, span = { GridItemSpan(maxLineSpan) }) { content() }
}

/**
 * the home screen. one column on a phone, two on a wide window (a tablet, or a phone on its side):
 * the picker, alerts, scores and the live heart rate span the width, the cards flow in two columns.
 */
@Composable
fun TodayScreen(
    ui: UiState,
    today: TodayUi,
    prefs: PrefsState,
    alerts: List<Alert>,
    config: ResolvedConfig,
    actions: TodayActions,
) {
    val brush = LocalPageBrush.current
    val page = if (brush != null) Modifier.background(brush) else Modifier.background(MaterialTheme.colorScheme.background)
    var editing by rememberSaveable { mutableStateOf(false) }
    val real = ui.link.source == Source.REAL_DEVICE
    val visible = CardOrder.visible(prefs.order, ui.caps, "workouts" in ui.gated.enabled)
    Box(Modifier.fillMaxSize().then(page).safeDrawingPadding()) {
        Column(Modifier.fillMaxSize()) {
            TopBar(ui, config, actions.onRequestReal, actions.onBackToTwin, actions.onSwitchDevice)
            BoxWithConstraints(Modifier.fillMaxSize()) {
                val columns = if (maxWidth >= WIDE_DP.dp) 2 else 1
                LazyVerticalGrid(
                    columns = GridCells.Fixed(columns),
                    modifier = Modifier.fillMaxSize().testTag("today-grid"),
                    contentPadding = PaddingValues(16.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    // the picker, the permission notice and the status come first: choosing a device is what the app waits for
                    ui.picker?.let { picker -> full("picker") { PickerCard(picker, actions.onPick, actions.onToggleAllDevices, actions.onClosePicker) } }
                    if (ui.showNotice) full("notice") { NoticeCard(ui, actions.onNoticeContinue, actions.onNoticeCancel) }
                    full("status") { StatusBlock(ui, config, actions.onOpenSystemSettings) }
                    if (alerts.isNotEmpty()) full("alerts") { AlertsStrip(alerts) }
                    if (!prefs.onboardingSeen) full("expect") { ExpectCard(actions) }
                    full("scores") { ScoresCard(ui, today, config) }
                    if (ui.caps.has("live_heart_rate") && ("live" in ui.gated.enabled || "workouts" in ui.gated.enabled)) {
                        full("live") { LiveHeartCard(ui) }
                    }
                    if (real && !today.requested) full("read") { ReadCard(onRead = actions.onRead) }
                    if (today.requested && !today.reading) {
                        full("reread") {
                            TextButton(onClick = actions.onRead, modifier = Modifier.heightIn(min = 48.dp).testTag("today-read-again")) {
                                Text(stringResource(R.string.today_read_again))
                            }
                        }
                    }
                    full("edit") {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text(stringResource(R.string.cards_title), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                            TextButton(onClick = { editing = !editing }, modifier = Modifier.heightIn(min = 48.dp).testTag("cards-edit")) {
                                Text(stringResource(if (editing) R.string.cards_done else R.string.cards_edit))
                            }
                        }
                    }
                    for ((index, card) in visible.withIndex()) {
                        item(key = card.id) {
                            DayCard(
                                card = card,
                                ui = ui,
                                today = today,
                                prefs = prefs,
                                config = config,
                                editing = editing,
                                first = index == 0,
                                last = index == visible.lastIndex,
                                actions = actions,
                            )
                        }
                    }
                    full("more") { MoreCard(actions) }
                    full("about") { AboutCard(config) }
                }
            }
        }
    }
}

/** the window width, in dp, from which the cards go into two columns. */
private const val WIDE_DP = 600

// --- alerts

@Composable
private fun AlertsStrip(alerts: List<Alert>) {
    Column(Modifier.fillMaxWidth().testTag("alerts-strip"), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (alert in alerts) {
            val text = if (alert.value != null) stringResource(alert.textRes(), alert.value) else stringResource(alert.textRes())
            Surface(
                color = MoqTheme.colors.warning.copy(alpha = 0.14f),
                shape = MaterialTheme.shapes.medium,
                modifier = Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
            ) {
                Row(Modifier.padding(horizontal = 14.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Box(Modifier.size(24.dp).background(MoqTheme.colors.warning, CircleShape), contentAlignment = Alignment.Center) {
                        Text("!", color = MoqTheme.colors.onBrand, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    }
                    Text(text, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                }
            }
        }
    }
}

// --- scores

@Composable
private fun ScoresCard(ui: UiState, today: TodayUi, config: ResolvedConfig) {
    val lang = scoreLanguage(config)
    val scores = today.scores
    SectionCard(stringResource(R.string.scores_title)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.Top) {
            ScoreRing("recovery", scores?.recovery, lang, Modifier.weight(1f))
            ScoreRing("effort", scores?.effort, lang, Modifier.weight(1f))
            ScoreRing("rest", scores?.rest, lang, Modifier.weight(1f))
        }
        when {
            today.reading && scores == null -> Muted(stringResource(R.string.today_reading))
            scores == null && ui.link.source == Source.REAL_DEVICE -> Muted(stringResource(R.string.scores_none_real))
            scores == null -> Muted(stringResource(R.string.scores_none))
            else -> Muted(stringResource(R.string.scores_maxhr, config.maxHr))
        }
        Text(
            ScoreStrings.get(lang, "estimate") ?: "estimate, not medical",
            Modifier.testTag("scores-estimate"),
            style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.SemiBold,
        )
        Muted(ScoreStrings.get(lang, "disclaimer") ?: "")
    }
}

@Composable
private fun ScoreRing(key: String, score: ScoreResult?, lang: String, modifier: Modifier) {
    val name = ScoreStrings.get(lang, key) ?: key
    val value = score?.value
    val notPossible = ScoreStrings.get(lang, "not_possible") ?: ""
    val tierLabel = score?.tier?.let { ScoreStrings.get(lang, "tier.$it") }
    val description = when {
        score == null -> stringResource(R.string.score_description_none, name, stringResource(R.string.today_not_read))
        value != null -> stringResource(R.string.score_description, name, value, tierLabel ?: "")
        else -> stringResource(R.string.score_description_none, name, notPossible)
    }
    val sweep by animateFloatAsState(targetValue = (value ?: 0) / 100f * 360f, label = "ring")
    val track = MoqTheme.colors.border
    val color = MaterialTheme.colorScheme.primary
    Column(modifier.clearAndSetSemantics { contentDescription = description }.testTag("score-$key"), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(96.dp), contentAlignment = Alignment.Center) {
            Canvas(Modifier.fillMaxSize().padding(4.dp)) {
                val stroke = 10.dp.toPx()
                val arcSize = Size(size.width - stroke, size.height - stroke)
                val topLeft = Offset(stroke / 2, stroke / 2)
                if (value == null) {
                    // no number: a dashed ring, so it never looks like a score of zero
                    drawArc(
                        color = track,
                        startAngle = -90f,
                        sweepAngle = 360f,
                        useCenter = false,
                        topLeft = topLeft,
                        size = arcSize,
                        style = Stroke(width = stroke, pathEffect = PathEffect.dashPathEffect(floatArrayOf(12f, 14f))),
                    )
                } else {
                    drawArc(color = track, startAngle = -90f, sweepAngle = 360f, useCenter = false, topLeft = topLeft, size = arcSize, style = Stroke(width = stroke))
                    drawArc(
                        color = color,
                        startAngle = -90f,
                        sweepAngle = sweep,
                        useCenter = false,
                        topLeft = topLeft,
                        size = arcSize,
                        style = Stroke(width = stroke, cap = StrokeCap.Round),
                    )
                }
            }
            Text(value?.toString() ?: "–", fontSize = 28.sp, fontWeight = FontWeight.Bold, color = if (value == null) MoqTheme.colors.muted else MaterialTheme.colorScheme.onSurface)
        }
        Text(name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(4.dp))
        when {
            score == null -> Text(stringResource(R.string.today_not_read), style = MaterialTheme.typography.bodySmall, color = MoqTheme.colors.muted)
            value != null -> TierPill(score.tier ?: "calibrating", lang)
            else -> {
                Text(notPossible, style = MaterialTheme.typography.bodySmall, color = MoqTheme.colors.muted, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                Text(stringResource(reasonRes(score.notPossible)), style = MaterialTheme.typography.bodySmall, color = MoqTheme.colors.muted, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            }
        }
    }
}

/** the short reason a score is not possible, by the SDK's reason code. */
private fun reasonRes(code: String?): Int = when (code) {
    "no_sleep" -> R.string.score_reason_no_sleep
    "no_hrv" -> R.string.score_reason_no_hrv
    "no_baseline" -> R.string.score_reason_no_baseline
    "no_heart_rate" -> R.string.score_reason_no_heart_rate
    "no_resting_hr" -> R.string.score_reason_no_resting_hr
    else -> R.string.score_reason_other
}

@Composable
private fun TierPill(tier: String, lang: String) {
    val dot = when (tier) {
        "solid" -> MoqTheme.colors.success
        "building" -> MoqTheme.colors.accent
        else -> MoqTheme.colors.warning
    }
    Surface(color = MoqTheme.colors.surface2, shape = RoundedCornerShape(50)) {
        Row(Modifier.padding(horizontal = 10.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Box(Modifier.size(8.dp).background(dot, CircleShape))
            Text(ScoreStrings.get(lang, "tier.$tier") ?: tier, style = MaterialTheme.typography.labelMedium)
        }
    }
}

// --- the live heart rate, the same flow and texts as the details screen

@Composable
private fun LiveHeartCard(ui: UiState) {
    val r = ui.readings
    SectionCard(stringResource(R.string.live_heart_rate)) {
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val waiting = r.heartRate == null || r.heartRate <= 0
            val shown = LiveText.heartRate(r.heartRate, ui.link.phase == Phase.CONNECTED, stringResource(R.string.live_measuring_about))
            Text(
                shown,
                Modifier.testTag("live-hr"),
                fontSize = if (waiting && shown != "--") 20.sp else 48.sp,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.primary,
            )
            if (!waiting) Text(stringResource(R.string.live_bpm), Modifier.padding(bottom = 8.dp))
        }
        Muted(stringResource(if (r.heartRate == null) R.string.live_waiting else R.string.live_heart_rate))
        if (r.notWorn == true) Text(stringResource(R.string.today_live_not_worn), color = MoqTheme.colors.warning, style = MaterialTheme.typography.bodyMedium)
        if (ui.isSimulated()) Muted(stringResource(R.string.live_simulated))
        UncheckedNote(ui, ui.caps, "live_heart_rate")
    }
}

@Composable
private fun ReadCard(onRead: () -> Unit) {
    SectionCard(stringResource(R.string.today_title)) {
        Muted(stringResource(R.string.today_read_hint))
        Button(onClick = onRead, modifier = Modifier.heightIn(min = 48.dp).testTag("today-read")) {
            Text(stringResource(R.string.today_read_button))
        }
    }
}

// --- the cards

@Composable
private fun DayCard(
    card: CardId,
    ui: UiState,
    today: TodayUi,
    prefs: PrefsState,
    config: ResolvedConfig,
    editing: Boolean,
    first: Boolean,
    last: Boolean,
    actions: TodayActions,
) {
    val title = cardTitle(card)
    val load = today.load(card)
    val verified = CardOrder.verified(card, ui.caps)
    // workouts keep no history, so they have no read of their own: always shown
    val body = card == CardId.WORKOUTS
    Card(
        Modifier.fillMaxWidth().testTag("card-${card.id}"),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(title, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                if (editing) {
                    val up = stringResource(R.string.card_move_up, title)
                    val down = stringResource(R.string.card_move_down, title)
                    TextButton(
                        onClick = { actions.onMoveCard(card, -1) },
                        enabled = !first,
                        modifier = Modifier.heightIn(min = 48.dp).width(48.dp).testTag("card-up-${card.id}").semantics { contentDescription = up },
                    ) { Text("↑", fontSize = 20.sp) }
                    TextButton(
                        onClick = { actions.onMoveCard(card, 1) },
                        enabled = !last,
                        modifier = Modifier.heightIn(min = 48.dp).width(48.dp).testTag("card-down-${card.id}").semantics { contentDescription = down },
                    ) { Text("↓", fontSize = 20.sp) }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Pill(stringResource(if (verified) R.string.card_verified else R.string.card_unchecked))
                if (card == CardId.TEMPERATURE || card == CardId.SPO2) Pill(stringResource(R.string.measures_tag_estimate))
            }
            when {
                body -> WorkoutsBody(ui, config, actions)
                load.status == LoadStatus.FAILED -> {
                    Text(stringResource(R.string.card_failed), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
                    OutlinedButton(onClick = actions.onRead, modifier = Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.card_retry)) }
                }
                load.status == LoadStatus.LOADING -> Muted(stringResource(R.string.measures_reading))
                load.status == LoadStatus.IDLE -> Muted(stringResource(R.string.card_not_read))
                else -> CardBody(card, ui, today, prefs, config)
            }
        }
    }
}

@Composable
private fun cardTitle(card: CardId): String = stringResource(
    when (card) {
        CardId.ACTIVITY -> R.string.card_activity
        CardId.SLEEP -> R.string.module_sleep
        CardId.HEART -> R.string.card_heart
        CardId.WORKOUTS -> R.string.module_workouts
        CardId.TEMPERATURE -> R.string.measure_name_temperature
        CardId.SPO2 -> R.string.measure_name_spo2
    },
)

@Composable
private fun CardBody(card: CardId, ui: UiState, today: TodayUi, prefs: PrefsState, config: ResolvedConfig) {
    val data = today.data
    val goals = prefs.goals
    when (card) {
        CardId.ACTIVITY -> {
            val day = data.activity.firstOrNull { it.dayOffset == 0 }
            val steps = day?.steps ?: ui.readings.steps
            if (steps == null) {
                Muted(stringResource(R.string.card_no_data))
            } else {
                Text(stringResource(R.string.activity_steps_of, steps, goals.steps), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                GoalBar(GoalLogic.progress(steps, goals.steps))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    val meters = day?.distanceM ?: ui.readings.distanceM
                    Metric(distanceText(meters, config.units), stringResource(R.string.activity_distance_goal, distanceText(goals.distanceM, config.units)))
                    if (day?.calories != null) Metric(day.calories.toString(), stringResource(R.string.activity_calories_goal, goals.calories))
                    if (day != null) Metric("${TodayLogic.exerciseMinutes(day)}", stringResource(R.string.activity_exercise_goal, goals.exerciseMin))
                }
                if (day?.calories != null) Muted(stringResource(R.string.activity_calories_note))
                if (day != null) Muted(stringResource(R.string.activity_exercise_note))
            }
            Trend(TodayLogic.stepsWeek(data), stringResource(R.string.card_activity))
        }
        CardId.SLEEP -> {
            val night = data.nights.firstOrNull { it.dayOffset == 0 }
            if (night == null) {
                Muted(stringResource(R.string.sleep_none))
            } else {
                Text(stringResource(R.string.sleep_of_goal, formatMinutes(night.totalMin), formatMinutes(goals.sleepMin)), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                GoalBar(GoalLogic.progress(night.totalMin, goals.sleepMin))
                StageBar(night.deepMin, night.lightMin, night.remMin, night.awakeMin)
            }
            Trend(TodayLogic.sleepWeek(data), stringResource(R.string.module_sleep))
        }
        CardId.HEART -> {
            val resting = data.heart.firstOrNull { it.dayOffset == 0 }?.let(TodayLogic::restingHr)
            if (resting == null) {
                Muted(stringResource(R.string.card_no_data))
            } else {
                Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(Math.round(resting).toString(), fontSize = 40.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                    Text(stringResource(R.string.live_bpm), Modifier.padding(bottom = 6.dp))
                }
                Muted(stringResource(R.string.heart_resting_note))
            }
            Trend(TodayLogic.restingWeek(data), stringResource(R.string.card_heart))
        }
        CardId.TEMPERATURE -> {
            val t = data.temperature.firstOrNull { it.dayOffset == 0 } ?: data.temperature.firstOrNull()
            if (t == null) {
                Muted(stringResource(R.string.card_no_data))
            } else {
                Text("%.1f °C".format(t.meanC), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Muted(stringResource(R.string.temperature_note))
            }
            Trend(TodayLogic.temperatureWeek(data), stringResource(R.string.measure_name_temperature))
        }
        CardId.SPO2 -> {
            val s = data.spo2.firstOrNull { it.dayOffset == 0 } ?: data.spo2.firstOrNull()
            if (s == null) {
                Muted(stringResource(R.string.card_no_data))
            } else {
                Text(stringResource(R.string.spo2_range, s.low, s.high), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Muted(stringResource(R.string.spo2_note))
            }
            Trend(TodayLogic.spo2Week(data), stringResource(R.string.measure_name_spo2))
        }
        CardId.WORKOUTS -> Unit
    }
}

@Composable
private fun WorkoutsBody(ui: UiState, config: ResolvedConfig, actions: TodayActions) {
    val w = ui.workout
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Button(onClick = if (w.running) actions.onStopWorkout else actions.onStartWorkout, modifier = Modifier.heightIn(min = 48.dp)) {
            Text(stringResource(if (w.running) R.string.workout_stop else R.string.workout_start))
        }
        if (w.running) Text(stringResource(R.string.workout_elapsed, formatElapsed(w.elapsedSec)), fontWeight = FontWeight.SemiBold)
    }
    val zone = w.zone
    if (!w.running && w.elapsedSec == 0) {
        Muted(stringResource(R.string.workout_idle))
    } else if (zone != null) {
        Text(
            if (zone == 0) stringResource(R.string.workout_below) else stringResource(R.string.workout_zone, zone),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.primary,
        )
    }
    Muted(stringResource(R.string.workout_max, config.maxHr))
    Muted(stringResource(R.string.workouts_not_stored))
}

// --- small drawing pieces

@Composable
private fun Pill(text: String) {
    Surface(color = MoqTheme.colors.surface2, shape = RoundedCornerShape(50)) {
        Text(text, Modifier.padding(horizontal = 10.dp, vertical = 4.dp), style = MaterialTheme.typography.labelMedium)
    }
}

@Composable
private fun GoalBar(progress: Float) {
    LinearProgressIndicator(
        progress = { progress },
        modifier = Modifier.fillMaxWidth().height(8.dp),
        color = MaterialTheme.colorScheme.primary,
        trackColor = MoqTheme.colors.surface2,
        strokeCap = StrokeCap.Round,
        gapSize = 0.dp,
        drawStopIndicator = {},
    )
}

/** deep, light, REM and awake minutes as one bar, widest stage widest. */
@Composable
private fun StageBar(deep: Int, light: Int, rem: Int, awake: Int) {
    val description = stringResource(R.string.sleep_stage_bar_description, formatMinutes(deep), formatMinutes(light), formatMinutes(rem), formatMinutes(awake))
    val colors = listOf(
        MaterialTheme.colorScheme.primary,
        MaterialTheme.colorScheme.primary.copy(alpha = 0.45f),
        MoqTheme.colors.accent,
        MoqTheme.colors.warning,
    )
    val parts = listOf(deep, light, rem, awake)
    Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.clearAndSetSemantics { contentDescription = description }) {
        Row(Modifier.fillMaxWidth().height(14.dp), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            for ((i, minutes) in parts.withIndex()) {
                if (minutes > 0) Box(Modifier.weight(minutes.toFloat()).fillMaxSize().background(colors[i], RoundedCornerShape(4.dp)))
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            val labels = listOf(R.string.sleep_deep, R.string.sleep_light, R.string.sleep_rem, R.string.sleep_awake)
            for ((i, label) in labels.withIndex()) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Box(Modifier.size(8.dp).background(colors[i], CircleShape))
                    Text(stringResource(label), style = MaterialTheme.typography.labelSmall, color = MoqTheme.colors.muted)
                }
            }
        }
    }
}

/** the 7-day trend of a card: a small line with a dot on each day that has a value. */
@Composable
private fun Trend(values: List<Double?>, name: String) {
    val description = stringResource(R.string.card_week_description, name)
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        SparkLine(values, MaterialTheme.colorScheme.primary, Modifier.fillMaxWidth().height(40.dp).clearAndSetSemantics { contentDescription = description })
        Text(stringResource(R.string.card_week), style = MaterialTheme.typography.labelSmall, color = MoqTheme.colors.muted)
    }
}

@Composable
fun SparkLine(values: List<Double?>, color: Color, modifier: Modifier = Modifier) {
    val heights = Sparkline.normalize(values)
    val baseline = MoqTheme.colors.border
    Canvas(modifier) {
        val pad = 6.dp.toPx()
        val w = size.width - 2 * pad
        val h = size.height - 2 * pad
        val n = max(heights.size - 1, 1)
        fun point(i: Int, v: Float) = Offset(pad + w * i / n, pad + h * (1f - v))
        if (!Sparkline.hasLine(values)) {
            // fewer than two days: only a faint baseline, never a made-up line
            drawLine(baseline, Offset(pad, size.height / 2), Offset(size.width - pad, size.height / 2), strokeWidth = 2.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(10f, 10f)))
        }
        val path = Path()
        var open = false
        for ((i, v) in heights.withIndex()) {
            if (v == null) {
                open = false
                continue
            }
            val p = point(i, v)
            if (open) path.lineTo(p.x, p.y) else path.moveTo(p.x, p.y)
            open = true
        }
        drawPath(path, color, style = Stroke(width = 2.5.dp.toPx(), cap = StrokeCap.Round))
        val lastIndex = heights.indexOfLast { it != null }
        for ((i, v) in heights.withIndex()) {
            if (v == null) continue
            drawCircle(color, radius = if (i == lastIndex) 4.5.dp.toPx() else 2.5.dp.toPx(), center = point(i, v))
        }
    }
}

// --- more, and what to expect

@Composable
private fun MoreCard(actions: TodayActions) {
    SectionCard(stringResource(R.string.more_title)) {
        val buttons = listOf(
            R.string.today_details to { actions.onOpen(Route.DETAILS) },
            R.string.measures_open to actions.onOpenMeasures,
            R.string.capabilities_title to { actions.onOpen(Route.CAPABILITIES) },
            R.string.settings_title to { actions.onOpen(Route.SETTINGS) },
        )
        for ((label, click) in buttons) {
            OutlinedButton(onClick = click, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("more-$label")) { Text(stringResource(label)) }
        }
    }
}

@Composable
private fun ExpectCard(actions: TodayActions) {
    SectionCard(stringResource(R.string.expect_title)) {
        ExpectBody()
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = actions.onDismissExpect, modifier = Modifier.heightIn(min = 48.dp).testTag("expect-got-it")) { Text(stringResource(R.string.expect_got_it)) }
            OutlinedButton(onClick = { actions.onOpen(Route.CAPABILITIES) }, modifier = Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.expect_capabilities)) }
        }
    }
}

/** the three things to expect, in the card and in the screen it can be reopened as. */
@Composable
internal fun ExpectBody() {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(stringResource(R.string.expect_live), style = MaterialTheme.typography.bodyMedium)
        Text(stringResource(R.string.expect_scores), style = MaterialTheme.typography.bodyMedium)
        Text(stringResource(R.string.expect_device), style = MaterialTheme.typography.bodyMedium)
        Muted(stringResource(R.string.expect_estimate))
    }
}
