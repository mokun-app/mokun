package app.mokun.kit.lists

import java.time.ZoneId

/** What a chat row offers, per surface. The full trailing swipe is always reversible; delete always asks. */
public enum class ChatRowAction(public val requiresConfirmation: Boolean = false) {
    PIN,
    UNPIN,
    ARCHIVE,
    RESTORE,
    RENAME,
    DELETE(requiresConfirmation = true),
}

/**
 * A code chat is hosted by its repo's own runtime; the chat runtime that lists it cannot pin, archive,
 * rename or delete it, so its row offers none of those.
 */
public object ChatRowPolicy {
    public fun leadingSwipe(row: SessionRow): List<ChatRowAction> =
        if (row.isCode || row.isArchived) emptyList() else listOf(if (row.isPinned) ChatRowAction.UNPIN else ChatRowAction.PIN)

    /** Declared right to left: the first entry is the one a full swipe runs. */
    public fun trailingSwipe(row: SessionRow): List<ChatRowAction> =
        if (row.isCode) emptyList() else listOf(if (row.isArchived) ChatRowAction.RESTORE else ChatRowAction.ARCHIVE, ChatRowAction.DELETE)

    public fun contextMenu(row: SessionRow): List<ChatRowAction> = when {
        row.isCode -> emptyList()
        row.isArchived -> listOf(ChatRowAction.RESTORE, ChatRowAction.DELETE)
        else -> listOf(ChatRowAction.RENAME, if (row.isPinned) ChatRowAction.UNPIN else ChatRowAction.PIN, ChatRowAction.ARCHIVE, ChatRowAction.DELETE)
    }
}

/** Where a chat in the recents list comes from, shown as the glyph in front of its title. */
public sealed interface ChatRowOrigin {
    public data object Code : ChatRowOrigin

    public data class Project(val name: String?, val icon: String?, val color: String?) : ChatRowOrigin

    /** A chat of no project: no glyph. */
    public data object None : ChatRowOrigin

    public companion object {
        public fun of(row: SessionRow): ChatRowOrigin = when {
            row.isCode -> Code
            row.hasProject -> Project(row.projectName, row.projectIcon, row.projectColor)
            else -> None
        }
    }
}

/** What a list holds: the drawer's first page lists every project's chats, a project's page only its own. */
public sealed interface ChatListScope {
    public data object Recents : ChatListScope

    public data class Project(val id: String) : ChatListScope
}

/** The drawer's rows as one run (pinned first, then by day); archived chats leave and are counted. */
public data class ChatsListLayout(val rows: List<SessionRow>, val archivedCount: Int) {
    val showsArchiveRow: Boolean get() = archivedCount > 0

    public companion object {
        public fun make(sessions: List<SessionRow>, scope: ChatListScope, nowMs: Long, zone: ZoneId): ChatsListLayout {
            // The chat runtime cannot restore or delete code chats, so none is ever archived.
            val inScope = sessions
                .filter { scope is ChatListScope.Recents || (scope is ChatListScope.Project && it.projectId == scope.id) }
                .filterNot { it.isCode && it.isArchived }
            val active = inScope.filterNot { it.isArchived }
            val rows = SessionDateBucket.groups(active, nowMs, zone, { it.isPinned }, { it.updatedMs }).flatMap { it.second }
            return ChatsListLayout(rows, inScope.size - active.size)
        }

        /** Archived chats of every project, most recently archived first, ties by ascending id. */
        public fun archived(sessions: List<SessionRow>): List<SessionRow> =
            sessions.filter { it.isArchived && !it.isCode }
                .sortedWith(compareByDescending<SessionRow> { it.archivedAt ?: 0.0 }.thenBy { it.id })
    }
}
