package app.mokun.kit.lists

/** A chat of the list as the host sends it; times are milliseconds since the epoch. */
public data class SessionRow(
    val id: String,
    val title: String? = null,
    val projectId: String? = null,
    val projectName: String? = null,
    val updatedAt: Double? = null,
    val workspaceRoot: String? = null,
    val kind: String? = null,
    val projectIcon: String? = null,
    val projectColor: String? = null,
    val projectPinned: Boolean? = null,
    val archivedAt: Double? = null,
    val pinnedAt: Double? = null,
    /** The chat's project is a Design-tab project; the phone shows none of those. */
    val projectDesign: Boolean? = null,
) {
    val isArchived: Boolean get() = archivedAt != null
    val isPinned: Boolean get() = pinnedAt != null

    /** A chat of a repo's code runtime, opened on that repo's own surface. */
    val isCode: Boolean get() = kind == "code"

    /** A row without a timestamp sorts as the epoch. */
    val updatedMs: Long get() = (updatedAt ?: 0.0).toLong()

    /** The chat sits in a project of its own; the shared chat space is no project. */
    val hasProject: Boolean get() = projectId?.let { it != GENERIC_PROJECT_ID } ?: false

    val isDesignProject: Boolean get() = projectDesign == true

    public companion object {
        public const val GENERIC_PROJECT_ID: String = "default-chat"
    }
}
