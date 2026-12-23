package app.mokun.client.state

import app.mokun.client.wire.CompanionState
import app.mokun.kit.stream.StatePatch
import app.mokun.kit.stream.StatePatchStamp
import app.mokun.kit.stream.StateStreamRevision
import kotlin.coroutines.CoroutineContext
import kotlin.coroutines.EmptyCoroutineContext
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/**
 * The one place the runtime's state is held and merged. Full frames replace it, `statePatch` diffs
 * apply only when they line up with the baseline held ([StateStreamRevision]); nothing else writes it.
 *
 * The held value is the raw JSON object the merge rules work on ([raw]); [state] is its typed view,
 * decoded once for everyone who reads it, on [decodeOn], and conflated, so a burst of streaming patches
 * costs one decode per frame the screen can draw, not one per patch.
 */
public class StateStore(
    scope: CoroutineScope,
    private val steadySeconds: () -> Double = { System.nanoTime() / NANOS_PER_SECOND },
    /** Where the typed view is decoded; empty stays on [scope]'s own thread. */
    decodeOn: CoroutineContext = EmptyCoroutineContext,
) {
    private val revision = StateStreamRevision()
    private val lock = Any()
    private val held = MutableStateFlow(JsonObject(emptyMap()))
    private val view = MutableStateFlow(CompanionState())

    public val raw: StateFlow<JsonObject> = held.asStateFlow()

    public val state: StateFlow<CompanionState> = view.asStateFlow()

    init {
        scope.launch(decodeOn) { held.collect { view.value = CompanionState.of(it) } }
    }

    /** The chat the held state carries (the runtime's focus, not necessarily the one on screen). */
    public val sessionId: String? get() = (held.value["sessionId"] as? JsonPrimitive)?.contentOrNull

    /** The revision of the runtime's patch baseline held; null before the first full frame. */
    public val revisionHeld: Int? get() = synchronized(lock) { revision.rev }

    /** A socket `state` frame: the new baseline. */
    public fun adoptFrame(state: JsonObject, rev: Int?) {
        synchronized(lock) {
            revision.adoptFull(rev)
            held.value = state
        }
    }

    /**
     * The HTTP snapshot of `/api/state`. False when it answered from an older baseline than the one held:
     * taking it would undo a change no later patch repeats. False too when the store was cleared since
     * [asOf], the [epoch] read before asking.
     */
    public fun adoptSnapshot(state: JsonObject, rev: Int?, asOf: Int = epoch): Boolean = synchronized(lock) {
        if (asOf != clears || revision.predates(rev)) return false
        revision.adoptFull(rev)
        held.value = state
        true
    }

    /** What to do with a `statePatch` frame; applied here when it lines up. */
    public fun receivePatch(patch: JsonObject, stamp: StatePatchStamp): StateStreamRevision.Verdict = synchronized(lock) {
        val verdict = revision.judge(stamp, sessionId, steadySeconds())
        if (verdict == StateStreamRevision.Verdict.Apply) held.value = StatePatch.apply(held.value, patch)
        verdict
    }

    /** A fresh socket opens with its own full frame; a restarted runtime counts from 1 again. */
    public fun resetRevision(): Unit = synchronized(lock) { revision.reset() }

    @Volatile private var clears = 0

    /** How often the store was [clear]ed; a read asked for before the last time is stale. */
    public val epoch: Int get() = clears

    /** Leaving a computer: nothing of its chats stays on screen under the next one's name. */
    public fun clear() {
        synchronized(lock) {
            clears++
            revision.reset()
            held.value = JsonObject(emptyMap())
        }
    }

    /** The typed view of what is held right now, decoded on the spot. */
    public fun current(): CompanionState = CompanionState.of(held.value)

    private companion object {
        const val NANOS_PER_SECOND = 1_000_000_000.0
    }
}
