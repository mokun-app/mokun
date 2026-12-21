package app.mokun.client.connection

import app.mokun.client.api.CompanionRoutes
import app.mokun.client.net.HttpOutcome
import app.mokun.client.net.PinnedHttp
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import app.mokun.kit.link.CompanionEndpoints
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import okhttp3.HttpUrl

/**
 * Which origin of a computer answers right now. Candidates are probed in parallel and the first HTTP
 * answer in any status wins: a locked-out or revoked answer still proves the address is the computer.
 * Probes run on the pinned client, so a candidate with another certificate never counts as answering.
 */
public object EndpointRace {
    /**
     * Short, because the race only needs the first origin that answers and an address of another network
     * times out instead of refusing; the full action deadline would stall every reconnect on it.
     * @provenance design
     */
    public val probeTimeout: Duration = CompanionEndpoints.PROBE_TIMEOUT_SECONDS.seconds

    /** The winner of [candidates] (origin strings), or null when none answers. */
    public suspend fun firstAnswering(
        candidates: List<String>,
        http: PinnedHttp,
        surface: RuntimeSurface,
    ): String? = firstAnswering(candidates) { origin ->
        val base = Origins.urlOf(origin) ?: return@firstAnswering false
        probe(surface.baseUrl(base), surface.probePath, http) is HttpOutcome.Answered
    }

    /** The first candidate whose [probe] says it answered; losers are cancelled. */
    public suspend fun firstAnswering(candidates: List<String>, probe: suspend (String) -> Boolean): String? = coroutineScope {
        if (candidates.isEmpty()) return@coroutineScope null
        val winner = CompletableDeferred<String?>()
        val running = candidates.map { origin ->
            async {
                if (probe(origin)) winner.complete(origin)
            }
        }
        val allDone = async { running.forEach { it.await() }; winner.complete(null) }
        val first = winner.await()
        running.forEach { it.cancel() }
        allDone.cancel()
        first
    }

    private suspend fun probe(base: HttpUrl, path: String, http: PinnedHttp): HttpOutcome =
        CompanionRoutes.get(base, path, http.api, probeTimeout)
}
