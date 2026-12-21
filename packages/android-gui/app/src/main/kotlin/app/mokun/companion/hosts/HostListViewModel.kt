package app.mokun.companion.hosts

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.mokun.client.pairing.HostSignOut
import app.mokun.client.store.HostStore
import app.mokun.client.store.SavedHost
import app.mokun.client.store.TokenRead
import app.mokun.kit.link.CompanionEndpoints
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/** What the host list shows of one entry. */
data class HostRow(val host: SavedHost, val selected: Boolean)

/** The saved computers: rename, remove (signs out on the computer first) and select. */
class HostListViewModel(
    private val store: HostStore,
    private val signOut: HostSignOut,
    private val onRemoved: (String) -> Unit,
) : ViewModel() {
    val rows: StateFlow<List<HostRow>?> = kotlinx.coroutines.flow.combine(store.hosts, store.selectedId) { hosts, selected ->
        hosts.map { HostRow(it, it.id == selected) }
    }.stateIn(viewModelScope, SharingStarted.Eagerly, null)

    fun select(host: SavedHost) {
        viewModelScope.launch { store.select(host.id) }
    }

    fun rename(host: SavedHost, name: String) {
        viewModelScope.launch { store.rename(host.id, name.trim()) }
    }

    /**
     * Signs this phone out on the computer first (best effort: a computer that is off still loses the
     * entry here), then forgets the entry and its token.
     */
    fun remove(host: SavedHost) {
        viewModelScope.launch {
            val token = (store.token(host.id) as? TokenRead.Present)?.token
            if (token != null) {
                val origins = CompanionEndpoints.candidates(host.baseUrl, host.alternateUrls, null)
                runCatching { signOut.revoke(host, token, origins) }
            }
            store.remove(host.id)
            onRemoved(host.id)
        }
    }
}
