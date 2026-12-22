package app.mokun.companion.files

import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import app.mokun.client.api.CompanionDownloads
import app.mokun.client.api.PageResponse
import app.mokun.kit.policy.ArtifactEmbeddedNavigation
import app.mokun.kit.policy.NavigationType
import java.io.ByteArrayInputStream
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/**
 * Answers every request of one shown page, and decides every navigation of it. The page lives on a made-up
 * origin ([PageRoute]); nothing it asks for reaches a network except through here: its own folder comes
 * from the computer over the pinned connection, the library hosts of the computer's page policy come from the
 * open web without any credential, and everything else is refused.
 */
internal class PageClient(
    private val downloads: CompanionDownloads,
    private val opened: HttpUrl,
    private val library: RemoteImageLoader,
    /** A link the person tapped that leaves the page; the host asks before it opens. */
    private val onExternal: (String) -> Unit,
    private val onGone: () -> Unit,
    /** The page itself did not come: the status the computer answered, or 502 when nothing answered. */
    private val onFailed: (Int) -> Unit = {},
) : WebViewClient() {
    private val prefix = PageRoute.folderPrefix(opened)

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        val url = request.url.toString().toHttpUrlOrNull() ?: return refusal()
        if (request.method != "GET") return refusal()
        if (PageLibraryHosts.allows(url)) return libraryAnswer(url)
        if (!PageRoute.isInside(url, prefix)) return refusal()
        val (sessionId, ref) = PageRoute.target(url) ?: return refusal()
        val runtime = downloads.artifactUrl(sessionId, ref, PageRoute.runtimeQuery(url, opened)) ?: return refusal()
        val answer = downloads.openBlocking(runtime) ?: return failure(NO_ANSWER, "Bad Gateway")
        return pageAnswer(answer, request.isForMainFrame)
    }

    private fun pageAnswer(answer: PageResponse, mainFrame: Boolean): WebResourceResponse {
        val headers = PageHeaders.forwarded(answer.headers)
        if (mainFrame && answer.status == 200 && !PageHeaders.mayShow(answer.headers)) {
            answer.body.close()
            return refusal()
        }
        val contentType = answer.headers.entries.firstOrNull { it.key.equals("content-type", true) }?.value
        val (mime, charset) = PageHeaders.split(contentType)
        val status = if (answer.status in VALID_STATUS && answer.status !in REDIRECTS) answer.status else 502
        return WebResourceResponse(mime, charset, status, answer.reason.ifEmpty { "OK" }, headers, answer.body)
    }

    private fun libraryAnswer(url: HttpUrl): WebResourceResponse {
        val response = library.openBlocking(url) ?: return failure(502, "Bad Gateway")
        val type = response.header("Content-Type")
        if (!response.isSuccessful || !PageLibraryHosts.mayServe(type)) {
            response.close()
            return refusal()
        }
        val (mime, charset) = PageHeaders.split(type)
        val cors = response.header("Access-Control-Allow-Origin")
        val headers = buildMap { put("Cache-Control", "no-store"); cors?.let { put("Access-Control-Allow-Origin", it) } }
        return WebResourceResponse(mime, charset, 200, "OK", headers, response.body.byteStream())
    }

    /**
     * A link inside the page's folder loads in place; any other link the person tapped is handed to the host,
     * which asks with the whole address (the page's tap cannot be told from a script's inside the web view);
     * every other navigation is cancelled.
     */
    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        val url = request.url.toString()
        val parsed = url.toHttpUrlOrNull()
        val tapped = request.hasGesture() && !request.isRedirect
        if (parsed != null && PageRoute.isInside(parsed, prefix) && request.isForMainFrame && (tapped || parsed == opened)) return false
        val type = if (tapped) NavigationType.LinkActivated else NavigationType.Other
        val decision = ArtifactEmbeddedNavigation.decide(url, type, opened.toString(), trusted = tapped, isMainFrame = request.isForMainFrame)
        if (decision is ArtifactEmbeddedNavigation.Decision.OpenExternally) onExternal(decision.url)
        return decision !is ArtifactEmbeddedNavigation.Decision.Allow
    }

    override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
        if (request.isForMainFrame) onFailed(errorResponse.statusCode)
    }

    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
        onGone()
        return true
    }

    private fun refusal() = failure(403, "Blocked")

    private fun failure(status: Int, reason: String) =
        WebResourceResponse("text/plain", "utf-8", status, reason, mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(ByteArray(0)))

    companion object {
        const val NO_ANSWER = 502
        private val VALID_STATUS = 100..599
        private val REDIRECTS = 300..399
    }
}

/** The headers of the computer's answer a page needs, and what may be shown as a document. */
internal object PageHeaders {
    /** The runtime's CSP and `nosniff` keep a non-page file from running as a document; the page is never cached. */
    private val forwardedNames = setOf("content-security-policy", "x-content-type-options", "content-disposition", "access-control-allow-origin")

    fun forwarded(headers: Map<String, String>): Map<String, String> {
        val kept = linkedMapOf("Cache-Control" to "no-store")
        for ((name, value) in headers) if (name.lowercase() in forwardedNames) kept[name] = value
        return kept
    }

    /** The types the computer serves under its page policy (`isRenderedArtifactMime`). */
    private val RENDERED = setOf("text/html", "application/xhtml+xml", "image/svg+xml")

    /** A page is shown as a document; anything else only under the computer's `sandbox` policy, and never a download. */
    fun mayShow(headers: Map<String, String>): Boolean {
        fun header(name: String) = headers.entries.firstOrNull { it.key.equals(name, true) }?.value.orEmpty()
        if (header("content-disposition").lowercase().startsWith("attachment")) return false
        val mime = header("content-type").substringBefore(';').trim().lowercase()
        if (mime in RENDERED) return true
        return header("content-security-policy").lowercase().contains("sandbox")
    }

    /** `text/html; charset=utf-8` as the type and the charset a web response takes apart. */
    fun split(contentType: String?): Pair<String, String?> {
        val type = contentType?.substringBefore(';')?.trim().orEmpty().ifEmpty { "application/octet-stream" }
        val charset = contentType?.substringAfter("charset=", "")?.substringBefore(';')?.trim()?.trim('"')?.ifEmpty { null }
        return type to charset
    }
}
