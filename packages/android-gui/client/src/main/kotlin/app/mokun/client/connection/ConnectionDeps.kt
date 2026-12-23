package app.mokun.client.connection

import app.mokun.client.api.CompanionActions
import app.mokun.client.api.MethodLanes
import app.mokun.client.net.ClientHeaders
import app.mokun.client.net.PinnedHttpConfig
import app.mokun.client.socket.SocketTiming
import app.mokun.client.wire.HostKind
import app.mokun.kit.link.ReconnectBackoff
import kotlin.random.Random
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow

/** The pause before the next try, in seconds; `attempt` counts failures so far (1 = first retry). */
public fun interface ReconnectPolicy {
    public fun delaySeconds(attempt: Int): Double

    public companion object {
        /** The kit's rule: doubling to a ceiling, spread by jitter. */
        public val Default: ReconnectPolicy = ReconnectPolicy { attempt ->
            ReconnectBackoff.delay(attempt, Random.nextDouble())
        }
    }
}

/** What nudges a waiting connection to try now instead of at the end of its pause. */
public interface NetworkSignals {
    /** The app came back to the foreground (the system killed the socket while it slept). */
    public val foreground: Flow<Unit>

    /** A usable network appeared or changed (Wi-Fi to cellular and back). */
    public val networkChanged: Flow<Unit>

    public companion object {
        public val None: NetworkSignals = object : NetworkSignals {
            override val foreground: Flow<Unit> = emptyFlow()
            override val networkChanged: Flow<Unit> = emptyFlow()
        }
    }
}

/** The system's permission to talk to devices on the local network (checked before connecting, AND-1). */
public interface LocalNetworkAccess {
    public fun status(): LocalNetworkStatus

    public companion object {
        public val NotRequired: LocalNetworkAccess = object : LocalNetworkAccess {
            override fun status(): LocalNetworkStatus = LocalNetworkStatus.NotRequired
        }
    }
}

public enum class LocalNetworkStatus {
    /** The system version has no such permission, or it is granted. */
    NotRequired,

    Granted,

    /** Not asked yet: the pairing flow asks with a sentence of reason. */
    NotAsked,

    /** Refused: a connect to a local address then only times out, so it is not tried. */
    Denied,
}

/** What the screens do once a connect went through, in the order the connect order names. */
public interface AfterConnect {
    /** The chat and project lists. */
    public suspend fun refreshLists(actions: CompanionActions)

    /** Messages queued while offline. */
    public suspend fun flushOutbox(actions: CompanionActions)

    /** Chats read in the background for offline reading. */
    public suspend fun preload(actions: CompanionActions)

    public companion object {
        public val None: AfterConnect = object : AfterConnect {
            override suspend fun refreshLists(actions: CompanionActions) = Unit

            override suspend fun flushOutbox(actions: CompanionActions) = Unit

            override suspend fun preload(actions: CompanionActions) = Unit
        }
    }
}

/** What a saved host learns from a connect. */
public interface HostObserver {
    public fun onKind(kind: HostKind)

    public fun onEndpoints(origins: List<String>)

    public companion object {
        public val None: HostObserver = object : HostObserver {
            override fun onKind(kind: HostKind) = Unit

            override fun onEndpoints(origins: List<String>) = Unit
        }
    }
}

/** Everything a connection is given besides its host: the rules, the signals and the places it reports to. */
public class ConnectionConfig(
    public val lanes: MethodLanes,
    public val policy: ReconnectPolicy = ReconnectPolicy.Default,
    /** The protocol number this app speaks (`contracts/companion-protocol-version.json`). */
    public val appProtocolVersion: Int,
    public val signals: NetworkSignals = NetworkSignals.None,
    public val localNetwork: LocalNetworkAccess = LocalNetworkAccess.NotRequired,
    public val after: AfterConnect = AfterConnect.None,
    public val observer: HostObserver = HostObserver.None,
    public val headers: ClientHeaders = ClientHeaders.system,
    public val http: PinnedHttpConfig = PinnedHttpConfig(),
    public val socket: SocketTiming = SocketTiming(),
)
