package app.mokun.companion.chat.rail

import androidx.compose.runtime.Immutable
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.kit.rail.RailBeats
import app.mokun.kit.rail.RailChip
import app.mokun.kit.rail.TurnGroup
import app.mokun.kit.rail.TurnStepCoalesce
import app.mokun.kit.rail.RailStep

/** One round of an edit-check run with the steps of it that are present. */
@Immutable
internal data class DisplayRound(val number: Int, val round: TurnGroup.Round, val steps: List<TurnStepSnapshot>)

@Immutable
internal data class DisplayRun(val run: TurnGroup.Run, val rounds: List<DisplayRound>)

/** A chip with the steps it paints: the latest one speaks for it, its members open from it. */
@Immutable
internal data class DisplayChip(
    val chip: RailChip,
    val members: List<TurnStepSnapshot>,
    val retried: List<TurnStepSnapshot>,
    val run: DisplayRun?,
) {
    val latest: TurnStepSnapshot get() = members.last()
}

/** A thought and the calls it led to, ready to draw. */
@Immutable
internal data class DisplayBeat(val id: String, val thought: String, val streaming: Boolean, val chips: List<DisplayChip>)

@Immutable
internal data class DisplaySection(
    val id: String,
    val beats: List<DisplayBeat>,
    val visibleFrom: Int,
    val foldedSteps: Int,
    val group: TurnGroup?,
) {
    /** The newest beat with a thought: while the turn is live its thought stays open in a window. */
    val newestThoughtBeatId: String? get() = beats.lastOrNull { it.thought.isNotEmpty() }?.id
}

/** The turn's steps bound to the kit's beats: the one place beats and chips meet their snapshots. */
internal object RailDisplay {
    fun sections(steps: List<TurnStepSnapshot>, groups: List<TurnGroup>, live: Boolean): List<DisplaySection> =
        RailLayout.sections(steps, groups).mapNotNull { section -> display(section, live) }

    private fun display(section: RailSection, live: Boolean): DisplaySection? {
        val shown = RailLayout.withoutFoldedBrowserSteps(section.steps)
        val byId = shown.associateBy { it.id }
        val projection = RailLayout.projection(section, live)
        val recovered = section.group?.recoveredStepIds.orEmpty().toSet()
        val beats = projection.beats.map { beat ->
            DisplayBeat(
                id = beat.id,
                thought = thoughtText(beat.thoughtIds.mapNotNull { byId[it] }),
                streaming = projection.liveThoughtId?.let { it in beat.thoughtIds } ?: false,
                chips = beat.chips.mapNotNull { chip -> chip(chip, byId, section.group, recovered) },
            )
        }
        if (beats.isEmpty()) return null
        return DisplaySection(section.id, beats, projection.visibleFrom, projection.foldedSteps, section.group)
    }

    private fun chip(chip: RailChip, byId: Map<String, TurnStepSnapshot>, group: TurnGroup?, recovered: Set<String>): DisplayChip? {
        val members = chip.stepIds.mapNotNull { byId[it] }
        if (members.isEmpty()) return null
        val run = chip.runId?.let { id -> group?.runs?.firstOrNull { it.id == id } }?.let { bind(it, byId) }
        return DisplayChip(chip, members, chip.retryIds.mapNotNull { byId[it] }, run)
    }

    private fun bind(run: TurnGroup.Run, byId: Map<String, TurnStepSnapshot>): DisplayRun =
        DisplayRun(run, run.rounds.mapIndexed { index, round -> DisplayRound(index + 1, round, round.stepIds.mapNotNull { byId[it] }) })

    /** The thoughts of a beat as one text: consecutive thoughts coalesce the way a thought row's do. */
    private fun thoughtText(thoughts: List<TurnStepSnapshot>): String {
        val first = thoughts.firstOrNull() ?: return ""
        val joined = TurnStepCoalesce.coalesceThinking(thoughts.toRailSteps()).firstOrNull()
        val text: String? = joined?.reasoning ?: first.reasoning
        return app.mokun.kit.rail.TurnStepLogic.displayableReasoning(text)
    }

    /** What the sheet's "N earlier steps" folds: the steps of the beats before the first visible one. */
    fun hiddenBeatCount(section: DisplaySection, revealed: Boolean): Int = if (revealed) 0 else minOf(section.visibleFrom, section.beats.size)
}

/** The targets a merged chip names: the first few, then "and N more", or null when it names none. */
internal inline fun RailChip.targetsDetail(andMore: (String, Int) -> String): String? {
    if (targets.isEmpty()) return null
    val joined = targets.joinToString(", ")
    return if (moreTargets > 0) andMore(joined, moreTargets) else joined
}

internal val RailChip.isRunning: Boolean get() = phase == RailStep.Phase.RUNNING

/** The title base of a tool row: a title already merged with a count reads as its base again. */
internal fun TurnStepSnapshot.baseTitle(): String = TurnStepCoalesce.toolTitleBase(title)

internal const val LIVE_WINDOW = RailBeats.LIVE_WINDOW
