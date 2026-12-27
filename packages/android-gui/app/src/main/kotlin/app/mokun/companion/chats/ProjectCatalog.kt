package app.mokun.companion.chats

import app.mokun.client.wire.ChatProjectEntry
import app.mokun.client.wire.SessionSummary

/** A chat project of the phone's list: its row in the computer's catalog with the chats the phone holds for it. */
data class ChatProjectGroup(
    val id: String,
    val name: String,
    val sessions: List<SessionSummary>,
    val workspaceRoot: String?,
    val icon: String?,
    val color: String?,
    val pinned: Boolean,
    val archived: Boolean = false,
    val purpose: String = "",
    val fileCount: Int = 0,
    val hasInstructions: Boolean = false,
) {
    val lastActivity: Long get() = sessions.maxOfOrNull { it.updatedMillis } ?: 0L
}

/**
 * The project list the phone shows, taken from the computer's catalog. A chat whose project no longer exists
 * is the leftover of a deleted project, so it is not listed. Without a catalog (offline, an older computer)
 * the chats' own project fields stand in.
 */
object ProjectCatalog {
    const val GENERIC_ID = SessionSummary.GENERIC_PROJECT_ID

    /** The chats the phone lists, each carrying its project's current name, icon, colour and pin. */
    fun reconcile(sessions: List<SessionSummary>, catalog: List<ChatProjectEntry>?): List<SessionSummary> {
        val chats = sessions.filterNot { it.isDesignProject }
        if (catalog == null) return chats
        val byId = catalog.associateBy { it.id }
        return chats.mapNotNull { chat ->
            // A code chat belongs to a repo, which the chat project catalog never lists.
            if (chat.isCode) return@mapNotNull chat
            val id = chat.projectId ?: GENERIC_ID
            if (id == GENERIC_ID) return@mapNotNull chat
            val project = byId[id]?.takeUnless { it.isDesign } ?: return@mapNotNull null
            chat.copy(projectName = project.name, projectIcon = project.icon, projectColor = project.color, projectPinned = project.pinned)
        }
    }

    /** Pinned first, then the computer's order, then recent activity, then name. With a catalog every real project appears, chats or not. */
    fun groups(sessions: List<SessionSummary>, catalog: List<ChatProjectEntry>?): List<ChatProjectGroup> {
        val grouped = sessions.filter { !it.isCode && it.hasProject }.groupBy { it.projectId ?: GENERIC_ID }
        val byId = catalog.orEmpty().associateBy { it.id }
        val ids = catalog?.filter { !it.isDesign && !it.archived && it.id != GENERIC_ID }?.map { it.id }.orEmpty().toSet() + grouped.keys
        return ids.filter { byId[it]?.archived != true }.map { id ->
            val rows = grouped[id].orEmpty()
            val entry = byId[id]
            ChatProjectGroup(
                id = id,
                name = entry?.displayName ?: rows.firstNotNullOfOrNull { it.projectName?.takeIf(String::isNotEmpty) } ?: id,
                sessions = rows,
                workspaceRoot = entry?.workspaceRoot ?: rows.firstNotNullOfOrNull { it.workspaceRoot },
                icon = entry?.icon ?: rows.firstNotNullOfOrNull { it.projectIcon },
                color = entry?.color ?: rows.firstNotNullOfOrNull { it.projectColor },
                pinned = entry?.pinned ?: rows.any { it.projectPinned == true },
                purpose = entry?.summary?.trim().orEmpty(),
                fileCount = entry?.documentCount ?: 0,
                hasInstructions = entry?.hasInstructions ?: false,
            )
        }.sortedWith(
            compareByDescending<ChatProjectGroup> { it.pinned }
                .thenBy { byId[it.id]?.order ?: Int.MAX_VALUE }
                .thenByDescending { it.lastActivity }
                .thenBy { it.name },
        )
    }

    /** The archived projects, by name; only the computer's catalog knows them. */
    fun archivedGroups(sessions: List<SessionSummary>, catalog: List<ChatProjectEntry>?): List<ChatProjectGroup> =
        catalog.orEmpty().filter { it.archived && !it.isDesign && it.id != GENERIC_ID }.map { entry ->
            ChatProjectGroup(
                id = entry.id, name = entry.displayName, sessions = sessions.filter { it.projectId == entry.id },
                workspaceRoot = entry.workspaceRoot, icon = entry.icon, color = entry.color, pinned = entry.pinned,
                archived = true, purpose = entry.summary.trim(), fileCount = entry.documentCount,
                hasInstructions = entry.hasInstructions,
            )
        }.sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.name })
}
