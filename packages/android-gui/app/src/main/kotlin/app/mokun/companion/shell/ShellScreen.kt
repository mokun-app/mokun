package app.mokun.companion.shell

import androidx.activity.compose.PredictiveBackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.unit.dp
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.createSavedStateHandle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import app.mokun.client.store.SavedHost
import app.mokun.companion.chats.CodeCatalog
import app.mokun.companion.drawer.DrawerViewModel
import app.mokun.companion.graph.HostCaller
import app.mokun.companion.navigation.DrawerController
import app.mokun.companion.navigation.DrawerGeometry
import app.mokun.companion.navigation.drawerGestures
import app.mokun.companion.seam.ChatHandle
import app.mokun.companion.seam.HostHandle
import app.mokun.design.motion.rememberReducedMotion
import app.mokun.design.theme.MokunTheme
import kotlinx.coroutines.CancellationException

/** From this width the drawer stands beside the chat instead of behind it. */
val WideBreakpoint = 600.dp

/** From this width the chat's info also gets its own column. */
val InfoColumnBreakpoint = 840.dp

private val WideDrawerWidth = 360.dp
private const val CARD_RADIUS_DP = 44f
private const val SCRIM_ALPHA = 0.2f

/** The signed-in shell of one computer: the drawer behind the chat card, or beside it on a wide window. */
@Composable
fun ShellScreen(host: HostHandle, hosts: List<SavedHost>, env: ShellEnv, modifier: Modifier = Modifier) {
    val shellVm = rememberShellViewModel(host)
    val drawerVm: DrawerViewModel = viewModel(key = "drawer-${host.host.id}", factory = viewModelFactory {
        initializer { DrawerViewModel(host.chats, CodeCatalog(HostCaller.over(host.connection.actions)), host.connection.store.state) }
    })
    val scope = rememberCoroutineScope()
    val reduced by rememberReducedMotion()
    val controller = remember(shellVm) { DrawerController(scope, shellVm.drawerOpen, { reduced }, shellVm::setDrawerOpen) }
    val shell = remember(host, shellVm) { ShellController(host, shellVm, env, controller::open, controller::close) }
    LaunchedEffect(drawerVm) { drawerVm.refreshQuietly() }
    BoxWithConstraints(modifier.fillMaxSize().background(MokunTheme.colors.sidebarBackground)) {
        val wide = maxWidth >= WideBreakpoint
        val state = ShellState(host, hosts, shell, shellVm, drawerVm, env, wide, maxWidth >= InfoColumnBreakpoint)
        if (wide) WideShell(state) else NarrowShell(state, controller, constraints.maxWidth.toFloat())
        ArchiveUndo(shellVm, drawerVm, Modifier.align(Alignment.BottomCenter))
    }
}

/** The shell's view model of [host], shared by the shell and the pages opened over it. */
@Composable
fun rememberShellViewModel(host: HostHandle): ShellViewModel = viewModel(key = "shell-${host.host.id}", factory = viewModelFactory {
    initializer {
        ShellViewModel(createSavedStateHandle(), host.chats, host.connection.state, host.keeping?.lastSyncedAt ?: host.connection.lastSyncedAt, host.connection.store.state, host.connection.displayedChat)
    }
})

/** Everything the two layouts read, so each stays a short function. */
class ShellState(
    val host: HostHandle,
    val hosts: List<SavedHost>,
    val shell: ShellController,
    val vm: ShellViewModel,
    val drawerVm: DrawerViewModel,
    val env: ShellEnv,
    val wide: Boolean,
    val infoColumn: Boolean,
)

@Composable
private fun NarrowShell(state: ShellState, controller: DrawerController, containerPx: Float) {
    val density = LocalDensity.current
    val width = DrawerGeometry.width(containerPx)
    controller.widthPx = width
    val progress = controller.progress
    val focus = LocalFocusManager.current
    LaunchedEffect(controller.isOpen) { focus.clearFocus() }
    ShellBackHandler(state, controller)
    Box(Modifier.fillMaxSize().drawerGestures(controller, containerPx, with(density) { 10.dp.toPx() })) {
        Box(Modifier.width(with(density) { width.toDp() }).fillMaxHeight().placedWhen { controller.progress > 0f }.graphicsLayer { translationX = DrawerGeometry.drawerOffset(progress, width) }) {
            DrawerOf(state)
        }
        Box(
            Modifier.fillMaxSize().graphicsLayer {
                translationX = width * progress
                shape = RoundedCornerShape((CARD_RADIUS_DP * progress).dp)
                clip = progress > 0f
            },
        ) {
            ChatColumn(state, showsMenuButton = true)
            if (progress > 0f) {
                Box(Modifier.fillMaxSize().testTag("drawerScrim").background(MokunTheme.colors.shadowInk.copy(alpha = SCRIM_ALPHA * progress)).clickable(enabled = controller.isOpen) { controller.close() })
            }
        }
    }
}

/**
 * Keeps the content composed and measured but leaves it out of the window while [shown] is false: what is not
 * placed takes no focus, no touch and no screen reader, which an offset alone would leave reachable.
 */
private fun Modifier.placedWhen(shown: () -> Boolean): Modifier = layout { measurable, constraints ->
    val placeable = measurable.measure(constraints)
    layout(placeable.width, placeable.height) { if (shown()) placeable.place(0, 0) }
}

@Composable
private fun WideShell(state: ShellState) {
    Row(Modifier.fillMaxSize()) {
        Box(Modifier.width(WideDrawerWidth).fillMaxHeight()) { DrawerOf(state) }
        Box(Modifier.weight(1f).fillMaxHeight()) { ChatColumn(state, showsMenuButton = false) }
    }
}

@Composable
private fun DrawerOf(state: ShellState) {
    val target by state.vm.target.collectAsState()
    val link by state.host.connection.state.collectAsState()
    val route by state.vm.route.collectAsState()
    val id = (target as? ChatTarget.Chat)?.session?.id
    ShellDrawer(state.drawerVm, state.host.host, state.hosts, link, id, RouteBound(state.shell, route))
}

/** Reads the route from state so the drawer recomposes when it changes. */
private class RouteBound(private val inner: ShellController, private val route: DrawerRoute) : DrawerHost by inner {
    override fun route(): DrawerRoute = route
}

/**
 * Back, in the order of D10: a dialog or sheet closes with its own window; then the drawer's page (or its
 * search), then the drawer, then the app leaves. The drawer is scrubbed shut under the finger.
 */
@Composable
private fun ShellBackHandler(state: ShellState, controller: DrawerController) {
    PredictiveBackHandler(enabled = controller.isOpen) { events ->
        val route = state.vm.route.value
        val searching = state.drawerVm.query.value.isNotEmpty()
        try {
            if (route != DrawerRoute.Root || searching) {
                events.collect { }
                if (searching && route == DrawerRoute.Root) state.drawerVm.query.value = "" else state.vm.setRoute(route.parent)
            } else {
                events.collect { controller.scrubTo(1f - it.progress) }
                controller.close()
            }
        } catch (cancelled: CancellationException) {
            controller.open()
            throw cancelled
        }
    }
}

@Composable
private fun ChatColumn(state: ShellState, showsMenuButton: Boolean) {
    val target by state.vm.target.collectAsState()
    val banner by state.vm.banner.collectAsState()
    val incognito by state.vm.isIncognito.collectAsState()
    val drawerUi by state.drawerVm.ui.collectAsState()
    val pending by state.vm.pendingLeave.collectAsState()
    val chat = remember(target.viewId, state.host) { ChatHandle(state.host, target) }
    val dialogs = remember { ChatDialogState() }
    state.shell.showRename = { dialogs.rename = true }
    state.shell.showInfoRequest = { dialogs.info = true }
    state.shell.showBrowserRequest = { dialogs.browser = true }
    val choices = DraftChoices(drawerUi.projects, drawerUi.repos)
    Column(Modifier.fillMaxSize().background(MokunTheme.colors.windowBackground).statusBarsPadding()) {
        ChatHeader(target, incognito, choices, state.shell, showsMenuButton)
        Row(Modifier.weight(1f)) {
            ChatCardBody(
                chat, banner, { stopAction(state, it) }, state.shell, dialogs.browser, { dialogs.browser = false },
                Modifier.weight(1f),
            )
            if (state.infoColumn && dialogs.info) Box(Modifier.width(WideDrawerWidth)) { InfoHost(chat, state.shell) { dialogs.info = false } }
        }
    }
    if (!state.infoColumn && dialogs.info) InfoSheetHost(chat, state.shell) { dialogs.info = false }
    ChatDialogs(dialogs, target, pending, state.vm)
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
    var browser by mutableStateOf(false)
}
