package app.mokun.kit.link

import java.util.concurrent.Callable
import java.util.concurrent.ExecutorCompletionService
import java.util.concurrent.Executors
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive

/**
 * The origins one computer answers on (Wi-Fi address, tailnet address, ...). All share one port and one
 * pinned certificate, so any of them reaches the same computer.
 */
public object CompanionEndpoints {
    /** Per-candidate probe budget in seconds, for the caller's HTTP client. */
    public const val PROBE_TIMEOUT_SECONDS: Double = 4.0

    /** `https://host[:port]` with a lowercase scheme and no path; null for anything but https. */
    public fun httpsOrigin(raw: String): String? {
        val parts = parseUrl(raw.trim(Char::isSwiftWhitespace)) ?: return null
        if (!parts.scheme.equals("https", ignoreCase = true) || parts.authority == null) return null
        if (parts.path != "" && parts.path != "/") return null
        if (parts.query != null || parts.fragment != null) return null
        val host = parts.host?.let(::asciiHost) ?: return null
        if (host.any { it.isWhitespace() }) return null
        val shown = if (':' in host) "[$host]" else host
        val port = parts.port?.let { it.trimStart('0').ifEmpty { "0" } }
        val user = parts.userInfo?.let { "$it@" }.orEmpty()
        return "https://$user$shown" + (port?.let { ":$it" } ?: "")
    }

    /** Valid https origins of [raw], in order, without duplicates and without [primary]. */
    public fun alternates(raw: List<String>, excluding: String): List<String> {
        val seen = mutableSetOf(httpsOrigin(excluding) ?: excluding)
        return raw.mapNotNull(::httpsOrigin).filter { seen.add(it) }
    }

    /**
     * What to remember after the computer listed its origins: the list plus every origin already known by
     * name. An address belongs to one network and goes stale with it; a name is the route from any other.
     */
    public fun learned(listed: List<String>, keeping: List<String>, excluding: String): List<String> =
        alternates(listed + keeping.filter(::isNamed), excluding)

    private fun isNamed(origin: String): Boolean {
        val host = parseUrl(origin)?.host ?: return false
        return parseIpv4(host) == null && parseIpv6(host) == null
    }

    /** Order to try: the origin that worked last, the paired one, then the alternates; no duplicates. */
    public fun candidates(baseUrl: String, alternates: List<String>, lastWorking: String?): List<String> {
        val seen = mutableSetOf<String>()
        return (listOfNotNull(lastWorking, baseUrl) + alternates).filter { seen.add(it) }
    }

    /** The `endpoints` of the runtime's health answer; null when absent, not a list or not all strings. */
    public fun decodeHealth(body: String): List<String>? {
        val list = parseObject(body)?.get("endpoints") as? JsonArray ?: return null
        return list.map { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content ?: return null }
    }

    /**
     * The first candidate whose [probe] returns true (any HTTP answer), null when none does. Every probe
     * runs at once on its own thread, so a [probe] must bound itself by [PROBE_TIMEOUT_SECONDS].
     */
    public fun firstAnswering(candidates: List<String>, probe: (String) -> Boolean): String? {
        if (candidates.isEmpty()) return null
        val pool = Executors.newFixedThreadPool(candidates.size)
        try {
            val done = ExecutorCompletionService<String?>(pool)
            candidates.forEach { origin -> done.submit(Callable { if (probe(origin)) origin else null }) }
            repeat(candidates.size) {
                val winner = runCatching { done.take().get() }.getOrNull()
                if (winner != null) return winner
            }
            return null
        } finally {
            pool.shutdownNow()
        }
    }

    private fun asciiHost(host: String): String? =
        if (host.all { it.code < 128 }) host else runCatching { java.net.IDN.toASCII(host) }.getOrNull()
}

internal fun Char.isSwiftWhitespace(): Boolean = this.isWhitespace() || this == '\u00a0' || this == '\u0085'
