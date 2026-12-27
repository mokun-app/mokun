package app.mokun.client.api

import app.mokun.client.net.NoAnswerCause
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull

/** The error an action answer names: `{error:{code,message,reason}}`, or a bare string from the gateway. */
public data class ActionError(val code: Int?, val message: String?, val reason: String? = null)

/** What the host's status says about this phone, as the connection acts on it. */
public enum class AnswerKind {
    Ok,

    /** 401: the token is not valid (any more). */
    Unauthorized,

    /** 403: the method or surface is not allowed for this device. */
    Forbidden,

    /** 429: this address is locked out for a while. */
    Locked,

    /** 503: the runtime behind the gateway is not answering. */
    Unavailable,

    /** Any other status, with or without an error body. */
    Rejected,
}

/** One action's answer: a complete reply in whatever status, or the reason there is none. */
public sealed interface ActionReply {
    public class Answered internal constructor(public val status: Int, private val body: String) : ActionReply {
        /** The reply envelope; null when the body is not a JSON object. */
        public val envelope: JsonObject? by lazy { runCatching { lenient.parseToJsonElement(body) as? JsonObject }.getOrNull() }

        /** The `result` member; null when absent or `null`. */
        public val result: JsonElement? get() = envelope?.get("result")?.takeUnless { it is JsonNull }

        public val error: ActionError? by lazy { envelope?.get("error")?.let(::errorOf) }

        public val kind: AnswerKind
            get() = when {
                status == HTTP_UNAUTHORIZED -> AnswerKind.Unauthorized
                status == HTTP_FORBIDDEN -> AnswerKind.Forbidden
                status == HTTP_TOO_MANY -> AnswerKind.Locked
                status == HTTP_UNAVAILABLE -> AnswerKind.Unavailable
                status == HTTP_OK && error == null -> AnswerKind.Ok
                else -> AnswerKind.Rejected
            }

        public val isOk: Boolean get() = kind == AnswerKind.Ok

        /** The result decoded with [strategy]; null when it is absent or does not read as that type. */
        public fun <T> decodeResult(strategy: DeserializationStrategy<T>): T? =
            result?.let { runCatching { lenient.decodeFromJsonElement(strategy, it) }.getOrNull() }

        /** The reply carried to a screen only as far as its shape: never the body, which may hold chat text. */
        override fun toString(): String = "Answered(status=$status, kind=$kind)"
    }

    public data class NoAnswer(val cause: NoAnswerCause) : ActionReply

    public companion object {
        internal const val HTTP_OK = 200
        internal const val HTTP_UNAUTHORIZED = 401
        internal const val HTTP_FORBIDDEN = 403
        internal const val HTTP_TOO_MANY = 429
        internal const val HTTP_UNAVAILABLE = 503
        internal const val HTTP_BAD_GATEWAY = 502
        internal const val HTTP_GATEWAY_TIMEOUT = 504
        internal val lenient: Json = Json { ignoreUnknownKeys = true; isLenient = true; coerceInputValues = true }

        private fun errorOf(element: JsonElement): ActionError? = when (element) {
            is JsonObject -> ActionError(
                (element["code"] as? JsonPrimitive)?.intOrNull,
                (element["message"] as? JsonPrimitive)?.contentOrNull,
                (element["reason"] as? JsonPrimitive)?.takeIf { it.isString }?.content,
            )
            is JsonPrimitive -> element.takeUnless { it is JsonNull }?.let { ActionError(null, it.contentOrNull) }
            else -> null
        }
    }
}

/**
 * Why a queue, approval or mode action did not go through, null when it did: the runtime's own reason,
 * [NO_ANSWER_REFUSAL] when nothing answered, [REFUSED] when it refused without one.
 */
public fun ActionReply.refusalReason(): String? = when (this) {
    is ActionReply.NoAnswer -> NO_ANSWER_REFUSAL
    is ActionReply.Answered -> {
        val outcome = result as? JsonObject
        if (isOk && (outcome?.get("success") as? JsonPrimitive)?.contentOrNull != "false") {
            null
        } else {
            (outcome?.get("reason") as? JsonPrimitive)?.contentOrNull ?: REFUSED
        }
    }
}

/** Stable codes a caller maps to its own words; the client carries no display text. */
public const val NO_ANSWER_REFUSAL: String = "no_reply"
public const val REFUSED: String = "refused"
