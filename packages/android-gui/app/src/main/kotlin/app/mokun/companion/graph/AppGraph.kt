package app.mokun.companion.graph

import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.SharingStarted
import app.mokun.companion.share.ShareStorage
import app.mokun.companion.offline.OfflineCopies
import app.mokun.companion.notify.StoredNotifyPreferences
import app.mokun.companion.notify.NotifyHub
import app.mokun.companion.chat.composer.ComposerStores
import androidx.lifecycle.ProcessLifecycleOwner
import androidx.lifecycle.Lifecycle
import android.app.Application
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import app.mokun.client.connection.ConnectionConfig
import app.mokun.client.connection.HostObserver
import app.mokun.client.connection.LocalNetworkAccess
import app.mokun.client.connection.NetworkSignals
import app.mokun.client.pairing.HostSignOut
import app.mokun.client.pairing.PairingClient
import app.mokun.client.store.AesGcmSecretBox
import app.mokun.client.store.HostStore
import app.mokun.client.store.KeystoreKeySource
import app.mokun.client.store.SavedHost
import app.mokun.client.store.TokenRead
import app.mokun.client.store.TokenVault
import app.mokun.client.wire.HostKind
import java.io.File
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/**
 * The hand-made object graph: one place that builds every long-lived part and passes it down by
 * constructor. Screens reach it through [LocalAppGraph]; view models are made by factories that take it.
 */
class AppGraph(
    val application: Application,
    val hostStore: HostStore,
    val contracts: ContractAssets,
    val signals: NetworkSignals,
    val localNetwork: LocalNetworkAccess,
    val permission: PermissionSource,
    private val copies: OfflineCopies = OfflineCopies.at(application),
    val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate),
) {
    val pairing: PairingClient = PairingClient(localNetwork)
    val signOut: HostSignOut = HostSignOut(contracts.lanes)

    /** The app is in front; what is announced and what is fetched quietly both follow it. */
    val visible: StateFlow<Boolean> = ProcessLifecycleOwner.get().lifecycle.currentStateFlow
        .map { it.isAtLeast(Lifecycle.State.STARTED) }
        .stateIn(scope, SharingStarted.Eagerly, false)
    val notify: NotifyHub = NotifyHub(application, StoredNotifyPreferences.of(application), scope)

    private val sessions = HostSessions<HostSession>(HostSession::close)

    /** Open while a background refresh runs; the quiet fetch counts it as being in front. */
    val refreshWindow = RefreshWindow()

    /** The running session of [host], made and started on first use; null when its token cannot be read back. Opening it ends the session of any other computer. */
    suspend fun sessionFor(host: SavedHost): HostSession? = sessions.on(host.id) {
        val token = (hostStore.token(host.id) as? TokenRead.Present)?.token
        val keeping = { s: CoroutineScope -> HostKeeping(application, host.id, copies, notify.prefs, visible, s, refreshWindow::isOpen) }
        HostSession(host, token, { after -> configFor(host, after) }, scope, keeping).also { it.open() }
    }

    /** Counts the sessions ended by [renew]. */
    val renewals: StateFlow<Int> get() = sessions.renewals

    /** A computer was paired again: the session built with its old token and pin ends, and is opened anew. */
    fun renew(hostId: String) {
        sessions.renew(hostId)
    }

    /** Ends the connections of one computer; what the phone kept of it stays. */
    fun release(hostId: String) {
        sessions.release(hostId)
    }

    /** A computer was removed: its connections end and everything kept of it on the phone goes. */
    fun forget(hostId: String) {
        release(hostId)
        scope.launch {
            copies.purge(hostId)
            ComposerStores.of(application).purge(hostId)
        }
    }

    /**
     * The quiet work of a connect (lists, waiting messages, the newest chats) for the selected computer while
     * the app is closed. A session made only for this ends with it; one the app already held stays.
     */
    suspend fun refreshInBackground() = withContext(Dispatchers.Main) {
        val host = hostStore.selected()?.takeUnless(SavedHost::needsPairing) ?: return@withContext
        val held = sessions.has(host.id)
        refreshWindow.within {
            val session = sessionFor(host) ?: return@within
            withTimeoutOrNull(REFRESH_TIMEOUT_MS) { session.refreshQuietly() }
        }
        if (!held && !visible.value) release(host.id)
    }

    /** What an earlier process left behind: half-written files, and shares nobody opened. */
    fun tidyUp() {
        scope.launch {
            copies.sweepLeftovers()
            ShareStorage.inbox(application).load()
        }
    }

    private fun configFor(host: SavedHost, after: app.mokun.client.connection.AfterConnect) = ConnectionConfig(
        lanes = contracts.lanes,
        appProtocolVersion = contracts.protocolVersion,
        signals = signals,
        localNetwork = localNetwork,
        after = after,
        observer = object : HostObserver {
            override fun onKind(kind: HostKind) {
                scope.launch { hostStore.setKind(host.id, kind) }
            }

            override fun onEndpoints(origins: List<String>) {
                scope.launch { hostStore.setAlternateUrls(host.id, origins) }
            }
        },
    )

    companion object {
        /**
         * The system allows a background job about ten minutes; a refresh that has not settled by then is left for the next one.
         * @provenance external
         */
        private const val REFRESH_TIMEOUT_MS = 8L * 60 * 1000

        fun create(application: Application): AppGraph {
            val store: DataStore<Preferences> = PreferenceDataStoreFactory.create(
                scope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
            ) { File(application.filesDir, "datastore/hosts.preferences_pb") }
            val permission = SystemPermissionSource(application)
            return AppGraph(
                application = application,
                hostStore = HostStore(store, TokenVault(store, AesGcmSecretBox(KeystoreKeySource()))),
                contracts = ContractAssets(application.assets),
                signals = AndroidSignals(application),
                localNetwork = AndroidLocalNetworkAccess(permission),
                permission = permission,
            )
        }
    }
}
