package app.mokun.companion.graph

import java.util.concurrent.atomic.AtomicInteger

/** Open while the system has granted a background refresh: the quiet fetch may run although the app is not in front. */
class RefreshWindow {
    private val holders = AtomicInteger(0)

    val isOpen: Boolean get() = holders.get() > 0

    suspend fun <T> within(block: suspend () -> T): T {
        holders.incrementAndGet()
        try {
            return block()
        } finally {
            holders.decrementAndGet()
        }
    }
}
