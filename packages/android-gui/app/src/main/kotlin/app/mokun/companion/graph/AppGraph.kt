package app.mokun.companion.graph

import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.SharingStarted
import app.mokun.companion.share.ShareStorage
import app.mokun.companion.offline.OfflineCopies
import app.mokun.companion.notify.StoredNotifyPreferences
import app.mokun.companion.notify.NotifyHub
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

    private val sessions = HashMap<String, HostSession>()

    /** The running session of [host], made and started on first use; null when its token cannot be read back. */
    suspend fun sessionFor(host: SavedHost): HostSession? {
        sessions[host.id]?.let { return it }
        val token = (hostStore.token(host.id) as? TokenRead.Present)?.token
        val session = HostSession(host, token, { after -> configFor(host, after) }, scope, { HostKeeping(application, host.id, copies, notify.prefs, visible, it) })
        sessions[host.id] = session
        session.open()
        return session
    }

    /** A computer was removed: its connections end and everything kept of it on the phone goes. */
    fun forget(hostId: String) {
        sessions.remove(hostId)?.close()
        scope.launch { copies.purge(hostId) }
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
