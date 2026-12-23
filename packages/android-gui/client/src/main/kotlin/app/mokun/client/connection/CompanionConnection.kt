package app.mokun.client.connection

import app.mokun.client.api.ActionReply
import app.mokun.client.api.AnswerListener
import app.mokun.client.api.CompanionActions
import app.mokun.client.api.CompanionRoutes
import app.mokun.client.api.MethodLanes
import app.mokun.client.net.ClientHeaders
import app.mokun.client.net.DeviceToken
import app.mokun.client.net.HttpOutcome
import app.mokun.client.net.NoAnswerCause
import app.mokun.client.net.PinnedHttp
import app.mokun.client.net.PinnedHttpConfig
import app.mokun.client.socket.DropReason
import app.mokun.client.socket.SocketEnd
import app.mokun.client.socket.SocketFrame
import app.mokun.client.socket.SocketTiming
import app.mokun.client.socket.StateSocket
import app.mokun.client.state.StateStore
import app.mokun.client.store.SavedHost
import app.mokun.client.wire.Health
import app.mokun.client.wire.HostKind
import app.mokun.kit.link.CompanionEndpoints
import app.mokun.kit.link.LocalNetworkHost
import app.mokun.kit.link.SurfaceRefusal
import app.mokun.kit.stream.StateStreamRevision
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.time.Duration.Companion.milliseconds
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.selects.select
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.HttpUrl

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

/**
 * The connection to one computer and one surface: it owns the pinned clients, the socket, the actions
 * and the revision of the state it merges, and keeps them up for as long as it is started.
 *
 * A try runs in the order of the reconnect rule: address race, the surface's health route, focusing
 * the chat on screen, the socket, then the lists, the outbox and the preload. It retries with a
 * spaced, jittered pause, at once when the app returns to the foreground or the network changes,
 * and never for the states that no retry can fix (a revoked token, another certificate, a missing
 * permission): those end in [ConnectionState.Stopped].
 */
public class CompanionConnection(
    public val host: SavedHost,
    private val token: DeviceToken?,
    private val scope: CoroutineScope,
    public val store: StateStore,
    private val config: ConnectionConfig,
    public val surface: RuntimeSurface = RuntimeSurface.Chat,
    /** The origin the last connect settled on; a code surface is handed its parent's. */
    preferredOrigin: String? = null,
) {
    private val _state = MutableStateFlow<ConnectionState>(ConnectionState.Idle)
    private val _advice = MutableStateFlow(ProtocolOutcome.Connect)
    private val _kind = MutableStateFlow(host.kind)
    private val _lastSynced = MutableStateFlow<Long?>(null)
    private val _listNotices = MutableSharedFlow<Unit>(extraBufferCapacity = 1, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    private val _runtimeErrors = MutableSharedFlow<JsonElement?>(extraBufferCapacity = RUNTIME_ERROR_BUFFER)
    private val nudges = Channel<Unit>(Channel.CONFLATED)

    public val state: StateFlow<ConnectionState> = _state.asStateFlow()

    /** Whether the app or the computer is the old side; advice only, the connection is never refused for it. */
    public val protocolAdvice: StateFlow<ProtocolOutcome> = _advice.asStateFlow()

    public val hostKind: StateFlow<HostKind> = _kind.asStateFlow()

    /** Milliseconds since 1970 of the last time the computer answered; what an offline line states. */
    public val lastSyncedAt: StateFlow<Long?> = _lastSynced.asStateFlow()

    /** The chat list changed on the computer: refresh it beside the socket. */
    public val sessionListNotices: SharedFlow<Unit> = _listNotices.asSharedFlow()

    public val runtimeErrors: SharedFlow<JsonElement?> = _runtimeErrors.asSharedFlow()

    /** The chat on screen: the envelope `sessionId` of scoped actions. Not the state's: another client can move the focus. */
    @Volatile public var displayedChat: String? = null

    @Volatile private var baseUrl: HttpUrl? = null

    @Volatile private var preferredOrigin: String? = preferredOrigin

    private var learnedAlternates: List<String>? = null
    private var job: Job? = null
    private var revival: Job? = null
    private var socket: StateSocket? = null

    private val http = PinnedHttp(host.fingerprint.orEmpty(), { token }, config.headers, config.http)

    public val actions: CompanionActions = CompanionActions(
        http = http,
        endpoint = { baseUrl },
        lanes = config.lanes,
        displayedChat = { displayedChat },
        listener = object : AnswerListener {
            override fun onUnauthorized() = stopFor(StopReason.TokenRevoked)

            override fun onPinRejected() = stopFor(StopReason.PinMismatch)
        },
    )

    public val routes: CompanionRoutes = CompanionRoutes(http) { baseUrl }

    /** The client for byte streams (read-aloud audio, model files, pages): the same pin and the same host. */
    public val pinnedHttp: PinnedHttp get() = http

    /** The URL this connection currently talks to; null before the first try settled on one. */
    public val currentBaseUrl: HttpUrl? get() = baseUrl

    /** The origin the last connect settled on. */
    public val settledOrigin: String? get() = preferredOrigin

    public fun start() {
        if (job?.isActive == true) return
        job = scope.launch {
            launch { config.signals.foreground.collect { nudge() } }
            launch { config.signals.networkChanged.collect { nudge() } }
            run()
        }
    }

    /**
     * Leaves the computer: no more tries, the held state is cleared so no chat shows under another name.
     * [start] connects again.
     */
    public fun stop() {
        revival?.cancel()
        revival = null
        job?.cancel()
        job = null
        socket?.close()
        socket = null
        _state.value = ConnectionState.Idle
        store.clear()
    }

    /** The end of this connection: [stop], and its HTTP clients are shut down for good. */
    public fun close() {
        stop()
        http.close()
    }

    /** Try now instead of at the end of the pause; after a stop that the user can fix (permission, pairing) it starts again. */
    public fun retryNow() {
        if (job?.isActive != true) start() else nudge()
    }

    /**
     * Shows a chat: the computer's state stream follows its focus, so the chat is focused there and its state
     * read. A running chat keeps going when another is shown. Null leaves the computer's focus where it is (a draft).
     */
    public suspend fun show(sessionId: String?) {
        displayedChat = sessionId
        if (sessionId == null || _state.value !is ConnectionState.Connected) return
        focus(sessionId)
        refreshState()
    }

    private suspend fun focus(sessionId: String) {
        val params = buildJsonObject { put("id", sessionId) }
        // Focusing twice is focusing once, so a lost answer is worth a second try.
        if (actions.call(SWITCH_SESSION, params, sessionId = null) is ActionReply.NoAnswer) {
            actions.call(SWITCH_SESSION, params, sessionId = null)
        }
    }

    /** Re-reads `/api/state` and takes it unless the socket delivered a newer baseline meanwhile. */
    public suspend fun refreshState(): Unit = withContext(Dispatchers.Default) {
        val asked = store.epoch
        routes.state()?.let { store.adoptSnapshot(it.state, it.rev, asked) }
    }

    private fun nudge() {
        nudges.trySend(Unit)
    }

    private fun stopFor(reason: StopReason) {
        job?.cancel()
        job = null
        socket?.close()
        _state.value = ConnectionState.Stopped(reason)
        if (reason == StopReason.LocalNetworkDenied) revival = scope.launch { startOnceAllowed() }
    }

    /**
     * The permission is granted in the system's settings, outside the app: coming back is the only sign of
     * it. The signal also reports a front that already stands, so the permission decides, not the signal.
     */
    private suspend fun startOnceAllowed() {
        config.signals.foreground.first { config.localNetwork.status() != LocalNetworkStatus.Denied }
        start()
    }

    private sealed interface Attempt {
        data class Stop(val reason: StopReason) : Attempt

        data class Retry(val cause: RetryCause) : Attempt

        class Live(val socket: StateSocket, val ended: CompletableDeferred<SocketEnd>, val heard: AtomicBoolean) : Attempt
    }

    private suspend fun run() {
        var failures = 0
        while (true) {
            _state.value = ConnectionState.Connecting(failures, (_state.value as? ConnectionState.Connecting)?.cause)
            when (val attempt = connectOnce(failures)) {
                is Attempt.Stop -> return stopFor(attempt.reason)
                is Attempt.Retry -> {
                    failures += 1
                    _state.value = ConnectionState.Connecting(failures, attempt.cause)
                    if (pause(config.policy.delaySeconds(failures))) failures = 0
                }
                is Attempt.Live -> {
                    val end = live(attempt)
                    if (attempt.heard.get()) failures = 0
                    val next = retryFor(end)
                    if (next is Attempt.Stop) return stopFor(next.reason)
                    if (end == SocketEnd.ClosedByClient) return
                    failures += 1
                    _state.value = ConnectionState.Connecting(failures, (next as Attempt.Retry).cause)
                    if (pause(config.policy.delaySeconds(failures))) failures = 0
                }
            }
        }
    }

    /** Waits out [seconds]; true when a nudge cut it short (a nudge also resets the spacing). */
    private suspend fun pause(seconds: Double): Boolean =
        withTimeoutOrNull((seconds * MILLIS_PER_SECOND).toLong().milliseconds) { nudges.receive() } != null

    private fun retryFor(end: SocketEnd): Attempt = when (end) {
        SocketEnd.TokenRevoked -> Attempt.Stop(StopReason.TokenRevoked)
        SocketEnd.PinRejected -> Attempt.Stop(StopReason.PinMismatch)
        SocketEnd.Forbidden -> Attempt.Stop(StopReason.SurfaceForbidden)
        SocketEnd.Locked -> Attempt.Retry(RetryCause.LockedOut)
        SocketEnd.RuntimeNotRunning -> Attempt.Retry(RetryCause.RuntimeNotRunning)
        is SocketEnd.Dropped ->
            Attempt.Retry(if (end.reason == DropReason.KeepAliveFailed) RetryCause.KeepAliveFailed else RetryCause.SocketDropped)
        SocketEnd.ClosedByClient -> Attempt.Retry(RetryCause.SocketDropped)
    }

    /** Holds a connected socket; a nudge checks it is alive at once instead of at the next ping. */
    private suspend fun live(attempt: Attempt.Live): SocketEnd {
        while (true) {
            val end = select<SocketEnd?> {
                attempt.ended.onAwait { it }
                nudges.onReceive { null }
            }
            if (end != null) return end
            if (!attempt.socket.isAlive()) {
                attempt.socket.close()
                return SocketEnd.Dropped(DropReason.KeepAliveFailed)
            }
        }
    }

    private suspend fun connectOnce(failures: Int): Attempt {
        nudges.tryReceive()
        if (host.needsPairing) return Attempt.Stop(StopReason.NeedsPairing)
        if (token == null || token.isBlank) return Attempt.Stop(StopReason.TokenLost)
        val alternates = learnedAlternates ?: host.alternateUrls
        val candidates = CompanionEndpoints.candidates(host.baseUrl, alternates, preferredOrigin)
        if (localNetworkBlocks(candidates)) return Attempt.Stop(StopReason.LocalNetworkDenied)
        val settled = if (candidates.size > 1) EndpointRace.firstAnswering(candidates, http, surface) else null
        val origin = settled ?: host.baseUrl
        val hostUrl = Origins.urlOf(origin) ?: return Attempt.Stop(StopReason.NeedsPairing)
        if (settled != null) preferredOrigin = settled
        baseUrl = surface.baseUrl(hostUrl)
        probe()?.let { return it }
        return openSocket(failures)
    }

    private fun isLocal(origin: String): Boolean = Origins.urlOf(origin)?.host?.let(LocalNetworkHost::isLocal) ?: false

    private fun localNetworkBlocks(candidates: List<String>): Boolean =
        config.localNetwork.status() == LocalNetworkStatus.Denied && candidates.all(::isLocal)

    /** The surface's probe route with the token: its status decides whether the socket is worth opening. */
    private suspend fun probe(): Attempt? {
        when (val outcome = routes.get(surface.probePath)) {
            is HttpOutcome.NoAnswer -> return when (outcome.cause) {
                NoAnswerCause.PinRejected -> Attempt.Stop(StopReason.PinMismatch)
                NoAnswerCause.Timeout -> Attempt.Retry(RetryCause.TimedOut)
                else -> Attempt.Retry(RetryCause.Unreachable)
            }
            is HttpOutcome.Answered -> return when {
                outcome.status == HTTP_OK -> { learnFrom(outcome.body); null }
                outcome.status == HTTP_UNAUTHORIZED -> Attempt.Stop(StopReason.TokenRevoked)
                outcome.status == HTTP_TOO_MANY -> Attempt.Retry(RetryCause.LockedOut)
                surface.isCode && (outcome.status == HTTP_FORBIDDEN || outcome.status == HTTP_UNAVAILABLE) ->
                    Attempt.Stop(StopReason.SurfaceRefused(SurfaceRefusal.decode(outcome.status, outcome.body)))
                outcome.status == HTTP_UNAVAILABLE -> Attempt.Retry(RetryCause.RuntimeNotRunning)
                else -> Attempt.Retry(RetryCause.HostStatus(outcome.status))
            }
        }
    }

    private fun learnFrom(body: String) {
        if (surface.isCode) return
        val health = Health.parse(body) ?: return
        _kind.value = health.kind
        config.observer.onKind(health.kind)
        _advice.value = ProtocolRule.judge(config.appProtocolVersion, health.protocolVersion)
        val listed = health.endpoints ?: return
        val learned = CompanionEndpoints.learned(listed, learnedAlternates ?: host.alternateUrls, host.baseUrl)
        learnedAlternates = learned
        if (learned != host.alternateUrls) config.observer.onEndpoints(learned)
    }

    private suspend fun openSocket(failures: Int): Attempt {
        val base = baseUrl ?: return Attempt.Retry(RetryCause.Unreachable)
        // The runtime's focus may be another chat by now: the chat on screen is focused before the socket
        // opens, so the first frame is its transcript.
        displayedChat?.let { focus(it) }
        store.resetRevision()
        val ended = CompletableDeferred<SocketEnd>()
        val heard = AtomicBoolean(false)
        val socket = StateSocket(http, scope, config.socket).also { this.socket = it }
        val failed = socket.open(base, { frame -> receive(socket, frame, heard) }, { ended.complete(it) })
        if (failed != null) return retryFor(failed)
        _state.value = ConnectionState.Connected
        _lastSynced.value = System.currentTimeMillis()
        scope.launch { runAfterConnect() }
        return Attempt.Live(socket, ended, heard)
    }

    private suspend fun runAfterConnect() {
        config.after.refreshLists(actions)
        config.after.flushOutbox(actions)
        config.after.preload(actions)
    }

    private fun receive(socket: StateSocket, frame: SocketFrame, heard: AtomicBoolean) {
        heard.set(true)
        _lastSynced.value = System.currentTimeMillis()
        when (frame) {
            is SocketFrame.State -> store.adoptFrame(frame.data, frame.rev)
            is SocketFrame.Patch -> when (store.receivePatch(frame.data, frame.stamp)) {
                StateStreamRevision.Verdict.DropAndResync -> if (!socket.requestResync()) scope.launch { refreshState() }
                StateStreamRevision.Verdict.Apply, StateStreamRevision.Verdict.Drop -> Unit
            }
            SocketFrame.SessionListUpdated -> _listNotices.tryEmit(Unit)
            is SocketFrame.RuntimeError -> _runtimeErrors.tryEmit(frame.data)
            SocketFrame.Pong, SocketFrame.Ignored -> Unit
        }
    }

    private companion object {
        const val SWITCH_SESSION = "switchSession"
        const val HTTP_OK = 200
        const val HTTP_UNAUTHORIZED = 401
        const val HTTP_FORBIDDEN = 403
        const val HTTP_TOO_MANY = 429
        const val HTTP_UNAVAILABLE = 503
        const val MILLIS_PER_SECOND = 1000
        const val RUNTIME_ERROR_BUFFER = 8
    }
}
