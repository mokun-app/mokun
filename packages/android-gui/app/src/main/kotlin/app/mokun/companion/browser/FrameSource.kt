package app.mokun.companion.browser

import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.IOException

/** The long poll for the page's picture; null when the computer did not answer in a way that holds a frame. */
fun interface FrameSource {
    suspend fun read(sessionId: String, afterSeq: Long?, waitMs: Int): FrameRead?
}

/**
 * The frame route over the pinned client. The body is binary, so it is read here, on the client's own
 * thread, not through the text-only action path; cancelling the coroutine cancels the call.
 */
class HttpFrameSource(private val client: OkHttpClient, private val baseUrl: () -> HttpUrl?) : FrameSource {
    override suspend fun read(sessionId: String, afterSeq: Long?, waitMs: Int): FrameRead? {
        val base = baseUrl() ?: return null
        val url = base.newBuilder().addPathSegments("api/browser-pane/frame")
            .addQueryParameter("sessionId", sessionId).addQueryParameter("waitMs", waitMs.toString())
            .apply { afterSeq?.let { addQueryParameter("afterSeq", it.toString()) } }.build()
        return suspendCancellableCoroutine { continuation ->
            val call = client.newCall(Request.Builder().url(url).get().build())
            continuation.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) = continuation.resume(null)

                override fun onResponse(call: Call, response: Response) {
                    val frame = response.use { if (it.isSuccessful) runCatching { FrameCodec.decode(it.body.bytes()) }.getOrNull() else null }
                    continuation.resume(frame)
                }
            })
        }
    }
}
