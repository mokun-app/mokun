package app.mokun.companion.chat.transcript

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import app.mokun.client.connection.CompanionConnection
import app.mokun.client.wire.ChatMessage
import app.mokun.client.wire.TurnFilesChangedFile
import app.mokun.companion.R
import app.mokun.companion.browser.BrowserTarget
import app.mokun.companion.chat.asks.PlanApprovalCard
import app.mokun.companion.chat.composer.rememberComposerController
import app.mokun.companion.chat.markdown.ChatImageSource
import app.mokun.companion.chat.markdown.MarkdownEnv
import app.mokun.companion.chat.rail.ActivitySheet
import app.mokun.companion.chat.rail.RailActions
import app.mokun.companion.files.ChatFileViewer
import app.mokun.companion.files.rememberChatFiles
import app.mokun.companion.offline.HostCopy
import app.mokun.companion.offline.KeptTranscriptData
import app.mokun.companion.report.AnswerReportSheet
import app.mokun.companion.report.ReportedAnswer
import app.mokun.companion.seam.ChatHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.companion.shell.ChatTarget
import app.mokun.companion.speech.rememberReadAloud
import app.mokun.design.components.MokunDialog
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.policy.ChatFileLink
import kotlinx.coroutines.launch

/** Entry point of this feature: the chat on the main screen, drawn from its connection's state stream. */
@Composable
fun TranscriptPane(chat: ChatHandle, shell: ShellActions, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val connection = chat.connection
    val composer = rememberComposerController(chat)
    val scope = rememberCoroutineScope()
    val session = (chat.target as? ChatTarget.Chat)?.session
    val files = rememberChatFiles(connection, session?.id.orEmpty(), chat.target.repo != null)
    var file by remember(chat) { mutableStateOf<String?>(null) }
    var reported by remember(chat) { mutableStateOf<ReportedAnswer?>(null) }
    val readAloud = rememberReadAloud(connection)
    DisposableEffect(chat) { onDispose { readAloud.stop() } }
    val callbacks = remember(context, chat, composer, files, readAloud) {
        systemCallbacks(
            context,
            images = files.images,
            fileBase = ChatFileLink.chatBase(chat.target.repo != null, session?.workspaceRoot),
            onOpenFile = { file = it },
            showInBrowser = shell::showBrowser,
            onSpeak = readAloud::speak,
            onEdit = composer::requestEdit,
            onReport = { reported = ReportedAnswer(it.text.orEmpty(), connection.store.state.value.activeModel) },
            onContinue = {
                scope.launch {
                    connection.actions.call("resume")
                    connection.refreshState()
                }
            },
            planCard = { PlanApprovalCard(chat, it.id) },
        )
    }
    ChatFileViewer(files, file, chat.hostHandle.host.kind, onClose = { file = null })
    reported?.let { AnswerReportSheet(it, callbacks.onOpenLink, onDismiss = { reported = null }) }
    TranscriptScreen(connection, session?.id, callbacks, modifier, chat.hostHandle.keeping?.copy)
}

@Composable
internal fun TranscriptScreen(connection: CompanionConnection, chatId: String?, callbacks: TranscriptCallbacks, modifier: Modifier = Modifier, copy: HostCopy? = null) {
    val model = remember(connection, chatId) {
        val live = ActionsTranscriptData(connection.actions)
        TranscriptModel(connection.store, copy?.let { KeptTranscriptData(live, it) } ?: live, chatId, kept = { copy?.transcript(it)?.asState() })
    }
    DisposableEffect(model) { onDispose(model::close) }
    TranscriptContent(model, callbacks, modifier)
}

/** The transcript over a [TranscriptModel]; everything it draws is that model's immutable state. */
@Composable
internal fun TranscriptContent(model: TranscriptModel, callbacks: TranscriptCallbacks, modifier: Modifier = Modifier) {
    val ui by model.ui.collectAsState()
    val fullTexts by model.fullTexts.collectAsState()
    val wholeTurns by model.wholeTurns.collectAsState()
    val outcome by model.lastOutcome.collectAsState()
    val clipboard = LocalClipboardManager.current
    val scope = rememberCoroutineScope()
    var sheetKey by remember { mutableStateOf<String?>(null) }
    var rewind by remember { mutableStateOf<String?>(null) }
    var revert by remember { mutableStateOf<Pair<String, TurnFilesChangedFile>?>(null) }

    val env = remember(callbacks) {
        MarkdownEnv(onLink = { url -> route(url, callbacks) }, images = callbacks.images, fileBase = callbacks.fileBase)
    }
    val actions = remember(model, callbacks) { rowActions(model, callbacks, clipboard::setText, scope, { ui }, { rewind = it }) }
    val ctx = RowContext(
        env = env, callbacks = callbacks, actions = actions, fullTexts = fullTexts, generating = ui.answering, tools = ui.tools,
        loadFull = model::loadFullText, openSteps = { sheetKey = it }, revert = { run, file -> revert = run to file },
        nowMs = System::currentTimeMillis,
    )
    Box(modifier.fillMaxSize().testTag("TranscriptPane")) {
        TranscriptList(ui.rows, ctx, footer = { ui.notice?.let { NoticeRow(it, ui.canResume, callbacks.onContinue) } })
        outcome?.let { Banner(it, Modifier.align(Alignment.BottomCenter), model::dismissOutcome) }
    }
    sheetKey?.let { key ->
        val turn = ui.rows.firstNotNullOfOrNull { row ->
            when {
                row.key != key -> null
                row is RowUi.Live -> row.live.turn
                row is RowUi.Msg -> row.turn
                else -> null
            }
        }
        if (turn == null) {
            sheetKey = null
        } else {
            val whole = turn.turnId?.let(wholeTurns::get)
            if (turn.bodiesDeferred) turn.turnId?.let { androidx.compose.runtime.LaunchedEffect(it) { model.loadTurn(it) } }
            val shown = if (whole != null) turn.copy(steps = whole) else turn
            val rail = remember(model, callbacks) { railActions(model, callbacks) { sheetKey = null } }
            ActivitySheet(shown, live = ui.rows.any { it.key == key && it is RowUi.Live }, tools = ui.tools, actions = rail) { sheetKey = null }
        }
    }
    rewind?.let { run ->
        MokunDialog(
            title = stringResource(R.string.tr_rewind_title), message = stringResource(R.string.tr_rewind_message),
            confirmLabel = stringResource(R.string.tr_restore), dismissLabel = stringResource(R.string.tr_cancel), destructive = true,
            onConfirm = { model.rewind(run); rewind = null }, onDismiss = { rewind = null },
        )
    }
    revert?.let { (run, file) ->
        MokunDialog(
            title = stringResource(R.string.tr_revert_title), message = file.displayName,
            confirmLabel = stringResource(R.string.tr_undo), dismissLabel = stringResource(R.string.tr_cancel), destructive = true,
            onConfirm = { model.revertFile(run, file.path); revert = null }, onDismiss = { revert = null },
        )
    }
}

/** What the steps sheet may do. A page of this app opens under the sheet's window, so the sheet [leave]s first. */
private fun railActions(model: TranscriptModel, callbacks: TranscriptCallbacks, leave: () -> Unit): RailActions {
    val onLink = { url: String ->
        if (LinkRoute.of(url, callbacks.fileBase) !is LinkRoute.External) leave()
        route(url, callbacks)
    }
    return RailActions(
        MarkdownEnv(onLink, images = callbacks.images, fileBase = callbacks.fileBase),
        showInBrowser = { leave(); callbacks.showInBrowser(it) },
        loadBodies = model::stepBodies,
    )
}

private fun route(url: String, callbacks: TranscriptCallbacks) {
    when (val target = LinkRoute.of(url, callbacks.fileBase)) {
        is LinkRoute.ChatFile -> callbacks.onOpenFile(target.ref)
        is LinkRoute.DevPage -> callbacks.showInBrowser(BrowserTarget(url = target.url))
        is LinkRoute.External -> callbacks.onOpenLink(target.url)
    }
}

private fun rowActions(
    model: TranscriptModel,
    callbacks: TranscriptCallbacks,
    copy: (AnnotatedString) -> Unit,
    scope: kotlinx.coroutines.CoroutineScope,
    ui: () -> TranscriptUiState,
    askRewind: (String) -> Unit,
): RowActions {
    fun withText(message: ChatMessage, use: (String) -> Unit) {
        scope.launch { model.actionText(message.id, message.text.orEmpty(), message.textDeferred == true)?.let(use) }
    }
    return RowActions(
        copy = { m -> withText(m) { copy(AnnotatedString(it)) } },
        share = { m -> withText(m, callbacks.onShare) },
        regenerate = { m -> ui().rows.filterIsInstance<RowUi.Msg>().firstOrNull { it.message.id == m.id }?.repliesTo?.let { model.regenerate(it, m.id) } },
        edit = { m -> withText(m) { callbacks.onEdit(m.id, it) } },
        restore = { m -> m.checkpointRunId?.let(askRewind) },
        report = callbacks.onReport,
        speak = callbacks.onSpeak?.let { speak -> { m -> withText(m) { speak(m.id, it) } } },
    )
}

@Composable
private fun Banner(outcome: ActionOutcome, modifier: Modifier, onDismiss: () -> Unit) {
    val text = when (outcome) {
        ActionOutcome.RewindRefused -> R.string.tr_rewind_failed
        ActionOutcome.RevertRefused -> R.string.tr_revert_failed
        ActionOutcome.RegenerateRefused -> R.string.tr_regenerate_failed
        ActionOutcome.TextUnavailable -> R.string.tr_full_message_failed
    }
    Text(
        stringResource(text),
        style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.danger),
        modifier = modifier.padding(Space.s16).clickable(role = Role.Button, onClick = onDismiss).testTag("Banner"),
    )
}

/** The system's own ways of carrying out what the transcript asks: custom tabs, the share sheet, mail. */
private fun systemCallbacks(
    context: Context,
    images: ChatImageSource,
    fileBase: String,
    onOpenFile: (String) -> Unit,
    showInBrowser: (BrowserTarget) -> Unit,
    onSpeak: (String, String) -> Unit,
    onEdit: (messageId: String, text: String) -> Unit,
    onReport: (ChatMessage) -> Unit,
    onContinue: () -> Unit,
    planCard: @Composable (ChatMessage) -> Unit,
): TranscriptCallbacks {
    fun view(uri: String) = runCatching {
        CustomTabsIntent.Builder().build().launchUrl(context, Uri.parse(uri))
    }
    return TranscriptCallbacks(
        onOpenLink = { url -> view(url) },
        images = images,
        fileBase = fileBase,
        onOpenFile = onOpenFile,
        showInBrowser = showInBrowser,
        onSpeak = onSpeak,
        onEdit = onEdit,
        onReport = onReport,
        onContinue = onContinue,
        planCard = planCard,
        onShare = { text ->
            val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
            runCatching { context.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        },
        onOpenMail = { mailto ->
            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(mailto)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        },
    )
}
