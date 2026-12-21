package app.mokun.kit.stream

/** What a `statePatch` frame says about itself: its baseline revision, the one it produces, its chat. */
public data class StatePatchStamp(
    val rev: Int? = null,
    val baseRev: Int? = null,
    val sessionId: String? = null,
)

/**
 * The revision of the runtime's patch baseline this client holds.
 *
 * Patches are diffs against the previous frame, so one the client did not apply leaves every later
 * append on the wrong base. A patch applies only when it names the revision held here and this chat;
 * otherwise the client drops patches and asks for a full frame until one arrives. A runtime without
 * revisions sends no stamp and everything applies.
 */
public class StateStreamRevision {
    public enum class Verdict {
        Apply,

        /** Out of step: drop, and ask the runtime for the baseline now. */
        DropAndResync,

        /** Still waiting for the full frame already asked for. */
        Drop,
    }

    public var rev: Int? = null
        private set
    public var awaitingFullFrame: Boolean = false
        private set
    private var lastRequestAt: Double? = null

    /** A full frame (socket `state`, or the HTTP snapshot with its header) is the new base. */
    public fun adoptFull(rev: Int?) {
        this.rev = rev
        awaitingFullFrame = false
        lastRequestAt = null
    }

    /** A fresh socket opens with its own full frame. */
    public fun reset(): Unit = adoptFull(null)

    /**
     * Whether an HTTP snapshot answered from an older baseline than the one held: replacing the state
     * with it would undo a change no later patch repeats.
     */
    public fun predates(fullRev: Int?): Boolean {
        val held = rev
        if (fullRev == null || held == null || awaitingFullFrame) return false
        return fullRev < held
    }

    /** [now] is seconds on any steady clock. */
    public fun judge(stamp: StatePatchStamp, currentSessionId: String?, now: Double): Verdict {
        val baseRev = stamp.baseRev ?: return if (awaitingFullFrame) Verdict.Drop else Verdict.Apply
        val inStep = baseRev == rev && (stamp.sessionId == null || stamp.sessionId == currentSessionId)
        if (inStep && !awaitingFullFrame) {
            rev = stamp.rev ?: rev
            return Verdict.Apply
        }
        awaitingFullFrame = true
        val last = lastRequestAt
        if (last != null && now - last < RESYNC_RETRY_INTERVAL) return Verdict.Drop
        lastRequestAt = now
        return Verdict.DropAndResync
    }

    public companion object {
        /** Header the runtime names the patch-baseline revision of `/api/state` in. */
        public const val HEADER: String = "X-Mokun-State-Rev"

        /** What a client sends on the socket to get the baseline as a full `state` frame. */
        public const val RESYNC_REQUEST: String = """{"type":"resync"}"""

        /** Minimum wait before a lost resync request is repeated, in seconds. */
        public const val RESYNC_RETRY_INTERVAL: Double = 2.0
    }
}
