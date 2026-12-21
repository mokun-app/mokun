package app.mokun.companion.code

import app.mokun.client.connection.ConnectionState
import app.mokun.client.connection.StopReason
import app.mokun.kit.link.CodeSurfacePhase
import app.mokun.kit.link.CodeWakeMachine
import app.mokun.kit.link.SurfaceRefusal
import app.mokun.kit.link.WakeAnswer
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest

/** A code runtime's connection played by the test: each `start`/`retry` moves it on to what the script says. */
private class ScriptedLink(private val scope: CoroutineScope, private val outcomes: MutableList<ConnectionState>) : CodeLink {
    private val _state = MutableStateFlow<ConnectionState>(ConnectionState.Idle)
    override val state: StateFlow<ConnectionState> = _state
    var starts = 0
    var retries = 0
    var stops = 0

    override fun start() {
        starts++
        step()
    }

    override fun retry() {
        retries++
        step()
    }

    override fun stop() {
        stops++
    }

    private fun step() {
        _state.value = ConnectionState.Connecting()
        val outcome = outcomes.removeFirstOrNull() ?: asleep
        // An attempt takes time on the wire, so the page sees it connecting before it hears the answer.
        scope.launch {
            delay(ATTEMPT_MS)
            _state.value = outcome
        }
    }
}

/** Lets the surface's collector, which runs in the background scope, work through every step it queued. */
private fun TestScope.settle() {
    testScheduler.advanceTimeBy(SETTLE_MS)
    runCurrent()
}

private const val SETTLE_MS = 60_000L
private const val ATTEMPT_MS = 10L

private val asleep = ConnectionState.Stopped(StopReason.SurfaceRefused(SurfaceRefusal.RuntimeNotRunning))

class CodeSurfaceTest {
    @Test
    fun `a runtime that is up is live at once`() = runTest {
        val link = ScriptedLink(backgroundScope, mutableListOf(ConnectionState.Connected))
        val surface = CodeSurface(backgroundScope, link, { WakeAnswer.Live }, { })
        surface.open()
        settle()
        assertEquals(CodeSurfacePhase.Live, surface.phase.value)
        assertEquals(0, link.retries)
    }

    @Test
    fun `a sleeping runtime is woken once, waited for, and then live`() = runTest {
        val pauses = mutableListOf<Double>()
        var wakes = 0
        val link = ScriptedLink(backgroundScope, mutableListOf(asleep, asleep, ConnectionState.Connected))
        val surface = CodeSurface(backgroundScope, link, { wakes++; WakeAnswer.Waking }, { pauses += it })
        surface.open()
        settle()
        assertEquals(CodeSurfacePhase.Live, surface.phase.value)
        assertEquals(1, wakes, "the wake request is sent on the first refusal, not on every retry")
        assertEquals(listOf(1.0, 2.0), pauses)
    }

    @Test
    fun `a switch that is off ends the wait without a wake`() = runTest {
        var wakes = 0
        val link = ScriptedLink(backgroundScope, mutableListOf(ConnectionState.Stopped(StopReason.SurfaceForbidden)))
        val surface = CodeSurface(backgroundScope, link, { wakes++; WakeAnswer.Waking }, { })
        surface.open()
        settle()
        assertEquals(CodeSurfacePhase.Disabled, surface.phase.value)
        assertEquals(0, wakes)
    }

    @Test
    fun `a computer that answers the wake with disabled is disabled`() = runTest {
        val link = ScriptedLink(backgroundScope, mutableListOf(asleep))
        val surface = CodeSurface(backgroundScope, link, { WakeAnswer.Disabled }, { })
        surface.open()
        settle()
        assertEquals(CodeSurfacePhase.Disabled, surface.phase.value)
    }

    @Test
    fun `an older computer without the wake method could not start it`() = runTest {
        val link = ScriptedLink(backgroundScope, mutableListOf(asleep))
        val surface = CodeSurface(backgroundScope, link, { WakeAnswer.Unsupported }, { })
        surface.open()
        settle()
        assertEquals(CodeSurfacePhase.CouldNotStart, surface.phase.value)
    }

    @Test
    fun `the wait is bounded, and Try again starts it over`() = runTest {
        val link = ScriptedLink(backgroundScope, mutableListOf())
        val surface = CodeSurface(backgroundScope, link, { WakeAnswer.Waking }, { })
        surface.open()
        settle()
        assertEquals(CodeSurfacePhase.CouldNotStart, surface.phase.value)
        assertEquals(CodeWakeMachine.MAX_ATTEMPTS, link.retries, "one retry per attempt, then it gives up")
        val before = link.retries
        surface.tryAgain()
        settle()
        assertTrue(link.retries > before)
    }

    @Test
    fun `another stop reads as unreachable and closing leaves the connection`() = runTest {
        val link = ScriptedLink(backgroundScope, mutableListOf(ConnectionState.Stopped(StopReason.PinMismatch)))
        val surface = CodeSurface(backgroundScope, link, { WakeAnswer.Live }, { })
        surface.open()
        settle()
        assertEquals(CodeSurfacePhase.Unreachable, surface.phase.value)
        surface.close()
        assertEquals(1, link.stops)
    }
}
