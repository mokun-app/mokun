package app.mokun.companion.files

import android.annotation.SuppressLint
import android.graphics.Color
import android.view.ViewGroup
import android.webkit.WebView
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.viewinterop.AndroidView
import app.mokun.client.api.CompanionDownloads
import app.mokun.companion.R
import app.mokun.companion.chat.markdown.DiagramWeb
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.EmptyState
import app.mokun.design.components.MokunButton
import app.mokun.design.icons.AppGlyphs
import okhttp3.HttpUrl

/**
 * A model-authored page in a web view that can reach nothing: no JavaScript bridge, no file or content
 * access, no network of its own, no windows, no storage. Scripts run (a page is a page), under the
 * computer's content policy that the answers carry. A render process that dies is restarted once.
 */
@Composable
internal fun PageWebView(
    downloads: CompanionDownloads,
    page: HttpUrl,
    allowsZoom: Boolean,
    onExternal: (String) -> Unit,
    onFailed: (Int) -> Unit,
    modifier: Modifier = Modifier,
    library: RemoteImageLoader = RemoteImageLoader.Default,
) {
    var restarts by remember(page) { mutableIntStateOf(0) }
    val external by rememberUpdatedState(onExternal)
    val failed by rememberUpdatedState(onFailed)
    if (restarts >= MAX_RESTARTS) {
        EmptyState(
            stringResource(R.string.files_page_crashed),
            AppGlyphs.Warning,
            modifier.fillMaxSize(),
            action = { MokunButton(stringResource(R.string.action_retry), { restarts = 0 }, look = ButtonLook.Bordered) },
        )
        return
    }
    key(restarts) {
        Box(modifier.fillMaxSize().testTag("PageWebView"), contentAlignment = Alignment.Center) {
            AndroidView(
                factory = { context -> newPageView(context, page, allowsZoom, PageClient(downloads, page, library, { external(it) }, { restarts++ }, { failed(it) })) },
                modifier = Modifier.fillMaxSize(),
                onRelease = { web ->
                    web.stopLoading()
                    web.destroy()
                },
            )
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
private fun newPageView(
    context: android.content.Context,
    page: HttpUrl,
    allowsZoom: Boolean,
    client: PageClient,
): WebView = WebView(context).apply {
    layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
    DiagramWeb.lock(this, scripts = true)
    setBackgroundColor(Color.WHITE)
    isVerticalScrollBarEnabled = true
    settings.apply {
        setSupportZoom(allowsZoom)
        builtInZoomControls = allowsZoom
        displayZoomControls = false
        useWideViewPort = true
        loadWithOverviewMode = true
        mediaPlaybackRequiresUserGesture = true
    }
    webViewClient = client
    loadUrl(page.toString())
}

private const val MAX_RESTARTS = 2
