package dev.moq1.whitelabel.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import dev.moq1.whitelabel.PrefsState
import dev.moq1.whitelabel.R
import dev.moq1.whitelabel.config.ResolvedConfig
import dev.moq1.whitelabel.formatMinutes
import dev.moq1.whitelabel.theme.LocalPageBrush
import dev.moq1.whitelabel.theme.MoqTheme
import dev.moq1.whitelabel.today.CapabilityGroup
import dev.moq1.whitelabel.today.CapabilityGroups
import dev.moq1.whitelabel.today.CapabilityRow
import dev.moq1.whitelabel.today.GoalField

/** a screen reached from today: a bar with a way back, then a list. */
@Composable
private fun SubScreen(title: String, onBack: () -> Unit, content: androidx.compose.foundation.lazy.LazyListScope.() -> Unit) {
    val brush = LocalPageBrush.current
    val page = if (brush != null) Modifier.background(brush) else Modifier.background(MaterialTheme.colorScheme.background)
    Column(Modifier.fillMaxSize().then(page).safeDrawingPadding()) {
        Surface(color = MaterialTheme.colorScheme.primary, contentColor = MaterialTheme.colorScheme.onPrimary) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = onBack, modifier = Modifier.heightIn(min = 48.dp).testTag("sub-back")) {
                    Text(stringResource(R.string.measures_back), color = MaterialTheme.colorScheme.onPrimary)
                }
                Text(title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            }
        }
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            content = content,
        )
    }
}

// --- settings

@Composable
fun SettingsScreen(
    prefs: PrefsState,
    config: ResolvedConfig,
    onBack: () -> Unit,
    onStepGoal: (GoalField, Int) -> Unit,
    onResetGoals: () -> Unit,
    onStepLowBattery: (Int) -> Unit,
    onStepNoDataHours: (Int) -> Unit,
    onNotificationsToggle: (Boolean) -> Unit,
    onResetOrder: () -> Unit,
    onOpen: (Route) -> Unit,
) {
    SubScreen(stringResource(R.string.settings_title), onBack) {
        item {
            SectionCard(stringResource(R.string.settings_goals)) {
                for (field in GoalField.entries) {
                    val label = stringResource(goalLabel(field))
                    val value = when (field) {
                        GoalField.STEPS -> "${prefs.goals.steps}"
                        GoalField.DISTANCE -> distanceText(prefs.goals.distanceM, config.units)
                        GoalField.CALORIES -> "${prefs.goals.calories} ${stringResource(R.string.unit_kcal)}"
                        GoalField.EXERCISE -> "${prefs.goals.exerciseMin} ${stringResource(R.string.unit_min)}"
                        GoalField.SLEEP -> formatMinutes(prefs.goals.sleepMin)
                    }
                    Stepper(
                        label = label,
                        value = value,
                        canLower = prefs.goals[field] > field.min,
                        canRaise = prefs.goals[field] < field.max,
                        onLower = { onStepGoal(field, -1) },
                        onRaise = { onStepGoal(field, 1) },
                        tag = "goal-${field.name.lowercase()}",
                    )
                }
                OutlinedButton(onClick = onResetGoals, modifier = Modifier.heightIn(min = 48.dp).testTag("goals-reset")) {
                    Text(stringResource(R.string.goals_reset))
                }
            }
        }
        item {
            SectionCard(stringResource(R.string.settings_alerts)) {
                Stepper(
                    label = stringResource(R.string.settings_low_battery),
                    value = stringResource(R.string.battery_value, prefs.alerts.lowBatteryPct),
                    canLower = prefs.alerts.lowBatteryPct > dev.moq1.whitelabel.today.AlertSettings.BATTERY_RANGE.first,
                    canRaise = prefs.alerts.lowBatteryPct < dev.moq1.whitelabel.today.AlertSettings.BATTERY_RANGE.last,
                    onLower = { onStepLowBattery(-1) },
                    onRaise = { onStepLowBattery(1) },
                    tag = "alert-battery",
                )
                Stepper(
                    label = stringResource(R.string.settings_no_data),
                    value = stringResource(R.string.settings_hours_value, prefs.alerts.noDataHours),
                    canLower = prefs.alerts.noDataHours > dev.moq1.whitelabel.today.AlertSettings.HOURS_RANGE.first,
                    canRaise = prefs.alerts.noDataHours < dev.moq1.whitelabel.today.AlertSettings.HOURS_RANGE.last,
                    onLower = { onStepNoDataHours(-1) },
                    onRaise = { onStepNoDataHours(1) },
                    tag = "alert-hours",
                )
                Muted(stringResource(R.string.settings_alerts_note))
                val switchLabel = stringResource(R.string.settings_notifications)
                Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(switchLabel, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
                    Switch(
                        checked = prefs.alerts.notifications,
                        onCheckedChange = onNotificationsToggle,
                        modifier = Modifier.testTag("notifications-switch").semantics { contentDescription = switchLabel },
                    )
                }
                Muted(stringResource(R.string.settings_notifications_note))
                if (prefs.notificationsDenied) {
                    Text(stringResource(R.string.settings_notifications_denied), Modifier.testTag("notifications-denied"), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
                }
            }
        }
        item {
            SectionCard(stringResource(R.string.cards_title)) {
                OutlinedButton(onClick = onResetOrder, modifier = Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.cards_reset_order)) }
            }
        }
        item {
            SectionCard(stringResource(R.string.settings_help)) {
                OutlinedButton(onClick = { onOpen(Route.EXPECT) }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("settings-expect")) {
                    Text(stringResource(R.string.expect_title))
                }
                OutlinedButton(onClick = { onOpen(Route.CAPABILITIES) }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                    Text(stringResource(R.string.capabilities_title))
                }
            }
        }
        item {
            SectionCard(stringResource(R.string.settings_permissions_title)) {
                Text(stringResource(R.string.settings_permissions_body), style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}

private fun goalLabel(field: GoalField): Int = when (field) {
    GoalField.STEPS -> R.string.goal_steps
    GoalField.DISTANCE -> R.string.goal_distance
    GoalField.CALORIES -> R.string.goal_calories
    GoalField.EXERCISE -> R.string.goal_exercise
    GoalField.SLEEP -> R.string.goal_sleep
}

/** a value with a lower and a raise button: no typing, so a value is always inside its bounds. */
@Composable
private fun Stepper(label: String, value: String, canLower: Boolean, canRaise: Boolean, onLower: () -> Unit, onRaise: () -> Unit, tag: String) {
    val lower = stringResource(R.string.stepper_lower, label)
    val raise = stringResource(R.string.stepper_raise, label)
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
        OutlinedButton(
            onClick = onLower,
            enabled = canLower,
            modifier = Modifier.widthIn(min = 48.dp).heightIn(min = 48.dp).testTag("$tag-lower").semantics { contentDescription = lower },
        ) { Text("−") }
        Text(value, Modifier.widthIn(min = 76.dp).testTag("$tag-value"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        OutlinedButton(
            onClick = onRaise,
            enabled = canRaise,
            modifier = Modifier.widthIn(min = 48.dp).heightIn(min = 48.dp).testTag("$tag-raise").semantics { contentDescription = raise },
        ) { Text("+") }
    }
}

// --- what to expect

@Composable
fun ExpectScreen(onBack: () -> Unit, onOpenCapabilities: () -> Unit) {
    SubScreen(stringResource(R.string.expect_title), onBack) {
        item {
            SectionCard(stringResource(R.string.expect_title)) {
                ExpectBody()
                Button(onClick = onOpenCapabilities, modifier = Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.expect_capabilities)) }
            }
        }
    }
}

// --- what this device can measure

@Composable
fun CapabilitiesScreen(device: String, config: ResolvedConfig, onBack: () -> Unit) {
    val groups = CapabilityGroups.forDevice(device.ifEmpty { config.device }, config.medicalMeasures)
    SubScreen(stringResource(R.string.capabilities_title), onBack) {
        item { Muted(stringResource(R.string.capabilities_intro, device.ifEmpty { config.device })) }
        for (group in CapabilityGroup.entries) {
            val rows = groups[group].orEmpty()
            item(key = group.name) {
                SectionCard(stringResource(groupTitle(group))) {
                    if (rows.isEmpty()) Muted(stringResource(R.string.capabilities_empty_group))
                    for (row in rows) CapabilityLine(row)
                    if (group == CapabilityGroup.UNCHECKED && rows.isNotEmpty()) Muted(stringResource(R.string.unchecked_note))
                }
            }
        }
        item { Muted(stringResource(R.string.measures_disclaimer)) }
    }
}

private fun groupTitle(group: CapabilityGroup): Int = when (group) {
    CapabilityGroup.VERIFIED -> R.string.capabilities_verified
    CapabilityGroup.UNCHECKED -> R.string.capabilities_unchecked
    CapabilityGroup.ABSENT -> R.string.capabilities_absent
}

@Composable
private fun CapabilityLine(row: CapabilityRow) {
    Row(Modifier.fillMaxWidth().heightIn(min = 40.dp).testTag("capability-${row.measure.key}"), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
        Text(measureName(row.measure.key), style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        if (row.measure.tags.estimate) {
            Surface(color = MoqTheme.colors.surface2, shape = RoundedCornerShape(50)) {
                Text(stringResource(R.string.measures_tag_estimate), Modifier.padding(horizontal = 10.dp, vertical = 4.dp), style = MaterialTheme.typography.labelMedium)
            }
        }
    }
}
