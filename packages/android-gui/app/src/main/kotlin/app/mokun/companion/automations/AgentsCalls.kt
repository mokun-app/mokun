package app.mokun.companion.automations

import app.mokun.client.api.ActionReply
import app.mokun.client.api.CompanionActions
import app.mokun.companion.projects.HostMethods
import app.mokun.companion.projects.bool
import app.mokun.companion.projects.items
import app.mokun.companion.projects.str
import app.mokun.companion.projects.sub
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** What one call to the computer came to; the seam this slice is tested over. */
sealed interface AgentsReply {
    /** [result] is the `result` object, null when the computer sent none; [accepted] is false for a refusal in the transport's own terms. */
    data class Answered(val accepted: Boolean, val result: JsonObject?) : AgentsReply

    data object NoAnswer : AgentsReply
}

fun interface AgentsLine {
    suspend fun call(method: String, params: JsonObject, sessionId: String?): AgentsReply

    companion object {
        fun over(actions: CompanionActions): AgentsLine = AgentsLine { method, params, sessionId ->
            when (val reply = actions.call(method, params, sessionId)) {
                is ActionReply.Answered -> AgentsReply.Answered(reply.isOk, reply.result as? JsonObject)
                is ActionReply.NoAnswer -> AgentsReply.NoAnswer
            }
        }
    }
}

/** How a person answers a run that waits for permission. */
enum class WaitingChoice {
    /** Allow this one call. */
    Once,

    /** Deny the ask and end the run. */
    End,

    /** A dry run's question about a tool of a connected app: do not run it; the run goes on with the call simulated. */
    Skip,
}

/** A refusal or a missing answer, in what the screen words. */
sealed interface AgentFailure {
    data object NoAnswer : AgentFailure

    /** The ask was answered or replaced meanwhile. */
    data object Stale : AgentFailure

    /** A refusal the computer named without a sentence for it. */
    data object Unworded : AgentFailure

    /** The computer's own words. */
    data class Said(val text: String) : AgentFailure
}

/**
 * The agent methods of the companion tier (`IPC_COMPANION_METHODS`). The computer decides everything:
 * a call is a request, and its reply says whether it was taken.
 */
class AgentsCalls(private val line: AgentsLine, private val refresh: suspend () -> Unit = {}) {
    fun allows(method: String): Boolean = HostMethods.allows(method)

    /** The roster; null when the computer did not answer it. */
    suspend fun agents(): List<AgentSummary>? =
        succeeded("listAgents", JsonObject(emptyMap()))?.items("agents")?.mapNotNull(AgentSummary::of)

    /** The results inbox for [filter]; null when the computer did not answer it. */
    suspend fun inbox(filter: InboxFilter, limit: Int = INBOX_LIMIT): List<InboxRun>? =
        succeeded("listAgentInbox", buildJsonObject { put("filter", filter.wire); put("limit", limit) })?.items("runs")?.mapNotNull(InboxRun::of)

    /** Starts a run chat now; the chat's id, or why not. */
    suspend fun run(agent: AgentSummary, statusProjectId: String?): Result<String?> {
        val projectId = agent.projectId.ifEmpty { statusProjectId.orEmpty() }
        val params = buildJsonObject {
            put("name", agent.name)
            if (projectId.isNotEmpty()) put("projectId", projectId)
        }
        val result = call("runAgent", params)
        failure(result)?.let { return Result.Failed(it) }
        refresh()
        return Result.Done(result?.str("sessionId"))
    }

    suspend fun setPaused(agent: AgentSummary, paused: Boolean): AgentFailure? {
        val scope = agent.writeScope ?: return null
        val result = call("setAgentPaused", buildJsonObject { put("name", agent.name); put("scope", scope); put("paused", paused) })
        refresh()
        return failure(result)
    }

    suspend fun setAllPaused(paused: Boolean): AgentFailure? {
        val result = call("setAgentsPaused", buildJsonObject { put("paused", paused) })
        refresh()
        return failure(result)
    }

    /** Answers a waiting run's ask in that run's chat: the usual `resolvePermission` / `cancel`, named for the run rather than the focus. */
    suspend fun answer(item: AgentWaiting, choice: WaitingChoice): AgentFailure? {
        val ask = askParams(item, allowed = choice == WaitingChoice.Once)
        val failure = when (choice) {
            WaitingChoice.Once, WaitingChoice.Skip -> failure(call("resolvePermission", ask, item.sessionId))
            WaitingChoice.End -> {
                // Deny first so the parked ask settles; it may already be gone.
                call("resolvePermission", ask, item.sessionId)
                failure(call("cancel", JsonObject(emptyMap()), item.sessionId))
            }
        }
        refresh()
        return failure
    }

    /** A call's outcome: a run's id or its failure. */
    sealed interface Result<out T> {
        data class Done<T>(val value: T) : Result<T>

        data class Failed(val failure: AgentFailure) : Result<Nothing>
    }

    private fun askParams(item: AgentWaiting, allowed: Boolean): JsonObject = buildJsonObject {
        item.askId?.takeIf { it.isNotEmpty() }?.let { put("toolCallId", it) }
        put("allowed", JsonPrimitive(allowed))
    }

    private suspend fun succeeded(method: String, params: JsonObject): JsonObject? =
        call(method, params)?.takeIf { it.bool("success") == true }

    /** The `result` object, or null when nothing readable came back. */
    private suspend fun call(method: String, params: JsonObject, sessionId: String? = null): JsonObject? {
        if (!allows(method)) return null
        return (line.call(method, params, sessionId) as? AgentsReply.Answered)?.takeIf { it.accepted }?.result
    }

    private fun failure(result: JsonObject?): AgentFailure? {
        if (result == null) return AgentFailure.NoAnswer
        if (result.bool("success") == true) return null
        val cause = (result.str("error")?.trim()?.takeIf { it.isNotEmpty() }) ?: result.str("reason")?.trim()?.takeIf { it.isNotEmpty() }
        if (cause == "stale_ask") return AgentFailure.Stale
        val problems = result.sub("blocked")?.items("problems").orEmpty()
        if (problems.isNotEmpty()) return problemSentences(problems)
        // An older computer repeats the code as `error`; a sentence beside the code is shown.
        val code = result.str("errorCode")
        if (code != null && (cause == null || cause == code)) return AgentFailure.Unworded
        return cause?.let(AgentFailure::Said) ?: AgentFailure.NoAnswer
    }

    /**
     * The problems' own sentences, each said once: a phone gets them without the computer's paths, which the
     * reply's `error` line still holds.
     */
    private fun problemSentences(problems: List<JsonObject>): AgentFailure {
        val said = problems.mapNotNull { it.str("text")?.takeIf(String::isNotEmpty) }.distinct()
        return if (said.isEmpty()) AgentFailure.Unworded else AgentFailure.Said(said.joinToString(" "))
    }

    private companion object {
        /** The computer's own bound is 500 rows; a page of the phone shows the latest few. @provenance design */
        const val INBOX_LIMIT = 50
    }
}
