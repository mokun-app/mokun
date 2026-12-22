package app.mokun.companion.notify

import android.content.Context
import androidx.compose.runtime.staticCompositionLocalOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow

/** The app's one place for notifications across computers: the preferences, the question for the permission and the taps. */
class NotifyHub(context: Context, val prefs: NotifyPreferences, scope: CoroutineScope) {
    private val requests = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    /** The system's prompt is wanted; the screen's launcher raises it. */
    val promptRequests: SharedFlow<Unit> = requests.asSharedFlow()
    val asker: NotificationAsker = NotificationAsker(prefs, AndroidPostingSystem(context) { requests.tryEmit(Unit) }, scope)
    val taps: NotificationTaps = NotificationTaps()
}

/** The hub for the screens; null where none is wired (tests, previews). */
val LocalNotifyHub = staticCompositionLocalOf<NotifyHub?> { null }
