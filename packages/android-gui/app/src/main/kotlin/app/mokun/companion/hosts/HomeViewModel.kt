package app.mokun.companion.hosts

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.mokun.client.store.SavedHost
import app.mokun.companion.graph.AppGraph
import app.mokun.companion.seam.HostHandle
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/** What the first destination shows. */
sealed interface HomeUi {
    /** The saved computers are not read yet. */
    data object Loading : HomeUi

    /** No computer saved: the welcome screen. */
    data object NoComputer : HomeUi

    /** The selected computer's token is gone or was never stored: only pairing again helps. */
    data class NeedsPairing(val host: SavedHost, val all: List<SavedHost>) : HomeUi

    data class Ready(val handle: HostHandle, val all: List<SavedHost>) : HomeUi
}

/**
 * The computer whose session is to be shown, beside the count of renewed sessions: it comes again when the
 * selection or its saved entry changes, and when its session was renewed although the entry reads the same.
 */
internal fun selectedToOpen(hosts: Flow<List<SavedHost>>, selectedId: Flow<String?>, renewals: Flow<Int>): Flow<Pair<SavedHost?, Int>> =
    combine(hosts, selectedId, renewals) { all, id, renewed ->
        (all.firstOrNull { it.id == id } ?: all.firstOrNull())?.takeUnless(SavedHost::needsPairing) to renewed
    }.distinctUntilChanged()

/** Picks the selected computer and opens its session; every other part of the app reads [ui]. */
class HomeViewModel(private val graph: AppGraph) : ViewModel() {
    private val opened = MutableStateFlow<Pair<String, HostHandle?>?>(null)

    val ui: StateFlow<HomeUi> = combine(graph.hostStore.hosts, graph.hostStore.selectedId, opened) { hosts, selectedId, open ->
        val host = hosts.firstOrNull { it.id == selectedId } ?: hosts.firstOrNull()
        when {
            host == null -> HomeUi.NoComputer
            host.needsPairing -> HomeUi.NeedsPairing(host, hosts)
            open?.first == host.id && open.second != null -> HomeUi.Ready(open.second!!, hosts)
            else -> HomeUi.Loading
        }
    }.stateIn(viewModelScope, SharingStarted.Eagerly, HomeUi.Loading)

    init {
        viewModelScope.launch {
            selectedToOpen(graph.hostStore.hosts, graph.hostStore.selectedId, graph.renewals)
                .collect { (host, _) -> opened.value = host?.let { it.id to open(it) } }
        }
    }

    private suspend fun open(host: SavedHost): HostHandle? {
        val session = graph.sessionFor(host) ?: return null
        return HostHandle(host, session.connection, session.chats, session::codeSurface, session.keeping, session.life)
    }

    fun select(host: SavedHost) {
        viewModelScope.launch { graph.hostStore.select(host.id) }
    }

    /** A computer left the list: its connections and what the phone kept of it go. */
    fun removed(hostId: String) = graph.forget(hostId)
}
