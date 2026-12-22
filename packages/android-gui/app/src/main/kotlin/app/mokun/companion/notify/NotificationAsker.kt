package app.mokun.companion.notify

import android.Manifest
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import app.mokun.kit.notify.NotificationPermission
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/** What the system says about posting; a seam so the asking runs without a device. */
interface PostingSystem {
    /** Notifications are allowed for the app now. */
    fun enabled(): Boolean

    /** The system asks at run time (Android 13 and later). */
    val needsPrompt: Boolean

    /** Raises the system's prompt; the Activity's launcher answers it. */
    fun requestPrompt()

    fun openSystemSettings()
}

class AndroidPostingSystem(private val context: Context, private val prompt: () -> Unit) : PostingSystem {
    override fun enabled(): Boolean = context.getSystemService(android.app.NotificationManager::class.java).areNotificationsEnabled()

    override val needsPrompt: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU

    override fun requestPrompt() = prompt()

    override fun openSystemSettings() {
        context.startActivity(
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
    }

    companion object {
        /** The permission the Activity's launcher asks for. */
        const val PERMISSION: String = Manifest.permission.POST_NOTIFICATIONS
    }
}

/**
 * Asks to post notifications at the first useful moment (AND-4): the first message sent, with a sentence of
 * reason of our own before the system's prompt. After that one answer, only the settings row offers it again,
 * and then through the system's own page.
 */
class NotificationAsker(
    private val prefs: NotifyPreferences,
    private val system: PostingSystem,
    private val scope: CoroutineScope,
) {
    private val _asking = MutableStateFlow(false)

    /** Our sentence is on screen, waiting for Allow or Not now. */
    val asking: StateFlow<Boolean> = _asking.asStateFlow()

    val settings: Flow<NotifyPrefs> = prefs.prefs

    fun status(asked: Boolean): NotificationPermission.Status =
        NotificationPermission.status(system.needsPrompt, system.enabled(), asked)

    /** The first message of this phone was sent. [computerSetting] is the computer's own notification level. */
    fun onFirstUsefulMoment(computerSetting: String?) {
        scope.launch {
            val current = prefs.prefs.first()
            if (current.asked) return@launch
            if (NotificationPermission.shouldAskNow(status(asked = false), current.choice.level(computerSetting))) _asking.value = true
        }
    }

    fun allow() {
        _asking.value = false
        scope.launch { prefs.markAsked() }
        system.requestPrompt()
    }

    fun notNow() {
        _asking.value = false
        scope.launch { prefs.markAsked() }
    }

    /** The settings row: the prompt when it can still be raised, else the system's own page. */
    fun fromSettings(asked: Boolean) {
        if (status(asked) == NotificationPermission.Status.CanAsk) {
            scope.launch { prefs.markAsked() }
            system.requestPrompt()
        } else {
            system.openSystemSettings()
        }
    }
}
