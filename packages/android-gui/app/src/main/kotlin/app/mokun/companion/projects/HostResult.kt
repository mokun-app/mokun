package app.mokun.companion.projects

import app.mokun.client.api.ActionReply
import app.mokun.client.api.CompanionActions
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull

/** What a call to the computer came to, in the three cases a screen words differently. */
sealed interface HostResult<out T> {
    data class Done<T>(val value: T) : HostResult<T>

    /** The computer answered and said no; [reason] is its own text when it gave one. */
    data class Refused(val reason: String?) : HostResult<Nothing>

    /** Nothing answered. */
    data object NoAnswer : HostResult<Nothing>
}

/** One call to the computer, answered with what it came to; the seam the screens of this slice are tested over. */
fun interface HostLine {
    suspend fun call(method: String, params: JsonObject): HostResult<JsonObject>

    companion object {
        val None: HostLine = HostLine { _, _ -> HostResult.NoAnswer }

        fun over(actions: CompanionActions, sessionId: String? = null): HostLine =
            HostLine { method, params -> actions.call(method, params, sessionId).toResult { it } }
    }
}

/**
 * The reply read through [parse] over its `result` object. A reply the computer accepted but that does not
 * read as [T] is a refusal without a reason, never a made-up success; `success:false` is a refusal with its reason.
 */
internal fun <T> ActionReply.toResult(parse: (JsonObject) -> T?): HostResult<T> = when (this) {
    is ActionReply.NoAnswer -> HostResult.NoAnswer
    is ActionReply.Answered -> {
        val body = result as? JsonObject
        when {
            !isOk -> HostResult.Refused(error?.message.clean())
            body?.bool("success") == false -> HostResult.Refused((body.str("reason") ?: body.str("error")).clean())
            else -> parse(body ?: JsonObject(emptyMap()))?.let { HostResult.Done(it) } ?: HostResult.Refused(null)
        }
    }
}

/** An accepted reply with nothing to read. */
internal fun ActionReply.toDone(): HostResult<Unit> = toResult { Unit }

private fun String?.clean(): String? = this?.trim()?.takeIf(String::isNotEmpty)

/** Lenient reads of the computer's JSON: a member of another shape is absent, never an error. */
internal fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull && it.isString }?.contentOrNull

internal fun JsonObject.bool(key: String): Boolean? = (this[key] as? JsonPrimitive)?.booleanOrNull

internal fun JsonObject.long(key: String): Long? = (this[key] as? JsonPrimitive)?.let { it.longOrNull ?: it.doubleOrNull?.toLong() }

internal fun JsonObject.num(key: String): Double? = (this[key] as? JsonPrimitive)?.doubleOrNull

internal fun JsonObject.sub(key: String): JsonObject? = this[key] as? JsonObject

internal fun JsonObject.items(key: String): List<JsonObject> = (this[key] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }

internal fun JsonElement?.asObject(): JsonObject? = this as? JsonObject
