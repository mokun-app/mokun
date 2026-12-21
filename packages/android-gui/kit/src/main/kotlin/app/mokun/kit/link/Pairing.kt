package app.mokun.kit.link

/**
 * What the computer's pairing QR carries
 * (`mokun-companion://pair?url=https://...&code=...&fp=<sha256 hex>&exp=<unix ms>&alt=...`).
 */
public class PairingPayload private constructor(
    public val url: String,
    public val code: String,
    /** SHA-256 of the computer's certificate, lowercase hex. */
    public val fingerprint: String,
    public val expiresAtMillis: Double,
    /** Other https origins the computer answers on (`alt`, repeatable). */
    public val alternateUrls: List<String>,
) {
    public fun isExpired(nowMillis: Double): Boolean = expiresAtMillis <= nowMillis

    public companion object {
        public fun parse(scanned: String): PairingPayload? {
            val parts = parseUrl(scanned.trim(Char::isSwiftWhitespace)) ?: return null
            if (parts.scheme != "mokun-companion" || parts.host != "pair") return null
            val items = queryItems(parts.query)
            fun value(name: String): String? = items.firstOrNull { it.first == name }?.second
            val url = value("url")?.takeIf { it.startsWith("https://") } ?: return null
            val code = value("code")?.takeIf { it.isNotEmpty() } ?: return null
            val fingerprint = value("fp")?.lowercase() ?: return null
            if (!isHash(fingerprint)) return null
            val expiry = value("exp")?.let(::strictDouble) ?: return null
            val alternates = CompanionEndpoints.alternates(items.filter { it.first == "alt" }.mapNotNull { it.second }, url)
            return PairingPayload(url, code, fingerprint, expiry, alternates)
        }

        private fun isHash(text: String): Boolean = text.length == 64 && text.all { it in '0'..'9' || it in 'a'..'f' }

        private val number = Regex("^[+-]?(\\d+\\.?\\d*|\\.\\d+)([eE][+-]?\\d+)?$")

        private fun strictDouble(text: String): Double? = if (number.matches(text)) text.toDoubleOrNull() else null
    }
}

/** What the Add Computer sheet shows of a pairing link before the person trusts it. */
public data class PairingFacts(
    val address: String,
    /** The first 16 hex digits of the pinned certificate hash, in capitals, in groups of four. */
    val fingerprint: String,
) {
    public companion object {
        public fun of(link: String): PairingFacts? {
            val payload = PairingPayload.parse(link) ?: return null
            val parts = parseUrl(payload.url) ?: return null
            val host = parts.host?.let { if (':' in it) "[$it]" else it } ?: return null
            val digits = payload.fingerprint.uppercase().take(16)
            return PairingFacts(host + (parts.port?.let { ":$it" } ?: ""), digits.chunked(4).joinToString(" "))
        }
    }
}

/** What a `mokun-companion://` URL asks the app to do. */
public sealed interface CompanionDeepLink {
    public data class Share(val text: String, val batch: String? = null) : CompanionDeepLink
    public data class Pair(val link: String) : CompanionDeepLink

    public companion object {
        private val uuid = Regex("^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$")

        public fun route(url: String): CompanionDeepLink? {
            val parts = parseUrl(url) ?: return null
            if (parts.scheme != "mokun-companion") return null
            return when (parts.host) {
                "share" -> {
                    val items = queryItems(parts.query)
                    val text = items.firstOrNull { it.first == "text" }?.second.orEmpty()
                    val batch = items.firstOrNull { it.first == "batch" }?.second?.takeIf(uuid::matches)?.uppercase()
                    if (text.isEmpty() && batch == null) null else Share(text, batch)
                }
                "pair" -> if (PairingPayload.parse(url) == null) null else Pair(url)
                else -> null
            }
        }
    }
}
