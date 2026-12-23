package app.mokun.companion.shell

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.traversalIndex
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.mokun.companion.browser.BrowserPage
import app.mokun.companion.browser.BrowserTarget
import app.mokun.companion.seam.ChatHandle
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space

/** The height of the header that floats over the chat; what scrolls under it starts this far down. */
val LocalChatTopInset = compositionLocalOf<Dp> { 0.dp }

private val InfoColumnWidth = 360.dp

/** Where the header's ground starts to thin out toward its lower edge. @provenance design */
private const val HEADER_SOLID = 0.72f

/** The chat of the current target: its card, the floating header with the banner, and the sheets and pages over it. */
@Composable
internal fun ChatColumn(state: ShellState, showsMenuButton: Boolean) {
    val target by state.vm.target.collectAsState()
    val pending by state.vm.pendingLeave.collectAsState()
    // A draft's choices change under one viewId, and a chat's runtime and folder can arrive after it opened.
    val chatFacts = (target as? ChatTarget.Draft) ?: Triple(target.viewId, target.repo?.projectId, (target as? ChatTarget.Chat)?.session?.workspaceRoot)
    val chat = remember(chatFacts, state.host) { ChatHandle(state.host, target) }
    val dialogs = remember { ChatDialogState() }
    state.shell.showRename = { dialogs.rename = true }
    state.shell.showInfoRequest = { dialogs.info = true }
    state.shell.showBrowserRequest = { dialogs.browser = it }
    val density = LocalDensity.current
    var headerPx by remember { mutableStateOf(0) }
    val inset = with(density) { headerPx.toDp() }
    Box(Modifier.fillMaxSize().background(MokunTheme.colors.windowBackground)) {
        Row(Modifier.fillMaxSize()) {
            CompositionLocalProvider(LocalChatTopInset provides inset) { ChatCardBody(chat, state.shell, Modifier.weight(1f)) }
            if (state.infoColumn && dialogs.info) Box(Modifier.width(InfoColumnWidth).padding(top = inset)) { InfoHost(chat, state.shell) { dialogs.info = false } }
        }
        FloatingHeader(state, target, showsMenuButton, Modifier.onSizeChanged { headerPx = it.height })
        dialogs.browser?.let { BrowserPage(chat, it, { dialogs.browser = null }) }
    }
    if (!state.infoColumn && dialogs.info) InfoSheetHost(chat, state.shell) { dialogs.info = false }
    ChatDialogs(dialogs, target, pending, state.vm)
}

@Composable
private fun FloatingHeader(state: ShellState, target: ChatTarget, showsMenuButton: Boolean, modifier: Modifier) {
    val banner by state.vm.banner.collectAsState()
    val incognito by state.vm.isIncognito.collectAsState()
    val drawerUi by state.drawerVm.ui.collectAsState()
    val ground = MokunTheme.colors.windowBackground
    val fade = Brush.verticalGradient(0f to ground, HEADER_SOLID to ground.copy(alpha = 0.95f), 1f to ground.copy(alpha = 0f))
    // It lies over the transcript but comes first when read aloud.
    val readFirst = Modifier.semantics {
        isTraversalGroup = true
        traversalIndex = -1f
    }
    Column(modifier.then(readFirst).fillMaxWidth().background(fade).statusBarsPadding().padding(bottom = Space.s14)) {
        ChatHeader(target, incognito, DraftChoices(drawerUi.projects, drawerUi.repos), state.shell, showsMenuButton)
        ConnectionBannerView(banner, { stopAction(state, it) })
    }
}

private fun stopAction(state: ShellState, action: StopAction) = when (action) {
    StopAction.PairAgain -> state.env.pairAgain(state.host.host)
    StopAction.OpenSettings -> state.env.openSystemSettings()
    StopAction.Retry -> state.host.connection.retryNow()
    StopAction.Computers -> state.env.openComputers()
}

/** The open dialogs of the chat screen; plain state, nothing here survives a rotation but the target does. */
class ChatDialogState {
    var rename by mutableStateOf(false)
    var info by mutableStateOf(false)
    var browser by mutableStateOf<BrowserTarget?>(null)
}
