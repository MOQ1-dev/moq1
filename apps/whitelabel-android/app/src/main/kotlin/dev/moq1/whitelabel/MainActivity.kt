package dev.moq1.whitelabel

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.core.content.FileProvider
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import dev.moq1.whitelabel.config.AppSetup
import dev.moq1.whitelabel.config.ConfigLoader
import dev.moq1.whitelabel.device.AndroidLinkFactory
import dev.moq1.whitelabel.device.DeviceClientFactory
import dev.moq1.whitelabel.device.LinkSpec
import dev.moq1.whitelabel.theme.AppTheme
import dev.moq1.whitelabel.today.AlertNotifier
import dev.moq1.whitelabel.today.AppPrefs
import dev.moq1.whitelabel.today.PrefsStore
import dev.moq1.whitelabel.ui.AppScreen
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import java.io.File
import java.util.Locale

/**
 * the single activity. the studio's config (`assets/moq1.app.json`) is read before anything else:
 * its language wins over the phone's, so the whole activity runs in a context of that language.
 */
class MainActivity : ComponentActivity() {
    private lateinit var setup: AppSetup

    private val viewModel: AppViewModel by viewModels {
        viewModelFactory {
            initializer {
                // the view model cancels this scope when it is cleared, after the client has disconnected
                val clientScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
                // readings are health data: they go to logcat in debuggable builds only
                val log: (String) -> Unit =
                    if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) AppViewModel.debugLog else ({ _ -> })
                AppViewModel(
                    config = setup.config,
                    capabilities = setup.capabilities,
                    links = AndroidLinkFactory(applicationContext, LinkSpec(setup.config.device)),
                    // links get the protocol client of the generated SDK; no link at all gets simulated values
                    clients = DeviceClientFactory(clientScope, setup.config.device, log),
                    log = log,
                    clientScope = clientScope,
                    // goals, card order and alert settings stay on the phone, in the app's private preferences
                    prefs = AppPrefs(PrefsStore(applicationContext)),
                    notify = notifier::post,
                    clearNotification = notifier::clear,
                )
            }
        }
    }

    private val permissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
        val granted = result.isNotEmpty() && result.values.all { it }
        // refused and android no longer explains or asks: "don't ask again" (or a policy that blocks it)
        val permanent = !granted && bluetoothPermissions.any { !shouldShowRequestPermissionRationale(it) && checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        viewModel.onPermissionResult(granted, permanent)
    }

    /** local notifications of the alerts, in the app's language. nothing is sent anywhere. */
    private val notifier: AlertNotifier by lazy { AlertNotifier(localized(applicationContext, setup.config.language)) }

    /** the notifications permission (android 13 and up), asked only when the user switches notifications on. */
    private val notificationPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        viewModel.setNotifications(on = true, granted = granted)
    }

    private fun onNotificationsToggle(on: Boolean) {
        if (!on) {
            viewModel.setNotifications(false)
        } else if (notifier.canPost()) {
            notifier.ensureChannel()
            viewModel.setNotifications(true)
        } else {
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    private val bluetoothPermissions = arrayOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)

    override fun onStart() {
        super.onStart()
        viewModel.onForeground()
    }

    override fun onStop() {
        viewModel.onBackground()
        super.onStop()
    }

    override fun onResume() {
        super.onResume()
        viewModel.onReturned()
    }

    /** the app's page in the system settings, where a permission refused for good can be given. */
    private fun openAppSettings() {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null))
        startActivity(intent)
    }

    override fun attachBaseContext(newBase: Context) {
        setup = ConfigLoader.load(newBase)
        super.attachBaseContext(localized(newBase, setup.config.language))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            AppTheme(setup.config.style) {
                AppScreen(
                    vm = viewModel,
                    onRequestPermission = { permissions.launch(bluetoothPermissions) },
                    onOpenSettings = ::openAppSettings,
                    onExport = ::exportReadings,
                    onNotificationsToggle = ::onNotificationsToggle,
                )
            }
        }
        // notifications were switched on earlier but android no longer allows them: the switch goes back off
        if (viewModel.prefsState.value.alerts.notifications && !notifier.canPost()) viewModel.setNotifications(false)
        viewModel.start()
    }

    /** the readings as a JSON file, handed to the android share sheet. no network is involved. */
    private fun exportReadings() {
        val dir = File(cacheDir, "exports").apply { mkdirs() }
        val file = File(dir, "readings.json")
        file.writeText(viewModel.exportJson(), Charsets.UTF_8)
        val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "application/json"
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        startActivity(Intent.createChooser(send, getString(R.string.export_chooser)))
    }

    companion object {
        /** the config's language as a locale: `pt` is Brazilian portuguese, the only portuguese the app has. */
        fun localeOf(language: String): Locale = if (language == "pt") Locale.forLanguageTag("pt-BR") else Locale.forLanguageTag(language)

        fun localized(base: Context, language: String): Context {
            val config = Configuration(base.resources.configuration)
            config.setLocale(localeOf(language))
            return base.createConfigurationContext(config)
        }
    }
}
