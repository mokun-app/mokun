package app.mokun.kit.outbox

import kotlinx.serialization.Serializable

/**
 * A text typed while the computer was out of reach. [id] is the `clientMessageId` it is sent with, so a send
 * that arrived but was never acknowledged is admitted once by the runtime, never twice.
 */
@Serializable
public data class OutboxItem(
    val id: String,
    val sessionId: String,
    /** [OutboxQueue.CHAT], or the id of the code project whose runtime owns the chat. */
    val surface: String,
    val text: String,
    val createdAt: Long,
    /** Its chat no longer exists on the computer: it is never sent, only shown until the person deletes it. */
    val chatGone: Boolean = false,
    /** Its chat was gone and is back: it was not sent, and only the person's say sends it now. */
    val held: Boolean = false,
)

/** What an enqueue came to. */
public enum class Enqueued { Added, AlreadyWaiting, Full, Blank }

/** The ordered queue of waiting messages: a pure value, so ordering, withdrawing and editing run without I/O. */
@Serializable
public data class OutboxQueue(val items: List<OutboxItem> = emptyList()) {
    public fun enqueue(item: OutboxItem): Pair<OutboxQueue, Enqueued> = when {
        item.text.isBlank() -> this to Enqueued.Blank
        items.any { it.id == item.id } -> this to Enqueued.AlreadyWaiting
        inSession(item.sessionId).size >= MAX_PER_CHAT -> this to Enqueued.Full
        else -> OutboxQueue(items + item) to Enqueued.Added
    }

    public fun withdraw(id: String): OutboxQueue = OutboxQueue(items.filter { it.id != id })

    /** Replaces the text; a text that is blank leaves the message as it was. */
    public fun edit(id: String, text: String): OutboxQueue =
        if (text.isBlank()) this else OutboxQueue(items.map { if (it.id == id) it.copy(text = text) else it })

    public fun inSession(sessionId: String): List<OutboxItem> = items.filter { it.sessionId == sessionId }

    /** What one runtime surface has to send by itself, oldest first. */
    public fun pending(surface: String): List<OutboxItem> = items.filter { it.surface == surface && !it.chatGone && !it.held }

    /** The messages whose chat no longer exists, oldest first. */
    public fun stranded(): List<OutboxItem> = items.filter { it.chatGone }

    /** Marks every message of the chats [sessionIds] as having lost its chat. */
    public fun strand(sessionIds: Set<String>): OutboxQueue = markGone(sessionIds, true)

    /** The chats [sessionIds] exist again: their messages that had lost their chat are [OutboxItem.held]. */
    public fun unstrand(sessionIds: Set<String>): OutboxQueue = markGone(sessionIds, false)

    /** The person asked for the held message [id] to be sent. */
    public fun release(id: String): OutboxQueue = OutboxQueue(items.map { if (it.id == id) it.copy(held = false) else it })

    private fun markGone(sessionIds: Set<String>, gone: Boolean): OutboxQueue =
        OutboxQueue(items.map { if (it.sessionId in sessionIds && it.chatGone != gone) it.copy(chatGone = gone, held = !gone) else it })

    public companion object {
        public const val CHAT: String = "chat"

        /** A phone left offline for a day must not pile up an unbounded backlog. */
        public const val MAX_PER_CHAT: Int = 20

        public fun surfaceKey(codeProjectId: String?): String = codeProjectId ?: CHAT
    }
}
