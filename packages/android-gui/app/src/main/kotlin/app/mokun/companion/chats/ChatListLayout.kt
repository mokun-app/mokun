package app.mokun.companion.chats

import app.mokun.client.wire.SessionSummary
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit

/** Last activity in epoch milliseconds; a row without a timestamp sorts as the epoch. */
val SessionSummary.updatedMillis: Long get() = (updatedAt ?: 0.0).toLong()

/** The chat list's date groups: Pinned, then local calendar days of the last update. */
enum class SessionDateBucket {
    Pinned,
    Today,
    Yesterday,
    PreviousWeek,
    Older,
    ;

    companion object {
        /** Calendar days between [updatedMillis] and [nowMillis]; a future time (clock skew) counts as today. */
        fun of(pinned: Boolean, updatedMillis: Long, nowMillis: Long, zone: ZoneId): SessionDateBucket {
            if (pinned) return Pinned
            val updated = Instant.ofEpochMilli(updatedMillis).atZone(zone).toLocalDate()
            val now = Instant.ofEpochMilli(nowMillis).atZone(zone).toLocalDate()
            return when (ChronoUnit.DAYS.between(updated, now)) {
                in Long.MIN_VALUE..0 -> Today
                1L -> Yesterday
                in 2L..PREVIOUS_WEEK_DAYS -> PreviousWeek
                else -> Older
            }
        }

        private const val PREVIOUS_WEEK_DAYS = 7L
    }
}

/** What a list holds: every recent chat, or one project's chats. */
sealed interface ListScope {
    data object Recents : ListScope

    data class Project(val id: String) : ListScope
}

/**
 * The drawer's rows: pinned first, then the date groups in order, the runtime's order kept inside each; archived chats leave the
 * list and are counted for the Archive row. The date buckets only order the run, the list shows no group labels.
 */
data class ChatListLayout(val rows: List<SessionSummary>, val archivedCount: Int) {
    val showsArchiveRow: Boolean get() = archivedCount > 0

    companion object {
        fun make(
            sessions: List<SessionSummary>,
            scope: ListScope,
            nowMillis: Long = System.currentTimeMillis(),
            zone: ZoneId = ZoneId.systemDefault(),
        ): ChatListLayout {
            // The chat runtime cannot restore or delete code chats, so none is ever archived.
            val inScope = sessions
                .filter { scope is ListScope.Recents || it.projectId == (scope as ListScope.Project).id }
                .filterNot { it.isCode && it.isArchived }
            val active = inScope.filterNot { it.isArchived }
            val ordered = active
                .groupBy { SessionDateBucket.of(it.isPinned, it.updatedMillis, nowMillis, zone) }
                .toSortedMap()
                .values
                .flatten()
            return ChatListLayout(ordered, inScope.size - active.size)
        }

        /** Archived chats of every project, most recently archived first, ties by ascending id. */
        fun archived(sessions: List<SessionSummary>): List<SessionSummary> =
            sessions.filter { it.isArchived && !it.isCode }
                .sortedWith(compareByDescending<SessionSummary> { it.archivedAt ?: 0.0 }.thenBy { it.id })
    }
}

/** What a chat row offers; Delete never sits first and always asks. */
enum class ChatRowAction(val requiresConfirmation: Boolean = false) {
    Pin,
    Unpin,
    Archive,
    Restore,
    Rename,
    Delete(requiresConfirmation = true),
}

/** Where a chat in the recents list comes from, shown as the glyph before its title. */
sealed interface ChatRowOrigin {
    data object Code : ChatRowOrigin

    data class Project(val name: String?, val icon: String?, val color: String?) : ChatRowOrigin

    /** A chat of no project: no glyph, the title starts at the row's edge. */
    data object None : ChatRowOrigin

    companion object {
        fun of(session: SessionSummary): ChatRowOrigin = when {
            session.isCode -> Code
            session.hasProject -> Project(session.projectName, session.projectIcon, session.projectColor)
            else -> None
        }
    }
}

object ChatRowPolicy {
    /** A code chat is hosted by its repo's own runtime: the chat runtime that lists it cannot pin, archive, rename or delete it. */
    fun leadingSwipe(session: SessionSummary): List<ChatRowAction> =
        if (session.isCode || session.isArchived) emptyList() else listOf(if (session.isPinned) ChatRowAction.Unpin else ChatRowAction.Pin)

    /** Right to left: the first entry is the one a full swipe runs. */
    fun trailingSwipe(session: SessionSummary): List<ChatRowAction> =
        if (session.isCode) emptyList() else listOf(if (session.isArchived) ChatRowAction.Restore else ChatRowAction.Archive, ChatRowAction.Delete)

    fun menu(session: SessionSummary): List<ChatRowAction> = when {
        session.isCode -> emptyList()
        session.isArchived -> listOf(ChatRowAction.Restore, ChatRowAction.Delete)
        else -> listOf(ChatRowAction.Rename, if (session.isPinned) ChatRowAction.Unpin else ChatRowAction.Pin, ChatRowAction.Archive, ChatRowAction.Delete)
    }
}
