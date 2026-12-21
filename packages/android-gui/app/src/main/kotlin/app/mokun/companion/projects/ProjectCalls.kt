package app.mokun.companion.projects

import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** One project as `getChatProject` reads it: the part the catalog does not carry (the instructions). */
data class ProjectDetail(val id: String, val name: String?, val icon: String?, val color: String?, val instructions: String?, val pinned: Boolean?)

/** A project the computer just made. */
data class CreatedProject(val id: String, val name: String, val workspaceRoot: String?, val icon: String?, val color: String?)

/** What an edit changes; a field left null is not sent, so it stays as the computer holds it. */
data class ProjectEdit(
    val name: String? = null,
    val icon: String? = null,
    val color: String? = null,
    val instructions: String? = null,
    val pinned: Boolean? = null,
    val archived: Boolean? = null,
)

/**
 * The chat-project methods of the companion tier. A code runtime's listener has none of them, so a call on
 * that surface is not sent.
 */
class ProjectCalls(private val line: HostLine, private val surface: HostSurface = HostSurface.Chat) {
    fun allows(method: String): Boolean = HostMethods.allows(method, surface)

    suspend fun detail(id: String): HostResult<ProjectDetail> = guarded("getChatProject") {
        line.call("getChatProject", buildJsonObject { put("id", id) }).read { result ->
            result.sub("project")?.let { p ->
                ProjectDetail(id, p.str("name"), p.str("icon"), p.str("color"), p.str("instructions"), p.bool("pinned"))
            }
        }
    }

    suspend fun create(name: String, icon: String?, color: String?): HostResult<CreatedProject> = guarded("createChatProject") {
        val params = buildJsonObject {
            put("name", name)
            icon?.let { put("icon", it) }
            color?.let { put("color", it) }
        }
        line.call("createChatProject", params).read { result ->
            result.sub("project")?.let { p -> p.str("id")?.let { CreatedProject(it, p.str("name") ?: name, p.str("workspaceRoot"), p.str("icon"), p.str("color")) } }
        }
    }

    suspend fun update(id: String, edit: ProjectEdit): HostResult<Unit> = guarded("updateChatProject") {
        val params = buildJsonObject {
            put("id", id)
            edit.name?.let { put("name", it) }
            edit.icon?.let { put("icon", it) }
            edit.color?.let { put("color", it) }
            edit.instructions?.let { put("instructions", it) }
            edit.pinned?.let { put("pinned", JsonPrimitive(it)) }
            edit.archived?.let { put("archived", JsonPrimitive(it)) }
        }
        line.call("updateChatProject", params).read { Unit }
    }

    /** Deletes the project and every chat in it; the computer names it by its folder and its id. */
    suspend fun delete(workspaceRoot: String, projectId: String): HostResult<Unit> = guarded("deleteProject") {
        line.call("deleteProject", buildJsonObject { put("workspaceRoot", workspaceRoot); put("projectId", projectId) }).read { Unit }
    }

    private fun <T, R> HostResult<T>.read(parse: (T) -> R?): HostResult<R> = when (this) {
        is HostResult.Done -> parse(value)?.let { HostResult.Done(it) } ?: HostResult.Refused(null)
        is HostResult.Refused -> this
        HostResult.NoAnswer -> HostResult.NoAnswer
    }

    private suspend inline fun <T> guarded(method: String, call: () -> HostResult<T>): HostResult<T> =
        if (allows(method)) call() else HostResult.Refused(null)
}
