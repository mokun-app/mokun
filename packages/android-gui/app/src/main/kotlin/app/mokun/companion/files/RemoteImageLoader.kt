package app.mokun.companion.files

import app.mokun.kit.link.LocalNetworkHost
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response

/**
 * Fetches a picture from the open web after the person tapped "Load image". It carries nothing of this
 * app: no device token, no cookies, no certificate pin (another host is not the computer), and it speaks
 * https only. An address on the local network is refused: a model's text must not reach the person's own
 * devices through this phone. The body is read on the client's own thread.
 */
internal class RemoteImageLoader(private val client: OkHttpClient) {
    suspend fun load(address: String, limit: Long = MAX_BYTES): ByteArray? {
        val url = address.toHttpUrlOrNull()?.takeIf { it.scheme == "https" && !LocalNetworkHost.isLocal(it.host) } ?: return null
        return suspendCancellableCoroutine { continuation ->
            val call = client.newCall(Request.Builder().url(url).get().build())
            continuation.invokeOnCancellation { call.cancel() }
            call.enqueue(
                object : Callback {
                    override fun onFailure(call: Call, e: IOException) = continuation.resume(null)

                    override fun onResponse(call: Call, response: Response) = continuation.resume(response.use { read(it, limit) })
                },
            )
        }
    }

    /**
     * One request answered as a stream, for a web view's resource thread (not the main thread). Used for the
     * library hosts of the computer's page policy; the caller closes the response.
     */
    fun openBlocking(url: okhttp3.HttpUrl): Response? {
        if (url.scheme != "https" || LocalNetworkHost.isLocal(url.host)) return null
        return try {
            client.newCall(Request.Builder().url(url).get().build()).execute()
        } catch (_: IOException) {
            null
        }
    }

    private fun read(response: Response, limit: Long): ByteArray? = try {
        if (!response.isSuccessful || response.request.url.scheme != "https" || LocalNetworkHost.isLocal(response.request.url.host)) {
            null
        } else {
            val source = response.body.source()
            source.request(limit + 1)
            if (source.buffer.size > limit) null else source.readByteArray()
        }
    } catch (_: IOException) {
        null
    }

    companion object {
        /** Largest remote picture taken. */
        const val MAX_BYTES: Long = 8_000_000

        val Default = RemoteImageLoader(
            OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .callTimeout(30, TimeUnit.SECONDS)
                .followSslRedirects(false)
                .addNetworkInterceptor { chain ->
                    val host = chain.request().url.host
                    if (LocalNetworkHost.isLocal(host)) throw IOException("a local address")
                    chain.proceed(chain.request())
                }
                .build(),
        )
    }
}
