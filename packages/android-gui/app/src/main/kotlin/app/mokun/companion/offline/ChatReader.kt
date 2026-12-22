package app.mokun.companion.offline

import app.mokun.client.api.ActionReply
import app.mokun.client.api.CompanionActions
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/** The reads the quiet fetch makes of the computer; a null is "no answer or refused", never a guess. */
interface ChatReader {
    /** The `peekSession` result of one chat: its transcript rows. */
    suspend fun peek(sessionId: String): JsonObject?

    /** The `turn` object of `fetchTurnDetails`. */
    suspend fun turn(sessionId: String, turnId: String): JsonObject?

    /** The whole text of a message the transcript cut to a preview. */
    suspend fun fullText(sessionId: String, messageId: String): String?
}

/** [ChatReader] over the connection's actions; every read names its chat, so a focus change elsewhere cannot misroute it. */
class ActionsChatReader(private val actions: CompanionActions) : ChatReader {
    private suspend fun result(method: String, sessionId: String, vararg more: Pair<String, String>): JsonObject? {
        val params = JsonObject(mapOf("id" to JsonPrimitive(sessionId)) + more.associate { it.first to JsonPrimitive(it.second) })
        val reply = actions.call(method, params, sessionId) as? ActionReply.Answered ?: return null
        val body = reply.result as? JsonObject ?: return null
        return body.takeUnless { (it["success"] as? JsonPrimitive)?.contentOrNull == "false" }
    }

    override suspend fun peek(sessionId: String): JsonObject? = result("peekSession", sessionId)

    override suspend fun turn(sessionId: String, turnId: String): JsonObject? =
        result("fetchTurnDetails", sessionId, "turnId" to turnId)?.get("turn") as? JsonObject

    override suspend fun fullText(sessionId: String, messageId: String): String? =
        ((result("fetchMessageDetails", sessionId, "messageId" to messageId)?.get("message") as? JsonObject)?.get("text") as? JsonPrimitive)
            ?.contentOrNull?.takeIf { it.isNotEmpty() }
}
