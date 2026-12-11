package dev.moq1.whitelabel.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.moq1.whitelabel.AppViewModel
import dev.moq1.whitelabel.MeasureRow
import dev.moq1.whitelabel.MeasuresUi
import dev.moq1.whitelabel.R
import dev.moq1.whitelabel.theme.LocalPageBrush
import dev.moq1.whitelabel.theme.MoqTheme

/** the measurements screen of the view model: opened from the card on the main screen, closed with back. */
@Composable
fun MeasuresRoute(vm: AppViewModel, onClose: () -> Unit) {
    val ui by vm.measures.collectAsStateWithLifecycle()
    BackHandler(onBack = onClose)
    MeasuresContent(ui, vm::setTryReal, vm::setMeasure, vm::setMeasureInterval, onClose)
}

@Composable
fun MeasuresContent(
    ui: MeasuresUi,
    onTryReal: (Boolean) -> Unit,
    onToggle: (String, Boolean) -> Unit,
    onInterval: (String, Int) -> Unit,
    onBack: () -> Unit,
) {
    val brush = LocalPageBrush.current
    val page = if (brush != null) Modifier.background(brush) else Modifier.background(MaterialTheme.colorScheme.background)
    Column(Modifier.fillMaxSize().then(page).safeDrawingPadding()) {
        Surface(color = MaterialTheme.colorScheme.primary, contentColor = MaterialTheme.colorScheme.onPrimary) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = onBack, modifier = Modifier.heightIn(min = 48.dp).testTag("measures-back")) {
                    Text(stringResource(R.string.measures_back), color = MaterialTheme.colorScheme.onPrimary)
                }
                Text(stringResource(R.string.measures_title), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            }
        }
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            // the disclaimer comes first whenever an estimate row is on the screen
            if (ui.showsEstimates) {
                item {
                    Surface(color = MoqTheme.colors.surface2, shape = MaterialTheme.shapes.small, modifier = Modifier.testTag("measures-disclaimer")) {
                        Text(stringResource(R.string.measures_disclaimer), Modifier.padding(12.dp), style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
            if (ui.real) {
                item {
                    Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            val label = stringResource(R.string.measures_try_real)
                            Row(
                                Modifier.fillMaxWidth().heightIn(min = 48.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
                                Switch(
                                    checked = ui.tryReal,
                                    onCheckedChange = onTryReal,
                                    modifier = Modifier.testTag("measures-try-real").semantics { contentDescription = label },
                                )
                            }
                            Text(stringResource(R.string.measures_real_note), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
            if (ui.rows.isEmpty()) item { Text(stringResource(R.string.measures_empty), style = MaterialTheme.typography.bodyMedium) }
            items(ui.rows, key = { it.measure.key }) { row -> MeasureCard(row, ui.writesAllowed, onToggle, onInterval) }
        }
    }
}

@Composable
private fun MeasureCard(row: MeasureRow, writesAllowed: Boolean, onToggle: (String, Boolean) -> Unit, onInterval: (String, Int) -> Unit) {
    val m = row.measure
    val name = measureName(m.key)
    Card(
        Modifier.fillMaxWidth().testTag("measure-${m.key}"),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            val settings = m.settings
            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text(name, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                if (settings != null) {
                    val description = stringResource(R.string.measures_switch_description, name)
                    Switch(
                        checked = row.enabled == true,
                        onCheckedChange = { onToggle(m.key, it) },
                        enabled = writesAllowed && row.enabled != null && !row.busy,
                        modifier = Modifier.testTag("measure-switch-${m.key}").semantics { contentDescription = description },
                    )
                }
            }
            Text(m.summary, style = MaterialTheme.typography.bodyMedium)
            if (settings == null) {
                Text(stringResource(R.string.measures_missing), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (row.busy) Muted(stringResource(R.string.measures_reading))
            if (row.failed) Text(stringResource(R.string.measures_failed), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
            val choices = settings?.intervalChoices
            if (settings?.intervalField != null && !choices.isNullOrEmpty()) {
                Muted(stringResource(R.string.measures_interval_label))
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (minutes in choices) {
                        val label = stringResource(R.string.measures_interval_choice, minutes)
                        val canPick = writesAllowed && row.enabled == true && !row.busy
                        if (row.intervalMin == minutes) {
                            Button(onClick = { onInterval(m.key, minutes) }, enabled = canPick, modifier = Modifier.heightIn(min = 48.dp)) { Text(label) }
                        } else {
                            OutlinedButton(onClick = { onInterval(m.key, minutes) }, enabled = canPick, modifier = Modifier.heightIn(min = 48.dp)) { Text(label) }
                        }
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Chip(stringResource(if (m.verified) R.string.measures_verified else R.string.measures_unverified))
                if (m.tags.estimate) Chip(stringResource(R.string.measures_tag_estimate))
            }
            val cost = when (m.battery) {
                "low" -> stringResource(R.string.measures_battery_low)
                "medium" -> stringResource(R.string.measures_battery_medium)
                "high" -> stringResource(R.string.measures_battery_high)
                else -> m.battery
            }
            Muted(stringResource(R.string.measures_battery, cost))
            // the menstruation setting is only switched on the device: nothing is stored or sent
            if (m.tags.sensitive) Muted(stringResource(R.string.measures_sensitive_note))
        }
    }
}

@Composable
private fun Chip(text: String) {
    Surface(color = MoqTheme.colors.surface2, shape = MaterialTheme.shapes.small) {
        Text(text, Modifier.padding(horizontal = 8.dp, vertical = 4.dp), style = MaterialTheme.typography.labelMedium)
    }
}

@Composable
private fun Muted(text: String) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

/** a measure's name in the app's language; a key without a string shows as its words. */
@Composable
private fun measureName(key: String): String = when (key) {
    "heart_rate" -> stringResource(R.string.measure_name_heart_rate)
    "spo2" -> stringResource(R.string.measure_name_spo2)
    "hrv" -> stringResource(R.string.measure_name_hrv)
    "stress" -> stringResource(R.string.measure_name_stress)
    "temperature" -> stringResource(R.string.measure_name_temperature)
    "steps" -> stringResource(R.string.measure_name_steps)
    "sleep" -> stringResource(R.string.measure_name_sleep)
    "menstruation" -> stringResource(R.string.measure_name_menstruation)
    else -> key.replace('_', ' ')
}

/** the card on the main screen that opens the measurements screen. */
@Composable
fun MeasuresEntryCard(onOpen: () -> Unit) {
    Card(
        Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.measures_open), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            Muted(stringResource(R.string.measures_card_hint))
            OutlinedButton(onClick = onOpen, modifier = Modifier.heightIn(min = 48.dp).testTag("measures-open")) {
                Text(stringResource(R.string.measures_open))
            }
        }
    }
}
