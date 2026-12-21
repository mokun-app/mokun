package app.mokun.client.socket

import app.mokun.client.net.NoAnswerCause
import app.mokun.client.net.PinnedHttp
import app.mokun.client.net.classify
import app.mokun.kit.stream.StateStreamRevision
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.HttpUrl
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.utf8Size

/** Keep-alive timing and the size limit of one frame. */
public data class SocketTiming(
    /**
     * The runtime pings every 30 s and drops a socket that misses one; the phone notices a dead link
     * within one interval plus the deadline instead of showing a frozen run until the OS reports the reset.
     */
    val pingInterval: Duration = 20.seconds,
    /** A pong on a live link takes milliseconds, even over cellular. */
    val pongDeadline: Duration = 10.seconds,
    /** The runtime's own budget for one `state` frame; a larger one is refused. */
    val maxFrameBytes: Long = 64L * 1_048_576,
)

/** How a socket ended. Each close code of the host is a state of its own, not a reconnect reason. */
public sealed interface SocketEnd {
    /** 4401 (or an upgrade refused with 401): the token is not valid any more. Final until paired again. */
    public data object TokenRevoked : SocketEnd

    /** 4403: the computer does not allow this surface (code chats off). */
    public data object Forbidden : SocketEnd

    /** 4429: this address is locked out for a while. */
    public data object Locked : SocketEnd

    /** 4503: the runtime behind the gateway is not running. */
    public data object RuntimeNotRunning : SocketEnd

    /** Another certificate answered. Final until paired again. */
    public data object PinRejected : SocketEnd

    /** The link was lost or closed for a reason a new connection can fix. */
    public data class Dropped(val reason: DropReason) : SocketEnd

    /** The caller closed it. */
    public data object ClosedByClient : SocketEnd
}

public enum class DropReason { NetworkLost, KeepAliveFailed, FrameTooLarge, ClosedByHost }

/**
 * One state socket to one computer. The token and locale ride the upgrade request's headers, never
 * its URL. Frames arrive in order on one thread and are handed to [open]'s `onFrame` synchronously, so
 * a patch is never applied before the frame in front of it.
 */
public class StateSocket(
    private val http: PinnedHttp,
    private val scope: CoroutineScope,
    private val timing: SocketTiming = SocketTiming(),
) {
    private val lastHeardAt = AtomicLong(System.nanoTime())
    private val ended = AtomicBoolean(false)
    @Volatile private var webSocket: WebSocket? = null
    @Volatile private var keepAlive: Job? = null
    @Volatile private var pongWaiter: CompletableDeferred<Unit>? = null

    /**
     * Opens the socket and returns once the upgrade went through (null) or failed (why). After a null,
     * [onEnd] is called exactly once, whichever way the socket ends.
     */
    public suspend fun open(base: HttpUrl, onFrame: (SocketFrame) -> Unit, onEnd: (SocketEnd) -> Unit): SocketEnd? {
        val opened = CompletableDeferred<SocketEnd?>()
        val listener = Listener(onFrame, onEnd, opened)
        webSocket = http.socket.newWebSocket(Request.Builder().url(base).build(), listener)
        return opened.await()
    }

    /** Asks the runtime for its baseline as a full `state` frame. False when the socket cannot take it now. */
    public fun requestResync(): Boolean = webSocket?.send(StateStreamRevision.RESYNC_REQUEST) ?: false

    /**
     * An immediate keep-alive check for a link the network or the app's lifecycle may have killed
     * silently; false when nothing came back within the deadline.
     */
    public suspend fun isAlive(): Boolean {
        val socket = webSocket ?: return false
        if (ended.get()) return false
        val waiter = CompletableDeferred<Unit>()
        pongWaiter = waiter
        if (!socket.send(PING)) return false
        return withTimeoutOrNull(timing.pongDeadline) { waiter.await() } != null
    }

    public fun close() {
        if (ended.compareAndSet(false, true)) {
            keepAlive?.cancel()
            webSocket?.close(NORMAL_CLOSURE, null)
        }
    }

    private fun startKeepAlive(finish: (SocketEnd) -> Unit): Job = scope.launch {
        while (isActive) {
            delay(timing.pingInterval)
            if (!isAlive()) {
                finish(SocketEnd.Dropped(DropReason.KeepAliveFailed))
                return@launch
            }
        }
    }

    private inner class Listener(
        private val onFrame: (SocketFrame) -> Unit,
        private val onEnd: (SocketEnd) -> Unit,
        private val opened: CompletableDeferred<SocketEnd?>,
    ) : WebSocketListener() {
        /** Ends the socket once; [hangUp] drops the connection unless the host's close handshake is already running. */
        private fun finish(end: SocketEnd, socket: WebSocket? = null, hangUp: Boolean = true) {
            if (!ended.compareAndSet(false, true)) return
            keepAlive?.cancel()
            if (hangUp) (webSocket ?: socket)?.cancel()
            if (!opened.complete(end)) onEnd(end)
        }

        override fun onOpen(webSocket: WebSocket, response: Response) {
            lastHeardAt.set(System.nanoTime())
            keepAlive = startKeepAlive { finish(it) }
            opened.complete(null)
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
            // Closed on purpose or already ended: a frame still in flight must not reach a state that was cleared.
            if (ended.get()) return
            if (text.utf8Size() > timing.maxFrameBytes) {
                webSocket.close(TOO_BIG, null)
                finish(SocketEnd.Dropped(DropReason.FrameTooLarge), webSocket, hangUp = false)
                return
            }
            lastHeardAt.set(System.nanoTime())
            pongWaiter?.complete(Unit)
            val frame = SocketFrame.parse(text)
            if (frame !== SocketFrame.Pong && frame !== SocketFrame.Ignored) onFrame(frame)
        }

        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
            webSocket.close(code.takeIf { it in ECHOABLE } ?: NORMAL_CLOSURE, null)
            finish(endOf(code), webSocket, hangUp = false)
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
            finish(
                socket = webSocket,
                end = when {
                    response?.code == HTTP_UNAUTHORIZED -> SocketEnd.TokenRevoked
                    response?.code == HTTP_FORBIDDEN -> SocketEnd.Forbidden
                    response?.code == HTTP_TOO_MANY -> SocketEnd.Locked
                    response?.code == HTTP_UNAVAILABLE -> SocketEnd.RuntimeNotRunning
                    classify(t) == NoAnswerCause.PinRejected -> SocketEnd.PinRejected
                    else -> SocketEnd.Dropped(DropReason.NetworkLost)
                },
            )
        }
    }

    public companion object {
        public const val CLOSE_TOKEN_INVALID: Int = 4401
        public const val CLOSE_FORBIDDEN: Int = 4403
        public const val CLOSE_LOCKED: Int = 4429
        public const val CLOSE_RUNTIME_DOWN: Int = 4503

        private const val PING = """{"type":"ping"}"""
        private const val NORMAL_CLOSURE = 1000
        private const val TOO_BIG = 1009
        private val ECHOABLE = setOf(NORMAL_CLOSURE, 1001, 1008, TOO_BIG)
        private const val HTTP_UNAUTHORIZED = 401
        private const val HTTP_FORBIDDEN = 403
        private const val HTTP_TOO_MANY = 429
        private const val HTTP_UNAVAILABLE = 503

        /** The state a close code stands for. */
        public fun endOf(code: Int): SocketEnd = when (code) {
            CLOSE_TOKEN_INVALID -> SocketEnd.TokenRevoked
            CLOSE_FORBIDDEN -> SocketEnd.Forbidden
            CLOSE_LOCKED -> SocketEnd.Locked
            CLOSE_RUNTIME_DOWN -> SocketEnd.RuntimeNotRunning
            else -> SocketEnd.Dropped(DropReason.ClosedByHost)
        }
    }
}
