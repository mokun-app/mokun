package app.mokun.kit.rail

internal class ChipBuilder(
    step: RailStep,
    var runId: String? = null,
    private val repeatedTitle: ((String, Int) -> String)? = null,
) {
    var kind: RailChip.Kind = when {
        runId != null -> RailChip.Kind.RUN
        step.subAgentId == null -> RailChip.Kind.TOOL
        else -> RailChip.Kind.AGENT
    }
    var steps: MutableList<RailStep> = mutableListOf(step)
    val agentId: String? = step.subAgentId
    var retryIds: MutableList<String> = mutableListOf()

    val base: String get() = TurnStepCoalesce.toolTitleBase(steps[0].title, repeatedTitle)

    fun accepts(step: RailStep): Boolean {
        if (kind != RailChip.Kind.TOOL) return false
        val last = steps.last()
        return base == TurnStepCoalesce.toolTitleBase(step.title, repeatedTitle) && RailBeats.merges(last.phase, step.phase)
    }

    /** Reads and searches that all succeeded or are still running: the calls an explore chip may take in. */
    val explorable: Boolean
        get() = kind == RailChip.Kind.TOOL && steps.all {
            it.icon in RailBeats.exploreIcons && it.phase != RailStep.Phase.FAILED && it.phase != RailStep.Phase.CANCELLED
        }

    private val phase: RailStep.Phase
        get() {
            if (kind == RailChip.Kind.RUN) {
                return if (steps.any { it.phase == RailStep.Phase.RUNNING }) RailStep.Phase.RUNNING else RailStep.Phase.COMPLETED
            }
            val inFlight = steps.any { it.phase == RailStep.Phase.RUNNING || it.phase == RailStep.Phase.PENDING }
            return if (inFlight) RailStep.Phase.RUNNING else steps.last().phase
        }

    fun chip(): RailChip {
        val counted = if (kind == RailChip.Kind.TOOL || kind == RailChip.Kind.EXPLORE) RailTargetCount(steps) else RailTargetCount()
        return RailChip(
            kind = kind,
            stepIds = steps.map { it.id },
            title = if (kind == RailChip.Kind.TOOL) base else null,
            targets = counted.shown,
            moreTargets = counted.more,
            missingTargets = counted.missing,
            phase = phase,
            agentId = agentId,
            runId = runId,
            retryIds = retryIds.toList(),
        )
    }
}

internal class OpenBeat(val thoughtIds: MutableList<String>) {
    val chips: MutableList<ChipBuilder> = mutableListOf()
}

/** A failed step waiting for the later call that retries it, and where it stood. */
private class Pending(val step: RailStep, val beat: Int, val chipCount: Int)

internal class BeatBuilder(
    private val recovered: Set<String>,
    private val runOfStep: Map<String, String>,
    private val repeatedTitle: ((String, Int) -> String)? = null,
) {
    private val beats = mutableListOf<OpenBeat>()
    private val pending = mutableListOf<Pending>()
    private var afterThought = false

    fun add(step: RailStep) {
        when (step.kind) {
            RailStep.Kind.ANSWER -> return
            RailStep.Kind.THINKING -> {
                if (afterThought && beats.isNotEmpty()) beats.last().thoughtIds.add(step.id)
                else beats.add(OpenBeat(mutableListOf(step.id)))
                afterThought = true
            }
            RailStep.Kind.TOOL -> {
                afterThought = false
                if (beats.isEmpty()) beats.add(OpenBeat(mutableListOf()))
                addTool(step)
            }
        }
    }

    private fun addTool(step: RailStep) {
        val runId = runOfStep[step.id]
        val last = beats.last().chips.lastOrNull()
        when {
            runId != null -> foldOrStart(step, runId) { it.runId == runId }
            step.id in recovered && step.phase == RailStep.Phase.FAILED && step.subAgentId == null -> {
                pending.add(Pending(step, beats.size - 1, beats.last().chips.size))
                return
            }
            step.subAgentId != null -> foldOrStart(step, null) { it.agentId == step.subAgentId }
            last != null && last.accepts(step) -> last.steps.add(step)
            else -> beats.last().chips.add(ChipBuilder(step, repeatedTitle = repeatedTitle))
        }
        attachRetries(step)
    }

    /** The step joins the chip that already stands for its agent or run, in whatever beat that is. */
    private fun foldOrStart(step: RailStep, runId: String?, matches: (ChipBuilder) -> Boolean) {
        for (beat in beats) {
            val chip = beat.chips.firstOrNull(matches)
            if (chip != null) {
                chip.steps.add(step)
                return
            }
        }
        beats.last().chips.add(ChipBuilder(step, runId, repeatedTitle))
    }

    private fun attachRetries(step: RailStep) {
        val carried = pending.filter { RailBeats.retries(it.step, step) }
        if (carried.isEmpty()) return
        val owner = beats.firstNotNullOfOrNull { beat -> beat.chips.firstOrNull { c -> c.steps.any { it.id == step.id } } }
        owner?.retryIds?.addAll(carried.map { it.step.id })
        pending.removeAll(carried.toSet())
    }

    /** Failures nothing retried stay chips of their own where they happened; then explore chips fold. */
    fun finish(): List<RailBeat> {
        for (entry in pending.reversed()) {
            val chips = beats[entry.beat].chips
            chips.add(minOf(entry.chipCount, chips.size), ChipBuilder(entry.step, repeatedTitle = repeatedTitle))
        }
        return beats.map { RailBeat(it.thoughtIds.toList(), foldExplore(it.chips).map(ChipBuilder::chip)) }
    }

    private fun foldExplore(chips: List<ChipBuilder>): List<ChipBuilder> {
        val out = mutableListOf<ChipBuilder>()
        var run = mutableListOf<ChipBuilder>()
        fun flush() {
            if (run.size > 1) {
                val merged = ChipBuilder(run[0].steps[0], repeatedTitle = repeatedTitle)
                merged.kind = RailChip.Kind.EXPLORE
                merged.steps = run.flatMap { it.steps }.toMutableList()
                merged.retryIds = run.flatMap { it.retryIds }.toMutableList()
                out.add(merged)
            } else {
                out.addAll(run)
            }
            run = mutableListOf()
        }
        for (chip in chips) {
            if (chip.explorable) run.add(chip) else {
                flush()
                out.add(chip)
            }
        }
        flush()
        return out
    }
}
