package dev.moq1.whitelabel.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.clickable
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import dev.moq1.whitelabel.EmptyHint
import dev.moq1.whitelabel.LiveText
import dev.moq1.whitelabel.PickerUi
import dev.moq1.whitelabel.emptyHint
import dev.moq1.whitelabel.device.Held
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.moq1.whitelabel.AppViewModel
import dev.moq1.whitelabel.Status
import dev.moq1.whitelabel.UiState
import dev.moq1.whitelabel.R
import dev.moq1.whitelabel.Zones
import dev.moq1.whitelabel.config.DeviceCapabilities
import dev.moq1.whitelabel.config.ResolvedConfig
import dev.moq1.whitelabel.config.Units
import dev.moq1.whitelabel.device.DayValue
import dev.moq1.whitelabel.device.Phase
import dev.moq1.whitelabel.device.Source
import dev.moq1.whitelabel.formatElapsed
import dev.moq1.whitelabel.formatMinutes
import dev.moq1.whitelabel.isSimulated
import dev.moq1.whitelabel.theme.LocalPageBrush
import dev.moq1.whitelabel.theme.MoqTheme

/** the screens of the app: today is the home; the others are reached from it and go back to it. */
enum class Route { TODAY, DETAILS, SETTINGS, CAPABILITIES, EXPECT }

/**
 * the app: the today screen is home (first after connecting). from it: all details (the screens the
 * app had before, unchanged), settings, what this device can measure, what to expect and the
 * measurements screen. back always returns to today.
 */
@Composable
fun AppScreen(
    vm: AppViewModel,
    onRequestPermission: () -> Unit,
    onOpenSettings: () -> Unit,
    onExport: () -> Unit,
    /** the notifications switch: the activity asks android for the permission first when it is needed. */
    onNotificationsToggle: (Boolean) -> Unit,
) {
    val ui by vm.ui.collectAsStateWithLifecycle()
    val today by vm.todayUi.collectAsStateWithLifecycle()
    val prefs by vm.prefsState.collectAsStateWithLifecycle()
    val alerts by vm.alerts.collectAsStateWithLifecycle()
    var route by rememberSaveable { mutableStateOf(Route.TODAY) }
    var measuresOpen by remember { mutableStateOf(false) }
    if (measuresOpen) {
        // the measurements screen replaces the main one; closing it returns to it unchanged
        MeasuresRoute(vm, onClose = { measuresOpen = false; vm.closeMeasures() })
        return
    }
    BackHandler(enabled = route != Route.TODAY) { route = Route.TODAY }
    when (route) {
        Route.TODAY -> TodayScreen(
            ui = ui,
            today = today,
            prefs = prefs,
            alerts = alerts,
            config = vm.config,
            actions = TodayActions(
                onRequestReal = vm::requestReal,
                onBackToTwin = vm::backToTwin,
                onSwitchDevice = vm::switchDevice,
                onPick = vm::pick,
                onClosePicker = vm::closePicker,
                onToggleAllDevices = vm::toggleEveryDevice,
                onNoticeContinue = {
                    vm.dismissNotice()
                    onRequestPermission()
                },
                onNoticeCancel = vm::dismissNotice,
                onOpenSystemSettings = onOpenSettings,
                onRead = vm::readToday,
                onMoveCard = vm::moveCard,
                onStartWorkout = vm::startWorkout,
                onStopWorkout = vm::stopWorkout,
                onDismissExpect = vm::markOnboardingSeen,
                onOpen = { route = it },
                onOpenMeasures = { measuresOpen = true; vm.openMeasures() },
            ),
        )
        Route.DETAILS -> AppContent(
            ui = ui,
            config = vm.config,
            caps = ui.caps,
            onRequestReal = vm::requestReal,
            onBackToTwin = vm::backToTwin,
            onSwitchDevice = vm::switchDevice,
            onPick = vm::pick,
            onClosePicker = vm::closePicker,
            onToggleAllDevices = vm::toggleEveryDevice,
            onNoticeContinue = {
                vm.dismissNotice()
                onRequestPermission()
            },
            onNoticeCancel = vm::dismissNotice,
            onStartWorkout = vm::startWorkout,
            onStopWorkout = vm::stopWorkout,
            onRefreshSleep = vm::refreshSleep,
            onOpenSettings = onOpenSettings,
            onExport = onExport,
            onOpenMeasures = { measuresOpen = true; vm.openMeasures() },
            onBack = { route = Route.TODAY },
        )
        Route.SETTINGS -> SettingsScreen(
            prefs = prefs,
            config = vm.config,
            onBack = { route = Route.TODAY },
            onStepGoal = vm::stepGoal,
            onResetGoals = vm::resetGoals,
            onStepLowBattery = vm::stepLowBattery,
            onStepNoDataHours = vm::stepNoDataHours,
            onNotificationsToggle = onNotificationsToggle,
            onResetOrder = vm::resetCardOrder,
            onOpen = { route = it },
        )
        Route.CAPABILITIES -> CapabilitiesScreen(device = ui.device, config = vm.config, onBack = { route = Route.TODAY })
        Route.EXPECT -> ExpectScreen(
            onBack = {
                vm.markOnboardingSeen()
                route = Route.TODAY
            },
            onOpenCapabilities = { route = Route.CAPABILITIES },
        )
    }
}

@Composable
fun AppContent(
    ui: UiState,
    config: ResolvedConfig,
    caps: DeviceCapabilities,
    onRequestReal: () -> Unit,
    onBackToTwin: () -> Unit,
    onSwitchDevice: () -> Unit,
    onPick: (String) -> Unit,
    onClosePicker: () -> Unit,
    onToggleAllDevices: () -> Unit,
    onNoticeContinue: () -> Unit,
    onNoticeCancel: () -> Unit,
    onStartWorkout: () -> Unit,
    onStopWorkout: () -> Unit,
    onRefreshSleep: () -> Unit,
    onOpenSettings: () -> Unit,
    onExport: () -> Unit,
    onOpenMeasures: () -> Unit = {},
    /** set when this screen was opened from today: shows a way back. */
    onBack: (() -> Unit)? = null,
) {
    val brush = LocalPageBrush.current
    val page = if (brush != null) Modifier.background(brush) else Modifier.background(MaterialTheme.colorScheme.background)
    Box(Modifier.fillMaxSize().then(page).safeDrawingPadding()) {
        Column(Modifier.fillMaxSize()) {
            TopBar(ui, config, onRequestReal, onBackToTwin, onSwitchDevice)
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                onBack?.let { back ->
                    item {
                        TextButton(onClick = back, modifier = Modifier.heightIn(min = 48.dp).testTag("details-back")) {
                            Text(stringResource(R.string.details_back))
                        }
                    }
                }
                ui.picker?.let { picker -> item { PickerCard(picker, onPick, onToggleAllDevices, onClosePicker) } }
                if (ui.showNotice) item { NoticeCard(ui, onNoticeContinue, onNoticeCancel) }
                item { StatusBlock(ui, config, onOpenSettings) }
                for (feature in ui.gated.enabled) {
                    item(key = feature) {
                        when (feature) {
                            "live" -> LiveCard(ui, config, caps)
                            "workouts" -> WorkoutsCard(ui, config, caps, onStartWorkout, onStopWorkout)
                            "sleep" -> SleepCard(ui, caps, onRefreshSleep)
                            "history" -> HistoryCard(ui, caps)
                            "integrations" -> IntegrationsCard(onExport)
                        }
                    }
                }
                if (ui.gated.hidden.isNotEmpty()) item { HiddenCard(ui) }
                item { MeasuresEntryCard(onOpenMeasures) }
                item { AboutCard(config) }
            }
        }
    }
}

@Composable
internal fun TopBar(ui: UiState, config: ResolvedConfig, onRequestReal: () -> Unit, onBackToTwin: () -> Unit, onSwitchDevice: () -> Unit) {
    Surface(color = MaterialTheme.colorScheme.primary, contentColor = MaterialTheme.colorScheme.onPrimary) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp)) {
            Text(config.name, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            Text(linkLabel(ui), style = MaterialTheme.typography.bodyMedium)
            // the friendly name of the real device (the sticker's name), never its advertised name
            val name = ui.connectedName
            if (ui.link.source == Source.REAL_DEVICE && name != null) {
                Text(name, Modifier.testTag("connected-name"), style = MaterialTheme.typography.bodyMedium)
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                if (ui.link.source == Source.REAL_DEVICE) {
                    TextButton(onClick = onSwitchDevice) {
                        Text(stringResource(R.string.action_switch_device), color = MaterialTheme.colorScheme.onPrimary)
                    }
                    TextButton(onClick = onBackToTwin) {
                        Text(stringResource(R.string.action_back_to_twin), color = MaterialTheme.colorScheme.onPrimary)
                    }
                } else {
                    TextButton(onClick = onRequestReal) {
                        Text(stringResource(R.string.action_connect_real), color = MaterialTheme.colorScheme.onPrimary)
                    }
                }
            }
        }
    }
}

@Composable
private fun linkLabel(ui: UiState): String = when (ui.link.phase) {
    Phase.SCANNING -> stringResource(R.string.link_scanning)
    Phase.CONNECTING -> stringResource(R.string.link_connecting)
    Phase.IDLE -> stringResource(R.string.link_idle)
    Phase.CONNECTED, Phase.FAILED -> when (ui.link.source) {
        Source.REAL_DEVICE -> stringResource(R.string.link_real)
        Source.TWIN -> stringResource(R.string.link_twin)
        else -> stringResource(R.string.link_simulated)
    }
}

@Composable
internal fun SectionCard(title: String, content: @Composable () -> Unit) {
    Card(
        Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            content()
        }
    }
}

@Composable
internal fun Muted(text: String) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

/** the "to be checked on the real device" note: shown on a real device for values the spec has not verified. */
@Composable
internal fun UncheckedNote(ui: UiState, caps: DeviceCapabilities, vararg capabilityIds: String) {
    if (ui.link.source == Source.REAL_DEVICE && capabilityIds.any { caps.unverified(it) }) Muted(stringResource(R.string.unchecked_note))
}

@Composable
internal fun StatusBlock(ui: UiState, config: ResolvedConfig, onOpenSettings: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        val text = when (ui.status) {
            Status.NONE -> null
            Status.SCANNING -> R.string.status_scanning
            // the open picker says it itself, right above its "use the twin" button
            Status.NO_DEVICE -> if (ui.picker != null) null else R.string.status_no_device
            Status.BLUETOOTH_OFF -> R.string.status_bluetooth_off
            Status.PERMISSION_DENIED -> R.string.status_permission_denied
            Status.TWIN_UNREACHABLE -> R.string.status_twin_unreachable
        }
        if (text != null) Text(stringResource(text), style = MaterialTheme.typography.bodyMedium)
        if (ui.permissionBlocked && ui.status == Status.PERMISSION_DENIED) {
            Text(stringResource(R.string.permission_settings_hint), style = MaterialTheme.typography.bodyMedium)
            OutlinedButton(onClick = onOpenSettings) { Text(stringResource(R.string.permission_settings_button)) }
        }
        if (ui.status == Status.TWIN_UNREACHABLE) Muted(stringResource(R.string.howto_twin, config.device))
        if (ui.isSimulated()) {
            Surface(color = MoqTheme.colors.surface2, shape = MaterialTheme.shapes.small) {
                Text(stringResource(R.string.simulated_banner), Modifier.padding(8.dp), style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@Composable
internal fun PickerCard(picker: PickerUi, onPick: (String) -> Unit, onToggleAll: () -> Unit, onUseTwin: () -> Unit) {
    SectionCard(stringResource(R.string.picker_title)) {
        Text(stringResource(R.string.picker_hint), style = MaterialTheme.typography.bodyMedium)
        if (picker.entries.isEmpty()) {
            if (picker.searching) {
                Muted(stringResource(R.string.picker_scanning))
            } else {
                // plain words for the usual cause: a computer or phone still holds the device
                val empty = when (emptyHint(picker.kind, picker.everyDevice)) {
                    EmptyHint.BAND -> R.string.picker_empty_band
                    EmptyHint.RING -> R.string.picker_empty_ring
                    EmptyHint.DEVICE -> R.string.picker_empty_device
                }
                Text(stringResource(empty), Modifier.testTag("picker-empty"))
            }
        }
        for (entry in picker.entries) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .clickable { onPick(entry.address) }
                    .testTag("picker-row")
                    .semantics(mergeDescendants = true) {},
                verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column {
                    Text(entry.name, style = MaterialTheme.typography.bodyLarge)
                    val kind = when (entry.category) {
                        "band" -> stringResource(R.string.picker_kind_band)
                        "ring" -> stringResource(R.string.picker_kind_ring)
                        else -> null
                    }
                    val heldLabel = when (entry.held) {
                        Held.CONNECTED -> stringResource(R.string.picker_held_connected)
                        Held.PAIRED -> stringResource(R.string.picker_held_paired)
                        null -> null
                    }
                    val detail = listOfNotNull(kind, heldLabel, entry.address.takeLast(5)).joinToString(" · ")
                    Muted(detail)
                }
                // a held device does not advertise: it has no signal to show
                if (entry.held == null) SignalBars(entry.bars)
            }
        }
        if (picker.kind != null) {
            val toggle = if (picker.everyDevice) {
                when (picker.kind) {
                    "band" -> R.string.picker_only_band
                    "ring" -> R.string.picker_only_ring
                    else -> R.string.picker_only_device
                }
            } else {
                R.string.picker_show_all
            }
            TextButton(onClick = onToggleAll, modifier = Modifier.testTag("picker-toggle-all")) { Text(stringResource(toggle)) }
        }
        OutlinedButton(onClick = onUseTwin) { Text(stringResource(R.string.picker_use_twin)) }
    }
}

/** four small vertical boxes, `bars` of them filled. */
@Composable
private fun SignalBars(bars: Int) {
    val description = stringResource(R.string.picker_signal, bars)
    val color = MaterialTheme.colorScheme.primary
    Row(
        Modifier.semantics { contentDescription = description },
        horizontalArrangement = Arrangement.spacedBy(2.dp),
        verticalAlignment = androidx.compose.ui.Alignment.Bottom,
    ) {
        for (i in 1..4) {
            Box(Modifier.width(6.dp).height((6 + i * 4).dp).background(color.copy(alpha = if (i <= bars) 1f else 0.2f)))
        }
    }
}

@Composable
internal fun NoticeCard(ui: UiState, onContinue: () -> Unit, onCancel: () -> Unit) {
    val reads = buildList {
        add(stringResource(R.string.reads_base))
        if ("live" in ui.gated.enabled) add(stringResource(R.string.reads_live))
        if ("workouts" in ui.gated.enabled) add(stringResource(R.string.reads_workouts))
        if ("sleep" in ui.gated.enabled) add(stringResource(R.string.reads_sleep))
        if ("history" in ui.gated.enabled) add(stringResource(R.string.reads_history))
    }
    SectionCard(stringResource(R.string.notice_title)) {
        Text(stringResource(R.string.notice_reads, reads.joinToString(", ")))
        Text(stringResource(R.string.notice_stays))
        Text(stringResource(R.string.notice_system))
        Text(stringResource(R.string.notice_without))
        Muted(stringResource(R.string.notice_not_medical))
        Muted(stringResource(R.string.unchecked_note))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = onContinue) { Text(stringResource(R.string.notice_continue)) }
            OutlinedButton(onClick = onCancel) { Text(stringResource(R.string.notice_cancel)) }
        }
    }
}

@Composable
internal fun Metric(value: String, label: String) {
    Column {
        Text(value, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
        Muted(label)
    }
}

@Composable
private fun LiveCard(ui: UiState, config: ResolvedConfig, caps: DeviceCapabilities) {
    val r = ui.readings
    SectionCard(stringResource(R.string.module_live)) {
        Row(verticalAlignment = androidx.compose.ui.Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val waiting = r.heartRate == null || r.heartRate <= 0
            val shown = LiveText.heartRate(r.heartRate, ui.link.phase == Phase.CONNECTED, stringResource(R.string.live_measuring_about))
            // the warm-up sentence is smaller than a number
            Text(shown, fontSize = if (waiting && shown != "--") 20.sp else 48.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
            if (!waiting) Text(stringResource(R.string.live_bpm), Modifier.padding(bottom = 8.dp))
        }
        Muted(stringResource(if (r.heartRate == null) R.string.live_waiting else R.string.live_heart_rate))
        Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
            if (caps.has("live_activity")) {
                Metric(r.steps?.toString() ?: "--", stringResource(R.string.live_steps))
                Metric(distanceText(r.distanceM, config.units), stringResource(R.string.live_distance))
            }
            if (caps.has("battery")) {
                val value = r.battery?.let { stringResource(R.string.battery_value, it) } ?: "--"
                Metric(value, stringResource(if (r.charging == true) R.string.live_charging else R.string.live_battery))
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
            if (caps.has("live_spo2")) Metric(r.spo2?.let { "$it %" } ?: "--", stringResource(R.string.live_spo2))
            if (caps.has("live_hrv")) Metric(r.hrv?.toString() ?: "--", stringResource(R.string.live_hrv))
        }
        UncheckedNote(ui, caps, "live_heart_rate", "live_activity", "battery", "live_spo2", "live_hrv")
    }
}

@Composable
internal fun distanceText(meters: Int?, units: Units): String {
    if (meters == null) return "--"
    return when (units) {
        Units.METRIC -> "%.1f %s".format(meters / 1000.0, stringResource(R.string.unit_km))
        Units.IMPERIAL -> "%.1f %s".format(meters / 1609.344, stringResource(R.string.unit_mi))
    }
}

@Composable
private fun WorkoutsCard(ui: UiState, config: ResolvedConfig, caps: DeviceCapabilities, onStart: () -> Unit, onStop: () -> Unit) {
    val w = ui.workout
    SectionCard(stringResource(R.string.module_workouts)) {
        Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            Button(onClick = if (w.running) onStop else onStart) {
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
        Muted(stringResource(R.string.workout_zones))
        for (z in 1..5) {
            val (low, high) = Zones.range(z, config.maxHr)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(
                    stringResource(R.string.workout_zone_row, z, low, high),
                    fontWeight = if (z == zone) FontWeight.Bold else FontWeight.Normal,
                    style = MaterialTheme.typography.bodyMedium,
                )
                Text(formatElapsed((w.zoneMs[z] / 1000).toInt()), style = MaterialTheme.typography.bodyMedium)
            }
        }
        Muted(stringResource(R.string.workout_max, config.maxHr))
        UncheckedNote(ui, caps, "live_heart_rate")
    }
}

@Composable
private fun SleepCard(ui: UiState, caps: DeviceCapabilities, onRefresh: () -> Unit) {
    SectionCard(stringResource(R.string.module_sleep)) {
        val night = ui.sleep
        if (night == null) {
            Muted(stringResource(R.string.sleep_none))
        } else {
            Muted(stringResource(R.string.sleep_last_night))
            Text(stringResource(R.string.sleep_total, formatMinutes(night.totalMin)), style = MaterialTheme.typography.titleLarge)
            Row(horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                Metric(formatMinutes(night.deepMin), stringResource(R.string.sleep_deep))
                Metric(formatMinutes(night.lightMin), stringResource(R.string.sleep_light))
                Metric(formatMinutes(night.remMin), stringResource(R.string.sleep_rem))
                Metric(formatMinutes(night.awakeMin), stringResource(R.string.sleep_awake))
            }
        }
        TextButton(onClick = onRefresh) { Text(stringResource(R.string.sleep_refresh)) }
        UncheckedNote(ui, caps, "sleep_history")
    }
}

@Composable
private fun dayLabel(dayOffset: Int): String = when (dayOffset) {
    0 -> stringResource(R.string.history_today)
    1 -> stringResource(R.string.history_yesterday)
    else -> stringResource(R.string.history_days_ago, dayOffset)
}

@Composable
private fun DayList(title: String, values: List<DayValue>, unit: String) {
    Muted(title)
    for (v in values) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(dayLabel(v.dayOffset), style = MaterialTheme.typography.bodyMedium)
            Text(if (unit.isEmpty()) "${v.value}" else "${v.value} $unit", style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun HistoryCard(ui: UiState, caps: DeviceCapabilities) {
    SectionCard(stringResource(R.string.module_history)) {
        if (ui.steps.isEmpty() && ui.heartRates.isEmpty()) Muted(stringResource(R.string.history_empty))
        if (ui.steps.isNotEmpty()) DayList(stringResource(R.string.history_steps), ui.steps, "")
        if (ui.heartRates.isNotEmpty()) DayList(stringResource(R.string.history_hr), ui.heartRates, stringResource(R.string.live_bpm))
        UncheckedNote(ui, caps, "steps_history", "heart_rate_history")
    }
}

@Composable
private fun IntegrationsCard(onExport: () -> Unit) {
    SectionCard(stringResource(R.string.module_integrations)) {
        Muted(stringResource(R.string.export_hint))
        Button(onClick = onExport) { Text(stringResource(R.string.export_button)) }
    }
}

@Composable
private fun HiddenCard(ui: UiState) {
    SectionCard(stringResource(R.string.hidden_heading)) {
        for (h in ui.gated.hidden) {
            Muted(stringResource(R.string.hidden_item, featureTitle(h.feature), h.missing.joinToString(", ")))
        }
    }
}

@Composable
private fun featureTitle(feature: String): String = when (feature) {
    "live" -> stringResource(R.string.module_live)
    "workouts" -> stringResource(R.string.module_workouts)
    "sleep" -> stringResource(R.string.module_sleep)
    "history" -> stringResource(R.string.module_history)
    else -> stringResource(R.string.module_integrations)
}

@Composable
internal fun AboutCard(config: ResolvedConfig) {
    SectionCard(stringResource(R.string.about_title)) {
        Text(stringResource(R.string.about_wellness), style = MaterialTheme.typography.bodyMedium)
        Text(stringResource(R.string.about_privacy), style = MaterialTheme.typography.bodyMedium)
        Muted(stringResource(R.string.about_device, config.device))
        Muted(stringResource(R.string.unchecked_note))
    }
}
