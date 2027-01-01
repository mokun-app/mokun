package app.mokun.kit.rail

/** One tool-rail call of a beat, or several folded into one. */
public data class RailChip(
    val kind: Kind,
    /** Every step the chip stands for, in order. */
    val stepIds: List<String>,
    /** Base title of a tool chip (without a count); null for explore, agent and run chips. */
    val title: String?,
    /** Non-empty subtitles in order, de-duplicated, at most [RailBeats.MAX_TARGETS]. */
    val targets: List<String>,
    /** Distinct subtitles beyond [targets]. */
    val moreTargets: Int,
    /** Steps without a subtitle. */
    val missingTargets: Int,
    val phase: RailStep.Phase,
    /** The sub-agent an agent chip stands for. */
    val agentId: String? = null,
    /** The [TurnGroup.Run] a run chip stands for. */
    val runId: String? = null,
    /** Failed steps a later step retried with success: no chips of their own, drawn as a quiet retry. */
    val retryIds: List<String> = emptyList(),
) {
    public enum class Kind { TOOL, EXPLORE, AGENT, RUN }

    val count: Int get() = stepIds.size

    /** Stable while later steps merge in. */
    val id: String get() = stepIds[0]
}

/** A thought and the calls it led to. */
public data class RailBeat(
    /** The thinking steps of the beat, in order; empty for the calls that came before any thought. */
    val thoughtIds: List<String>,
    val chips: List<RailChip>,
) {
    /** Stable while later steps join. */
    val id: String get() = thoughtIds.firstOrNull() ?: chips.firstOrNull()?.id ?: ""
}

public data class RailBeatProjection(
    val beats: List<RailBeat>,
    /** The running thought at the end of a live group; it is in the last beat. */
    val liveThoughtId: String?,
    /** Index of the first open beat; earlier beats fold into "N earlier steps". */
    val visibleFrom: Int,
    /** Tool steps in the chips of the beats before [visibleFrom]. */
    val foldedSteps: Int,
)

public object RailBeats {
    /** Beats a live group keeps open. */
    public const val LIVE_WINDOW: Int = 4

    /** Targets a chip names before "and N more". */
    public const val MAX_TARGETS: Int = 3

    /** Icons whose calls fold into one explore chip. */
    public val exploreIcons: Set<RailStep.Icon> = setOf(RailStep.Icon.READ, RailStep.Icon.SEARCH)

    /**
     * The one place steps become beats: each thought starts a beat and the calls after it become its
     * chips (same-title calls merge, reads and searches fold into one explore chip), a live group opens
     * its last beats. `recoveredStepIds` and `runs` are the runtime group's.
     */
    public fun project(
        steps: List<RailStep>,
        live: Boolean,
        recoveredStepIds: List<String> = emptyList(),
        runs: List<TurnGroup.Run> = emptyList(),
        /** The UI language's "title, N times" template, so a repeated title merges with its base. */
        repeatedTitle: ((String, Int) -> String)? = null,
    ): RailBeatProjection {
        val liveThoughtId = if (live) runningTailThoughtId(steps) else null
        val builder = BeatBuilder(recoveredStepIds.toSet(), runIndex(runs, steps.map { it.id }.toSet()), repeatedTitle)
        steps.forEach(builder::add)
        val beats = builder.finish()
        if (!live || beats.size <= LIVE_WINDOW) return RailBeatProjection(beats, liveThoughtId, 0, 0)
        val from = beats.size - LIVE_WINDOW
        val folded = beats.take(from).sumOf { beat -> beat.chips.sumOf { it.count } }
        return RailBeatProjection(beats, liveThoughtId, from, folded)
    }

    /**
     * Whether `later` is the call that made the failed step good: the same tool, or for two explore icons
     * any tool, on the same file. A step without a tool name, or either without a target path, matches.
     */
    internal fun retries(failed: RailStep, later: RailStep): Boolean {
        val name = failed.toolName
        val laterName = later.toolName
        if (name == null || laterName == null) return true
        val lookups = failed.icon in exploreIcons && later.icon in exploreIcons
        if (name != laterName && !lookups) return false
        val path = failed.targetPath
        val laterPath = later.targetPath
        if (path.isNullOrEmpty() || laterPath.isNullOrEmpty()) return true
        return path == laterPath
    }

    /** Step id to run id for runs with at least one step present; the first run claiming a step wins. */
    internal fun runIndex(runs: List<TurnGroup.Run>, present: Set<String>): Map<String, String> {
        val index = mutableMapOf<String, String>()
        for (run in runs.filter { r -> r.stepIds.any { it in present } }) {
            for (id in run.stepIds) if (id in present && id !in index) index[id] = run.id
        }
        return index
    }

    /**
     * A stop never merges; a failure merges only with a failure, so repeated failed attempts of one
     * call are one failed chip and a success is never hidden among them.
     */
    internal fun merges(open: RailStep.Phase, next: RailStep.Phase): Boolean =
        open != RailStep.Phase.CANCELLED && next != RailStep.Phase.CANCELLED &&
            (open == RailStep.Phase.FAILED) == (next == RailStep.Phase.FAILED)

    internal fun runningTailThoughtId(steps: List<RailStep>): String? {
        val last = steps.lastOrNull() ?: return null
        val inFlight = last.phase == RailStep.Phase.RUNNING || last.phase == RailStep.Phase.PENDING
        return if (last.kind == RailStep.Kind.THINKING && inFlight && last.completedAt == null) last.id else null
    }
}

/** The targets a chip names: distinct non-empty subtitles in order, the rest counted. */
internal class RailTargetCount(steps: List<RailStep> = emptyList()) {
    private val distinct = mutableListOf<String>()
    var missing = 0
        private set

    init {
        steps.forEach(::add)
    }

    fun add(step: RailStep) {
        val target = step.subtitle?.trim() ?: ""
        if (target.isEmpty()) missing++ else if (target !in distinct) distinct.add(target)
    }

    val shown: List<String> get() = distinct.take(RailBeats.MAX_TARGETS)
    val more: Int get() = maxOf(0, distinct.size - RailBeats.MAX_TARGETS)
}
