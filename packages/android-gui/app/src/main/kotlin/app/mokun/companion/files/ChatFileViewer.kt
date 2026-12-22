package app.mokun.companion.files

import android.content.Context
import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.activity.compose.BackHandler
import app.mokun.client.connection.CompanionConnection
import app.mokun.client.wire.HostKind
import app.mokun.companion.R
import app.mokun.companion.chat.markdown.ChatImageSource
import app.mokun.design.components.MokunDialog
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/** The pieces of one chat's files a screen builds once: what reads the files and what draws their pictures. */
internal class ChatFilesKit(val files: ChatFiles, val images: ChatImageSource)

/**
 * The files of the chat [sessionId] on [connection]'s surface, kept while the chat is on screen. A code chat
 * ([isCode]) also reads its repo files from the folders of the computer's code runtime.
 */
@Composable
internal fun rememberChatFiles(connection: CompanionConnection, sessionId: String, isCode: Boolean): ChatFilesKit {
    val context = LocalContext.current
    return remember(connection, sessionId, isCode) {
        val files = ChatFiles.of(connection, sessionId, isCode, FileCopies.folder(context))
        ChatFilesKit(files, PinnedChatImages(files))
    }
}

/**
 * The file viewer over whatever is on screen: full screen, one file at a time. A link in a markdown file to
 * another file of the chat opens it on top; back returns. Nothing shows while [ref] is null.
 */
@Composable
internal fun ChatFileViewer(
    kit: ChatFilesKit,
    ref: String?,
    hostKind: HostKind,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    offeredExports: List<String>? = null,
) {
    if (ref == null) return
    var stack by remember(ref) { mutableStateOf(listOf(ref)) }
    val context = LocalContext.current
    FullScreenDialog(onClose) {
        val top = stack.last()
        val back = { if (stack.size > 1) stack = stack.dropLast(1) else onClose() }
        BackHandler(onBack = back)
        ViewerContentHost(kit, top, hostKind, offeredExports.takeIf { stack.size == 1 }, onBack = back, onFile = { stack = stack + it }, modifier = modifier, context = context)
    }
}

/** One viewer with its own model and the confirmation of a page's link that leaves it. */
@Composable
internal fun ViewerContentHost(
    kit: ChatFilesKit,
    ref: String,
    hostKind: HostKind,
    offeredExports: List<String>?,
    onBack: () -> Unit,
    onFile: (String) -> Unit,
    modifier: Modifier = Modifier,
    context: Context = LocalContext.current,
    title: String? = null,
    zoomPages: Boolean = false,
    trailing: (@Composable () -> Unit)? = null,
    footer: (@Composable () -> Unit)? = null,
) {
    var asking by remember(ref) { mutableStateOf<String?>(null) }
    val handoff = remember(context) { SystemFileHandoff(context) }
    val model = remember(kit, ref) {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
        FileViewerModel(scope, kit.files, ref, ref.substringAfterLast('/'), handoff, offeredExports)
    }
    DisposableEffect(model) { onDispose { model.close() } }
    val hostName = stringResource(if (hostKind == HostKind.Pc) R.string.composer_host_pc else R.string.composer_host_mac)
    val env = remember(kit, hostName) { ViewerEnv(kit.files, kit.images, handoff, hostName, { openInBrowser(context, it) }, { asking = it }, onFile) }
    FileViewerScreen(model, env, onBack, modifier, title, zoomPages, trailing, footer)
    asking?.let { address ->
        MokunDialog(
            title = stringResource(R.string.files_open_address),
            confirmLabel = stringResource(R.string.files_open),
            dismissLabel = stringResource(R.string.action_cancel),
            onConfirm = {
                asking = null
                openInBrowser(context, address)
            },
            onDismiss = { asking = null },
            message = address,
        )
    }
}

internal fun openInBrowser(context: Context, address: String) {
    runCatching { CustomTabsIntent.Builder().build().launchUrl(context, Uri.parse(address)) }
}
