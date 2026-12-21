package app.mokun.companion.code

import app.mokun.client.connection.ConnectionState
import app.mokun.client.connection.StopReason
import app.mokun.kit.link.CodeSurfacePhase
import app.mokun.kit.link.CodeWakeMachine
import app.mokun.kit.link.WakeAnswer
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/** The connection of one repo's code runtime, as far as the page drives it. */
interface CodeLink {
    val state: StateFlow<ConnectionState>

    fun start()

    /** Tries again now; after a stop it starts the connection once more. */
    fun retry()

    fun stop()
}

/**
 * Opens a code runtime that may be asleep. A refusal that says "not running" asks the computer to start it
 * and tries again with a growing pause, up to the wait the wake machine allows; a switch that is off or a
 * runtime that cannot be reached ends the wait with its own phase. The connection is left when the page closes.
 */
class CodeSurface(
    private val scope: CoroutineScope,
    private val link: CodeLink,
    private val wake: suspend () -> WakeAnswer,
    private val pause: suspend (seconds: Double) -> Unit = { delay((it * MILLIS_PER_SECOND).toLong()) },
) {
    private val machine = CodeWakeMachine()
    private val _phase = MutableStateFlow(CodeSurfacePhase.Connecting)
    private var watching: Job? = null

    val phase: StateFlow<CodeSurfacePhase> = _phase.asStateFlow()

    fun open() {
        if (watching?.isActive == true) return
        machine.reset()
        _phase.value = CodeSurfacePhase.Connecting
        watching = scope.launch { link.state.collect { onState(it) } }
        link.start()
    }

    /** After the wait ended without a runtime: the same open again, from the first step. */
    fun tryAgain() {
        machine.reset()
        _phase.value = CodeSurfacePhase.Connecting
        link.retry()
    }

    fun close() {
        watching?.cancel()
        watching = null
        link.stop()
    }

    private suspend fun onState(state: ConnectionState) {
        when (state) {
            ConnectionState.Connected -> {
                machine.reset()
                _phase.value = CodeSurfacePhase.Live
            }
            is ConnectionState.Stopped -> onStopped(state.reason)
            is ConnectionState.Connecting, ConnectionState.Idle -> Unit
        }
    }

    private suspend fun onStopped(reason: StopReason) {
        when (reason) {
            StopReason.SurfaceForbidden -> _phase.value = CodeSurfacePhase.Disabled
            is StopReason.SurfaceRefused -> when (val step = machine.onRefusal(reason.refusal)) {
                is CodeWakeMachine.Step.Wake -> {
                    _phase.value = CodeSurfacePhase.Starting
                    val ended = machine.afterWake(wake())
                    if (ended != null) _phase.value = ended else retryAfter(step.retryAfter)
                }
                is CodeWakeMachine.Step.Retry -> {
                    _phase.value = CodeSurfacePhase.Starting
                    retryAfter(step.after)
                }
                is CodeWakeMachine.Step.Finish -> _phase.value = step.phase
            }
            else -> _phase.value = CodeSurfacePhase.Unreachable
        }
    }

    private suspend fun retryAfter(seconds: Double) {
        pause(seconds)
        link.retry()
    }

    private companion object {
        const val MILLIS_PER_SECOND = 1000.0
    }
}
