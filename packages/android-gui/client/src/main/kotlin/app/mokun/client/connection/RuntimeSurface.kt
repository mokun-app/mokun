package app.mokun.client.connection

import okhttp3.HttpUrl

/**
 * Which runtime a client talks to. The chat surface is the companion runtime itself; a code
 * project's surface is that repo's own runtime, reached through the gateway's reverse proxy under
 * `/code/<projectId>`. Both answer the same routes with the same token and the same pinned certificate.
 */
public sealed interface RuntimeSurface {
    public data object Chat : RuntimeSurface

    public data class Code(val projectId: String) : RuntimeSurface

    public val isCode: Boolean get() = this is Code

    /** The host's base URL with this surface's path appended; the project id is one escaped segment. */
    public fun baseUrl(host: HttpUrl): HttpUrl = when (this) {
        is Code -> if (projectId.isEmpty()) host else host.newBuilder().addPathSegment("code").addPathSegment(projectId).build()
        Chat -> host
    }

    /** The route a connect probes: a code surface at its state route, which is what the proxy's refusals guard. */
    public val probePath: String get() = if (isCode) "api/state" else "health"
}
