package app.mokun.companion.notify

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.app.Notification
import app.mokun.companion.R
import app.mokun.kit.notify.NoticeChannel

/**
 * The four channels (AND-3). The level in the settings decides whether a notice posts; the channel only
 * decides how it sounds, and the person changes that on the system's own page, not in the app.
 */
object NotifyChannels {
    fun ensure(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        for (channel in NoticeChannel.entries) {
            manager.createNotificationChannel(
                NotificationChannel(channel.id, context.getString(nameOf(channel)), importanceOf(channel)).apply {
                    lockscreenVisibility = Notification.VISIBILITY_PRIVATE
                    if (channel == NoticeChannel.Run) setShowBadge(false)
                },
            )
        }
    }

    internal fun importanceOf(channel: NoticeChannel): Int = when (channel) {
        NoticeChannel.Asks -> NotificationManager.IMPORTANCE_HIGH
        NoticeChannel.Results, NoticeChannel.Automations -> NotificationManager.IMPORTANCE_DEFAULT
        NoticeChannel.Run -> NotificationManager.IMPORTANCE_LOW
    }

    private fun nameOf(channel: NoticeChannel): Int = when (channel) {
        NoticeChannel.Asks -> R.string.notify_channel_asks
        NoticeChannel.Results -> R.string.notify_channel_results
        NoticeChannel.Automations -> R.string.notify_channel_automations
        NoticeChannel.Run -> R.string.notify_channel_run
    }
}
