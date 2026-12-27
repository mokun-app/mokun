package app.mokun.client.api

import app.mokun.client.net.HttpOutcome
import app.mokun.client.net.NoAnswerCause
import app.mokun.client.net.PinnedHttp
import app.mokun.client.net.execute
import java.util.UUID
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

/** What the connection must hear about from every answer, whichever call it came from. */
public interface AnswerListener {
    /** 401: the host does not know this token; trying again cannot help. */
    public fun onUnauthorized()

    /** Another certificate answered. */
    public fun onPinRejected()

    public companion object {
        public val None: AnswerListener = object : AnswerListener {
            override fun onUnauthorized() = Unit

            override fun onPinRejected() = Unit
        }
    }
}

/**
 * `POST /api/action` for one computer and one surface.
 *
 * - The envelope is `{id, method, params}`, plus `sessionId` for exactly the methods the contract
 *   names as session-scoped: a focus change elsewhere can never route a send, stop or answer into the
 *   wrong chat.
 * - Control-lane methods go through [PinnedHttp.control].
 * - Nothing repeats by itself except the two cases below: a session-scoped call for the chat on screen
 *   that the runtime released meanwhile is focused again and tried once more; `sendMessage` that got no
 *   answer (it may have arrived) is tried once more with the same `clientMessageId`, which the runtime
 *   admits once.
 */
public class CompanionActions(
    private val http: PinnedHttp,
    private val endpoint: () -> HttpUrl?,
    private val lanes: MethodLanes,
    private val displayedChat: () -> String?,
    private val listener: AnswerListener = AnswerListener.None,
    private val newId: () -> String = { UUID.randomUUID().toString() },
) {
    /** Sends one action. [sessionId] defaults to the chat on screen. */
    public suspend fun call(method: String, params: JsonObject = JsonObject(emptyMap()), sessionId: String? = null): ActionReply {
        val target = sessionId ?: displayedChat()
        val reply = post(method, params, target)
        val refocus = reply is ActionReply.Answered && target != null && lanes.isSessionScoped(method) &&
            target == displayedChat() && isNotOpen(reply)
        if (!refocus) return reply
        post(SWITCH_SESSION, buildJsonObject { put("id", target) }, null)
        return post(method, params, target)
    }

    /**
     * Sends the message; one more try with the same [clientMessageId] when the first got no answer for a
     * reason a second try can fix. The id is yours to keep: a caller that retries later reuses it.
     */
    public suspend fun sendMessage(
        text: String,
        attachmentIds: List<String> = emptyList(),
        chatMcpServers: List<String> = emptyList(),
        clientMessageId: String = newId(),
        sessionId: String? = null,
    ): SendResult {
        val params = buildJsonObject {
            put("text", text)
            put("attachments", JsonArray(attachmentIds.map(::JsonPrimitive)))
            put("clientMessageId", clientMessageId)
            if (chatMcpServers.isNotEmpty()) put("chatMcpServers", JsonArray(chatMcpServers.map(::JsonPrimitive)))
        }
        var reply = call("sendMessage", params, sessionId)
        if (reply is ActionReply.NoAnswer && reply.cause in RETRYABLE) reply = call("sendMessage", params, sessionId)
        val outcome = SendResult.of(reply)
        // A send opens a saved chat by itself, so "not open" here means the computer has none under this id.
        val gone = outcome is SendResult.Rejected && reply is ActionReply.Answered && isNotOpen(reply)
        return if (gone) (outcome as SendResult.Rejected).copy(code = SendResult.CHAT_GONE_CODE) else outcome
    }

    private suspend fun post(method: String, params: JsonObject, sessionId: String?): ActionReply {
        val base = endpoint() ?: return ActionReply.NoAnswer(NoAnswerCause.Unreachable)
        val envelope = buildJsonObject {
            put("id", newId())
            put("method", method)
            put("params", params)
            if (!sessionId.isNullOrEmpty() && lanes.isSessionScoped(method)) put("sessionId", sessionId)
        }
        val request = Request.Builder()
            .url(base.newBuilder().addPathSegments("api/action").build())
            .post(Json.encodeToString(JsonObject.serializer(), envelope).toRequestBody(JSON))
            .build()
        val client = if (lanes.isControlLane(method)) http.control else http.api
        return when (val outcome = execute(client.newCall(request))) {
            is HttpOutcome.NoAnswer -> {
                if (outcome.cause == NoAnswerCause.PinRejected) listener.onPinRejected()
                ActionReply.NoAnswer(outcome.cause)
            }
            is HttpOutcome.Answered -> ActionReply.Answered(outcome.status, outcome.body).also {
                if (it.kind == AnswerKind.Unauthorized) listener.onUnauthorized()
            }
        }
    }

    /** The error's `reason` names it; an older computer sends only the text. */
    private fun isNotOpen(reply: ActionReply.Answered): Boolean {
        if (reply.status == ActionReply.HTTP_OK) return false
        val error = reply.error ?: return false
        error.reason?.let { return it == NOT_OPEN_REASON }
        return error.message?.contains(NOT_OPEN_MARKER) == true
    }

    private companion object {
        const val SWITCH_SESSION = "switchSession"

        const val NOT_OPEN_REASON = "session_not_open"

        /** The runtime's answer for a chat it released (idle and unfocused) and has to load again. */
        const val NOT_OPEN_MARKER = "is not open in this runtime"
        val JSON = "application/json".toMediaType()

        /** A second try can fix a lost link or a cut answer; not a pin stop, not an oversize reply. */
        val RETRYABLE = setOf(NoAnswerCause.Timeout, NoAnswerCause.Truncated, NoAnswerCause.Unreachable)
    }
}
