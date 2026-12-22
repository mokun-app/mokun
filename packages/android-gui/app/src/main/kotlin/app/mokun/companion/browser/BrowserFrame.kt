package app.mokun.companion.browser

import app.mokun.companion.projects.bool
import app.mokun.companion.projects.items
import app.mokun.companion.projects.long
import app.mokun.companion.projects.num
import app.mokun.companion.projects.str
import app.mokun.companion.projects.sub
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

/** The picture's own numbers: its order, and its size in the page's CSS px. */
data class FrameMeta(val seq: Long, val mime: String, val width: Int, val height: Int)

/** What a page shows and allows, as the computer reports it with every picture; every field has a quiet default. */
data class BrowserPaneState(
    val url: String = "",
    val title: String = "",
    val loading: Boolean = false,
    val canGoBack: Boolean = false,
    val canGoForward: Boolean = false,
    val viewportWidth: Double? = null,
    val viewportHeight: Double? = null,
    val tabCount: Int = 0,
    val activeTabCrashed: Boolean = false,
    val loadError: String? = null,
    val userDriving: Boolean = false,
) {
    /** Nothing open yet: no address, nothing loading, no error to show. */
    val isBlank: Boolean get() = (url.isBlank() || url == "about:blank") && !loading && loadError == null

    companion object {
        fun of(o: JsonObject?): BrowserPaneState? {
            o ?: return null
            val tabs = o.items("tabs")
            val viewport = o.sub("viewport")
            return BrowserPaneState(
                url = o.str("url").orEmpty(),
                title = o.str("title").orEmpty(),
                loading = o.bool("loading") == true,
                canGoBack = o.bool("canGoBack") == true,
                canGoForward = o.bool("canGoForward") == true,
                viewportWidth = viewport?.num("width"),
                viewportHeight = viewport?.num("height"),
                tabCount = tabs.size,
                activeTabCrashed = tabs.any { it.bool("active") == true && it.bool("crashed") == true },
                loadError = o.sub("loadError")?.str("message"),
                userDriving = o.bool("userDriving") == true,
            )
        }
    }
}

/** One answer of the frame route: the head, and the picture's bytes when there is a newer one. */
class FrameRead(val meta: FrameMeta?, val state: BrowserPaneState?, val image: ByteArray?)

/**
 * `UInt32 big-endian N`, N bytes of UTF-8 JSON `{frame: {...}|null, state}`, then the image bytes.
 * A body that does not hold what its head promises is no answer.
 */
object FrameCodec {
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    fun decode(body: ByteArray): FrameRead? {
        if (body.size < 4) return null
        val n = ((body[0].toLong() and 0xFF) shl 24) or ((body[1].toLong() and 0xFF) shl 16) or ((body[2].toLong() and 0xFF) shl 8) or (body[3].toLong() and 0xFF)
        if (n > body.size - 4L) return null
        val head = runCatching { json.parseToJsonElement(String(body, 4, n.toInt(), Charsets.UTF_8)) as? JsonObject }.getOrNull() ?: return null
        val state = BrowserPaneState.of(head.sub("state"))
        val frame = head.sub("frame") ?: return FrameRead(null, state, null)
        val width = frame.long("width")?.toInt() ?: return null
        val height = frame.long("height")?.toInt() ?: return null
        val meta = FrameMeta(frame.long("seq") ?: return null, frame.str("mime").orEmpty(), width, height)
        val start = 4 + n.toInt()
        if (start >= body.size) return null
        return FrameRead(meta, state, body.copyOfRange(start, body.size))
    }
}
