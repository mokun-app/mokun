package app.mokun.testing

import java.util.concurrent.CopyOnWriteArrayList
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

/** The server end of one state socket the client opened. */
public class FakeSocket internal constructor(private val gateway: FakeGateway) : WebSocketListener() {
    @Volatile private var socket: WebSocket? = null

    /** Text the client sent, in order (pings included unless [answerPings] consumed them). */
    public val received: CopyOnWriteArrayList<String> = CopyOnWriteArrayList()

    /** Answer the client's `{"type":"ping"}` with a pong; a test sets it false to starve the keep-alive. */
    @Volatile public var answerPings: Boolean = true

    @Volatile public var closedByClient: Boolean = false
        private set

    public fun send(text: String): Boolean = socket?.send(text) ?: false

    public fun close(code: Int, reason: String = ""): Boolean = socket?.close(code, reason) ?: false

    override fun onOpen(webSocket: WebSocket, response: Response) {
        socket = webSocket
        gateway.socketOpened(this)
    }

    override fun onMessage(webSocket: WebSocket, text: String) {
        received += text
        if (answerPings && text.contains(PING_MARK)) webSocket.send(GatewayFrames.PONG)
        gateway.socketMessage(this, text)
    }

    override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
        closedByClient = true
        webSocket.close(code, reason)
    }

    private companion object {
        const val PING_MARK = "\"ping\""
    }
}
