package dev.moq1.whitelabel.today

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import dev.moq1.whitelabel.MainActivity
import dev.moq1.whitelabel.R

/** the string an alert shows, in the strip on the today screen and in a notification; [Alert.value] fills its number. */
fun Alert.textRes(): Int = when (kind) {
    AlertKind.LOW_BATTERY -> R.string.alert_low_battery
    AlertKind.NO_DATA -> R.string.alert_no_data
    AlertKind.NOT_WORN -> R.string.alert_not_worn
    AlertKind.LINK_LOST -> R.string.alert_link_lost
}

/**
 * posts an alert as a local notification, on the one channel "alerts". nothing is sent anywhere: the
 * notification is made on the phone while the app runs (there is no background service). [context]
 * should carry the app's language. the permission is asked by the screen, only when the user turns
 * notifications on; this class never asks and posts nothing without it.
 */
class AlertNotifier(private val context: Context) {
    fun ensureChannel() {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val channel = NotificationChannel(CHANNEL, context.getString(R.string.alerts_channel_name), NotificationManager.IMPORTANCE_DEFAULT)
        channel.description = context.getString(R.string.alerts_channel_description)
        manager.createNotificationChannel(channel)
    }

    /** true when android lets the app post (always before android 13, else once the permission was given). */
    fun canPost(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    fun post(alert: Alert) {
        if (!canPost()) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        ensureChannel()
        val text = if (alert.value != null) context.getString(alert.textRes(), alert.value) else context.getString(alert.textRes())
        val open = PendingIntent.getActivity(
            context,
            0,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val notification = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_warning)
            .setContentTitle(context.getString(R.string.alerts_notification_title))
            .setContentText(text)
            .setContentIntent(open)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .build()
        manager.notify(alert.kind.ordinal, notification)
    }

    /** takes a notification back once its alert no longer holds. */
    fun clear(kind: AlertKind) {
        context.getSystemService(NotificationManager::class.java)?.cancel(kind.ordinal)
    }

    companion object {
        const val CHANNEL = "alerts"
    }
}
