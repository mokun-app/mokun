package app.mokun.companion.library

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.mokun.client.wire.ChatProjectEntry
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.projects.HostLine
import app.mokun.companion.projects.HostResult
import app.mokun.kit.lists.LibraryCategory
import app.mokun.kit.lists.ProjectFilesFilter
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** One row as the page draws it. */
internal data class LibraryRowUi(val entry: LibraryEntry, val projectName: String?, val readVia: String?)

internal data class LibraryUi(
    val loading: Boolean = true,
    val failed: Boolean = false,
    val listing: LibraryListing? = null,
    val query: String = "",
    val kind: ProjectFilesFilter = ProjectFilesFilter.ALL,
    val category: LibraryCategory? = null,
    val projectId: String? = null,
    val kindChips: List<Pair<ProjectFilesFilter, Int>> = emptyList(),
    val categories: List<LibraryCategory> = emptyList(),
    val projectChips: List<ProjectChip> = emptyList(),
    val rows: List<LibraryRowUi> = emptyList(),
) {
    val hasFiles: Boolean get() = listing?.entries?.isNotEmpty() == true
}

/** The Library page's state: the listing from the computer, the filters, and the rows they leave. */
internal class LibraryViewModel(
    private val line: HostLine,
    sessions: StateFlow<List<SessionSummary>>,
    catalog: StateFlow<List<ChatProjectEntry>?> = MutableStateFlow(null),
) : ViewModel() {
    private data class Filters(
        val query: String = "",
        val kind: ProjectFilesFilter = ProjectFilesFilter.ALL,
        val category: LibraryCategory? = null,
        val projectId: String? = null,
    )

    private data class Load(val loading: Boolean = true, val failed: Boolean = false, val listing: LibraryListing? = null)

    private val load = MutableStateFlow(Load())
    private val filters = MutableStateFlow(Filters())
    private var running: Job? = null

    val ui: StateFlow<LibraryUi> = combine(load, filters, sessions, catalog) { loaded, chosen, chats, projects -> build(loaded, chosen, chats, projects) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), LibraryUi())

    init {
        refresh()
    }

    fun refresh() {
        if (running?.isActive == true) return
        load.update { it.copy(loading = true, failed = false) }
        running = viewModelScope.launch {
            val reply = line.call("listProjectArtifacts", buildJsonObject { put("scope", JsonPrimitive("all")) })
            val listing = (reply as? HostResult.Done)?.value?.let(LibraryLogic::decode)
            load.update { if (listing != null) Load(false, false, listing) else it.copy(loading = false, failed = it.listing == null) }
        }
    }

    fun search(text: String) = filters.update { it.copy(query = text) }

    fun pickKind(kind: ProjectFilesFilter) = filters.update { it.copy(kind = kind) }

    fun pickCategory(category: LibraryCategory?) = filters.update { it.copy(category = category) }

    fun pickProject(id: String?) = filters.update { it.copy(projectId = if (it.projectId == id) null else id) }

    private fun build(loaded: Load, chosen: Filters, chats: List<SessionSummary>, projects: List<ChatProjectEntry>?): LibraryUi {
        val listing = loaded.listing
        val all = listing?.entries.orEmpty()
        val scoped = chosen.projectId?.let { id -> all.filter { it.projectId == id } } ?: all
        val counts = LibraryLogic.counts(scoped)
        val rows = LibraryLogic.filter(all, chosen.kind, chosen.category, chosen.projectId, chosen.query) { listing?.projectName(it) }
            .map { LibraryRowUi(it, listing?.projectName(it.projectId), LibraryLogic.readingSessionId(it, chats)) }
        return LibraryUi(
            loading = loaded.loading, failed = loaded.failed, listing = listing,
            query = chosen.query, kind = chosen.kind, category = chosen.category, projectId = chosen.projectId,
            kindChips = ProjectFilesFilter.visible(counts, chosen.kind).map { it to (counts[it] ?: 0) },
            categories = LibraryLogic.categories(scoped),
            projectChips = LibraryLogic.projectChips(all, listing?.projects.orEmpty(), chosen.projectId).map { chip ->
                projects?.firstOrNull { it.id == chip.id }?.let { chip.copy(icon = it.icon, color = it.color) } ?: chip
            },
            rows = rows,
        )
    }

    private companion object {
        const val STOP_TIMEOUT_MS = 5_000L
    }
}
