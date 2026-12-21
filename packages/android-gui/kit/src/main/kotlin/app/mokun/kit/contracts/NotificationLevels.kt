package app.mokun.kit.contracts

/**
 * OS notification routing: the runtime setting `notificationLevel` and focus decide what posts.
 * Pure, so tests never touch the platform notification service.
 */
public object NotificationLevels {
    public enum class Level(public val wire: String) {
        OFF("off"),
        IMPORTANT("important"),
        ALL("all"),
        ;

        public companion object {
            public val default: Level = ALL

            /** The runtime setting; unknown or missing values read as the default. */
            public fun fromSetting(setting: String?): Level = entries.firstOrNull { it.wire == setting } ?: default
        }
    }

    public enum class Event(public val wire: String, public val isImportant: Boolean) {
        NEEDS_YOU("needs_you", true),
        RUN_FAILED("run_failed", true),
        RUN_COMPLETED("run_completed", false),
        ;

        public companion object {
            public fun fromWire(wire: String): Event? = entries.firstOrNull { it.wire == wire }
        }
    }

    /** What the planner reads of one live chat's run. */
    public data class RunActivity(val outcome: String? = null, val phase: String = "idle")

    /** Nothing for the chat on screen while the app is frontmost; the level filters the rest. */
    public fun shouldPost(event: Event, level: Level, appIsActive: Boolean, sessionFocused: Boolean): Boolean =
        when {
            level == Level.OFF -> false
            level == Level.IMPORTANT && !event.isImportant -> false
            else -> !(appIsActive && sessionFocused)
        }

    /**
     * The event a settled chat row stands for. A row that went away (null) was released idle, i.e.
     * completed; failed and blocked chats stay live until seen.
     */
    public fun runEndEvent(row: RunActivity?): Event? {
        if (row == null) return Event.RUN_COMPLETED
        return when (row.outcome ?: if (row.phase == "failed") "failed" else "completed") {
            "cancelled" -> null
            "completed" -> Event.RUN_COMPLETED
            else -> Event.RUN_FAILED
        }
    }
}
