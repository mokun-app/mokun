package app.mokun.companion.browser

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.platform.testTag
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.viewmodel.compose.viewModel
import app.mokun.client.wire.HostKind
import app.mokun.companion.automations.AgentsLine
import app.mokun.companion.seam.ChatHandle
import app.mokun.companion.shell.ChatTarget
import app.mokun.design.theme.MokunTheme

/** Entry point of the chat's browser view, full screen over the chat; [target] is where it goes first, [onBack] closes it. */
@Composable
fun BrowserPage(chat: ChatHandle, target: BrowserTarget, onBack: () -> Unit, modifier: Modifier = Modifier) {
    val connection = chat.connection
    val sessionId = when (val shown = chat.target) {
        is ChatTarget.Chat -> shown.session.id
        is ChatTarget.Draft -> shown.id
    }
    val model = viewModel<BrowserViewModel>(key = "browser/${chat.outboxSurface}/$sessionId") {
        BrowserViewModel(
            sessionId,
            HttpFrameSource(connection.pinnedHttp.api) { connection.currentBaseUrl },
            AgentsLine.over(connection.actions),
        )
    }
    PollWhileVisible(model)
    LaunchedEffect(model, target) { model.open(target) }
    val close = { model.closed(); onBack() }
    BackHandler(onBack = close)
    val ui by model.ui.collectAsState()
    val hostKind by connection.hostKind.collectAsState()
    BrowserContent(ui, model, close, modifier, hostKind)
}

/** The poll runs only while this page is on screen and the app in front. */
@Composable
private fun PollWhileVisible(model: BrowserViewModel) {
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner, model) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> model.start()
                Lifecycle.Event.ON_STOP -> model.stop()
                else -> Unit
            }
        }
        owner.lifecycle.addObserver(observer)
        if (owner.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) model.start()
        onDispose {
            owner.lifecycle.removeObserver(observer)
            model.stop()
        }
    }
}

/** The page over its state; the entry point above only wires the computer in. */
@Composable
internal fun BrowserContent(ui: BrowserUi, model: BrowserViewModel, onBack: () -> Unit, modifier: Modifier = Modifier, hostKind: HostKind = HostKind.Mac) {
    var typing by remember { mutableStateOf(false) }
    val address = remember { FocusRequester() }
    // A tap into a page field raises the keyboard, a tap elsewhere drops it.
    LaunchedEffect(ui.focus) {
        val focus = ui.focus ?: return@LaunchedEffect
        typing = focus.takesText
    }
    Column(modifier.fillMaxSize().background(MokunTheme.colors.windowBackground).windowInsetsPadding(WindowInsets.statusBars).imePadding().testTag("BrowserPage")) {
        BrowserHeader(ui, model, onBack)
        AddressBar(ui, model, address)
        StatusLines(ui, model)
        Box(Modifier.weight(1f).fillMaxWidth()) {
            BrowserSurface(ui, model)
            val state = ui.state
            val certificate = state?.certificate
            if (certificate != null) {
                BrowserCertificateWarning(certificate, { model.navigateAction("dismissWarning") }, { model.navigateAction("proceedUnsafe") })
            } else if (ui.hasAnswer && (state?.isBlank ?: true)) {
                BrowserLaunchpadView(ui.launchpad ?: BrowserLaunchpad(), model::navigate, { runCatching { address.requestFocus() } })
            }
        }
        if (typing) TypingBar(model, ui.focus?.seq)
        BrowserControls(ui, model) { typing = !typing }
    }
    BrowserPrompts(ui, model, hostKind)
}
