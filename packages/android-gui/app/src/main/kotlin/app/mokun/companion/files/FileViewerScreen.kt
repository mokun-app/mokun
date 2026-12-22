package app.mokun.companion.files

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.companion.R
import app.mokun.companion.chat.markdown.ChatImageSource
import app.mokun.companion.chat.markdown.MarkdownEnv
import app.mokun.companion.chat.markdown.MarkdownView
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.EmptyState
import app.mokun.design.components.MokunButton
import app.mokun.design.icons.ActionIcon
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.policy.ChatFileLink

/** What a viewer needs from its surroundings besides the file. */
internal class ViewerEnv(
    val files: ChatFiles,
    val images: ChatImageSource,
    val handoff: FileHandoff,
    val hostName: String,
    /** A tapped link that leaves the file: an address, to be opened by the host app. */
    val onLink: (String) -> Unit,
    /** A page asked to open another address: the host asks the person with the whole address. */
    val onExternal: (String) -> Unit,
    /** Another chat file a markdown file links to. */
    val onFile: (String) -> Unit,
)

/** One file: a bar with its name and share control over the viewer its renderer calls for. */
@Composable
internal fun FileViewerScreen(
    model: FileViewerModel,
    env: ViewerEnv,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    /** The bar's title; the file's own name when null. */
    title: String? = null,
    /** A page that is a design pinches to zoom; a file's page scrolls. */
    zoomPages: Boolean = false,
    trailing: (@Composable () -> Unit)? = null,
    footer: (@Composable () -> Unit)? = null,
) {
    val content by model.content.collectAsState()
    val handing by model.handingOff.collectAsState()
    Column(modifier.fillMaxSize().background(MokunTheme.colors.windowBackground).testTag("FileViewer")) {
        ViewerBar(model, env, handing, title ?: model.name, onBack, trailing)
        HandoffNotice(handing, env.hostName, model::dismissHandoff)
        Box(Modifier.weight(1f).fillMaxWidth()) { ViewerBody(model, env, content, zoomPages) }
        footer?.invoke()
    }
}

@Composable
private fun ViewerBar(model: FileViewerModel, env: ViewerEnv, handing: Handoff, title: String, onBack: () -> Unit, trailing: (@Composable () -> Unit)?) {
    Row(Modifier.fillMaxWidth().heightIn(min = TouchTarget), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s4)) {
        BarButton(AppGlyphs.CaretLeft, stringResource(R.string.action_back), onBack)
        Text(
            title,
            Modifier.weight(1f).padding(end = Space.s8),
            style = MokunText.chrome(TypeSize.callout, FontWeight.SemiBold),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        trailing?.invoke()
        ShareControl(model, env, handing)
    }
}

@Composable
internal fun BarButton(glyph: Int, description: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Box(modifier.size(TouchTarget).clickable(role = Role.Button, onClick = onClick), contentAlignment = Alignment.Center) {
        MokunIcon(glyph, description, size = IconSize.large)
    }
}

@Composable
private fun ShareControl(model: FileViewerModel, env: ViewerEnv, handing: Handoff) {
    if (handing is Handoff.Preparing) {
        Box(Modifier.size(TouchTarget).testTag("SharePreparing"), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(Modifier.size(IconSize.large), strokeWidth = Space.s2, color = MokunTheme.colors.inkMuted)
        }
        return
    }
    if (model.kind == ViewerKind.System) return
    val ready = model.content.collectAsState().value
    if (model.kind.readsCopy && (ready is ViewerContent.Loading || ready is ViewerContent.Failed)) return
    var open by remember { mutableStateOf(false) }
    val share = { format: ShareFormat -> model.hand(format) { file, mime -> env.handoff.share(file, mime) } }
    Box {
        Box(
            Modifier.size(TouchTarget).testTag("ShareButton").clickable(role = Role.Button) {
                if (model.formats.size == 1) share(model.formats.single()) else open = true
            },
            contentAlignment = Alignment.Center,
        ) { ActionIcon("design.share", size = IconSize.large) }
        DropdownMenu(open, { open = false }) {
            model.formats.forEach { format ->
                DropdownMenuItem(
                    text = { Text(stringResource(format.title()), style = MokunText.chrome(TypeSize.label)) },
                    onClick = {
                        open = false
                        share(format)
                    },
                )
            }
        }
    }
}

private fun ShareFormat.title(): Int = when (this) {
    ShareFormat.File -> R.string.files_share_file
    ShareFormat.Page -> R.string.files_share_page
    ShareFormat.Pdf -> R.string.files_share_pdf
    ShareFormat.Picture -> R.string.files_share_picture
    ShareFormat.Slides -> R.string.files_share_slides
}

@Composable
private fun HandoffNotice(handing: Handoff, hostName: String, dismiss: () -> Unit) {
    val text = when (handing) {
        is Handoff.Failed -> stringResource(R.string.files_share_failed) + " " + failureText(handing.reason, hostName)
        Handoff.NoApp -> stringResource(R.string.files_no_app)
        else -> return
    }
    Text(
        text,
        Modifier.fillMaxWidth().clickable(onClick = dismiss).padding(horizontal = Space.s16, vertical = Space.s8).testTag("HandoffNotice"),
        style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.danger),
    )
}

@Composable
internal fun failureText(reason: FileFailure, hostName: String): String = when (reason) {
    is FileFailure.Refused -> reason.text ?: stringResource(R.string.files_http_status, hostName, reason.status)
    FileFailure.Unreachable -> stringResource(R.string.files_not_connected, hostName)
    FileFailure.TooLarge -> stringResource(R.string.files_too_large)
    FileFailure.Unreadable -> stringResource(R.string.files_unreadable)
}

@Composable
private fun ViewerBody(model: FileViewerModel, env: ViewerEnv, content: ViewerContent, zoomPages: Boolean) {
    when (content) {
        ViewerContent.Loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = MokunTheme.colors.inkMuted) }
        is ViewerContent.Failed -> ViewerFailure(model.name, content.reason, env.hostName, model::load)
        ViewerContent.Page -> PagePane(model, env, zoomPages)
        is ViewerContent.Markdown -> MarkdownPane(model, env, content.text)
        is ViewerContent.Text -> MonoTextView(content.chunks, Modifier.fillMaxSize())
        is ViewerContent.Picture -> ZoomableImage(content.bitmap, model.name)
        is ViewerContent.Pdf -> PdfView(content.file, onUnreadable = {}, Modifier.fillMaxSize())
        ViewerContent.System -> SystemCard(model, env)
    }
}

@Composable
private fun ViewerFailure(name: String, reason: FileFailure, hostName: String, onRetry: () -> Unit) {
    EmptyState(
        stringResource(R.string.files_load_failed, name),
        AppGlyphs.Warning,
        Modifier.fillMaxSize(),
        failureText(reason, hostName),
        action = { MokunButton(stringResource(R.string.action_retry), onRetry, look = ButtonLook.Bordered) },
    )
}

@Composable
private fun PagePane(model: FileViewerModel, env: ViewerEnv, zoom: Boolean) {
    val page = remember(env.files.sessionId, model.ref) { PageRoute.pageUrl(env.files.sessionId, model.ref) }
    var failed by remember(page) { mutableStateOf<Int?>(null) }
    val status = failed
    when {
        page == null -> EmptyState(stringResource(R.string.files_load_failed, model.name), AppGlyphs.Warning, Modifier.fillMaxSize())
        status != null -> ViewerFailure(model.name, if (status == PageClient.NO_ANSWER) FileFailure.Unreachable else FileFailure.Refused(status, null), env.hostName) { failed = null }
        else -> PageWebView(env.files.pageDownloads(), page, allowsZoom = zoom, onExternal = env.onExternal, onFailed = { failed = it })
    }
}

@Composable
private fun MarkdownPane(model: FileViewerModel, env: ViewerEnv, text: String) {
    val folder = remember(model.ref) { ChatFileLink.folder(model.ref) }
    val markdown = remember(model.ref, env.images) {
        MarkdownEnv(
            onLink = { url -> ChatFileLink.refForLink(url, folder)?.let(env.onFile) ?: env.onLink(url) },
            images = env.images,
            fileBase = folder,
        )
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(Space.s20).testTag("MarkdownPane")) {
        MarkdownView(text, markdown, Modifier.fillMaxWidth())
    }
}

@Composable
private fun SystemCard(model: FileViewerModel, env: ViewerEnv) {
    EmptyState(
        model.name,
        AppGlyphs.Folder,
        Modifier.fillMaxSize().testTag("SystemCard"),
        stringResource(R.string.files_system_message),
        action = {
            MokunButton(
                stringResource(R.string.files_open_with),
                { model.hand(ShareFormat.File) { file, mime -> env.handoff.open(file, mime) } },
                look = ButtonLook.Prominent,
            )
        },
    )
}
