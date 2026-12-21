package app.mokun.client.net

import java.security.SecureRandom
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLContext
import okhttp3.ConnectionPool
import okhttp3.ConnectionSpec
import okhttp3.Dispatcher
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Protocol
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds

/** Timing and sizes of one host's connections. */
public data class PinnedHttpConfig(
    /** The whole of one action, upload included. */
    val actionDeadline: Duration = 15.seconds,
    /** Time to open a connection to one address. */
    val connectTimeout: Duration = 15.seconds,
    /** Parallel requests of the main lane; the control lane keeps its own. */
    val mainMaxPerHost: Int = 5,
    val controlMaxPerHost: Int = 2,
    /** Silence a download or live stream may keep before it counts as lost (voice, model files). */
    val streamReadTimeout: Duration = 120.seconds,
)

/**
 * The connections of one computer. Every one of them checks the computer's pinned certificate and
 * nothing else: no system or user certificate authority, no clear text, no `CertificatePinner` (which
 * judges only after a valid chain, and the computer's certificate is self-signed).
 *
 * Control-lane methods (stop, approvals, answers) run on [control], a client with its own dispatcher
 * and connection pool, so a stop never waits behind a slow upload on [api].
 */
public class PinnedHttp(
    fingerprint: String,
    token: () -> DeviceToken?,
    headers: ClientHeaders = ClientHeaders.system,
    public val config: PinnedHttpConfig = PinnedHttpConfig(),
) {
    private val trust = PinnedTrustManager(fingerprint)
    private val verifier = PinnedHostnameVerifier(fingerprint)
    private val headerInterceptor = Interceptor { chain -> chain.proceed(withHeaders(chain.request(), token, headers)) }
    private val deadlineMs = config.actionDeadline.inWholeMilliseconds

    /** Actions, state, health, pairing: bounded by [PinnedHttpConfig.actionDeadline]. */
    public val api: OkHttpClient = base(config.mainMaxPerHost)
        .callTimeout(deadlineMs, TimeUnit.MILLISECONDS)
        .readTimeout(deadlineMs, TimeUnit.MILLISECONDS)
        .build()

    /** Short controls the user waits on, on connections nobody else uses. */
    public val control: OkHttpClient = base(config.controlMaxPerHost)
        .callTimeout(deadlineMs, TimeUnit.MILLISECONDS)
        .readTimeout(deadlineMs, TimeUnit.MILLISECONDS)
        .build()

    /** Byte streams (read-aloud audio, model files): same pin and pool as [api], a long read timeout, no call limit. */
    public val stream: OkHttpClient = api.newBuilder()
        .callTimeout(0, TimeUnit.MILLISECONDS)
        .readTimeout(config.streamReadTimeout.inWholeMilliseconds, TimeUnit.MILLISECONDS)
        .build()

    /** The state socket: no read timeout (the app-level ping notices a dead link) and no protocol-level ping. */
    public val socket: OkHttpClient = base(2)
        .callTimeout(0, TimeUnit.MILLISECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(0, TimeUnit.MILLISECONDS)
        .build()

    private fun base(maxPerHost: Int): OkHttpClient.Builder {
        val context = SSLContext.getInstance("TLS").apply { init(null, arrayOf(trust), SecureRandom()) }
        val dispatcher = Dispatcher().apply {
            maxRequests = maxPerHost * ORIGINS_PER_DISPATCHER
            maxRequestsPerHost = maxPerHost
        }
        return OkHttpClient.Builder()
            .sslSocketFactory(context.socketFactory, trust)
            .hostnameVerifier(verifier)
            .connectionSpecs(listOf(ConnectionSpec.MODERN_TLS))
            .protocols(listOf(Protocol.HTTP_1_1))
            .dispatcher(dispatcher)
            .connectionPool(ConnectionPool(maxPerHost, IDLE_KEEP_ALIVE_SECONDS, TimeUnit.SECONDS))
            .connectTimeout(config.connectTimeout.inWholeMilliseconds, TimeUnit.MILLISECONDS)
            // A second, unseen send of a request is not this client's call: only sendMessage retries, by id.
            .retryOnConnectionFailure(false)
            .followRedirects(false)
            .followSslRedirects(false)
            .addInterceptor(headerInterceptor)
    }

    /**
     * Stops the connections and threads of this host. Closing a TLS connection writes to the network,
     * which Android refuses on the main thread, so the pools are emptied on the client's own threads.
     */
    public fun close() {
        for (client in listOf(api, control, socket)) {
            val executor = client.dispatcher.executorService
            if (executor.isShutdown) continue
            executor.execute {
                client.dispatcher.cancelAll()
                client.connectionPool.evictAll()
            }
            executor.shutdown()
        }
    }

    private companion object {
        /** One computer answers on a few origins at most (LAN address, tailnet address, name). */
        const val ORIGINS_PER_DISPATCHER = 4

        /**
         * Below the 5 s after which the computer's server closes an idle connection: a request sent on one
         * it just closed would be lost, and requests are not repeated unseen.
         * @provenance external
         */
        const val IDLE_KEEP_ALIVE_SECONDS = 4L

        fun withHeaders(request: okhttp3.Request, token: () -> DeviceToken?, headers: ClientHeaders): okhttp3.Request {
            require(request.url.isHttps) { "Only https connections are made" }
            return request.newBuilder().apply {
                token()?.takeUnless { it.isBlank }?.let { header(ClientHeaders.TOKEN, it.reveal()) }
                header(ClientHeaders.UI_LOCALE, headers.uiLocale())
                header(ClientHeaders.TIME_ZONE, headers.timeZoneId())
            }.build()
        }
    }
}
