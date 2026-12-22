package app.mokun.companion.graph

import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * The sessions the app holds, by computer id. One computer is on screen at a time, like the iPhone's one
 * connection: opening a session ends every other one, and [release] ends one exactly once however often
 * it is asked. [end] runs on the caller's thread, as the session's own scope does.
 */
internal class HostSessions<S : Any>(private val end: (S) -> Unit) {
    private val open = ConcurrentHashMap<String, S>()
    private val making = Mutex()

    fun has(id: String): Boolean = open.containsKey(id)

    /** The session of [id], made by [make] when there is none; null when [make] gave none. */
    suspend fun on(id: String, make: suspend () -> S?): S? = making.withLock {
        open[id]?.let { return it }
        for (other in open.keys.filter { it != id }) release(other)
        make()?.also { open[id] = it }
    }

    /** Ends the session of [id]; false when it had none. */
    fun release(id: String): Boolean {
        val session = open.remove(id) ?: return false
        end(session)
        return true
    }
}
