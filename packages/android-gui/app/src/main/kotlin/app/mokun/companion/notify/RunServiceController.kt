package app.mokun.companion.notify

import app.mokun.client.wire.CompanionState
import app.mokun.kit.notify.RunNotice
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject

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

    fun watch(raw: Flow<JsonObject>): Job = scope.launch {
        raw.collect { held -> if (held.isNotEmpty()) observe(CompanionState.of(held)) }
    }

    private var last: CompanionState? = null

    /** The app came to the front: a run that started meanwhile may start the service now. */
    suspend fun appVisibilityChanged() {
        last?.let { observe(it) }
    }

    suspend fun observe(state: CompanionState) {
        last = state
        val chats = runningChats(state)
        if (chats.isEmpty()) facts.clearEndedBySystem()
        if (running && facts.endedBySystem()) running = false
        val action = RunNotice.decide(RunNotice.Facts(facts.enabled(), chats.size, facts.appVisible(), running, facts.endedBySystem()))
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
}
