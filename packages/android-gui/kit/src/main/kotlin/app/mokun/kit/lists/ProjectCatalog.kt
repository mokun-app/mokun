package app.mokun.kit.lists

/** One row of the Mac's project catalog: what exists today, whatever the chats say. */
public data class ProjectEntry(
    val id: String,
    val name: String,
    val workspaceRoot: String? = null,
    val icon: String? = null,
    val color: String? = null,
    val pinned: Boolean = false,
    /** A Design-tab project: the chat lists skip it. */
    val isDesign: Boolean = false,
    val archived: Boolean = false,
    val purpose: String = "",
    val fileCount: Int = 0,
    val hasInstructions: Boolean = false,
)

/** A chat project of the phone's list: its catalog row, with the chats the phone holds for it. */
public data class ProjectGroup(
    val id: String,
    val name: String,
    val sessions: List<SessionRow>,
    val workspaceRoot: String?,
    val icon: String?,
    val color: String?,
    val pinned: Boolean = false,
    val archived: Boolean = false,
    val purpose: String = "",
    val fileCount: Int = 0,
    val hasInstructions: Boolean = false,
) {
    val lastActivity: Double get() = sessions.mapNotNull { it.updatedAt }.maxOrNull() ?: 0.0
}

/**
 * The project list the phone shows, taken from the Mac's catalog. A chat whose project no longer exists
 * is the leftover of a deleted project, so it is not listed. Without a catalog (offline, an older Mac)
 * the chats' own project fields stand in.
 */
public object ProjectCatalog {
    private const val GENERIC = SessionRow.GENERIC_PROJECT_ID

    /** The chats the phone lists, each carrying its project's current name, icon, colour and pin. */
    public fun reconcile(sessions: List<SessionRow>, catalog: List<ProjectEntry>?): List<SessionRow> {
        val chats = sessions.filterNot { it.isDesignProject }
        if (catalog == null) return chats
        val byId = catalog.associateByFirst()
        return chats.mapNotNull { chat ->
            val id = chat.projectId ?: GENERIC
            if (chat.isCode || id == GENERIC) return@mapNotNull chat
            val project = byId[id]?.takeUnless { it.isDesign } ?: return@mapNotNull null
            chat.copy(
                projectName = project.name, projectIcon = project.icon, projectColor = project.color,
                projectPinned = project.pinned,
            )
        }
    }

    /** Pinned first, then by recent activity, then by name. */
    public fun groups(sessions: List<SessionRow>, catalog: List<ProjectEntry>?): List<ProjectGroup> {
        val grouped = sessions.filter { !it.isCode && it.hasProject }.groupBy { it.projectId ?: GENERIC }
        val byId = catalog.orEmpty().associateByFirst()
        val ids = catalog
            ?.let { entries -> entries.filter { !it.isDesign && !it.archived && it.id != GENERIC }.map { it.id }.toSet() + grouped.keys }
            ?: grouped.keys
        return ids.filter { byId[it]?.archived != true }.map { id ->
            val rows = grouped[id].orEmpty()
            val entry = byId[id]
            ProjectGroup(
                id = id,
                name = entry?.name ?: rows.mapNotNull { it.projectName }.firstOrNull { it.isNotEmpty() } ?: id,
                sessions = rows,
                workspaceRoot = entry?.workspaceRoot ?: rows.firstNotNullOfOrNull { it.workspaceRoot },
                icon = entry?.icon ?: rows.firstNotNullOfOrNull { it.projectIcon },
                color = entry?.color ?: rows.firstNotNullOfOrNull { it.projectColor },
                pinned = entry?.pinned ?: rows.any { it.projectPinned == true },
                purpose = entry?.purpose ?: "",
                fileCount = entry?.fileCount ?: 0,
                hasInstructions = entry?.hasInstructions ?: false,
            )
        }.sortedWith(
            compareByDescending<ProjectGroup> { it.pinned }.thenByDescending { it.lastActivity }.thenBy { it.name },
        )
    }

    /** The archived projects, by name; only the Mac's catalog knows them. */
    public fun archivedGroups(sessions: List<SessionRow>, catalog: List<ProjectEntry>?): List<ProjectGroup> =
        catalog.orEmpty().filter { it.archived && !it.isDesign && it.id != GENERIC }.map { entry ->
            ProjectGroup(
                id = entry.id, name = entry.name, sessions = sessions.filter { it.projectId == entry.id },
                workspaceRoot = entry.workspaceRoot, icon = entry.icon, color = entry.color, pinned = entry.pinned,
                archived = true, purpose = entry.purpose, fileCount = entry.fileCount, hasInstructions = entry.hasInstructions,
            )
        }.sortedWith { a, b -> NaturalOrder.compare(a.name, b.name) }

    private fun List<ProjectEntry>.associateByFirst(): Map<String, ProjectEntry> =
        LinkedHashMap<String, ProjectEntry>().also { map -> forEach { map.putIfAbsent(it.id, it) } }
}

/** Case-insensitive order with digit runs read as numbers, the way a person sorts names. */
internal object NaturalOrder {
    fun compare(a: String, b: String): Int {
        var i = 0
        var j = 0
        while (i < a.length && j < b.length) {
            if (a[i].isDigit() && b[j].isDigit()) {
                val (x, nextI) = number(a, i)
                val (y, nextJ) = number(b, j)
                if (x != y) return x.compareTo(y)
                i = nextI
                j = nextJ
            } else {
                val c = a[i].lowercaseChar().compareTo(b[j].lowercaseChar())
                if (c != 0) return c
                i++
                j++
            }
        }
        return (a.length - i).compareTo(b.length - j)
    }

    private fun number(s: String, from: Int): Pair<java.math.BigInteger, Int> {
        var end = from
        while (end < s.length && s[end].isDigit()) end++
        return java.math.BigInteger(s.substring(from, end)) to end
    }
}
