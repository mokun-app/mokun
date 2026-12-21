package app.mokun.companion.chat.transcript

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TranscriptFollowTest {
    @Test
    fun `a drag stops following and resting at the bottom resumes it`() {
        assertFalse(TranscriptFollow.following(ScrollPhase.Interacting, atBottom = true, current = true))
        assertTrue(TranscriptFollow.following(ScrollPhase.Idle, atBottom = true, current = false))
        assertFalse(TranscriptFollow.following(ScrollPhase.Idle, atBottom = false, current = false))
    }

    @Test
    fun `a rest the reader did not cause keeps following`() {
        assertTrue(TranscriptFollow.following(ScrollPhase.Idle, atBottom = false, current = true))
    }

    @Test
    fun `bottom slack and jump distance scale with density`() {
        assertTrue(TranscriptFollow.isAtBottom(96f, 2f))
        assertFalse(TranscriptFollow.isAtBottom(97f, 2f))
        assertTrue(TranscriptFollow.isFar(600f, 2f))
        assertFalse(TranscriptFollow.isFar(599f, 2f))
    }

    @Test
    fun `distance counts unseen rows at the average visible height`() {
        assertEquals(30f, TranscriptFollow.distanceFromBottom(0, 30, listOf(100)), 0f)
        assertEquals(10f + 3 * 150f, TranscriptFollow.distanceFromBottom(3, 10, listOf(100, 200)), 0f)
    }

    @Test
    fun `jump shows only for a reader who left the tail and is far`() {
        assertTrue(TranscriptFollow.showsJump(following = false, farFromBottom = true))
        assertFalse(TranscriptFollow.showsJump(following = true, farFromBottom = true))
        assertFalse(TranscriptFollow.showsJump(following = false, farFromBottom = false))
    }
}
