package app.mokun.companion.automations

import app.mokun.companion.projects.bool
import app.mokun.companion.projects.items
import app.mokun.companion.projects.long
import app.mokun.companion.projects.num
import app.mokun.companion.projects.str
import app.mokun.companion.projects.sub
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject

/** A run that waits for an answer (`agentsStatus.waiting`). */
data class AgentWaiting(
    val sessionId: String,
    val agent: String,
    val title: String,
    val projectId: String,
    val toolName: String?,
    /** [toolName] as a person reads it. */
    val toolLabel: String?,
    val reason: String?,
    /** The pending ask's tool call id; an answer names it so a replaced ask is not answered by mistake. */
    val askId: String?,
    /** Present on a dry run's question about one tool of a connected app: run it for real or skip it. */
    val dryRun: DryRunAsk?,
) {
    /** What the run asks for, in the words a person reads. */
    val askLabel: String? get() = listOfNotNull(toolLabel, toolName).firstOrNull { it.isNotEmpty() }

    companion object {
        fun of(o: JsonObject): AgentWaiting? {
            val sessionId = o.str("sessionId") ?: return null
            val agent = o.str("agent").orEmpty()
            return AgentWaiting(
                sessionId, agent, o.str("title") ?: agent, o.str("projectId").orEmpty(), o.str("toolName"), o.str("toolLabel"),
                o.str("reason"), o.str("askId"), o.sub("dryRun")?.let { DryRunAsk(DryRunHint.of(it.str("hint"))) },
            )
        }
    }
}

/** What the server says about the tool of a dry run's question; a claim, not a class. */
enum class DryRunHint {
    Reads, Destructive;

    companion object {
        fun of(wire: String?): DryRunHint? = when (wire) {
            "reads" -> Reads
            "destructive" -> Destructive
            else -> null
        }
    }
}

data class DryRunAsk(val hint: DryRunHint?)

/** One agent of the visible scopes (`agentsStatus.agents`). */
data class AgentStatusEntry(
    val name: String,
    val title: String,
    val projectId: String,
    /** ISO 8601; absent when paused or without a schedule. */
    val nextRunAt: String?,
    val paused: Boolean,
    /** The agent waits for the person to trust it on the computer. */
    val needsTrust: Boolean,
) {
    companion object {
        fun of(o: JsonObject): AgentStatusEntry? {
            val name = o.str("name") ?: return null
            val codes = o.items("diagnostics").mapNotNull { it.str("code") }
            return AgentStatusEntry(
                name, o.str("title") ?: name, o.str("projectId").orEmpty(), o.str("nextRunAt"), o.bool("paused") ?: false,
                "needs_trust" in codes || TrustState.needsConsent(o.str("trust")),
            )
        }
    }
}

object TrustState {
    /** `untrusted` or `changed` until the person trusted the file on the computer; anything else counts as trusted. */
    fun needsConsent(trust: String?): Boolean = trust == "untrusted" || trust == "changed"
}

/** The `agentsStatus` state field. */
data class AgentsStatus(
    val waiting: List<AgentWaiting> = emptyList(),
    /** Finished unattended runs the person has not opened (quiet ones excluded). */
    val unreadCount: Int = 0,
    /** Global pause: no schedule or folder start anywhere. */
    val paused: Boolean = false,
    val agents: List<AgentStatusEntry> = emptyList(),
) {
    /** The status entry of a listed agent: by project and handle; a summary without a project matches only an unambiguous handle. */
    fun entryFor(agent: AgentSummary): AgentStatusEntry? {
        val named = agents.filter { it.name == agent.name }
        if (agent.projectId.isNotEmpty()) return named.firstOrNull { it.projectId == agent.projectId }
        return named.singleOrNull()
    }

    companion object {
        fun of(o: JsonObject?): AgentsStatus = o?.let {
            AgentsStatus(
                it.items("waiting").mapNotNull(AgentWaiting::of), it.long("unreadCount")?.toInt() ?: 0, it.bool("paused") ?: false,
                it.items("agents").mapNotNull(AgentStatusEntry::of),
            )
        } ?: AgentsStatus()
    }
}

/** One agent as the roster shows it (`listAgents`; the definition's file path is never sent to a phone). */
data class AgentSummary(
    val name: String,
    val title: String,
    val source: String,
    val paused: Boolean,
    val nextRunAt: String?,
    /** The chat project the agent belongs to; empty for an app-wide agent. */
    val projectId: String,
    val trust: String?,
    /** The one status the runtime ranked for the row and its name in the phone's language; an older computer sends neither. */
    val status: String? = null,
    val statusLabel: String? = null,
) {
    val id: String get() = "$projectId|$source|$name"

    /** The scope a pause addresses; null for read-only imports. */
    val writeScope: String? get() = source.takeIf { it == "project" || it == "user" }

    companion object {
        fun of(o: JsonObject): AgentSummary? {
            val name = o.str("name") ?: return null
            return AgentSummary(
                name, o.str("title") ?: name, o.str("source") ?: "project", o.bool("paused") ?: false, o.str("nextRunAt"),
                o.str("projectId").orEmpty(), o.str("trust"), o.str("status"), o.str("statusLabel"),
            )
        }
    }
}

enum class InboxFilter(val wire: String) { All("all"), Unread("unread"), Problems("problems") }

/** One run in the cross-agent results inbox (`listAgentInbox`). */
data class InboxRun(
    val sessionId: String,
    val agent: String,
    val title: String,
    /** `running`, `waiting`, `completed`, `failed`, `cancelled`, `skipped`, `blocked` or a value a newer computer adds. */
    val status: String,
    /** Epoch ms. */
    val startedAt: Double,
    val endedAt: Double?,
    val unread: Boolean,
    val problem: Boolean,
    /** Why the run did not go well, as the runtime words it for a phone. */
    val reasonText: String?,
    /** An older computer named codes and no words for them. */
    val unworded: Boolean,
    val skipCount: Int?,
    /** False for a record of an occurrence that never started: its id opens no chat. */
    val hasChat: Boolean,
) {
    companion object {
        fun of(o: JsonObject): InboxRun? {
            val sessionId = o.str("sessionId") ?: return null
            val status = o.str("status") ?: "unknown"
            val agent = o.str("agent").orEmpty()
            val reasonText = o.str("reasonText")?.takeIf { it.isNotBlank() }
            return InboxRun(
                sessionId, agent, o.str("title") ?: agent, status, o.num("startedAt") ?: 0.0, o.num("endedAt"),
                o.bool("unread") ?: false, o.bool("problem") ?: false, reasonText,
                reasonText == null && !(o["reasonCodes"] as? JsonArray).isNullOrEmpty(),
                o.long("skipCount")?.toInt(), o.bool("hasChat") ?: (status != "blocked" && status != "skipped"),
            )
        }
    }
}
