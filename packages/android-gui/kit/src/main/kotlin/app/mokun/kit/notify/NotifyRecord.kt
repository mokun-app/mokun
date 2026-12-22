package app.mokun.kit.notify

import kotlinx.serialization.Serializable

/** What the notifier must still know after a restart: the runs it announced, and which chats were running at its last look. */
@Serializable
public data class NotifyRecord(
    /** Automation runs already announced or settled, oldest first. */
    val notified: List<String> = emptyList(),
    /** Chats that were running when the connection last saw the state. */
    val running: List<String> = emptyList(),
    /** The first look at the results inbox on this phone has been taken: what already ended is not news. */
    val baselined: Boolean = false,
)
