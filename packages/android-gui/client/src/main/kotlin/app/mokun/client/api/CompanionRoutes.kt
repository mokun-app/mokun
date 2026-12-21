package app.mokun.client.api

import app.mokun.client.net.HttpOutcome
import app.mokun.client.net.PinnedHttp
import app.mokun.client.net.execute
import app.mokun.client.wire.Wire
import app.mokun.kit.stream.StateStreamRevision
import kotlin.time.Duration
import kotlinx.serialization.json.JsonObject
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request

/** A full state read over HTTP, with the revision of the runtime's patch baseline it answered from. */
public class StateSnapshot(public val state: JsonObject, public val rev: Int?)

/** The plain GET routes of one computer and surface. */
public class CompanionRoutes(
    private val http: PinnedHttp,
    private val endpoint: () -> HttpUrl?,
) {
    /** One GET of [path] under the surface's base URL; [client] picks the lane, [deadline] shortens it for a probe. */
    public suspend fun get(path: String, client: OkHttpClient = http.api, deadline: Duration? = null): HttpOutcome {
        val base = endpoint() ?: return HttpOutcome.NoAnswer(app.mokun.client.net.NoAnswerCause.Unreachable)
        return get(base, path, client, deadline)
    }

    /** `GET /api/state`; null when it did not answer with a readable state. */
    public suspend fun state(): StateSnapshot? {
        val answer = (get("api/state") as? HttpOutcome.Answered)?.takeIf { it.status == 200 } ?: return null
        val state = Wire.objectOf(answer.body) ?: return null
        return StateSnapshot(state, answer.header(StateStreamRevision.HEADER)?.trim()?.toIntOrNull())
    }

    public companion object {
        /** One GET of [path] under [base], on [client]. */
        public suspend fun get(base: HttpUrl, path: String, client: OkHttpClient, deadline: Duration? = null): HttpOutcome {
            val request = Request.Builder().url(base.newBuilder().addPathSegments(path).build()).get().build()
            val call = (if (deadline != null) client.newBuilder().callTimeout(deadline.inWholeMilliseconds, java.util.concurrent.TimeUnit.MILLISECONDS).build() else client)
                .newCall(request)
            return execute(call)
        }
    }
}
