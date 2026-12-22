package app.mokun.companion.browser

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.platform.testTag
import androidx.activity.compose.BackHandler
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.viewmodel.compose.viewModel
import app.mokun.companion.automations.AgentsLine
import app.mokun.companion.seam.ChatHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.companion.shell.ChatTarget
import app.mokun.design.theme.MokunTheme

/** Entry point of the chat's browser view, full screen over the chat; [onBack] closes it. */
@Composable
fun BrowserPage(chat: ChatHandle, shell: ShellActions, onBack: () -> Unit, modifier: Modifier = Modifier) {
    val connection = chat.connection
    val sessionId = when (val target = chat.target) {
        is ChatTarget.Chat -> target.session.id
        is ChatTarget.Draft -> target.id
    }
    val model = viewModel<BrowserViewModel>(key = "browser/$sessionId") {
        BrowserViewModel(
            sessionId,
            HttpFrameSource(connection.pinnedHttp.api) { connection.currentBaseUrl },
            AgentsLine.over(connection.actions),
        )
    }
    PollWhileVisible(model)
    BackHandler(onBack = onBack)
    val ui by model.ui.collectAsState()
    BrowserContent(ui, model, onBack, modifier)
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
internal fun BrowserContent(ui: BrowserUi, model: BrowserViewModel, onBack: () -> Unit, modifier: Modifier = Modifier) {
    var typing by remember { mutableStateOf(false) }
    Column(modifier.fillMaxSize().background(MokunTheme.colors.windowBackground).windowInsetsPadding(WindowInsets.statusBars).testTag("BrowserPage")) {
        AddressBar(ui, model, onBack)
        StatusLines(ui, model)
        Box(Modifier.weight(1f).fillMaxSize()) { BrowserSurface(ui, model) }
        if (typing) TypingField(model)
        BrowserBottomBar(ui, model, typing) { typing = !typing }
    }
}
