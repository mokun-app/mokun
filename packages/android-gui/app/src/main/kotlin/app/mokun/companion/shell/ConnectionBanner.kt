package app.mokun.companion.shell

import app.mokun.client.connection.ConnectionState
import app.mokun.client.connection.StopReason

/**
 * The one statement that the computer is out of reach (NET-6): a capsule while the phone connects or reads
 * its copy, a card with Retry once the connection has stopped. Nothing else repeats it.
 */
sealed interface ConnectionBanner {
    data object None : ConnectionBanner

    data object Connecting : ConnectionBanner

    /** Reading the phone's copy; the connection retries by itself. */
    data class Offline(val lastSyncedAt: Long?) : ConnectionBanner

    /** A stop only an action ends. */
    data class Stopped(val reason: StopReason, val lastSyncedAt: Long?) : ConnectionBanner

    companion object {
        fun of(state: ConnectionState, lastSyncedAt: Long?): ConnectionBanner = when (state) {
            ConnectionState.Connected, ConnectionState.Idle -> None
            is ConnectionState.Connecting -> if (state.attempt == 0) Connecting else Offline(lastSyncedAt)
            is ConnectionState.Stopped -> Stopped(state.reason, lastSyncedAt)
        }
    }
}
