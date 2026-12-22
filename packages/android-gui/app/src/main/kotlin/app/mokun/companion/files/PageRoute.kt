package app.mokun.companion.files

import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl

/**
 * Where a page's files come from. The web view is given an address on a made-up origin that no network
 * answers; every request to it is answered by the app from the computer's artifact route, so the token
 * and the pin never reach the page and a page cannot name any other host.
 *
 * `https://page.mokun.invalid/<chat>/<file ref…>`; the page's own relative files resolve beside it.
 */
internal object PageRoute {
    const val HOST = "page.mokun.invalid"

    /** The address a page is shown under; null for an empty chat id or a ref that climbs. */
    fun pageUrl(sessionId: String, ref: String, version: String? = null, slide: Int? = null): HttpUrl? {
        val segments = ref.split('/').filter { it.isNotEmpty() }
        if (sessionId.isEmpty() || segments.isEmpty() || segments.any { it == ".." || it == "." }) return null
        val builder = HttpUrl.Builder().scheme("https").host(HOST).addPathSegment(sessionId)
        for (segment in segments) builder.addPathSegment(segment)
        builder.addQueryParameter("view", "design")
        version?.let { builder.addQueryParameter("version", it) }
        slide?.let { builder.fragment(it.toString()) }
        return builder.build()
    }

    /** `/<chat>/<page folder>/`: the only part of the route the shown page may reach. */
    fun folderPrefix(page: HttpUrl): String? {
        if (page.host != HOST) return null
        val path = page.encodedPath
        val slash = path.lastIndexOf('/')
        return if (slash > 0) path.substring(0, slash + 1) else null
    }

    /** A route address inside [prefix], with no dot segment anywhere in its decoded path. */
    fun isInside(url: HttpUrl, prefix: String?): Boolean {
        if (prefix == null || url.scheme != "https" || url.host != HOST) return false
        if (url.pathSegments.any { it == ".." || it == "." }) return false
        return url.encodedPath.startsWith(prefix) && url.encodedPath.length > prefix.length
    }

    /** The chat and the ref a route address names; null for any other address. */
    fun target(url: HttpUrl): Pair<String, String>? {
        if (url.host != HOST || url.scheme != "https") return null
        val segments = url.pathSegments.filter { it.isNotEmpty() }
        if (segments.size < 2) return null
        return segments.first() to segments.drop(1).joinToString("/")
    }

    /**
     * The query the computer is asked with: always `view=design`; `version` only rides on the page the
     * client opened, never on a link's target, and no other query of the page's request reaches the computer, so a
     * page cannot start an export or any other query-driven route.
     */
    fun runtimeQuery(url: HttpUrl, opened: HttpUrl?): Map<String, String> {
        val query = linkedMapOf("view" to "design")
        val version = opened?.takeIf { it.encodedPath == url.encodedPath }?.queryParameter("version")
        if (!version.isNullOrEmpty() && url.queryParameter("version") == version) query["version"] = version
        return query
    }

    /** The address of [text] when it is one; null otherwise. */
    fun parse(text: String): HttpUrl? = runCatching { text.toHttpUrl() }.getOrNull()
}

/**
 * The library hosts a page may load scripts, styles and fonts from (`contracts/artifact-network-policy.json`):
 * the computer's own policy names them, and a page can reach no other host.
 */
internal object PageLibraryHosts {
    val hosts: Set<String> = setOf(
        "cdn.jsdelivr.net", "cdnjs.cloudflare.com", "unpkg.com", "esm.sh", "fonts.googleapis.com", "fonts.gstatic.com",
    )

    fun allows(url: HttpUrl): Boolean = url.scheme == "https" && url.host in hosts

    /** What a library host may answer with: code, styles and fonts, never a picture, a recording or data. */
    fun mayServe(contentType: String?): Boolean {
        val type = contentType?.substringBefore(';')?.trim()?.lowercase() ?: return false
        return type == "text/css" || type.endsWith("javascript") || type.startsWith("font/") || "font" in type
    }
}
