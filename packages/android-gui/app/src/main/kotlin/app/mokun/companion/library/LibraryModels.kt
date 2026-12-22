package app.mokun.companion.library

import app.mokun.client.wire.SessionSummary
import app.mokun.companion.chat.info.FileOrigin
import app.mokun.companion.projects.bool
import app.mokun.companion.projects.items
import app.mokun.companion.projects.long
import app.mokun.companion.projects.str
import app.mokun.companion.projects.sub
import app.mokun.kit.lists.LibraryCategory
import app.mokun.kit.lists.ProjectFilesFilter
import java.text.Normalizer
import kotlinx.serialization.json.JsonObject

/** One file of the computer's Library (`listProjectArtifacts`): a chat's deliverable, a file saved to its project, or an older project document. */
internal data class LibraryEntry(
    val path: String,
    val area: String,
    val size: Long?,
    val modifiedAt: Double?,
    val projectId: String,
    val sessionId: String?,
    val sessionTitle: String?,
    val specKind: String?,
    val inContext: Boolean,
    val origin: FileOrigin,
) {
    /** The same ref can stand in two chats or two projects. */
    val id: String get() = "$projectId/${sessionId.orEmpty()}/$path"
    val name: String get() = path.substringAfterLast('/')
    val category: LibraryCategory get() = LibraryCategory.of(path, specKind)

    /** Saved in the project, or handed over by a design or an automation. */
    val isKept: Boolean get() = area == "library"
    val isFromChat: Boolean get() = area == "session"
}

internal data class LibraryProject(val id: String, val name: String)

internal data class LibraryListing(val entries: List<LibraryEntry>, val projects: List<LibraryProject>, val truncated: Boolean) {
    fun projectName(id: String): String? = projects.firstOrNull { it.id == id }?.name
}

/** A project's chip: the computer's name and how many files it holds, with the project's own icon and colour ids. */
internal data class ProjectChip(val id: String, val name: String, val count: Int, val icon: String? = null, val color: String? = null)

/** The page's pure rules: reading the reply, counting, filtering, and the chat a file is read through. */
internal object LibraryLogic {
    /** Null when the reply is not a listing; a row of another shape is dropped, never an error. */
    fun decode(result: JsonObject): LibraryListing? {
        if (result.bool("success") == false) return null
        val rows = (result["entries"] as? kotlinx.serialization.json.JsonArray) ?: return null
        val entries = rows.mapNotNull { (it as? JsonObject)?.let(::entry) }
        val projects = result.items("projects").mapNotNull { row ->
            val id = row.str("id") ?: return@mapNotNull null
            LibraryProject(id, row.str("name").orEmpty())
        }
        return LibraryListing(entries, projects, result.bool("truncated") == true)
    }

    private fun entry(row: JsonObject): LibraryEntry? {
        val path = row.str("path") ?: return null
        val area = row.str("area") ?: return null
        val project = row.str("projectId") ?: return null
        return LibraryEntry(
            path, area, row.long("size"), (row["modifiedAt"] as? kotlinx.serialization.json.JsonPrimitive)?.content?.toDoubleOrNull(),
            project, row.str("sessionId"), row.str("sessionTitle"), row.str("specKind"), row.bool("inContext") == true, FileOrigin.of(row.sub("origin")),
        )
    }

    fun counts(entries: List<LibraryEntry>): Map<ProjectFilesFilter, Int> = mapOf(
        ProjectFilesFilter.ALL to entries.size,
        ProjectFilesFilter.KEPT to entries.count { it.isKept },
        ProjectFilesFilter.FROM_CHATS to entries.count { it.isFromChat },
        ProjectFilesFilter.IN_CONTEXT to entries.count { it.inContext },
    )

    fun categories(entries: List<LibraryEntry>): List<LibraryCategory> = LibraryCategory.present(entries.map { it.category })

    /**
     * A chip per project that has files, in the listing's order; the selected one stays even at none. No chips
     * unless two projects have files or one is selected, so the filter can always be taken off.
     */
    fun projectChips(entries: List<LibraryEntry>, projects: List<LibraryProject>, selected: String?): List<ProjectChip> {
        val counts = entries.groupingBy { it.projectId }.eachCount()
        val chips = projects.map { ProjectChip(it.id, it.name, counts[it.id] ?: 0) }.filter { it.count > 0 || it.id == selected }
        return if (selected != null || chips.size >= 2) chips else emptyList()
    }

    /** Newest change first; [query] matches the file name, the chat title or the project name, ignoring case and accents. */
    fun filter(
        entries: List<LibraryEntry>,
        kind: ProjectFilesFilter,
        category: LibraryCategory?,
        projectId: String?,
        query: String,
        projectName: (String) -> String?,
    ): List<LibraryEntry> {
        val needle = fold(query.trim())
        return entries.filter { entry ->
            val kindOk = when (kind) {
                ProjectFilesFilter.ALL -> true
                ProjectFilesFilter.KEPT -> entry.isKept
                ProjectFilesFilter.IN_CONTEXT -> entry.inContext
                ProjectFilesFilter.FROM_CHATS -> entry.isFromChat
            }
            kindOk && (category == null || entry.category == category) && (projectId == null || entry.projectId == projectId) &&
                (needle.isEmpty() || listOfNotNull(entry.name, entry.sessionTitle, projectName(entry.projectId)).any { fold(it).contains(needle) })
        }.sortedByDescending { it.modifiedAt ?: 0.0 }
    }

    /** Case and accents removed, so "cafe" finds "Café". */
    internal fun fold(text: String): String =
        Normalizer.normalize(text, Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").lowercase()

    /**
     * The chat whose artifacts route serves [entry]: a chat's file through that chat; a saved file through the
     * chat it came from, else any chat of its project. Null for an older project document, which has no chat
     * ref, or a project the phone lists no chat of.
     */
    fun readingSessionId(entry: LibraryEntry, sessions: List<SessionSummary>): String? = when (entry.area) {
        "session" -> entry.sessionId
        "library" -> entry.sessionId?.takeIf { id -> sessions.any { it.id == id } }
            ?: sessions.firstOrNull { !it.isCode && (it.projectId ?: GENERIC_PROJECT) == entry.projectId }?.id
        else -> null
    }

    /** The id the computer files chats of no project under. */
    private const val GENERIC_PROJECT = "default-chat"
}
