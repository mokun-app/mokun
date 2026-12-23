package app.mokun.companion.notify

import app.mokun.client.connection.ConnectionState
import app.mokun.client.wire.CompanionState
import app.mokun.kit.notify.RunNotice
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

/** What the ongoing notice says about the runs in flight. */
data class RunStatus(val count: Int, val sessionId: String?, val title: String?, val progress: RunNotice.Progress?)

/** The ongoing notice and its foreground service, behind an interface so the decisions run without a device. */
interface RunNotifier {
    fun start(status: RunStatus)

    fun update(status: RunStatus)

    fun stop()
}

/**
 * Keeps the ongoing notice in step with the runs of the computer on screen (NOT-4, D19). The service starts
 * only while the app is visible, since the system refuses it from the background; it stops with the last run
 * or with its setting, and a service the person ended in the system is not started again during that run.
 */
class RunServiceController(
    private val notifier: RunNotifier,
    private val facts: RunFacts,
    private val scope: CoroutineScope,
) {
    /** What the controller asks of the app around it. */
    class RunFacts(
        val enabled: suspend () -> Boolean,
        val appVisible: () -> Boolean,
        val titleOf: (String) -> String?,
        /** The service ended without the controller asking, since it was last started. */
        val endedBySystem: () -> Boolean,
        val clearEndedBySystem: () -> Unit,
    )

    private var running = false
    private var linked = true
    private var closed = false

    fun watch(states: Flow<CompanionState>): Job = scope.launch {
        states.collect { if (it != CompanionState()) observe(it) }
    }

    /**
     * What the computer last said about its runs holds only while it is heard. A stopped connection ends the
     * notice at once; one that is trying again keeps it for [LINK_GRACE_MS], since the notice is what keeps
     * the app alive to reconnect in the background.
     */
    fun watchLink(link: Flow<ConnectionState>): Job = scope.launch {
        link.map {
            when (it) {
                ConnectionState.Connected -> Link.Up
                is ConnectionState.Connecting -> Link.Trying
                ConnectionState.Idle, is ConnectionState.Stopped -> Link.Down
            }
        }.distinctUntilChanged().collectLatest {
            if (it == Link.Trying) delay(LINK_GRACE_MS)
            linked = it == Link.Up
            last?.let { state -> observe(state) }
        }
    }

    /** The computer's session ends. */
    fun close() {
        closed = true
        if (running) notifier.stop()
        running = false
    }

    private enum class Link { Up, Trying, Down }

    private var last: CompanionState? = null

    /** The app came to the front: a run that started meanwhile may start the service now. */
    suspend fun appVisibilityChanged() {
        last?.let { observe(it) }
    }

    suspend fun observe(state: CompanionState) {
        last = state
        val chats = if (linked) runningChats(state) else emptyList()
        // Not hearing the computer is not the end of its run.
        if (linked && chats.isEmpty()) facts.clearEndedBySystem()
        if (running && facts.endedBySystem()) running = false
        val action = RunNotice.decide(RunNotice.Facts(facts.enabled(), chats.size, facts.appVisible(), running, facts.endedBySystem()))
        if (closed) return
        val status = statusOf(state, chats)
        when (action) {
            RunNotice.ServiceAction.Start -> {
                notifier.start(status)
                running = true
            }
            RunNotice.ServiceAction.Stop -> {
                notifier.stop()
                running = false
            }
            RunNotice.ServiceAction.Keep -> if (running) notifier.update(status)
        }
    }

    private fun runningChats(state: CompanionState): List<String> {
        val ids = state.sessionActivity.orEmpty().filterValues { it.generating }.keys.toMutableList()
        val focused = state.sessionId
        if (state.generating == true && focused != null && focused !in ids) ids += focused
        return ids.sorted()
    }

    private fun statusOf(state: CompanionState, chats: List<String>): RunStatus {
        val only = chats.singleOrNull()
        val progress = if (only != null && only == state.sessionId) {
            RunNotice.progress(state.todos.orEmpty().map { RunNotice.Step(it.status, it.isCurrent) })
        } else null
        return RunStatus(chats.size, only, only?.let(facts.titleOf), progress)
    }

    private companion object {
        /** Longer than a change of network or a short sleep of the computer takes. @provenance design */
        const val LINK_GRACE_MS = 5L * 60 * 1000
    }
}
