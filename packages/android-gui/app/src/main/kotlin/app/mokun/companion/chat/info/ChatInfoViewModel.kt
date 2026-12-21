package app.mokun.companion.chat.info

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.mokun.client.wire.ChatToolCatalogEntry
import app.mokun.client.wire.CompanionState
import app.mokun.client.wire.FolderIndexProgress
import app.mokun.client.wire.MessageCitation
import app.mokun.client.wire.Todo
import app.mokun.kit.run.ContextUsage
import app.mokun.kit.run.TodoProgress
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** The places the info sheet pages between, in the order of its icon row. */
enum class InfoSlot { Overview, Files, Agents, Background, Tools }

data class PlanUi(val todos: List<Todo>, val progress: TodoProgress) {
    /** The line the collapsed plan shows: the item in play, else the first one still open. */
    val current: String? get() = progress.activeIndex?.let { todos.getOrNull(it)?.content } ?: todos.firstOrNull { TodoProgress.isOpenWork(it.status) }?.content
}

data class FilesUi(val loading: Boolean, val files: List<ChatFile>, val failed: Boolean)

data class ToolsUi(
    val catalog: List<ChatToolCatalogEntry>,
    val connectors: List<ConnectorRow>?,
    val connectorsLoaded: Boolean,
    val projectName: String?,
)

/** The sheet's whole state: what the chat is doing, and which pages it has. */
data class InfoUi(
    val title: String?,
    val projectName: String?,
    val slots: List<InfoSlot>,
    val selected: InfoSlot,
    /** Running sub-agents and background tasks per slot, for the badge on its icon. */
    val running: Map<InfoSlot, Int>,
    val plan: PlanUi?,
    val folder: FolderIndexProgress?,
    val skills: List<String>,
    val context: ContextUsage?,
    val sources: List<ChatSource>,
    val files: FilesUi,
    val agents: List<SubAgentRun>,
    val openAgent: SubAgentRun?,
    val tasks: List<BackgroundTask>,
    val tools: ToolsUi,
)

/** What this sheet needs to know of the chat it describes. */
data class InfoSubject(val sessionId: String?, val title: String?, val projectId: String?, val projectName: String?, val workspaceRoot: String?)

class ChatInfoViewModel(
    private val subject: InfoSubject,
    state: Flow<CompanionState>,
    private val files: FilesSource,
    private val connectors: ConnectorSource,
) : ViewModel() {
    private val local = MutableStateFlow(Local())
    private val filesState = MutableStateFlow(FilesUi(loading = subject.sessionId != null, files = emptyList(), failed = false))
    private val connectorState = MutableStateFlow<List<ConnectorRow>?>(null)
    private val connectorsLoaded = MutableStateFlow(false)

    private data class Local(val selected: InfoSlot = InfoSlot.Overview, val agent: String? = null)

    val ui: StateFlow<InfoUi> = combine(state, local, filesState, combine(connectorState, connectorsLoaded) { rows, loaded -> rows to loaded }) { s, l, f, c ->
        build(s, l, f, c.first, c.second)
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), build(CompanionState(), Local(), filesState.value, null, false))

    init {
        loadFiles()
        loadConnectors()
    }

    fun select(slot: InfoSlot) = local.update { it.copy(selected = slot, agent = null) }

    fun openAgent(callId: String?) = local.update { it.copy(agent = callId) }

    fun loadFiles() {
        val id = subject.sessionId ?: return
        filesState.update { it.copy(loading = true, failed = false) }
        viewModelScope.launch {
            filesState.value = when (val result = files.list(id)) {
                is FilesResult.Listed -> FilesUi(false, result.files, false)
                FilesResult.Failed -> FilesUi(false, filesState.value.files, true)
            }
        }
    }

    fun loadConnectors() {
        val project = subject.projectId ?: return
        viewModelScope.launch {
            connectorState.value = connectors.connectors(subject.workspaceRoot, project)
            connectorsLoaded.value = true
        }
    }

    fun setConnector(name: String, on: Boolean) {
        val project = subject.projectId ?: return
        connectorState.update { rows -> rows?.map { if (it.name == name) it.copy(enabled = on) else it } }
        viewModelScope.launch { connectors.set(project, name, on) }
    }

    private fun build(s: CompanionState, l: Local, f: FilesUi, rows: List<ConnectorRow>?, loaded: Boolean): InfoUi {
        val messages = s.messages.orEmpty()
        val agents = messages.mapNotNull { m -> m.subAgentRun?.let { SubAgentRun.of(m.id, it) } }
            .sortedWith(compareByDescending<SubAgentRun> { it.isRunning }.thenByDescending { it.startedAtMs ?: 0L })
        val tasks = BackgroundTask.all(s.backgroundTasks).sortedWith(compareByDescending<BackgroundTask> { it.state == TaskState.Running }.thenByDescending { it.startedAtMs ?: 0L })
        val slots = buildList {
            add(InfoSlot.Overview)
            add(InfoSlot.Files)
            add(InfoSlot.Agents)
            if (tasks.isNotEmpty()) add(InfoSlot.Background)
            add(InfoSlot.Tools)
        }
        val todos = s.todos.orEmpty()
        return InfoUi(
            title = subject.title,
            projectName = subject.projectName,
            slots = slots,
            selected = l.selected.takeIf { it in slots } ?: InfoSlot.Overview,
            running = mapOf(InfoSlot.Agents to agents.count { it.isRunning }, InfoSlot.Background to tasks.count { it.state == TaskState.Running }).filterValues { it > 0 },
            plan = todos.takeIf { it.isNotEmpty() }?.let { PlanUi(it, TodoProgress.of(it.map { t -> t.status }, it.map { t -> t.current != false })) },
            folder = s.folderIndexProgress,
            skills = s.activeSkills.orEmpty().map { it.name.ifEmpty { it.id } },
            context = ContextUsage.of(s.contextTokens?.toLong(), s.maxContextTokens?.toLong(), s.contextWindowSource, s.contextUsageLevel),
            sources = sourcesOf(messages.flatMap { it.citations }),
            files = f,
            agents = agents,
            openAgent = l.agent?.let { id -> agents.firstOrNull { it.callId == id } },
            tasks = tasks,
            tools = ToolsUi(s.toolDiagnostics?.chatToolCatalog.orEmpty(), rows, loaded, subject.projectName),
        )
    }

    private fun sourcesOf(citations: List<MessageCitation>): List<ChatSource> = citations.distinctBy { it.url }.map { c ->
        ChatSource(c.url, c.title?.trim()?.takeIf(String::isNotEmpty) ?: SourceName.of(c.url), c.favicon, SourceName.isWeb(c.url))
    }

    private companion object {
        const val STOP_TIMEOUT_MS = 5_000L
    }
}

/** A source's own name when it has no title: its file name, its host, or the address. */
object SourceName {
    fun isWeb(url: String): Boolean = url.startsWith("http://", ignoreCase = true) || url.startsWith("https://", ignoreCase = true)

    fun of(url: String): String {
        val parsed = runCatching { java.net.URI(url) }.getOrNull()
        return when {
            parsed?.scheme.equals("file", ignoreCase = true) -> parsed?.path?.substringAfterLast('/')?.takeIf { it.isNotEmpty() } ?: url
            !parsed?.host.isNullOrEmpty() -> parsed?.host.orEmpty()
            else -> url
        }
    }
}
