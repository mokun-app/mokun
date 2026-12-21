package app.mokun.companion.projects

import app.mokun.companion.chats.ChatProjectGroup

/** What a person can do with a project from its page or its row. */
enum class ProjectAction { Edit, Pin, Unpin, Archive, Restore, Delete }

/** Which actions a project offers: only those the computer lets a paired phone call. Delete needs the project's folder. */
object ProjectActionPolicy {
    fun actions(project: ChatProjectGroup, calls: ProjectCalls): List<ProjectAction> {
        val update = calls.allows("updateChatProject")
        val head = when {
            !update -> emptyList()
            project.archived -> listOf(ProjectAction.Restore)
            else -> listOf(ProjectAction.Edit, if (project.pinned) ProjectAction.Unpin else ProjectAction.Pin, ProjectAction.Archive)
        }
        val delete = if (calls.allows("deleteProject") && project.workspaceRoot != null) listOf(ProjectAction.Delete) else emptyList()
        return head + delete
    }

    /** The one place a person is asked: a project's delete takes its chats with it. */
    fun asksFirst(action: ProjectAction): Boolean = action == ProjectAction.Delete

    /** Whether a new project can be made from this phone. */
    fun canCreate(calls: ProjectCalls): Boolean = calls.allows("createChatProject")
}

/** Why an action did not go through, in the terms a screen words. */
sealed interface ProjectFailure {
    /** The computer said no; [reason] is its own words when it gave some. */
    data class Refused(val reason: String?) : ProjectFailure

    data object NoAnswer : ProjectFailure
}

internal fun HostResult<*>.failure(): ProjectFailure? = when (this) {
    is HostResult.Done -> null
    is HostResult.Refused -> ProjectFailure.Refused(reason)
    HostResult.NoAnswer -> ProjectFailure.NoAnswer
}

/**
 * Runs the actions that need no sheet, for the project page and for any list that offers them. The list is
 * read again after a success so what the person sees is what the computer holds.
 */
class ProjectActionRunner(private val calls: ProjectCalls, private val refresh: suspend () -> Unit) {
    /** Null when it went through; Delete must have been asked about before this is called. */
    suspend fun run(action: ProjectAction, project: ChatProjectGroup): ProjectFailure? {
        val result = when (action) {
            ProjectAction.Pin -> calls.update(project.id, ProjectEdit(pinned = true))
            ProjectAction.Unpin -> calls.update(project.id, ProjectEdit(pinned = false))
            ProjectAction.Archive -> calls.update(project.id, ProjectEdit(archived = true))
            ProjectAction.Restore -> calls.update(project.id, ProjectEdit(archived = false))
            ProjectAction.Delete -> project.workspaceRoot?.let { calls.delete(it, project.id) } ?: HostResult.Refused(null)
            ProjectAction.Edit -> return null
        }
        if (result is HostResult.Done) refresh()
        return result.failure()
    }
}
