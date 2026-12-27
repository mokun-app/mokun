package app.mokun.companion.automations

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject

/** Where a list stands: until the first answer an empty list is a guess, not a statement. */
enum class LoadState { Loading, Loaded, Failed }

/** The page of automations, ready to draw. */
data class AutomationsUi(
    val paused: Boolean = false,
    val waiting: List<AgentWaiting> = emptyList(),
    val filter: InboxFilter = InboxFilter.All,
    val runs: List<RunRow> = emptyList(),
    val runsState: LoadState = LoadState.Loading,
    val agents: List<AgentRow> = emptyList(),
    val agentsState: LoadState = LoadState.Loading,
    /** Session ids and agent ids with a call in flight, and [ALL] while the global pause is being set. */
    val busy: Set<String> = emptySet(),
    val notice: AgentFailure? = null,
    /** The waiting run whose "End run" waits for a second tap: ending cannot be taken back. */
    val ending: AgentWaiting? = null,
    val refreshing: Boolean = false,
    val canPauseAll: Boolean = true,
) {
    companion object {
        const val ALL: String = "*all*"
    }
}

/**
 * Waiting questions, results and the roster over the computer's agent methods. The status arrives with every
 * state frame; the roster and the inbox are read on demand and again when what they list may have changed.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class AutomationsViewModel(
    private val calls: AgentsCalls,
    statusJson: Flow<JsonObject?>,
    private val now: () -> Long = System::currentTimeMillis,
) : ViewModel() {
    private val local = MutableStateFlow(Local())
    private val pushed: StateFlow<JsonObject?> = statusJson.stateIn(viewModelScope, SharingStarted.Eagerly, null)
    private val status: StateFlow<AgentsStatus> = pushed.map(AgentsStatus::of).stateIn(viewModelScope, SharingStarted.Eagerly, AgentsStatus())

    private data class Local(
        val filter: InboxFilter = InboxFilter.All,
        val runs: List<InboxRun> = emptyList(),
        val runsState: LoadState = LoadState.Loading,
        val agents: List<AgentSummary> = emptyList(),
        val agentsState: LoadState = LoadState.Loading,
        val busy: Set<String> = emptySet(),
        val notice: AgentFailure? = null,
        val ending: AgentWaiting? = null,
        val refreshing: Boolean = false,
    )

    val ui: StateFlow<AutomationsUi> = combine(status, local) { status, state ->
        AutomationsUi(
            paused = status.paused,
            waiting = status.waiting,
            filter = state.filter,
            runs = state.runs.map(AutomationRows::run),
            runsState = state.runsState,
            agents = state.agents.map { AutomationRows.agent(it, status) },
            agentsState = state.agentsState,
            busy = state.busy,
            notice = state.notice,
            ending = state.ending,
            refreshing = state.refreshing,
            canPauseAll = calls.allows("setAgentsPaused"),
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), AutomationsUi(canPauseAll = calls.allows("setAgentsPaused")))

    init {
        // Row statuses come with the roster read, so it follows the pushed status.
        viewModelScope.launch { pushed.collectLatest { loadAgents() } }
        // One load per input state: a newer filter or status cancels the older load, so a slow old answer never lands.
        viewModelScope.launch {
            combine(local.map { it.filter }.distinctUntilChanged(), status.map { it.unreadCount to it.waiting }.distinctUntilChanged()) { filter, _ -> filter }
                .collectLatest { loadRuns(it) }
        }
    }

    fun setFilter(filter: InboxFilter) = local.update { it.copy(filter = filter) }

    fun refresh() {
        viewModelScope.launch {
            local.update { it.copy(refreshing = true) }
            loadAgents()
            loadRuns(local.value.filter)
            local.update { it.copy(refreshing = false) }
        }
    }

    fun retryRuns() {
        viewModelScope.launch { loadRuns(local.value.filter) }
    }

    fun retryAgents() {
        viewModelScope.launch { loadAgents() }
    }

    fun askToEnd(item: AgentWaiting) = local.update { it.copy(ending = item) }

    fun dismissEnd() = local.update { it.copy(ending = null) }

    fun dismissNotice() = local.update { it.copy(notice = null) }

    fun confirmEnd() {
        val item = local.value.ending ?: return
        local.update { it.copy(ending = null) }
        answer(item, WaitingChoice.End)
    }

    fun answer(item: AgentWaiting, choice: WaitingChoice) = guarded(item.sessionId) {
        calls.answer(item, choice)?.let(::report)
        loadRuns(local.value.filter)
    }

    /** Starts a run now; [open] is told the run chat's id once it exists. */
    fun runNow(row: AgentRow, open: (sessionId: String, title: String) -> Unit) = guarded(row.agent.id) {
        when (val result = calls.run(row.agent, status.value.entryFor(row.agent)?.projectId)) {
            is AgentsCalls.Result.Failed -> report(result.failure)
            is AgentsCalls.Result.Done -> result.value?.let { open(it, row.agent.title) }
        }
    }

    fun setPaused(row: AgentRow, paused: Boolean) = guarded(row.agent.id) {
        calls.setPaused(row.agent, paused)?.let(::report)
        loadAgents()
    }

    fun setAllPaused(paused: Boolean) = guarded(AutomationsUi.ALL) { calls.setAllPaused(paused)?.let(::report) }

    private fun guarded(key: String, block: suspend () -> Unit) {
        if (key in local.value.busy) return
        local.update { it.copy(busy = it.busy + key) }
        viewModelScope.launch {
            try {
                block()
            } finally {
                local.update { it.copy(busy = it.busy - key) }
            }
        }
    }

    private fun report(failure: AgentFailure) = local.update { it.copy(notice = failure) }

    private suspend fun loadRuns(filter: InboxFilter) {
        val runs = calls.inbox(filter)
        // A filter picked while this answer was on its way is read again by its own load.
        if (local.value.filter != filter) return
        local.update { if (runs != null) it.copy(runs = runs, runsState = LoadState.Loaded) else it.copy(runsState = LoadState.Failed) }
    }

    private suspend fun loadAgents() {
        val agents = calls.agents()
        local.update { if (agents != null) it.copy(agents = agents, agentsState = LoadState.Loaded) else it.copy(agentsState = LoadState.Failed) }
    }

    /** The clock the page words ages against; a model of its own so a test can fix it. */
    fun nowMillis(): Long = now()

    private companion object {
        const val STOP_TIMEOUT_MS = 5_000L
    }
}
