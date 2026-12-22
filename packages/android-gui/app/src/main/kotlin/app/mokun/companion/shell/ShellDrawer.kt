package app.mokun.companion.shell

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
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.client.connection.ConnectionState
import app.mokun.client.store.SavedHost
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.R
import app.mokun.companion.chats.ChatProjectGroup
import app.mokun.companion.chats.ChatRowAction
import app.mokun.companion.drawer.ChatRowCallbacks
import app.mokun.companion.drawer.DrawerAccountRow
import app.mokun.companion.drawer.DrawerArchivedProjects
import app.mokun.companion.drawer.DrawerChatList
import app.mokun.companion.drawer.DrawerCodeList
import app.mokun.companion.drawer.DrawerNavigation
import app.mokun.companion.drawer.DrawerProjectsList
import app.mokun.companion.drawer.DrawerRepoChats
import app.mokun.companion.drawer.DrawerSearchField
import app.mokun.companion.drawer.DrawerSearchResults
import app.mokun.companion.drawer.DrawerViewModel
import app.mokun.companion.drawer.LinkTone
import app.mokun.companion.drawer.RowDialog
import app.mokun.companion.drawer.RowDialogs
import app.mokun.companion.hosts.hostNoun
import app.mokun.companion.navigation.ShellPage
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** What the drawer asks of the screen around it. */
interface DrawerHost {
    fun route(): DrawerRoute

    fun setRoute(route: DrawerRoute)

    fun openChat(session: SessionSummary)

    fun newChat(project: DraftProject?)

    fun newCodeChat(repo: CodeRepo)

    fun present(page: ShellPage)

    fun selectHost(host: SavedHost)

    fun addComputer()

    /** The page of one project, with its own back bar. */
    @Composable
    fun projectPage(id: String, onBack: () -> Unit)

    /** Brings an archived project back; null when the computer does not offer it. */
    @Composable
    fun projectRestore(): ((ChatProjectGroup) -> Unit)?

    /** The sheet that makes a project; [onCreated] gets the new project's id. */
    @Composable
    fun newProjectSheet(onDismiss: () -> Unit, onCreated: (String) -> Unit)
}

/**
 * The drawer: search on top, then the page of the current route, and the computer row pinned at the foot.
 * Rows of every page share one menu and its dialogs.
 */
@Composable
fun ShellDrawer(
    vm: DrawerViewModel,
    current: SavedHost,
    hosts: List<SavedHost>,
    link: ConnectionState,
    currentId: String?,
    host: DrawerHost,
    modifier: Modifier = Modifier,
) {
    val ui by vm.ui.collectAsState()
    val query by vm.query.collectAsState()
    val scope by vm.scope.collectAsState()
    val search by vm.search.collectAsState()
    val refreshing by vm.isRefreshing.collectAsState()
    var dialog by remember { mutableStateOf<RowDialog?>(null) }
    val route = host.route()
    val rows = remember(vm, host) { RowHandler(vm, host, { dialog = it }) }
    val tone = when (link) {
        ConnectionState.Connected -> LinkTone.Up
        is ConnectionState.Stopped -> LinkTone.Down
        else -> LinkTone.Waiting
    }
    Column(modifier.fillMaxSize().background(MokunTheme.colors.sidebarBackground).statusBarsPadding()) {
        if (route == DrawerRoute.Root) {
            DrawerSearchField(query, { vm.query.value = it }, onSubmit = {})
        } else if (route !is DrawerRoute.Project) {
            PageBar(pageTitle(route, ui), onBack = { host.setRoute(route.parent) })
        }
        Box(Modifier.weight(1f)) {
            if (route == DrawerRoute.Root && query.isNotBlank()) {
                DrawerSearchResults(
                    search, query, scope, { vm.scope.value = it }, ui.sessions,
                    onOpenChat = host::openChat, onOpenProject = { host.setRoute(DrawerRoute.Project(it)) },
                )
            } else {
                DrawerPage(route, vm, ui, refreshing, currentId, host, rows)
            }
        }
        DrawerAccountRow(
            current, hosts, tone, host::selectHost, host::addComputer, { host.present(ShellPage.Settings) },
        )
    }
    RowDialogs(dialog, { dialog = null }, vm::rename, vm::delete)
}

@Composable
private fun pageTitle(route: DrawerRoute, ui: app.mokun.companion.drawer.DrawerUi): String = when (route) {
    DrawerRoute.Root -> ""
    DrawerRoute.Projects -> stringResource(R.string.drawer_projects)
    DrawerRoute.ArchivedProjects -> stringResource(R.string.drawer_archived_projects)
    DrawerRoute.Code -> stringResource(R.string.drawer_code)
    // The project's own page draws its bar.
    is DrawerRoute.Project -> ""
    is DrawerRoute.CodeProject -> ui.repos.firstOrNull { it.projectId == route.id }?.name ?: stringResource(R.string.drawer_code)
}

@Composable
private fun DrawerPage(
    route: DrawerRoute,
    vm: DrawerViewModel,
    ui: app.mokun.companion.drawer.DrawerUi,
    refreshing: Boolean,
    currentId: String?,
    host: DrawerHost,
    rows: ChatRowCallbacks,
) {
    when (route) {
        DrawerRoute.Root -> DrawerChatList(ui, refreshing, vm::refresh, currentId, navigation = object : DrawerNavigation {
            override fun newChat() = host.newChat(null)

            override fun openProjects() = host.setRoute(DrawerRoute.Projects)

            override fun openCode() = host.setRoute(DrawerRoute.Code)

            override fun present(page: ShellPage) = host.present(page)
        }, rows = rows)
        DrawerRoute.Projects -> {
            var creating by rememberSaveable { mutableStateOf(false) }
            val open = { id: String -> host.setRoute(DrawerRoute.Project(id)) }
            DrawerProjectsList(ui, refreshing, vm::refresh, open, { creating = true }, { host.setRoute(DrawerRoute.ArchivedProjects) })
            if (creating) host.newProjectSheet({ creating = false }) { creating = false; open(it) }
        }
        DrawerRoute.ArchivedProjects -> DrawerArchivedProjects(ui, { host.setRoute(DrawerRoute.Project(it)) }, onRestore = host.projectRestore())
        DrawerRoute.Code -> DrawerCodeList(ui, hostNoun(), refreshing, vm::refresh, { host.setRoute(DrawerRoute.CodeProject(it)) })
        is DrawerRoute.CodeProject -> {
            val repo = ui.repos.firstOrNull { it.projectId == route.id }
            DrawerRepoChats(ui, repo, currentId, { repo?.let { host.newCodeChat(CodeRepo(it.projectId, it.name)) } }, rows)
        }
        is DrawerRoute.Project -> host.projectPage(route.id) { host.setRoute(route.parent) }
    }
}

/** Row actions: the quiet ones run at once, the others open their dialog. */
private class RowHandler(
    private val vm: DrawerViewModel,
    private val host: DrawerHost,
    private val showDialog: (RowDialog) -> Unit,
) : ChatRowCallbacks {
    override fun open(session: SessionSummary) = host.openChat(session)

    override fun perform(action: ChatRowAction, session: SessionSummary) = when (action) {
        ChatRowAction.Rename -> showDialog(RowDialog.Rename(session))
        ChatRowAction.Delete -> showDialog(RowDialog.Delete(session))
        else -> vm.perform(action, session)
    }
}

/** The back bar of a drawer page; [trailing] stands at its end. */
@Composable
fun PageBar(title: String, onBack: () -> Unit, modifier: Modifier = Modifier, trailing: @Composable () -> Unit = {}) {
    val colors = MokunTheme.colors
    Row(
        modifier.fillMaxWidth().padding(horizontal = Space.s12, vertical = Space.s4).heightIn(min = TouchTarget),
        Arrangement.spacedBy(Space.s8), Alignment.CenterVertically,
    ) {
        Box(Modifier.size(TouchTarget).clickable(role = Role.Button, onClick = onBack), contentAlignment = Alignment.Center) {
            MokunIcon(AppGlyphs.CaretLeft, stringResource(R.string.action_back), size = IconSize.large, tint = colors.ink)
        }
        Text(title, Modifier.weight(1f), style = MokunText.chrome(TypeSize.heading, FontWeight.SemiBold, colors.ink), maxLines = 1, overflow = TextOverflow.Ellipsis)
        trailing()
    }
}
