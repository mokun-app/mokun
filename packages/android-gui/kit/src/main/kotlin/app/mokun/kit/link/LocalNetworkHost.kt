package app.mokun.kit.link

/**
 * Hosts a page-requested open never reaches: a GET at a local service (dev server, inference server,
 * router admin) is a CSRF.
 */
public object LocalNetworkHost {
    private val intranetSuffixes = listOf(".lan", ".home.arpa", ".internal", ".intranet", ".corp", ".private")

    public fun isLocal(rawHost: String): Boolean {
        var host = rawHost.lowercase()
        if (host.startsWith("[") && host.endsWith("]")) host = host.substring(1, host.length - 1)
        host = host.trimEnd('.')
        if (host.isEmpty()) return true
        if (host == "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return true
        if (':' in host) return parseIpv6(host)?.let(::isLocalV6) ?: true
        parseIpv4(host)?.let { return isLocalV4(it) }
        return '.' !in host || intranetSuffixes.any(host::endsWith)
    }

    private fun isLocalV4(address: Long): Boolean {
        val a = (address shr 24).toInt()
        val b = ((address shr 16) and 0xff).toInt()
        return a == 0 || a == 10 || a == 127 ||
            (a == 100 && (b and 0xc0) == 64) ||
            (a == 169 && b == 254) ||
            (a == 172 && b in 16..31) ||
            (a == 192 && b == 168)
    }

    private fun isLocalV6(bytes: IntArray): Boolean {
        if (bytes.take(15).all { it == 0 } && bytes[15] <= 1) return true
        if (bytes[0] and 0xfe == 0xfc) return true
        if (bytes[0] == 0xfe && bytes[1] and 0xc0 == 0x80) return true
        val embedded = bytes.drop(12).fold(0L) { acc, byte -> acc shl 8 or byte.toLong() }
        if (bytes.take(10).all { it == 0 } && bytes[10] == 0xff && bytes[11] == 0xff) return isLocalV4(embedded)
        if (bytes.take(4) == listOf(0x00, 0x64, 0xff, 0x9b) && bytes.slice(4..11).all { it == 0 }) return isLocalV4(embedded)
        return false
    }
}
