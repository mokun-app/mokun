package app.mokun.companion.shell

import app.mokun.client.connection.ConnectionState
import app.mokun.client.connection.StopReason

/**
 * The one statement that the computer is out of reach (NET-6): a capsule while the phone connects, a card
 * with the way out once an attempt has failed or the connection has stopped. Nothing else repeats it.
 */
sealed interface ConnectionBanner {
    data object None : ConnectionBanner

    data object Connecting : ConnectionBanner

    /** The computer did not answer; the phone shows its copy and keeps trying by itself. */
    data class Unreachable(val lastSyncedAt: Long?) : ConnectionBanner

    /** A stop only an action ends. */
    data class Stopped(val reason: StopReason, val lastSyncedAt: Long?) : ConnectionBanner

    companion object {
        fun of(state: ConnectionState, lastSyncedAt: Long?): ConnectionBanner = when (state) {
            ConnectionState.Connected, ConnectionState.Idle -> None
            is ConnectionState.Connecting -> if (state.attempt == 0) Connecting else Unreachable(lastSyncedAt)
            is ConnectionState.Stopped -> Stopped(state.reason, lastSyncedAt)
        }
    }
}
