package app.mokun.companion.shell

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.createSavedStateHandle
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import app.mokun.client.store.SavedHost
import app.mokun.companion.R
import app.mokun.companion.chats.CodeCatalog
import app.mokun.companion.chats.KeptCodeProjects
import app.mokun.companion.chats.rereadWhileAway
import app.mokun.companion.drawer.DrawerViewModel
import app.mokun.companion.graph.HostCaller
import app.mokun.companion.navigation.DrawerController
import app.mokun.companion.navigation.DrawerGeometry
import app.mokun.companion.navigation.drawerGestures
import app.mokun.companion.seam.HostHandle
import app.mokun.design.motion.rememberReducedMotion
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Opacity

/** From this width the drawer stands beside the chat instead of behind it. */
val WideBreakpoint = 600.dp

/** From this width the chat's info also gets its own column. */
val InfoColumnBreakpoint = 840.dp

private val WideDrawerWidth = 360.dp
private const val CARD_RADIUS_DP = 44f
private const val CARD_SHADOW_DP = 18f

/** The signed-in shell of one computer: the drawer behind the chat card, or beside it on a wide window. */
@Composable
fun ShellScreen(host: HostHandle, hosts: List<SavedHost>, env: ShellEnv, modifier: Modifier = Modifier) {
    val shellVm = rememberShellViewModel(host)
    val drawerVm: DrawerViewModel = viewModel(key = "drawer-${host.host.id}", factory = viewModelFactory {
        initializer { DrawerViewModel(host.chats, CodeCatalog(HostCaller.over(host.connection.actions), host.keeping?.copy ?: KeptCodeProjects.None), host.connection.store.state, host.connection.state) }
    })
    val scope = rememberCoroutineScope()
    val reduced by rememberReducedMotion()
    val controller = remember(shellVm) { DrawerController(scope, shellVm.drawerOpen, { reduced }, shellVm::setDrawerOpen) }
    val shell = remember(host, shellVm) { ShellController(host, shellVm, env, controller::open, controller::close) }
    LaunchedEffect(shellVm, controller) { shellVm.drawerClosings.collect { controller.close() } }
    LaunchedEffect(drawerVm, controller.isOpen) { if (controller.isOpen) drawerVm.refreshQuietly() }
    KeepFolderMarksCurrent(host, shellVm)
    BoxWithConstraints(modifier.fillMaxSize().background(MokunTheme.colors.sidebarBackground)) {
        val wide = maxWidth >= WideBreakpoint
        val state = ShellState(host, hosts, shell, shellVm, drawerVm, env, wide, maxWidth >= InfoColumnBreakpoint)
        if (wide) WideShell(state) else NarrowShell(state, controller, constraints.maxWidth.toFloat())
        ArchiveUndo(shellVm, drawerVm, Modifier.align(Alignment.BottomCenter))
    }
}

/** A chat marked as away is read anew while the app is in front, so the mark leaves when the folder is back. */
@Composable
private fun KeepFolderMarksCurrent(host: HostHandle, vm: ShellViewModel) {
    val target by vm.target.collectAsState()
    val openChat = (target as? ChatTarget.Chat)?.session?.id
    val owner = LocalLifecycleOwner.current
    LaunchedEffect(host.chats, openChat, owner) {
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) { host.chats.rereadWhileAway(openChat) }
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
    val shadow = MokunTheme.colors.shadowInk
    val focus = LocalFocusManager.current
    LaunchedEffect(controller.isOpen) { focus.clearFocus() }
    ShellBackHandler(state, controller)
    Box(Modifier.fillMaxSize().keepsLeftEdge(controller).drawerGestures(controller, containerPx, with(density) { 10.dp.toPx() })) {
        Box(Modifier.width(with(density) { width.toDp() }).fillMaxHeight().placedWhen { controller.progress > 0f }.graphicsLayer { translationX = DrawerGeometry.drawerOffset(progress, width) }) {
            DrawerOf(state)
        }
        Box(
            Modifier.fillMaxSize().graphicsLayer {
                translationX = width * progress
                shape = RoundedCornerShape((CARD_RADIUS_DP * progress).dp)
                clip = progress > 0f
                shadowElevation = CARD_SHADOW_DP.dp.toPx() * progress
                ambientShadowColor = shadow
                spotShadowColor = shadow
            },
        ) {
            ChatColumn(state, showsMenuButton = true)
            if (progress > 0f) {
                val closeMenu = stringResource(R.string.drawer_close)
                Box(Modifier.fillMaxSize().testTag("drawerScrim").background(MokunTheme.colors.sidebarBackground.copy(alpha = Opacity.dimmed * progress)).clickable(enabled = controller.isOpen, role = Role.Button) { controller.close() }.semantics { contentDescription = closeMenu })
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
