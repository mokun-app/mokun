package app.mokun.client.api

import app.mokun.client.net.NoAnswerCause
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull

/** What sending or editing a message came to. */
public sealed interface SendResult {
    public data object Sent : SendResult

    /** The host said no, or nothing answered ([code] is [UNREACHABLE_CODE] then). */
    public data class Rejected(val code: String?, val reason: String?, val missing: List<String> = emptyList()) : SendResult {
        /**
         * The computer did not take the message: nothing answered, or nothing readable. Sending it again under
         * the same message id is safe, the runtime admits an id once.
         */
        public val notTaken: Boolean get() = code == UNREACHABLE_CODE || code == UNREADABLE_CODE
    }

    public companion object {
        public const val UNREACHABLE_CODE: String = "unreachable"
        public const val UNREADABLE_CODE: String = "unreadable"

        /** The computer has no chat under the id the message was sent to. */
        public const val CHAT_GONE_CODE: String = "chat_gone"

        /**
         * Older runtimes answer some actions without a `success` flag, so only an explicit `false` or an
         * error is a rejection. The reasons are the runtime's own words; the client adds none.
         */
        public fun of(reply: ActionReply): SendResult = when (reply) {
            is ActionReply.NoAnswer -> Rejected(if (reply.cause == NoAnswerCause.PinRejected) PIN_CODE else UNREACHABLE_CODE, null)
            is ActionReply.Answered -> answered(reply)
        }

        public const val PIN_CODE: String = "pin_rejected"

        /** Statuses of a gateway or proxy without a runtime to hand the message to: none of them judges it. */
        private val NOT_REACHED = setOf(
            ActionReply.HTTP_TOO_MANY,
            ActionReply.HTTP_BAD_GATEWAY,
            ActionReply.HTTP_UNAVAILABLE,
            ActionReply.HTTP_GATEWAY_TIMEOUT,
        )

        private fun answered(reply: ActionReply.Answered): SendResult {
            if (reply.status in NOT_REACHED) return Rejected(UNREACHABLE_CODE, null)
            val envelope = reply.envelope ?: return Rejected(UNREADABLE_CODE, null)
            if (reply.error != null) return Rejected(null, reply.error?.message)
            if (reply.status != ActionReply.HTTP_OK) return Rejected(null, null)
            val result = envelope["result"] as? JsonObject ?: return Sent
            if ((result["success"] as? JsonPrimitive)?.booleanOrNull != false) return Sent
            return Rejected(
                code = (result["code"] as? JsonPrimitive)?.contentOrNull,
                reason = (result["reason"] as? JsonPrimitive)?.contentOrNull,
                missing = (result["missing"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.contentOrNull },
            )
        }
    }
}
