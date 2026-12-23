package app.mokun.companion.navigation

import android.content.Context
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import androidx.navigation3.runtime.NavEntry
import androidx.navigation3.ui.NavDisplay
import app.mokun.client.connection.ConnectionState
import app.mokun.client.store.SavedHost
import app.mokun.client.wire.HostKind
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.R
import app.mokun.companion.hosts.LocalHostKind
import androidx.compose.runtime.CompositionLocalProvider
import app.mokun.companion.automations.AutomationsPage
import app.mokun.companion.designs.DesignsPage
import app.mokun.companion.graph.LocalAppGraph
import app.mokun.companion.hosts.HomeUi
import app.mokun.companion.hosts.HomeViewModel
import app.mokun.companion.hosts.HostListScreen
import app.mokun.companion.hosts.HostListViewModel
import app.mokun.companion.hosts.StoppedScreen
import app.mokun.companion.hosts.WelcomeScreen
import app.mokun.companion.library.LibraryPage
import app.mokun.companion.notify.NotifyPrompts
import app.mokun.companion.pairing.PairingScreen
import app.mokun.companion.pairing.PairingViewModel
import app.mokun.companion.pairing.UsedPairingLink
import app.mokun.companion.pairing.openAppSettings
import app.mokun.companion.seam.HostHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.companion.settings.SettingsScreen
import app.mokun.companion.share.ShareStorage
import app.mokun.companion.shell.ChatTarget
import app.mokun.companion.shell.ConnectionBanner
import app.mokun.companion.shell.HomeShellPolicy
import app.mokun.companion.shell.ShellController
import app.mokun.companion.shell.ShellEnv
import app.mokun.companion.shell.ShellScreen
import app.mokun.companion.shell.StopAction
import app.mokun.companion.shell.rememberShellViewModel
import kotlinx.coroutines.flow.MutableStateFlow

/** The deep link the activity was opened with, waiting to be taken once. */
class PendingLink {
    val link = MutableStateFlow<String?>(null)
}

/**
 * The app's navigation: Home (the shell, the welcome screen or a stop), the saved computers, the pairing
 * flow and the pages over the shell. The stack survives the process being killed.
 */
@Composable
fun AppNavigation(pending: PendingLink, modifier: Modifier = Modifier) {
    val graph = LocalAppGraph.current
    val nav = rememberAppNavigator()
    val home: HomeViewModel = viewModel(factory = viewModelFactory { initializer { HomeViewModel(graph) } })
    val ui by home.ui.collectAsState()
    val link by pending.link.collectAsState()
    LaunchedEffect(link) {
        val taken = link ?: return@LaunchedEffect
        pending.link.value = null
        nav.push(Dest.AddComputer(link = taken))
    }
    val env = remember(nav, home) { AppEnv(nav, home) }
    val connection = (ui as? HomeUi.Ready)?.handle?.connection
    val kind = connection?.hostKind?.collectAsState()?.value ?: HostKind.Mac
    CompositionLocalProvider(LocalHostKind provides kind) {
        NavDisplay(
            backStack = nav.stack,
            modifier = modifier,
            onBack = { nav.pop() },
            entryProvider = { dest -> NavEntry(dest) { Entry(dest, ui, nav, env, home) } },
        )
        NotifyPrompts(graph.notify, kind)
    }
}

@Composable
private fun Entry(dest: Dest, ui: HomeUi, nav: AppNavigator, env: AppEnv, home: HomeViewModel) {
    when (dest) {
        Dest.Home -> HomeEntry(ui, nav, env)
        Dest.Computers -> ComputersEntry(nav, home)
        is Dest.AddComputer -> AddComputerEntry(dest, nav)
        is Dest.Page -> PageEntry(dest.page, ui, nav, env)
    }
}

@Composable
private fun HomeEntry(ui: HomeUi, nav: AppNavigator, env: AppEnv) {
    val context = LocalContext.current
    when (ui) {
        HomeUi.Loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        HomeUi.NoComputer -> WelcomeScreen({ nav.push(Dest.AddComputer(scan = true)) }, { nav.push(Dest.AddComputer()) })
        is HomeUi.NeedsPairing -> StoppedScreen(ConnectionBanner.Stopped(app.mokun.client.connection.StopReason.NeedsPairing, null), { stopAction(it, ui.host, nav, context) })
        is HomeUi.Ready -> ReadyEntry(ui, nav, env, context)
    }
}

@Composable
private fun ReadyEntry(ui: HomeUi.Ready, nav: AppNavigator, env: AppEnv, context: Context) {
    val state by ui.handle.connection.state.collectAsState()
    val synced by (ui.handle.keeping?.lastSyncedAt ?: ui.handle.connection.lastSyncedAt).collectAsState()
    val hasConnected = remember(ui.handle) { HasConnected() }
    if (state == ConnectionState.Connected) hasConnected.value = true
    val stopped = state as? ConnectionState.Stopped
    val shows = HomeShellPolicy.showsShell(hasConnected.value, state == ConnectionState.Connected, stopped != null, holdsKept = synced != null)
    if (shows || stopped == null) {
        SessionScope(ui.handle.life) {
            ArrivalsFromOutside(ui, nav, env)
            ShellScreen(ui.handle, ui.all, env.bound(context))
        }
    } else {
        StoppedScreen(ConnectionBanner.Stopped(stopped.reason, synced), { stopAction(it, ui.handle.host, nav, context, ui.handle) })
    }
}

/** A tapped notification opens its chat, on its computer; a share opens a new draft, which takes it. */
@Composable
private fun ArrivalsFromOutside(ui: HomeUi.Ready, nav: AppNavigator, env: AppEnv) {
    val graph = LocalAppGraph.current
    val shell = rememberShellViewModel(ui.handle)
    val share by ShareStorage.inbox(LocalContext.current).pending.collectAsState()
    LaunchedEffect(share?.id) {
        if (share == null) return@LaunchedEffect
        nav.popToHome()
        shell.arriveAt(shell.target.value as? ChatTarget.Draft ?: ChatTarget.Draft())
    }
    LaunchedEffect(ui.handle) {
        graph.notify.taps.taps.collect { tap ->
            val host = ui.all.firstOrNull { it.id == tap.hostId }
            if (host != null && host.id != ui.handle.host.id) return@collect env.select(host)
            graph.notify.taps.consumed()
            val id = tap.sessionId ?: return@collect
            nav.popToHome()
            shell.arriveAt(ChatTarget.Chat(ui.handle.chats.sessions.value.firstOrNull { it.id == id } ?: SessionSummary(id = id)))
        }
    }
}

private class HasConnected {
    var value: Boolean = false
}

private fun stopAction(action: StopAction, host: SavedHost, nav: AppNavigator, context: Context, handle: HostHandle? = null) {
    when (action) {
        StopAction.PairAgain -> nav.push(Dest.AddComputer(replacing = host.id))
        StopAction.OpenSettings -> openAppSettings(context)
        StopAction.Retry -> handle?.connection?.retryNow()
        StopAction.Computers -> nav.push(Dest.Computers)
    }
}

@Composable
private fun ComputersEntry(nav: AppNavigator, home: HomeViewModel) {
    val graph = LocalAppGraph.current
    val vm: HostListViewModel = viewModel(factory = viewModelFactory { initializer { HostListViewModel(graph.hostStore, graph.signOut, home::removed) } })
    PageFrame(stringResource(R.string.hosts_title), onBack = { nav.pop() }, head = PageHead.Nested) {
        HostListScreen(vm, onAdd = { nav.push(Dest.AddComputer(scan = true)) }, onPairAgain = { nav.push(Dest.AddComputer(replacing = it.id)) }, onSelected = { nav.popToHome() })
    }
}

@Composable
private fun AddComputerEntry(dest: Dest.AddComputer, nav: AppNavigator) {
    val graph = LocalAppGraph.current
    val context = LocalContext.current
    val vm: PairingViewModel = viewModel(key = "pair-${dest.link}-${dest.replacing}", factory = viewModelFactory {
        initializer { PairingViewModel(graph.pairing, graph.hostStore, graph.permission, android.os.Build.MODEL, dest.replacing, initialLink = dest.link, onLinkUsed = UsedPairingLink(context)::mark, onPaired = graph::renew) }
    })
    PairingScreen(vm, scanFirst = dest.scan, onClose = { nav.pop() }, onDone = { nav.popToHome() })
}

@Composable
private fun PageEntry(page: ShellPage, ui: HomeUi, nav: AppNavigator, env: AppEnv) {
    val handle = (ui as? HomeUi.Ready)?.handle ?: return
    SessionScope(handle.life) { PageOf(page, handle, nav, env) }
}

@Composable
private fun PageOf(page: ShellPage, handle: HostHandle, nav: AppNavigator, env: AppEnv) {
    val back = { nav.pop(); Unit }
    val shell: ShellActions = env.actionsFor(handle, rememberShellViewModel(handle), LocalContext.current)
    if (page == ShellPage.Settings) return SettingsScreen(handle, shell, back)
    val bar = remember(page) { PageBarSlot() }
    PageFrame(stringResource(pageTitle(page)), onBack = back, actions = { bar.content?.invoke() }) {
        when (page) {
            ShellPage.Settings -> Unit
            ShellPage.Archive -> app.mokun.companion.drawer.ArchivePage(handle, shell, back)
            ShellPage.Automations -> AutomationsPage(handle, shell, back, bar = bar)
            ShellPage.Designs -> DesignsPage(handle, shell, back)
            ShellPage.Library -> LibraryPage(handle, shell, back)
        }
    }
}

private fun pageTitle(page: ShellPage): Int = when (page) {
    ShellPage.Settings -> R.string.drawer_settings
    ShellPage.Archive -> R.string.drawer_archive
    ShellPage.Automations -> R.string.drawer_automations
    ShellPage.Designs -> R.string.drawer_designs
    ShellPage.Library -> R.string.drawer_library
}

/** What the shell asks of the navigation, over the one stack. */
private class AppEnv(private val nav: AppNavigator, private val home: HomeViewModel) {
    fun select(host: SavedHost) = home.select(host)

    fun bound(context: Context): ShellEnv = object : ShellEnv {
        override fun present(page: ShellPage) = nav.push(Dest.Page(page))

        override fun openComputers() = nav.push(Dest.Computers)

        override fun addComputer() = nav.push(Dest.AddComputer(scan = true))

        override fun selectHost(host: SavedHost) = home.select(host)

        override fun pairAgain(host: SavedHost) = nav.push(Dest.AddComputer(replacing = host.id))

        override fun openSystemSettings() = openAppSettings(context)
    }

    /** Actions for a page opened over the shell: choosing a chat there closes the page and shows it. */
    fun actionsFor(handle: HostHandle, vm: app.mokun.companion.shell.ShellViewModel, context: Context): ShellActions =
        ShellController(handle, vm, bound(context), { vm.setDrawerOpen(true); nav.popToHome() }, { nav.popToHome() })
}
