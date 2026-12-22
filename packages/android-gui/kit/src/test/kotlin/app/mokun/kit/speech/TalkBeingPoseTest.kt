package app.mokun.kit.speech

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class TalkBeingPoseTest {
    private fun pose(phase: TalkBeingPhase, t: Double = 1.1, level: Double? = null, still: Boolean = false) = TalkBeingPose.of(phase, t, level, still)

    @Test
    fun listeningBreathesAndItsRingsExpand() {
        assertEquals(1.0, pose(TalkBeingPhase.Listening, 0.0).bodyX, 1e-9)
        assertEquals(1.04, pose(TalkBeingPhase.Listening, 2.0).bodyX, 1e-9)
        assertTrue(pose(TalkBeingPhase.Listening, 0.5).rings[0].opacity > 0)
        assertTrue(pose(TalkBeingPhase.Thinking).rings.all { it.opacity == 0.0 })
    }

    @Test
    fun thinkingTiltsLooksUpAndShowsThoughts() {
        val p = pose(TalkBeingPhase.Thinking, 0.5)
        assertTrue(abs(p.tilt) > 0)
        assertTrue(p.eyeHeight < pose(TalkBeingPhase.Listening).eyeHeight)
        assertEquals(1.0, p.sheen)
        assertTrue(p.bubbles.any { it.opacity > 0 })
        assertEquals(1.0, p.blink)
    }

    @Test
    fun speakingFollowsTheVoiceAndFallsBackToItsOwnRhythm() {
        assertTrue(pose(TalkBeingPhase.Speaking, level = 1.0).bodyX > pose(TalkBeingPhase.Speaking, level = 0.0).bodyX)
        assertTrue(pose(TalkBeingPhase.Speaking, level = 5.0).bodyX < 1.13, "a level above 1 is clamped")
        assertEquals(1.08, pose(TalkBeingPhase.Speaking, 0.18).bodyX, 1e-9)
    }

    @Test
    fun reducedMotionHoldsThePoseAndStillReadsAsThinking() {
        for (phase in TalkBeingPhase.entries) {
            val a = pose(phase, 0.3, 0.8, still = true)
            assertEquals(a, pose(phase, 7.7, 0.2, still = true), "$phase must not move")
            assertEquals(listOf(1.0, 0.0, 0.0), listOf(a.bodyX, a.tilt, a.sheen))
        }
        assertEquals(7.0, pose(TalkBeingPhase.Thinking, still = true).lookX)
    }

    @Test
    fun theMorphStaysACompleteOutline() {
        for (step in 0..12) {
            val r = TalkBeingPose.morph(step * 0.7, 9.0)
            assertEquals(100.0, r[0] + r[1], 1e-6)
            assertEquals(100.0, r[4] + r[7], 1e-6)
        }
    }

    @Test
    fun aPhaseChangeSettlesInsteadOfJumping() {
        val dynamics = TalkBeingDynamics()
        dynamics.pose(TalkBeingPhase.Listening, 10.0, null, reducedMotion = false)
        assertTrue(dynamics.pose(TalkBeingPhase.Interrupted, 10.01, null, reducedMotion = false).held > 0.86)
        assertEquals(0.86, dynamics.pose(TalkBeingPhase.Interrupted, 11.0, null, reducedMotion = false).held, 1e-9)
    }

    @Test
    fun aConversationThatStandsStillShowsTheReadyBeing() {
        assertEquals(TalkBeingPhase.Idle, TalkBeingPhase.of(TalkState(TalkPhase.Paused)))
        assertEquals(TalkBeingPhase.Speaking, TalkBeingPhase.of(TalkState(TalkPhase.Speaking)))
        assertEquals(TalkBeingPhase.Interrupted, TalkBeingPhase.of(TalkState(TalkPhase.Listening, interrupted = true)))
    }
}
