package app.mokun.companion.chat.transcript

/** What the reader's hand is doing to the transcript. */
internal enum class ScrollPhase { Interacting, Decelerating, Idle }

/**
 * When the transcript keeps its newest line in view: it follows while the reader is at the bottom and
 * stops once they scroll away; landing back at the bottom, or sending, follows again. The list is laid
 * out from its end (the newest row is index 0), so "the bottom" is the list's own origin and a growing
 * newest row extends upward without moving what the reader sees at the edge.
 */
internal object TranscriptFollow {
    /** How far above the bottom edge still reads as "at the newest line": about one line of prose, in dp. @provenance contract */
    const val BOTTOM_SLACK_DP = 48

    /** The jump button's distance in dp: about four or five chat bubbles above the bottom edge (`JumpToLatest`). @provenance contract */
    const val JUMP_DISTANCE_DP = 300

    fun isAtBottom(distanceFromBottomPx: Float, density: Float): Boolean = distanceFromBottomPx <= BOTTOM_SLACK_DP * density

    fun isFar(distanceFromBottomPx: Float, density: Float): Boolean = distanceFromBottomPx >= JUMP_DISTANCE_DP * density

    /**
     * How much transcript lies below what the reader sees. Rows before the first visible one are not laid
     * out, so each is counted at the average height of those that are.
     */
    fun distanceFromBottom(firstVisibleIndex: Int, firstVisibleOffsetPx: Int, visibleSizesPx: List<Int>): Float {
        if (firstVisibleIndex <= 0) return firstVisibleOffsetPx.coerceAtLeast(0).toFloat()
        val average = if (visibleSizesPx.isEmpty()) 0f else visibleSizesPx.average().toFloat()
        return firstVisibleOffsetPx.coerceAtLeast(0) + average * firstVisibleIndex
    }

    /**
     * Only the reader's hand lets go of the bottom: a drag stops following, and a scroll that comes to
     * rest at the bottom holds again. A rest the reader did not cause (the list's own scroll to the
     * newest row while a run keeps adding rows) never stops it.
     */
    fun following(after: ScrollPhase, atBottom: Boolean, current: Boolean): Boolean = when (after) {
        ScrollPhase.Interacting -> false
        ScrollPhase.Idle -> atBottom || current
        ScrollPhase.Decelerating -> current
    }

    /** A fling that reaches the bottom holds again while it still glides; reaching it at rest is not the reader's doing. */
    fun followsOnReachingBottom(phase: ScrollPhase): Boolean = phase == ScrollPhase.Decelerating

    /** The jump button is for a reader who left the tail on purpose and is far above it. */
    fun showsJump(following: Boolean, farFromBottom: Boolean): Boolean = !following && farFromBottom

    /** While following, a change of the newest row's height or of the visible height puts the bottom back in view. */
    fun shouldAnchor(following: Boolean, oldExtent: Pair<Int, Int>, newExtent: Pair<Int, Int>): Boolean =
        following && oldExtent != newExtent
}
