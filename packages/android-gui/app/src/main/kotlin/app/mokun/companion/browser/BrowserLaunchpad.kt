package app.mokun.companion.browser

import app.mokun.companion.projects.items
import app.mokun.companion.projects.long
import app.mokun.companion.projects.str
import kotlinx.serialization.json.JsonObject
import java.net.URI
import java.util.Base64

/**
 * The start page of the pane as a phone reads it (`browserPaneLaunchpad`, projected for a paired phone):
 * this chat's dev servers and the project's recent pages. Scripts stay on the computer.
 */
data class BrowserLaunchpad(val servers: List<Server> = emptyList(), val recent: List<Recent> = emptyList()) {
    /** [startedAtMs] is epoch milliseconds, as the computer sends it. */
    data class Server(val url: String, val port: Int, val startedAtMs: Long?, val scriptName: String?, val favicon: String?)

    data class Recent(val url: String, val title: String, val favicon: String?)

    val isEmpty: Boolean get() = servers.isEmpty() && recent.isEmpty()

    companion object {
        /** Lenient: a reshaped row is dropped, a reshaped list reads as empty. */
        fun of(result: JsonObject?): BrowserLaunchpad? {
            result ?: return null
            return BrowserLaunchpad(
                servers = result.items("servers").mapNotNull { s ->
                    s.str("url")?.let { Server(it, s.long("port")?.toInt() ?: 0, s.long("startedAt"), s.str("scriptName"), s.str("favicon")) }
                },
                recent = result.items("recent").mapNotNull { r -> r.str("url")?.let { Recent(it, r.str("title").orEmpty(), r.str("favicon")) } },
            )
        }

        /** `https://host:port/path` without the scheme and a bare trailing slash. */
        fun shortAddress(url: String): String {
            val short = url.substringAfter("://", url)
            return if (short.endsWith("/")) short.dropLast(1) else short
        }

        /** "my-script · Started 2 min ago", whichever parts the computer sent; [started] is the worded start time. */
        fun serverDetail(scriptName: String?, started: String?): String? =
            listOfNotNull(scriptName?.takeIf { it.isNotEmpty() }, started).takeIf { it.isNotEmpty() }?.joinToString(" · ")
    }
}

/** The icon of a page as the computer sends it: a small raster `data:` URL; anything else reads as absent and a letter tile is drawn. */
object BrowserFavicon {
    /** The largest decoded icon the computer sends. @provenance contract */
    const val MAX_BYTES = 8 * 1024

    private val prefixes = listOf(
        "data:image/png;base64,", "data:image/x-icon;base64,", "data:image/vnd.microsoft.icon;base64,",
        "data:image/jpeg;base64,", "data:image/gif;base64,", "data:image/webp;base64,",
    )

    /** The bytes behind an accepted `data:` URL, null for another media type, scheme, encoding or size. */
    fun imageData(dataUrl: String?): ByteArray? {
        if (dataUrl == null || dataUrl.length > MAX_BYTES * 2) return null
        val prefix = prefixes.firstOrNull { dataUrl.startsWith(it, ignoreCase = true) } ?: return null
        val data = runCatching { Base64.getMimeDecoder().decode(dataUrl.substring(prefix.length)) }.getOrNull() ?: return null
        return data.takeIf { it.isNotEmpty() && it.size <= MAX_BYTES }
    }

    /** The host of an address without `www.`; the address itself when it has none. */
    fun host(url: String): String {
        val host = runCatching { URI(url).host }.getOrNull()?.takeIf { it.isNotEmpty() } ?: return BrowserLaunchpad.shortAddress(url)
        return host.removePrefix("www.")
    }

    /** The first letter or digit of the host, upper-cased; "#" when it has none. */
    fun letter(host: String): String {
        var i = 0
        while (i < host.length) {
            val cp = host.codePointAt(i)
            if (Character.isLetterOrDigit(cp)) return String(Character.toChars(cp)).uppercase()
            i += Character.charCount(cp)
        }
        return "#"
    }

    /** A stable pick among [count] tints for a host: FNV-1a, so a host keeps its tint across launches and matches the iPhone. */
    fun tintIndex(host: String, count: Int): Int {
        if (count <= 0) return 0
        var hash = 0xcbf29ce484222325uL
        for (byte in host.lowercase().encodeToByteArray()) hash = (hash xor (byte.toULong() and 0xFFuL)) * 0x00000100000001b3uL
        return (hash % count.toULong()).toInt()
    }
}
