package app.mokun.companion.shell

import androidx.compose.runtime.Composable
import app.mokun.client.store.SavedHost
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.browser.BrowserTarget
import app.mokun.companion.chats.ChatProjectGroup
import app.mokun.companion.navigation.ShellPage
import app.mokun.companion.projects.NewProjectSheet
import app.mokun.companion.projects.ProjectPage
import app.mokun.companion.projects.rememberProjectRestore
import app.mokun.companion.seam.HostHandle
import app.mokun.companion.seam.ShellActions

/** What the screen around the shell does for it: pages, the computer list and pairing live in the app's navigation. */
interface ShellEnv {
    fun present(page: ShellPage)

    fun openComputers()

    fun addComputer()

    fun selectHost(host: SavedHost)

    fun pairAgain(host: SavedHost)

    fun openSystemSettings()
}

/**
 * The one object that implements what the drawer, the header and the feature screens ask of the shell, over
 * the [ShellViewModel] and the drawer's state. Features see only [ShellActions].
 */
class ShellController(
    private val hostHandle: HostHandle,
    private val vm: ShellViewModel,
    private val env: ShellEnv,
    private val openDrawerAction: () -> Unit,
    private val closeDrawerAction: () -> Unit,
) : ShellActions, DrawerHost, HeaderActions {
    var showRename: () -> Unit = {}
    var showInfoRequest: () -> Unit = {}
    var showBrowserRequest: (BrowserTarget) -> Unit = {}

    override val currentSessionId: String? get() = (vm.target.value as? ChatTarget.Chat)?.session?.id

    override fun openDrawer() = openDrawerAction()

    override fun openChat(session: SessionSummary) {
        vm.openChat(session)
        closeDrawerAction()
    }

    override fun newChat(project: DraftProject?) {
        vm.newChat(project)
        closeDrawerAction()
    }

    /** The header's New chat: from an open chat it starts where that chat is, like the drawer's row. */
    override fun newChat() {
        val repo = vm.target.value.repo
        if (repo != null) vm.newCodeChat(repo) else vm.newChat(null)
    }

    override fun newCodeChat(repo: CodeRepo) {
        vm.newCodeChat(repo)
        closeDrawerAction()
    }

    override fun adopt(session: SessionSummary) = vm.adopt(session)

    override fun present(page: ShellPage) = env.present(page)

    override fun setDraftIncognito(on: Boolean) = vm.setDraftIncognito(on)

    override fun leaveChat() = vm.leaveIncognito()

    override fun leaveIncognito() = vm.leaveIncognito()

    override fun openComputers() = env.openComputers()

    override fun addComputer() = env.addComputer()

    override fun selectHost(host: SavedHost) = env.selectHost(host)

    override fun route(): DrawerRoute = vm.route.value

    override fun setRoute(route: DrawerRoute) = vm.setRoute(route)

    @Composable
    override fun projectPage(id: String, onBack: () -> Unit) = ProjectPage(hostHandle, id, this, onBack)

    @Composable
    override fun projectRestore(): ((ChatProjectGroup) -> Unit)? = rememberProjectRestore(hostHandle)

    @Composable
    override fun newProjectSheet(onDismiss: () -> Unit, onCreated: (String) -> Unit) = NewProjectSheet(hostHandle, onDismiss, onCreated)

    override fun showInfo() = showInfoRequest()

    override fun showBrowser() = showBrowser(BrowserTarget())

    override fun showBrowser(target: BrowserTarget) = showBrowserRequest(target)

    override fun rename() = showRename()

    override fun archive() = vm.archiveOpenChat()

    override fun pickChatProject(project: app.mokun.companion.chats.ChatProjectGroup?) {
        val picked = project?.let { DraftProject(it.id, it.name, it.icon, it.color) }
        vm.show((vm.target.value as? ChatTarget.Draft)?.copy(project = picked, code = null) ?: ChatTarget.Draft(project = picked))
    }

    override fun pickRepo(repo: app.mokun.companion.chats.CodeProject) {
        vm.show(ChatTarget.Draft(code = CodeRepo(repo.projectId, repo.name)))
    }
}
