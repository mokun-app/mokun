package app.mokun.companion.graph

import app.mokun.client.api.ActionReply
import app.mokun.client.api.CompanionActions
import kotlinx.serialization.json.JsonObject

/** What a call to the computer came to, reduced to what the screens act on. */
sealed interface HostReply {
    /** The computer answered and accepted; [result] is its `result` object, null when it sent none. */
    data class Ok(val result: JsonObject?) : HostReply

    /** No answer, a refusal, or a reply this app cannot read. */
    data object Failed : HostReply
}

/**
 * The one call the list and pairing screens make. A seam so their models run on the JVM against a fake:
 * `ActionReply` cannot be built outside the client module.
 */
fun interface HostCaller {
    suspend fun call(method: String, params: JsonObject): HostReply

    companion object {
        val None: HostCaller = HostCaller { _, _ -> HostReply.Failed }

        fun over(actions: CompanionActions): HostCaller = HostCaller { method, params ->
            when (val reply = actions.call(method, params)) {
                is ActionReply.Answered -> if (reply.isOk) HostReply.Ok(reply.result as? JsonObject) else HostReply.Failed
                is ActionReply.NoAnswer -> HostReply.Failed
            }
        }
    }
}
