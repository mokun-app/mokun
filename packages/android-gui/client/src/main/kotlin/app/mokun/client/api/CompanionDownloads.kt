package app.mokun.client.api

import app.mokun.client.net.NoAnswerCause
import app.mokun.client.net.PinnedHttp
import app.mokun.client.net.classify
import java.io.File
import java.io.IOException
import java.io.InterruptedIOException
import java.net.SocketTimeoutException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okio.BufferedSource
import okio.buffer
import okio.sink

/** What a download came to: the bytes, the computer's own refusal, or no answer. */
public sealed interface Fetched<out T> {
    public class Done<T>(public val value: T, public val contentType: String?, private val headers: Map<String, String>) : Fetched<T> {
        public fun header(name: String): String? = headers[name.lowercase()]
    }

    /** The computer answered with a status other than 200; [message] is the `error` text of its JSON body when it sent one. */
    public class Refused(public val status: Int, public val message: String?) : Fetched<Nothing>

    public class NoAnswer(public val cause: NoAnswerCause) : Fetched<Nothing>
}

/** An open answer whose body the caller reads and closes. */
public class PageResponse(
    public val status: Int,
    public val reason: String,
    public val headers: Map<String, String>,
    public val body: java.io.InputStream,
)

/** The value of a complete download, null for any other end. */
public val <T> Fetched<T>.value: T? get() = (this as? Fetched.Done<T>)?.value

/**
 * Byte downloads from one computer's artifact routes over the pinned client. The body is read on the
 * HTTP client's own thread, never on the caller's (Android refuses network reads on the main thread),
 * is cut off at the limit the caller names, and stops when the calling coroutine is cancelled.
 */
public class CompanionDownloads(
    http: PinnedHttp,
    private val endpoint: () -> HttpUrl?,
    /** The client the byte streams run on: the pinned one's long-timeout lane. */
    private val base: OkHttpClient = http.stream,
) {
    /** The absolute URL of [segments] (each one escaped, none a dot segment) under the computer's base; null without a base or with a climbing path. */
    public fun url(segments: List<String>, query: Map<String, String> = emptyMap()): HttpUrl? {
        val base = endpoint() ?: return null
        if (segments.any { it == ".." || it == "." }) return null
        val builder = base.newBuilder()
        for (segment in segments) builder.addPathSegment(segment)
        for ((name, value) in query) builder.addQueryParameter(name, value)
        return builder.build()
    }

    /** `GET /api/artifacts/<sessionId>/<ref>`: [ref] may hold slashes. */
    public fun artifactUrl(sessionId: String, ref: String, query: Map<String, String> = emptyMap()): HttpUrl? =
        url(listOf("api", "artifacts", sessionId) + ref.split('/').filter { it.isNotEmpty() }, query)

    /** The body in memory; a body over [limit] bytes is no answer ([NoAnswerCause.TooLarge]). */
    public suspend fun bytes(url: HttpUrl, limit: Long, deadline: Duration = DEFAULT_DEADLINE): Fetched<ByteArray> =
        run(url, deadline) { source, response ->
            val cut = response.body.contentLength()
            if (cut > limit) return@run Cut.TooLarge
            source.request(limit + 1)
            if (source.buffer.size > limit) Cut.TooLarge else Cut.Body(source.readByteArray())
        }

    /** The body into [target], written as it arrives; the file is removed again when the download does not complete. */
    public suspend fun toFile(url: HttpUrl, target: File, limit: Long, deadline: Duration = DEFAULT_DEADLINE): Fetched<File> {
        val reply = run(url, deadline) { source, response ->
            if (response.body.contentLength() > limit) return@run Cut.TooLarge
            target.sink().buffer().use { out ->
                var written = 0L
                val chunk = okio.Buffer()
                while (true) {
                    val read = source.read(chunk, CHUNK)
                    if (read < 0) break
                    written += read
                    if (written > limit) return@run Cut.TooLarge
                    out.write(chunk, read)
                }
            }
            Cut.Body(target)
        }
        if (reply !is Fetched.Done) target.delete()
        return reply
    }

    /**
     * One request answered as a stream, for a web view's resource thread (`shouldInterceptRequest`), which
     * is not the main thread and waits for the answer. The caller closes [PageResponse.body]; null when no answer came.
     */
    public fun openBlocking(url: HttpUrl, deadline: Duration = DEFAULT_DEADLINE): PageResponse? = try {
        val response = client(deadline).newCall(Request.Builder().url(url).get().build()).execute()
        PageResponse(
            status = response.code,
            reason = response.message.ifEmpty { "OK" },
            headers = response.headers.names().associateWith { response.header(it) ?: "" },
            body = response.body.byteStream(),
        )
    } catch (_: IOException) {
        null
    }

    private sealed interface Cut<out T> {
        class Body<T>(val value: T) : Cut<T>

        data object TooLarge : Cut<Nothing>
    }

    private suspend fun <T> run(url: HttpUrl, deadline: Duration, read: (BufferedSource, Response) -> Cut<T>): Fetched<T> =
        suspendCancellableCoroutine { continuation ->
            val call = client(deadline).newCall(Request.Builder().url(url).get().build())
            continuation.invokeOnCancellation { call.cancel() }
            call.enqueue(
                object : Callback {
                    override fun onFailure(call: Call, e: IOException) = continuation.resume(Fetched.NoAnswer(classify(e)))

                    override fun onResponse(call: Call, response: Response) = continuation.resume(response.use { answer(it, read) })
                },
            )
        }

    private fun <T> answer(response: Response, read: (BufferedSource, Response) -> Cut<T>): Fetched<T> {
        val headers = response.headers.names().associate { it.lowercase() to (response.header(it) ?: "") }
        return try {
            val source = response.body.source()
            if (response.code != HTTP_OK) return Fetched.Refused(response.code, errorText(source))
            when (val cut = read(source, response)) {
                is Cut.Body -> Fetched.Done(cut.value, response.header("Content-Type"), headers)
                Cut.TooLarge -> Fetched.NoAnswer(NoAnswerCause.TooLarge)
            }
        } catch (e: IOException) {
            Fetched.NoAnswer(if (isTimeout(e)) NoAnswerCause.Timeout else NoAnswerCause.Truncated)
        }
    }

    /** The route's `{ "error": "..." }` text, from at most the first few kilobytes of the body. */
    private fun errorText(source: BufferedSource): String? {
        source.request(ERROR_BYTES)
        val head = source.buffer.snapshot(minOf(source.buffer.size, ERROR_BYTES).toInt()).utf8()
        val text = runCatching { (Json.parseToJsonElement(head) as? JsonObject)?.get("error")?.jsonPrimitive?.contentOrNull }.getOrNull()
        return text?.trim()?.takeIf(String::isNotEmpty)
    }

    private fun client(deadline: Duration): OkHttpClient = base.newBuilder()
        .callTimeout(deadline.inWholeMilliseconds, TimeUnit.MILLISECONDS)
        .readTimeout(deadline.inWholeMilliseconds, TimeUnit.MILLISECONDS)
        .build()

    private fun isTimeout(error: Throwable): Boolean = error is SocketTimeoutException || error is InterruptedIOException

    public companion object {
        /** A file over the LAN or a tunnel: longer than an action, shorter than an export. */
        public val DEFAULT_DEADLINE: Duration = 60.seconds

        /** A page the computer renders into a PDF, a picture or slides before it answers. */
        public val EXPORT_DEADLINE: Duration = 180.seconds

        private const val HTTP_OK = 200
        private const val CHUNK = 64L * 1024
        private const val ERROR_BYTES = 4096L
    }
}
