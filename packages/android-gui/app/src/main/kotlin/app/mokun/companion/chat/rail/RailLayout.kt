package app.mokun.companion.chat.rail

import app.mokun.client.wire.PresentationKind
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.kit.rail.RailBeatProjection
import app.mokun.kit.rail.RailBeats
import app.mokun.kit.rail.RailChip
import app.mokun.kit.rail.RailStep
import app.mokun.kit.rail.TurnGroup

/** A run of steps the sheet draws as one section, with the runtime's group when it formed one. */
internal data class RailSection(
    val id: String,
    val steps: List<TurnStepSnapshot>,
    val collapses: Boolean,
    val group: TurnGroup?,
)

/** The turn laid out along the runtime's groups: a group sits where its first step does. */
internal object RailLayout {
    /**
     * Answer steps stay out (the rows between groups are prose the transcript draws). A run of steps no group
     * names becomes one plain section anchored like the runtime's (`group_<first step id>`).
     */
    fun sections(steps: List<TurnStepSnapshot>, groups: List<TurnGroup>): List<RailSection> {
        val groupOfStep = HashMap<String, TurnGroup>()
        groups.forEach { group -> group.stepIds.forEach { groupOfStep[it] = group } }
        val byId = steps.associateBy { it.id }
        val sections = mutableListOf<RailSection>()
        val placed = HashSet<String>()
        val unowned = mutableListOf<TurnStepSnapshot>()

        fun flush() {
            val first = unowned.firstOrNull() ?: return
            sections += RailSection("group_${first.id}", unowned.toList(), collapses = false, group = null)
            unowned.clear()
        }
        for (step in steps) {
            val group = groupOfStep[step.id]
            when {
                step.kind == PresentationKind.Answer -> flush()
                group == null -> unowned += step
                else -> {
                    flush()
                    if (!placed.add(group.id)) continue
                    val members = group.stepIds.mapNotNull { byId[it] }.filter { it.kind != PresentationKind.Answer }
                    sections += RailSection(group.id, members, group.collapses, group)
                }
            }
        }
        flush()
        return sections
    }

    /** A browser step folded into the card of its stretch goes; a running one stays so its live line shows. */
    fun withoutFoldedBrowserSteps(steps: List<TurnStepSnapshot>): List<TurnStepSnapshot> =
        steps.filter { !BrowserFacts.isFolded(it) || it.isInFlight }

    fun projection(section: RailSection, live: Boolean): RailBeatProjection {
        val shown = withoutFoldedBrowserSteps(section.steps)
        return RailBeats.project(
            steps = shown.toRailSteps(), live = live,
            recoveredStepIds = section.group?.recoveredStepIds.orEmpty(), runs = section.group?.runs.orEmpty(),
        )
    }
}

/** One call of a settled turn as the activity sheet counts it: a chip of the beats with its steps. */
internal data class ActivityRow(val chip: RailChip, val steps: List<TurnStepSnapshot>)

internal fun activityRows(steps: List<TurnStepSnapshot>, groups: List<TurnGroup>): List<ActivityRow> =
    RailLayout.sections(steps, groups).flatMap { section ->
        val shown = RailLayout.withoutFoldedBrowserSteps(section.steps)
        val byId = shown.associateBy { it.id }
        RailLayout.projection(section, live = false).beats.flatMap { it.chips }
            .map { chip -> ActivityRow(chip, chip.stepIds.mapNotNull { byId[it] }) }
    }

internal val RailChip.failed: Boolean get() = phase == RailStep.Phase.FAILED
