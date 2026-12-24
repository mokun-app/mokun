package app.mokun.companion.drawer

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.mokun.client.connection.ConnectionState
import app.mokun.client.wire.ChatProjectEntry
import app.mokun.client.wire.CompanionState
import app.mokun.client.wire.SessionActivity
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.chats.ChatListLayout
import app.mokun.companion.chats.ChatListRepository
import app.mokun.companion.chats.ChatProjectGroup
import app.mokun.companion.chats.ChatRowAction
import app.mokun.companion.chats.ChatRowOrigin
import app.mokun.companion.chats.CodeCatalog
import app.mokun.companion.chats.CodeProject
import app.mokun.companion.chats.ListScope
import app.mokun.companion.chats.ProjectCatalog
import app.mokun.companion.chats.SearchHit
import app.mokun.companion.chats.SearchOutcome
import app.mokun.companion.chats.SearchResult
import app.mokun.companion.chats.SearchScope
import app.mokun.companion.chats.rereadIfAway
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Everything the drawer's pages read, as immutable values. */
data class DrawerUi(
    val rows: List<SessionSummary> = emptyList(),
    val archivedCount: Int = 0,
    /** Some row has an origin glyph: the rows without one keep its slot empty, so every title starts on one edge. */
    val reservesGlyph: Boolean = false,
    val waitingAutomations: Boolean = false,
    val showsCode: Boolean = false,
    val showsDesigns: Boolean = false,
    val projects: List<ChatProjectGroup> = emptyList(),
    val archivedProjects: List<ChatProjectGroup> = emptyList(),
    val repos: List<CodeProject> = emptyList(),
    val sessions: List<SessionSummary> = emptyList(),
    val activity: Map<String, SessionActivity> = emptyMap(),
) {
    val showsArchiveRow: Boolean get() = archivedCount > 0
}

/** What the search field has come to. */
sealed interface SearchUi {
    /** Nothing typed. */
    data object Idle : SearchUi

    /** Typed, waiting for a pause in typing and the answer; the previous query's hits are never shown meanwhile. */
    data object Loading : SearchUi

    /** [fromCopy]: the computer did not answer and these come from the phone's own copy. */
    data class Done(val result: SearchResult, val fromCopy: Boolean) : SearchUi

    data object Unavailable : SearchUi
}

@OptIn(FlowPreview::class, ExperimentalCoroutinesApi::class)
class DrawerViewModel(
    private val chats: ChatListRepository,
    private val code: CodeCatalog,
    chatState: StateFlow<CompanionState>,
    link: StateFlow<ConnectionState>,
) : ViewModel() {
    val query = MutableStateFlow("")
    val scope = MutableStateFlow(SearchScope.All)
    private val refreshing = MutableStateFlow(false)
    private val _archived = kotlinx.coroutines.flow.MutableSharedFlow<SessionSummary>(extraBufferCapacity = 1)

    /** A chat archived from a row: the shell offers Undo for it. */
    val archived: kotlinx.coroutines.flow.SharedFlow<SessionSummary> = _archived

    val isRefreshing: StateFlow<Boolean> = refreshing

    val ui: StateFlow<DrawerUi> = combine(chats.sessions, chats.catalog, chatState, code.reply) { sessions, catalog, state, repos ->
        build(sessions, catalog, state, repos.takeIf { it.showsInDrawer }?.projects.orEmpty())
    }.stateIn(viewModelScope, SharingStarted.Eagerly, DrawerUi())

    /** The search for the typed query, after a pause in typing; a new query or scope starts from nothing. */
    val search: StateFlow<SearchUi> = combine(query, scope, ::Pair).flatMapLatest { (text, scope) -> searchFlow(text.trim(), scope) }
        .stateIn(viewModelScope, SharingStarted.Eagerly, SearchUi.Idle)

    init {
        // The computer can only name its repos once it answers, which is after the first frame of a cold start.
        link.filter { it == ConnectionState.Connected }.onEach { code.refresh() }.launchIn(viewModelScope)
    }

    fun refresh() {
        viewModelScope.launch {
            refreshing.value = true
            chats.refresh()
            code.refresh()
            refreshing.value = false
        }
    }

    fun refreshQuietly() {
        viewModelScope.launch {
            code.refresh()
            chats.rereadIfAway()
        }
    }

    fun perform(action: ChatRowAction, session: SessionSummary) {
        viewModelScope.launch {
            when (action) {
                ChatRowAction.Pin -> chats.setPinned(session.id, true)
                ChatRowAction.Unpin -> chats.setPinned(session.id, false)
                ChatRowAction.Archive -> {
                    chats.setArchived(session.id, true)
                    _archived.emit(session)
                }
                ChatRowAction.Restore -> chats.setArchived(session.id, false)
                ChatRowAction.Rename, ChatRowAction.Delete -> Unit
            }
        }
    }

    fun undoArchive(session: SessionSummary) {
        viewModelScope.launch { chats.setArchived(session.id, false) }
    }

    fun rename(session: SessionSummary, title: String) {
        viewModelScope.launch { chats.rename(session.id, title) }
    }

    fun delete(session: SessionSummary) {
        viewModelScope.launch { chats.delete(session.id) }
    }

    private fun searchFlow(text: String, scope: SearchScope) = flow {
        if (text.isEmpty()) {
            emit(SearchUi.Idle)
            return@flow
        }
        emit(SearchUi.Loading)
        delay(DEBOUNCE_MS)
        emit(
            when (val outcome = chats.search(text, scope)) {
                is SearchOutcome.Found -> SearchUi.Done(outcome.result, fromCopy = false)
                SearchOutcome.Unavailable -> SearchUi.Unavailable
                is SearchOutcome.FromCopy -> SearchUi.Done(SearchResult(chats = outcome.chats.map(::hitOf)), fromCopy = true)
            },
        )
    }

    private fun build(sessions: List<SessionSummary>, catalog: List<ChatProjectEntry>?, state: CompanionState, repos: List<CodeProject>): DrawerUi {
        val layout = ChatListLayout.make(sessions, ListScope.Recents)
        val projects = ProjectCatalog.groups(sessions, catalog)
        val archived = ProjectCatalog.archivedGroups(sessions, catalog)
        return DrawerUi(
            rows = layout.rows,
            archivedCount = layout.archivedCount,
            reservesGlyph = layout.rows.any { ChatRowOrigin.of(it) != ChatRowOrigin.None },
            waitingAutomations = ((state.agentsStatus?.get("waiting") as? JsonArray)?.size ?: 0) > 0,
            showsCode = repos.isNotEmpty(),
            showsDesigns = catalog.orEmpty().any { it.isDesign },
            projects = projects,
            archivedProjects = archived,
            repos = repos,
            sessions = sessions,
            activity = state.sessionActivity.orEmpty(),
        )
    }

    private fun hitOf(session: SessionSummary) = SearchHit(
        kind = "chat", id = session.id, title = session.title.orEmpty(), subtitle = "", modifiedAt = session.updatedAt ?: 0.0,
        projectId = session.projectId, sessionId = null, archived = session.isArchived, design = false,
    )

    companion object {
        /** Waits for a pause in typing, like the desktop clients' inputs. */
        const val DEBOUNCE_MS = 300L
    }
}
