package app.mokun.client.net

import java.io.IOException
import java.io.InterruptedIOException
import java.net.SocketTimeoutException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Response

/** Why a request got no usable answer. */
public enum class NoAnswerCause {
    /** The deadline ran out. */
    Timeout,

    /** The headers came, the body was cut off. */
    Truncated,

    /** Nothing listens there, or the path to it is down. */
    Unreachable,

    /** Another certificate answered: retrying cannot make it the paired computer. */
    PinRejected,

    /** The body is larger than the client takes. */
    TooLarge,
}

/** What one HTTP request came to: a complete answer in whatever status, or none. */
public sealed interface HttpOutcome {
    public class Answered(public val status: Int, public val body: String, private val headers: Map<String, String>) : HttpOutcome {
        public fun header(name: String): String? = headers[name.lowercase()]

        override fun toString(): String = "Answered(status=$status, bytes=${body.length})"
    }

    public data class NoAnswer(public val cause: NoAnswerCause) : HttpOutcome
}

/** The answer only when one came whole; the shape every probe and list call wants. */
public val HttpOutcome.answered: HttpOutcome.Answered? get() = this as? HttpOutcome.Answered

internal suspend fun Call.awaitResponse(): Response = suspendCancellableCoroutine { continuation ->
    continuation.invokeOnCancellation { cancel() }
    enqueue(
        object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                continuation.resumeWithException(e)
            }

            override fun onResponse(call: Call, response: Response) {
                continuation.resume(response) { _, value, _ -> value.close() }
            }
        },
    )
}

/**
 * Runs [call] to a complete answer or to the reason there is none. Cancelling the coroutine cancels the
 * call; that is not an outcome and propagates.
 */
internal suspend fun execute(call: Call, maxBodyBytes: Long = DEFAULT_BODY_LIMIT): HttpOutcome {
    val response = try {
        call.awaitResponse()
    } catch (e: IOException) {
        return HttpOutcome.NoAnswer(classify(e))
    }
    return response.use { readBody(it, maxBodyBytes) }
}

private fun readBody(response: Response, maxBodyBytes: Long): HttpOutcome {
    val headers = response.headers.names().associate { it.lowercase() to (response.header(it) ?: "") }
    return try {
        val source = response.body.source()
        source.request(maxBodyBytes + 1)
        if (source.buffer.size > maxBodyBytes) return HttpOutcome.NoAnswer(NoAnswerCause.TooLarge)
        HttpOutcome.Answered(response.code, source.readUtf8(), headers)
    } catch (e: IOException) {
        HttpOutcome.NoAnswer(if (isTimeout(e)) NoAnswerCause.Timeout else NoAnswerCause.Truncated)
    }
}

/** Largest body any call but a download reads: the runtime's frame budget. */
internal const val DEFAULT_BODY_LIMIT: Long = 64L * 1_048_576

internal fun classify(error: Throwable): NoAnswerCause = when {
    causes(error).any { it is PinMismatchException } -> NoAnswerCause.PinRejected
    isTimeout(error) -> NoAnswerCause.Timeout
    else -> NoAnswerCause.Unreachable
}

private fun isTimeout(error: Throwable): Boolean = causes(error).any { it is SocketTimeoutException || it is InterruptedIOException }

/** The error, its causes and what it suppressed: a name with several addresses reports the first address' failure and files the others under it. */
internal fun causes(error: Throwable): Sequence<Throwable> = sequence {
    val queue = ArrayDeque(listOf(error))
    val seen = mutableSetOf<Throwable>()
    while (queue.isNotEmpty() && seen.size < MAX_CAUSES) {
        val next = queue.removeFirst()
        if (!seen.add(next)) continue
        yield(next)
        next.cause?.let(queue::add)
        queue.addAll(next.suppressed)
    }
}

private const val MAX_CAUSES = 16
