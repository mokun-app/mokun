package app.mokun.companion.chats

import app.mokun.client.wire.ChatProjectEntry
import app.mokun.client.wire.ProjectReplies
import app.mokun.client.wire.SessionReplies
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.graph.HostCaller
import app.mokun.companion.graph.HostReply
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/** The chat titles and texts the phone kept of a computer, for the lists and the search while it is out of reach. */
interface KeptCopy {
    /** The phone keeps a copy of this computer's chats. */
    suspend fun holds(): Boolean

    /** The kept list, null when the phone holds none. */
    suspend fun sessions(): List<SessionSummary>?

    suspend fun saveSessions(sessions: List<SessionSummary>)

    /** Chats whose kept title or text holds [query]; empty when nothing matches. */
    suspend fun search(query: String): List<SessionSummary>

    /** Removes what is stored of one chat: its transcript, step data and long texts. */
    suspend fun forgetChat(sessionId: String)

    companion object {
        val None: KeptCopy = object : KeptCopy {
            override suspend fun holds(): Boolean = false

            override suspend fun sessions(): List<SessionSummary>? = null

            override suspend fun saveSessions(sessions: List<SessionSummary>) = Unit

            override suspend fun search(query: String): List<SessionSummary> = emptyList()

            override suspend fun forgetChat(sessionId: String) = Unit
        }
    }
}

/**
 * What the computer's last whole list said: the chats it [listed], those that were listed before (the kept
 * copy included) and are [gone], and the listed ones that cannot run now ([unavailable]). A chat listed again
 * is no longer gone.
 */
data class ChatPresence(val listed: Set<String> = emptySet(), val gone: Set<String> = emptySet(), val unavailable: Set<String> = emptySet())

/** What a search came to. */
sealed interface SearchOutcome {
    data class Found(val result: SearchResult) : SearchOutcome

    /** The computer did not answer and the phone keeps no copy to look in. */
    data object Unavailable : SearchOutcome

    /** The computer did not answer: [chats] come from the phone's own copy. */
    data class FromCopy(val chats: List<SessionSummary>) : SearchOutcome
}

/**
 * The chat list and the project catalog of one computer, and the actions on a chat's row. Every action is
 * followed by a refresh, so the list is what the computer says, not what the phone guessed.
 */
class ChatListRepository(private val caller: HostCaller, private val copy: KeptCopy = KeptCopy.None) {
    private val _sessions = MutableStateFlow<List<SessionSummary>>(emptyList())
    private val _catalog = MutableStateFlow<List<ChatProjectEntry>?>(null)
    private val _designFolders = MutableStateFlow<Map<String, String>>(emptyMap())
    private val _lastRefreshFailed = MutableStateFlow(false)
    private val refreshing = Mutex()
    private val _presence = MutableStateFlow(ChatPresence())

    val sessions: StateFlow<List<SessionSummary>> = _sessions.asStateFlow()

    val presence: StateFlow<ChatPresence> = _presence.asStateFlow()

    /** The computer's project catalog; null while it has not answered (offline, an older computer). */
    val catalog: StateFlow<List<ChatProjectEntry>?> = _catalog.asStateFlow()

    /** The last refresh got no answer: what the lists show is the phone's copy, if any. */
    val lastRefreshFailed: StateFlow<Boolean> = _lastRefreshFailed.asStateFlow()

    /** The phone holds chats of this computer, from the computer or from its own copy. */
    val holdsCopy: Boolean get() = _sessions.value.isNotEmpty()

    /** Reads the phone's own copy when no connection has delivered a list yet. */
    suspend fun loadKept() {
        if (_sessions.value.isEmpty()) copy.sessions()?.let { _sessions.value = it }
    }

    suspend fun refresh(): Unit = refreshing.withLock {
        val listed = caller.call("listSessions", JsonObject(emptyMap()))
        if (listed !is HostReply.Ok) {
            _lastRefreshFailed.value = true
            return
        }
        _lastRefreshFailed.value = false
        val rows = SessionReplies.sessions(listed.result) ?: return
        val catalogReply = caller.call("listProjects", JsonObject(mapOf("includeArchivedProjects" to JsonPrimitive(true))))
        if (catalogReply is HostReply.Ok) {
            _catalog.value = ProjectReplies.projects(catalogReply.result) ?: _catalog.value
            _designFolders.value = ProjectReplies.designFolderNames(catalogReply.result)
        }
        val shown = ProjectCatalog.reconcile(rows, _catalog.value)
        // Before the list is saved: a chat still in the kept one is forgotten again after a cut-short run.
        wholeListIds(listed.result)?.let { ids ->
            val unavailable = rows.filter { row -> row.unavailable }.map { row -> row.id }.toSet()
            forgetDropped(ids, SessionReplies.unlisted(listed.result), unavailable)
        }
        _sessions.value = shown
        copy.saveSessions(shown)
    }

    /** Every id of a list answer; null when a row names none, since that list cannot say what is missing. */
    private fun wholeListIds(result: JsonObject?): Set<String>? {
        val rows = result?.get("sessions") as? JsonArray ?: return null
        val ids = rows.mapNotNull { ((it as? JsonObject)?.get("id") as? JsonPrimitive)?.contentOrNull }
        return ids.toSet().takeIf { ids.size == rows.size }
    }

    /**
     * Removes what the phone stores of a chat the computer no longer lists (deleted there, or no longer shown
     * to phones). Against the computer's own rows: a chat the phone merely does not show still exists.
     */
    private suspend fun forgetDropped(listed: Set<String>, unlisted: Set<String>?, unavailable: Set<String>) {
        val before = _sessions.value.ifEmpty { copy.sessions().orEmpty() }
        // Without `unlisted` (an older computer) the row says whether its absence means that.
        val candidates = if (unlisted == null) before.filter { it.leavesListOnlyWhenGone } else before
        val dropped = candidates.map { it.id }.toSet() - listed - unlisted.orEmpty()
        dropped.forEach { copy.forgetChat(it) }
        _presence.value = ChatPresence(listed, _presence.value.gone + dropped - listed - unlisted.orEmpty(), unavailable)
    }

    suspend fun setPinned(id: String, pinned: Boolean) = act("setSessionPinned", id, "pinned" to JsonPrimitive(pinned))

    suspend fun setArchived(id: String, archived: Boolean) = act("setSessionArchived", id, "archived" to JsonPrimitive(archived))

    suspend fun rename(id: String, title: String) = act("renameSession", id, "title" to JsonPrimitive(title))

    suspend fun delete(id: String) = act("deleteSession", id)

    /** True when the computer accepted the action. */
    private suspend fun act(method: String, id: String, vararg more: Pair<String, JsonPrimitive>): Boolean {
        val reply = caller.call(method, JsonObject(mapOf("id" to JsonPrimitive(id)) + more))
        refresh()
        return reply is HostReply.Ok
    }

    suspend fun search(query: String, scope: SearchScope): SearchOutcome {
        val reply = caller.call("searchEverything", SearchResult.params(query, scope))
        if (reply is HostReply.Ok) {
            val live = _catalog.value?.map { it.id }?.toSet()
            return SearchOutcome.Found(SearchResult.of(reply.result).filtered(live))
        }
        if (!copy.holds()) return SearchOutcome.Unavailable
        return SearchOutcome.FromCopy(copy.search(query).filter { scope == SearchScope.All || it.isArchived })
    }
}
