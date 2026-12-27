package app.mokun.kit.link

/**
 * The parts of an address the link rules read. A deliberately small splitter instead of `java.net.URI`,
 * which rejects hosts the phone must still judge (`0x7f.0.0.1`, underscores). The host keeps its case and
 * loses its brackets; [authority] is as written.
 */
internal data class UrlParts(
    val scheme: String,
    val authority: String?,
    val userInfo: String?,
    val host: String?,
    val port: String?,
    val path: String,
    val query: String?,
    val fragment: String?,
)

internal val schemePattern = Regex("^([A-Za-z][A-Za-z0-9+.\\-]*):")

internal fun parseUrl(raw: String): UrlParts? {
    if (raw.any { it.code < 0x20 || it.code == 0x7f }) return null
    val scheme = schemePattern.find(raw)?.groupValues?.get(1) ?: return null
    var rest = raw.substring(scheme.length + 1)
    val hash = rest.indexOf('#')
    val fragment = if (hash >= 0) rest.substring(hash + 1) else null
    if (hash >= 0) rest = rest.substring(0, hash)
    val mark = rest.indexOf('?')
    val query = if (mark >= 0) rest.substring(mark + 1) else null
    if (mark >= 0) rest = rest.substring(0, mark)
    if (!rest.startsWith("//")) return UrlParts(scheme, null, null, null, null, rest, query, fragment)
    val afterSlashes = rest.substring(2)
    val end = afterSlashes.indexOf('/').let { if (it < 0) afterSlashes.length else it }
    val authority = afterSlashes.substring(0, end)
    val path = afterSlashes.substring(end)
    val at = authority.lastIndexOf('@')
    val userInfo = if (at >= 0) authority.substring(0, at) else null
    val hostPort = authority.substring(at + 1)
    val (host, port) = splitHostPort(hostPort) ?: return null
    return UrlParts(scheme, authority, userInfo, host.ifEmpty { null }, port, path, query, fragment)
}

private fun splitHostPort(text: String): Pair<String, String?>? {
    if (text.startsWith("[")) {
        val close = text.indexOf(']')
        if (close < 0) return null
        val tail = text.substring(close + 1)
        if (tail.isNotEmpty() && !tail.startsWith(":")) return null
        val port = tail.removePrefix(":")
        if (!port.all { it in '0'..'9' }) return null
        return text.substring(1, close) to port.ifEmpty { null }
    }
    val colon = text.lastIndexOf(':')
    if (colon < 0) return text.takeIf(::isPlainHost)?.let { it to null }
    val port = text.substring(colon + 1)
    if (!port.all { it in '0'..'9' }) return null
    val host = text.substring(0, colon)
    if (':' in host) return null
    return host.takeIf(::isPlainHost)?.let { it to port.ifEmpty { null } }
}

/** Characters a host cannot carry: spaces and the ones an address list never allows. */
private fun isPlainHost(host: String): Boolean = host.none { it.isWhitespace() || it in "\"<>\\^`{|}" }

/** One query item of a link: percent-decoded, `+` kept as a plus, no `=` meaning no value. */
internal fun queryItems(query: String?): List<Pair<String, String?>> =
    query.orEmpty().split('&').filter { it.isNotEmpty() }.map { item ->
        val eq = item.indexOf('=')
        if (eq < 0) percentDecode(item) to null else percentDecode(item.substring(0, eq)) to percentDecode(item.substring(eq + 1))
    }

internal fun percentDecode(text: String): String {
    if ('%' !in text) return text
    val out = java.io.ByteArrayOutputStream()
    var i = 0
    while (i < text.length) {
        val c = text[i]
        val hex = if (c == '%' && i + 2 < text.length) text.substring(i + 1, i + 3) else null
        val byte = hex?.takeIf { h -> h.all { Character.digit(it, 16) >= 0 } }?.toInt(16)
        if (byte != null) {
            out.write(byte)
            i += 3
        } else {
            out.write(c.toString().toByteArray(Charsets.UTF_8))
            i += 1
        }
    }
    return out.toString(Charsets.UTF_8)
}

/** The host as a policy reads it: percent-decoded, an IDN in its ASCII form; null when it cannot be read. */
internal fun UrlParts.policyHost(): String? {
    val decoded = percentDecode(host ?: return null)
    return if (decoded.all { it.code < 128 }) decoded else runCatching { java.net.IDN.toASCII(decoded) }.getOrNull()
}
