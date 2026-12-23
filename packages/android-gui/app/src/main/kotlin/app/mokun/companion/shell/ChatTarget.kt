package app.mokun.companion.shell

import app.mokun.client.wire.SessionSummary
import java.util.UUID
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull

/** The project a draft chat starts in; no project on the draft means the shared chat space. */
data class DraftProject(val id: String, val name: String, val icon: String? = null, val color: String? = null, val workspaceRoot: String? = null)

/** A repo of the computer a code chat runs in. */
data class CodeRepo(val projectId: String, val name: String)

/** What the main screen shows. */
sealed interface ChatTarget {
    /**
     * A chat the computer does not know yet: the first send creates it. Opening the app or tapping New chat
     * never creates one on the computer.
     */
    data class Draft(
        val id: String = UUID.randomUUID().toString(),
        val project: DraftProject? = null,
        val incognito: Boolean = false,
        /** A code draft starts in this repo, on that repo's own runtime, and is never incognito. */
        val code: CodeRepo? = null,
    ) : ChatTarget

    data class Chat(val session: SessionSummary) : ChatTarget

    /** Stable while the same chat stays on screen, so the composer keeps its text. */
    val viewId: String
        get() = when (this) {
            is Draft -> "draft-$id" + (code?.let { "-${it.projectId}" } ?: "")
            is Chat -> session.id
        }

    /** The repo whose runtime this target is read on, or null for the chat runtime. */
    val repo: CodeRepo?
        get() = when (this) {
            is Draft -> code
            is Chat -> if (session.isCode) session.projectId?.takeIf(String::isNotEmpty)?.let { CodeRepo(it, session.projectName ?: it) } else null
        }
}

/** The target as one string for `SavedStateHandle`, so the screen survives the process being killed. */
object ChatTargetCodec {
    fun encode(target: ChatTarget): String = when (target) {
        is ChatTarget.Chat -> JsonObject(
            mapOf(
                "chat" to JsonPrimitive(target.session.id),
                "kind" to (target.session.kind?.let(::JsonPrimitive) ?: JsonNull),
                "projectId" to (target.session.projectId?.let(::JsonPrimitive) ?: JsonNull),
                "projectName" to (target.session.projectName?.let(::JsonPrimitive) ?: JsonNull),
            ),
        )
        is ChatTarget.Draft -> JsonObject(
            mapOf(
                "draft" to JsonPrimitive(target.id),
                "incognito" to JsonPrimitive(target.incognito),
                "project" to (target.project?.let { project -> JsonObject(mapOf("id" to JsonPrimitive(project.id), "name" to JsonPrimitive(project.name))) } ?: JsonNull),
                "code" to (target.code?.let { repo -> JsonObject(mapOf("id" to JsonPrimitive(repo.projectId), "name" to JsonPrimitive(repo.name))) } ?: JsonNull),
            ),
        )
    }.toString()

    /** The target of [text]; a chat is resolved to its row by [resolve], which may know only the id. */
    fun decode(text: String?, resolve: (String) -> SessionSummary): ChatTarget? {
        val obj = text?.let { runCatching { Json.parseToJsonElement(it) as? JsonObject }.getOrNull() } ?: return null
        (obj["chat"] as? JsonPrimitive)?.contentOrNull?.let { return ChatTarget.Chat(recalled(resolve(it), obj)) }
        val id = (obj["draft"] as? JsonPrimitive)?.contentOrNull ?: return null
        fun named(key: String) = (obj[key] as? JsonObject)?.let { entry ->
            val entryId = (entry["id"] as? JsonPrimitive)?.contentOrNull ?: return@let null
            entryId to ((entry["name"] as? JsonPrimitive)?.contentOrNull ?: entryId)
        }
        return ChatTarget.Draft(
            id = id,
            project = named("project")?.let { DraftProject(it.first, it.second) },
            incognito = (obj["incognito"] as? JsonPrimitive)?.booleanOrNull ?: false,
            code = named("code")?.let { CodeRepo(it.first, it.second) },
        )
    }
}

/** [row] with what was saved of it filled in: before the list is read, it says which runtime the chat is on. */
private fun recalled(row: SessionSummary, saved: JsonObject): SessionSummary {
    fun text(key: String) = (saved[key] as? JsonPrimitive)?.contentOrNull
    return row.copy(
        kind = row.kind ?: text("kind"),
        projectId = row.projectId ?: text("projectId"),
        projectName = row.projectName ?: text("projectName"),
    )
}

/** Rules about moving between targets. */
object ChatShellPolicy {
    /** The open chat left the list (deleted) or was archived: the main screen falls back to a new draft. */
    fun chatLeftList(id: String, old: List<SessionSummary>, new: List<SessionSummary>): Boolean {
        if (old.none { it.id == id }) return false
        val now = new.firstOrNull { it.id == id } ?: return true
        return now.isArchived
    }

    /** Switching away from an incognito chat deletes it, so it asks first; staying on it asks nothing. */
    fun asksBeforeLeaving(current: ChatTarget, next: ChatTarget, currentIsIncognito: Boolean): Boolean = currentIsIncognito && current != next

    /** Where a tapped notification goes: the chat's row in the list; null while the list does not hold it. */
    fun notificationTarget(sessionId: String, sessions: List<SessionSummary>): ChatTarget? =
        sessions.firstOrNull { it.id == sessionId }?.let(ChatTarget::Chat)
}

/** When the chat shell stands without a live connection. */
object HomeShellPolicy {
    /**
     * Once connected, and right away when the phone holds this computer's chats: an absent computer then
     * shows as the chat's banner over its kept copy. A hard stop (pairing, certificate) keeps its own screen,
     * since only acting on it helps.
     */
    fun showsShell(hasConnected: Boolean, connected: Boolean, stopped: Boolean, holdsKept: Boolean): Boolean = when {
        hasConnected || connected -> true
        stopped -> false
        else -> holdsKept
    }
}
