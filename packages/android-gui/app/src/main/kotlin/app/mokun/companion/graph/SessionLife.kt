package app.mokun.companion.graph

/**
 * Whether the session something was built over still runs. What holds on to a session's connection (the
 * view models of its screens) asks this before it is handed out again.
 */
class SessionLife {
    @Volatile var ended: Boolean = false
        private set

    fun end() {
        ended = true
    }
}
