package app.mokun.companion.notify

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow

/** The chat a tapped notification opens, and the computer it belongs to. */
data class NotificationTap(val hostId: String, val sessionId: String?) {
    companion object {
        private const val HOST = "app.mokun.companion.extra.NOTIFICATION_HOST"
        private const val SESSION = "app.mokun.companion.extra.NOTIFICATION_SESSION"

        /** The intent a notification carries: the app's own launcher activity, brought to the front once. */
        fun intent(context: Context, hostId: String, sessionId: String?): Intent =
            (context.packageManager.getLaunchIntentForPackage(context.packageName) ?: Intent())
                .setPackage(context.packageName)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra(HOST, hostId)
                .apply { sessionId?.let { putExtra(SESSION, it) } }

        fun pending(context: Context, requestCode: Int, hostId: String, sessionId: String?): PendingIntent =
            PendingIntent.getActivity(context, requestCode, intent(context, hostId, sessionId), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

        /** The tap an intent carries; null for any other intent. */
        fun parse(intent: Intent?): NotificationTap? {
            val host = intent?.getStringExtra(HOST)?.takeIf { it.isNotEmpty() } ?: return null
            return NotificationTap(host, intent.getStringExtra(SESSION)?.takeIf { it.isNotEmpty() })
        }
    }
}

/**
 * Taps wait here until the shell is there to open them: a tap that starts the app arrives before any screen
 * collects. The latest one is kept until it is consumed.
 */
class NotificationTaps {
    private val flow = MutableSharedFlow<NotificationTap>(replay = 1, onBufferOverflow = BufferOverflow.DROP_OLDEST)

    val taps: SharedFlow<NotificationTap> = flow.asSharedFlow()

    fun deliver(tap: NotificationTap?) {
        if (tap != null) flow.tryEmit(tap)
    }

    /** The shell opened it; a later subscriber does not see it again. */
    @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
    fun consumed() = flow.resetReplayCache()
}
