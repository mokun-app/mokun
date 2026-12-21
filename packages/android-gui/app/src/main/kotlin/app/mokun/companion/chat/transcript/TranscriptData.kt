package app.mokun.companion.chat.transcript

import app.mokun.client.api.ActionReply
import app.mokun.client.api.CompanionActions
import app.mokun.client.api.refusalReason
import app.mokun.client.wire.LiveTurnPresentation
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.client.wire.Wire
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/** The whole output and failure of a tool row whose detail carries only previews. */
internal data class StepBodies(val output: String?, val failure: String?)

/**
 * What the transcript reads or does beyond the state stream. A null or non-null refusal is the runtime's
 * own reason: the screen words it by the kind of action, never by the reason's text.
 */
internal interface TranscriptData {
    suspend fun fullText(sessionId: String, messageId: String): String?

    suspend fun turnSteps(sessionId: String, turnId: String): List<TurnStepSnapshot>?

    suspend fun stepBodies(sessionId: String, messageId: String): StepBodies?

    /** Null when done, else the refusal reason. */
    suspend fun rewind(sessionId: String, runId: String): String?

    suspend fun revertFile(sessionId: String, runId: String, path: String): String?

    suspend fun regenerate(sessionId: String, userMessageId: String, assistantMessageId: String): String?
}

/** [TranscriptData] over the connection's actions; every read names its chat in `id`. */
internal class ActionsTranscriptData(private val actions: CompanionActions) : TranscriptData {
    private fun params(vararg pairs: Pair<String, String>) = JsonObject(pairs.associate { it.first to JsonPrimitive(it.second) })

    private suspend fun read(method: String, sessionId: String, vararg pairs: Pair<String, String>): JsonObject? {
        val reply = actions.call(method, params("id" to sessionId, *pairs), sessionId) as? ActionReply.Answered ?: return null
        val result = reply.result as? JsonObject ?: return null
        return result.takeUnless { (it["success"] as? JsonPrimitive)?.contentOrNull == "false" }
    }

    override suspend fun fullText(sessionId: String, messageId: String): String? =
        (read("fetchMessageDetails", sessionId, "messageId" to messageId)?.get("message") as? JsonObject)
            ?.get("text").let { (it as? JsonPrimitive)?.contentOrNull }?.takeIf { it.isNotEmpty() }

    override suspend fun turnSteps(sessionId: String, turnId: String): List<TurnStepSnapshot>? {
        val turn = read("fetchTurnDetails", sessionId, "turnId" to turnId)?.get("turn") as? JsonObject ?: return null
        val presentation = Wire.row(LiveTurnPresentation.serializer(), turn["turnPresentation"]) ?: return null
        return presentation.steps.takeIf { it.isNotEmpty() }
    }

    override suspend fun stepBodies(sessionId: String, messageId: String): StepBodies? {
        val message = read("fetchMessageDetails", sessionId, "messageId" to messageId)?.get("message") as? JsonObject ?: return null
        fun text(key: String) = (message[key] as? JsonPrimitive)?.contentOrNull
        return StepBodies(text("output"), text("failure")).takeIf { it.output != null || it.failure != null }
    }

    override suspend fun rewind(sessionId: String, runId: String): String? =
        actions.call("rewindTo", params("runId" to runId), sessionId).refusalReason()

    override suspend fun revertFile(sessionId: String, runId: String, path: String): String? =
        actions.call("revertCheckpointFile", params("runId" to runId, "path" to path), sessionId).refusalReason()

    override suspend fun regenerate(sessionId: String, userMessageId: String, assistantMessageId: String): String? =
        actions.call(
            "regenerateResponse",
            params("userMessageId" to userMessageId, "assistantMessageId" to assistantMessageId),
            sessionId,
        ).refusalReason()
}
