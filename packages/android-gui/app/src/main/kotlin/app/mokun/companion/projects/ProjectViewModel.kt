package app.mokun.companion.projects

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.mokun.client.wire.SessionActivity
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.chats.ChatListLayout
import app.mokun.companion.chats.ChatListRepository
import app.mokun.companion.chats.ChatProjectGroup
import app.mokun.companion.chats.ChatRowAction
import app.mokun.companion.chats.ListScope
import app.mokun.companion.chats.ProjectCatalog
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** The page of one project, ready to draw: the project, its chats and what can be done with it. */
data class ProjectUi(
    /** Null once the project is gone from the computer's list (deleted there while the page is open). */
    val project: ChatProjectGroup?,
    val chats: List<SessionSummary>,
    val actions: List<ProjectAction>,
    val canStartChat: Boolean,
    val confirmDelete: Boolean = false,
    val failure: ProjectFailure? = null,
    val editing: Boolean = false,
    val activity: Map<String, SessionActivity> = emptyMap(),
    val loaded: Boolean = false,
)

/**
 * One project's page over the chat list and the computer's project calls. The project and its chats are read
 * from the list the app already keeps, so a change made on the computer shows here when the list refreshes.
 */
class ProjectViewModel(
    private val projectId: String,
    private val repository: ChatListRepository,
    private val calls: ProjectCalls,
    activity: Flow<Map<String, SessionActivity>?>,
) : ViewModel() {
    private val runner = ProjectActionRunner(calls) { repository.refresh() }
    private val local = MutableStateFlow(Local())

    private data class Local(val confirmDelete: Boolean = false, val failure: ProjectFailure? = null, val editing: Boolean = false)

    val ui: StateFlow<ProjectUi> = combine(repository.sessions, repository.catalog, activity, local) { sessions, catalog, active, state ->
        val group = (ProjectCatalog.groups(sessions, catalog) + ProjectCatalog.archivedGroups(sessions, catalog)).firstOrNull { it.id == projectId }
        ProjectUi(
            project = group,
            chats = ChatListLayout.make(sessions, ListScope.Project(projectId)).rows,
            actions = group?.let { ProjectActionPolicy.actions(it, calls) }.orEmpty(),
            canStartChat = group?.archived == false,
            confirmDelete = state.confirmDelete,
            failure = state.failure,
            editing = state.editing,
            activity = active.orEmpty(),
            loaded = catalog != null,
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), ProjectUi(null, emptyList(), emptyList(), false))

    fun refresh() {
        viewModelScope.launch { repository.refresh() }
    }

    fun perform(action: ProjectAction) {
        if (ui.value.project == null) return
        when (action) {
            ProjectAction.Edit -> local.update { it.copy(editing = true) }
            ProjectAction.Delete -> local.update { it.copy(confirmDelete = true) }
            else -> run(action)
        }
    }

    fun dismissEditor() = local.update { it.copy(editing = false) }

    fun dismissDelete() = local.update { it.copy(confirmDelete = false) }

    fun dismissFailure() = local.update { it.copy(failure = null) }

    /** Called when the editor saved: the list is read again so the page shows the new name and look. */
    fun saved() {
        local.update { it.copy(editing = false) }
        refresh()
    }

    fun confirmDelete() {
        local.update { it.copy(confirmDelete = false) }
        run(ProjectAction.Delete)
    }

    fun perform(action: ChatRowAction, session: SessionSummary) {
        viewModelScope.launch {
            when (action) {
                ChatRowAction.Pin -> repository.setPinned(session.id, true)
                ChatRowAction.Unpin -> repository.setPinned(session.id, false)
                ChatRowAction.Archive -> repository.setArchived(session.id, true)
                ChatRowAction.Restore -> repository.setArchived(session.id, false)
                ChatRowAction.Rename, ChatRowAction.Delete -> Unit
            }
        }
    }

    fun rename(session: SessionSummary, title: String) {
        viewModelScope.launch { repository.rename(session.id, title) }
    }

    fun delete(session: SessionSummary) {
        viewModelScope.launch { repository.delete(session.id) }
    }

    private fun run(action: ProjectAction) {
        val group = ui.value.project ?: return
        viewModelScope.launch {
            val failure = runner.run(action, group)
            if (failure != null) local.update { it.copy(failure = failure) }
        }
    }

    private companion object {
        const val STOP_TIMEOUT_MS = 5_000L
    }
}
