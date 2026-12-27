package app.mokun.companion.notify

import app.mokun.client.wire.CompanionState
import app.mokun.kit.notify.ChatRow
import app.mokun.kit.notify.InboxRun
import app.mokun.kit.notify.Snapshot
import app.mokun.kit.notify.Waiting
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull

/** The planner's view of the held state, and of the two automation replies. A row this build cannot read is skipped, never the whole frame. */
object StateSnapshots {
    fun of(state: CompanionState): Snapshot = Snapshot(
        chats = state.sessionActivity.orEmpty().mapValues { (_, a) ->
            ChatRow(a.generating, a.outcome, a.phase, a.error, a.pendingPermission, a.pendingUserInput)
        },
        waiting = waitingOf(state.agentsStatus),
    )

    /** `agentsStatus.unreadCount`; null while the computer sends no agents status. */
    fun unreadOf(status: JsonObject?): Int? = (status?.get("unreadCount") as? JsonPrimitive)?.intOrNull

    fun waitingOf(status: JsonObject?): List<Waiting> = (status?.get("waiting") as? JsonArray).orEmpty().mapNotNull { row ->
        val item = row as? JsonObject ?: return@mapNotNull null
        val id = item.string("sessionId") ?: return@mapNotNull null
        val agent = item.string("agent").orEmpty()
        Waiting(id, item.string("title") ?: agent, listOf(item.string("toolLabel"), item.string("toolName")).firstOrNull { !it.isNullOrEmpty() })
    }

    /** `listAgentInbox`'s `runs`; null when the computer refused. */
    fun inboxOf(result: JsonObject?): List<InboxRun>? {
        if (result == null || (result["success"] as? JsonPrimitive)?.booleanOrNull == false) return null
        return (result["runs"] as? JsonArray).orEmpty().mapNotNull(::runOf)
    }

    private fun runOf(row: JsonElement): InboxRun? {
        val item = row as? JsonObject ?: return null
        val id = item.string("sessionId") ?: return null
        val status = item.string("status") ?: "unknown"
        return InboxRun(
            sessionId = id,
            agent = item.string("agent").orEmpty(),
            title = item.string("title") ?: item.string("agent").orEmpty(),
            status = status,
            endedAt = (item["endedAt"] as? JsonPrimitive)?.doubleOrNull,
            reasonText = item.string("reasonText"),
            notifies = (item["notifies"] as? JsonPrimitive)?.booleanOrNull,
            quiet = (item["quiet"] as? JsonPrimitive)?.booleanOrNull ?: false,
            notifyMode = item.string("notifyMode"),
            hasChat = (item["hasChat"] as? JsonPrimitive)?.booleanOrNull ?: (status != "blocked" && status != "skipped"),
        )
    }

    private fun JsonObject.string(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull
}
