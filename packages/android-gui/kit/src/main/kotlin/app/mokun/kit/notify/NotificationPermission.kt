package app.mokun.kit.notify

import app.mokun.kit.contracts.NotificationLevels.Level

/** When the phone asks to post notifications, and what the settings row says about the answer (AND-4). */
public object NotificationPermission {
    public enum class Status {
        /** Notifications are on for the app. */
        Granted,

        /** The system's prompt can still be raised; it has not been answered. */
        CanAsk,

        /** Answered no, or switched off in the system: only the system's own page can turn them on. */
        OpenSystemSettings,
    }

    /** [needsPrompt]: the system asks at run time (Android 13 and later). [enabled]: the system lets the app post. [asked]: our sentence and the prompt were shown once. */
    public fun status(needsPrompt: Boolean, enabled: Boolean, asked: Boolean): Status = when {
        enabled -> Status.Granted
        needsPrompt && !asked -> Status.CanAsk
        else -> Status.OpenSystemSettings
    }

    /** The first useful moment is the first message sent, unless the level says nothing would ever be posted. */
    public fun shouldAskNow(status: Status, level: Level): Boolean = status == Status.CanAsk && level != Level.OFF
}
