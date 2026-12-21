package app.mokun.companion.navigation

import java.net.URLDecoder
import java.net.URLEncoder

/** The pages that open over the main screen from the drawer; at most one is on the stack at a time. */
enum class ShellPage { Settings, Archive, Automations, Designs, Library }

/**
 * Where the app can be, as typed destinations. The first entry of the stack is always [Home]: the chat
 * shell of the selected computer, or the computer list while none is selected.
 */
sealed interface Dest {
    data object Home : Dest

    /** The saved computers (Settings embeds the same list). */
    data object Computers : Dest

    /** The pairing flow; [link] arrives filled when a link was opened from outside, [replacing] re-pairs that entry. */
    data class AddComputer(val link: String? = null, val scan: Boolean = false, val replacing: String? = null) : Dest

    data class Page(val page: ShellPage) : Dest
}

/** The destinations as plain strings, so the stack survives the process being killed. */
object DestCodec {
    fun encode(dest: Dest): String = when (dest) {
        Dest.Home -> "home"
        Dest.Computers -> "computers"
        is Dest.AddComputer -> "add?scan=${dest.scan}&replacing=${encode(dest.replacing.orEmpty())}&link=${encode(dest.link.orEmpty())}"
        is Dest.Page -> "page:${dest.page.name}"
    }

    /** The destination of [text]; null for a string no build of the app wrote (the stack then restarts at Home). */
    fun decode(text: String): Dest? = when {
        text == "home" -> Dest.Home
        text == "computers" -> Dest.Computers
        text.startsWith("page:") -> ShellPage.entries.firstOrNull { it.name == text.removePrefix("page:") }?.let(Dest::Page)
        text.startsWith("add?") -> addComputer(queryOf(text.removePrefix("add?")))
        else -> null
    }

    private fun addComputer(query: Map<String, String>): Dest.AddComputer = Dest.AddComputer(
        link = query["link"]?.takeIf(String::isNotEmpty),
        scan = query["scan"] == "true",
        replacing = query["replacing"]?.takeIf(String::isNotEmpty),
    )

    private fun queryOf(text: String): Map<String, String> = text.split('&').mapNotNull { pair ->
        val at = pair.indexOf('=')
        if (at < 0) null else pair.substring(0, at) to URLDecoder.decode(pair.substring(at + 1), Charsets.UTF_8)
    }.toMap()

    private fun encode(text: String): String = URLEncoder.encode(text, Charsets.UTF_8)
}
