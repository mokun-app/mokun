package app.mokun.kit.policy

import app.mokun.kit.link.UrlParts
import app.mokun.kit.link.parseUrl
import app.mokun.kit.link.percentDecode

/** How a web view reports a navigation. */
public enum class NavigationType { LinkActivated, FormSubmitted, FormResubmitted, BackForward, Reload, Other }

/** Which link activations a person really made, shared by every web view that shows model-authored pages. */
public object ArtifactLinkRule {
    public val externalSchemes: Set<String> = setOf("http", "https", "mailto")

    /** The address a navigation may open outside the page: a web or mail link the user activated. */
    public fun externalTarget(url: String?, navigationType: NavigationType, trusted: Boolean): String? {
        if (!trusted || navigationType != NavigationType.LinkActivated || url == null) return null
        val scheme = parseUrl(url)?.scheme?.lowercase() ?: return null
        return url.takeIf { scheme in externalSchemes }
    }

    /** `activated`: a trusted activation was consumed for this request. */
    public fun pageRequestedOpen(url: String, activated: Boolean): PageOpen = if (activated) PageOpen.Open(url) else PageOpen.Confirm(url)
}

/** How a page-requested open of an address is handled. */
public sealed interface PageOpen {
    /** Right after the person's own input: opens. */
    public data class Open(val url: String) : PageOpen

    /** No input to point to: the person is asked first, seeing the whole address. */
    public data class Confirm(val url: String) : PageOpen
}

/** The addresses of links the user clicked a moment ago; the clock is a parameter, in seconds. */
public class ArtifactLinkClicks {
    private class Entry(val href: String, val at: Double)

    private val entries = ArrayList<Entry>()

    public val count: Int get() = entries.size

    public fun record(href: String, at: Double) {
        entries.removeAll { at - it.at > LIFETIME_SECONDS }
        entries.add(Entry(href, at))
        while (entries.size > CAPACITY) entries.removeAt(0)
    }

    /** True once per recorded click whose address is [url]. */
    public fun consume(url: String, at: Double): Boolean {
        entries.removeAll { at - it.at > LIFETIME_SECONDS }
        val index = entries.indexOfFirst { it.href == url }
        if (index < 0) return false
        entries.removeAt(index)
        return true
    }

    public companion object {
        /** A navigation follows its click within milliseconds; anything older is not it. */
        public const val LIFETIME_SECONDS: Double = 2.0

        /** Clicks remembered at once; a burst of more is not one user's clicks. */
        public const val CAPACITY: Int = 4
    }
}

/** When the person last used the page with a pointer or the keyboard; the clock is a parameter. */
public class ArtifactUserActivation {
    private var last: Double? = null

    public fun record(at: Double) {
        last = at
    }

    /** True once per recorded activation: one gesture authorizes one request. */
    public fun consume(at: Double): Boolean {
        val previous = last
        last = null
        return previous != null && at - previous <= LIFETIME_SECONDS
    }

    public companion object {
        public const val LIFETIME_SECONDS: Double = ArtifactLinkClicks.LIFETIME_SECONDS
    }
}

/** Navigation of a page loaded over HTTP from the runtime (the Companion's artifact view). */
public object ArtifactEmbeddedNavigation {
    public sealed interface Decision {
        public data object Allow : Decision
        public data class OpenExternally(val url: String) : Decision

        /** A link to another file of the same artifact folder: loaded in the same view with the runtime's token. */
        public data class LoadAuthorized(val url: String) : Decision
        public data object Cancel : Decision
    }

    /**
     * The page itself (and a jump within it) loads, as does a frame the page builds from its own markup. A link
     * to a sibling file of the artifact folder stays in the view. A link the user clicked elsewhere opens
     * outside; every other navigation (script, form, redirect) is cancelled.
     */
    public fun decide(url: String?, navigationType: NavigationType, document: String?, trusted: Boolean, isMainFrame: Boolean = true): Decision {
        if (url == null) return Decision.Cancel
        if (isDocument(url, document) || isInertPage(url)) return Decision.Allow
        if (isMainFrame && navigationType == NavigationType.LinkActivated && isSibling(url, document)) return Decision.LoadAuthorized(url)
        return ArtifactLinkRule.externalTarget(url, navigationType, trusted)?.let { Decision.OpenExternally(it) } ?: Decision.Cancel
    }

    private class Folder(val origin: String, val path: String)

    private fun folder(document: String?): Folder? {
        val parts = document?.let(::parseUrl) ?: return null
        val origin = originOf(parts) ?: return null
        val segments = standardizedPath(parts).split('/').filter { it.isNotEmpty() }
        if (segments.size < 3 || segments[0] != "api" || segments[1] != "artifacts") return null
        return Folder(origin, "/api/artifacts/${segments[2]}/")
    }

    private fun originOf(parts: UrlParts): String? {
        val host = parts.host?.lowercase() ?: return null
        return "${parts.scheme.lowercase()}://$host:${parts.port?.toIntOrNull() ?: 0}"
    }

    private fun isSibling(url: String, document: String?): Boolean {
        val folder = folder(document) ?: return false
        val parts = parseUrl(url) ?: return false
        if (originOf(parts) != folder.origin) return false
        val path = standardizedPath(parts)
        return path.startsWith(folder.path) && "/../" !in path && !path.endsWith("/..")
    }

    private fun isDocument(url: String, document: String?): Boolean = document != null && url.substringBefore('#') == document.substringBefore('#')

    private fun isInertPage(url: String): Boolean {
        val raw = url.lowercase()
        val page = raw.split('#', '?').firstOrNull { it.isNotEmpty() } ?: raw
        return page == "about:blank" || page == "about:srcdoc"
    }

    /** The decoded path with dot segments resolved and no trailing slash, like `URL.standardized.path`. */
    private fun standardizedPath(parts: UrlParts): String {
        val out = ArrayList<String>()
        for (segment in percentDecode(parts.path).split('/')) {
            when (segment) {
                "", "." -> Unit
                ".." -> if (out.isNotEmpty()) out.removeAt(out.lastIndex)
                else -> out.add(segment)
            }
        }
        return "/" + out.joinToString("/")
    }
}
