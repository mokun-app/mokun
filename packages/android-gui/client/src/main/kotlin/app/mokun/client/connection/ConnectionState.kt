package app.mokun.client.connection

import app.mokun.kit.link.SurfaceRefusal

/** Why a connection is waiting to try again. Each is a state of its own: the screen words them differently. */
public sealed interface RetryCause {
    /** Nothing answered at any address (network down, computer asleep, wrong network). */
    public data object Unreachable : RetryCause

    public data object TimedOut : RetryCause

    /** The socket was open and went silent. */
    public data object KeepAliveFailed : RetryCause

    /** The socket closed or broke on its own. */
    public data object SocketDropped : RetryCause

    /** 429 or close code 4429: this address is locked out for a few minutes. */
    public data object LockedOut : RetryCause

    /** 503 or close code 4503: the runtime behind the gateway is not running (yet). */
    public data object RuntimeNotRunning : RetryCause

    /** Any other status the host answered the probe with. */
    public data class HostStatus(val status: Int) : RetryCause
}

/** Why a connection stopped for good until the user acts. None of these is retried by itself. */
public sealed interface StopReason {
    /** An entry saved before certificates were pinned (or without https): pair again. */
    public data object NeedsPairing : StopReason

    /** 401 or close code 4401: the computer no longer knows this phone. */
    public data object TokenRevoked : StopReason

    /** The saved token could not be read back (the key is gone): pair again. */
    public data object TokenLost : StopReason

    /** Another certificate answered; retrying cannot make it the paired computer. */
    public data object PinMismatch : StopReason

    /** The system's local network permission is off and every address is a local one. */
    public data object LocalNetworkDenied : StopReason

    /** 403 or close code 4403 on a surface the computer does not allow (code chats off). */
    public data object SurfaceForbidden : StopReason

    /** The code runtime's gateway refused with its own reason. */
    public data class SurfaceRefused(val refusal: SurfaceRefusal) : StopReason
}

/** Where the connection to one computer and one surface stands. */
public sealed interface ConnectionState {
    public data object Idle : ConnectionState

    /** Opening, or waiting out the pause before the next try ([attempt] counts failures so far, [cause] the last). */
    public data class Connecting(val attempt: Int = 0, val cause: RetryCause? = null) : ConnectionState

    public data object Connected : ConnectionState

    public data class Stopped(val reason: StopReason) : ConnectionState
}
