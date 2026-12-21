package app.mokun.kit.rail

/**
 * A run of non-answer steps between answer steps, as the runtime forms it. Text arrives in the
 * connection's language; a client lays steps out by `stepIds`, folds at `collapses` and prints the
 * header, it never counts or classifies steps itself.
 */
public data class TurnGroup(
    val id: String,
    val stepIds: List<String>,
    /** Two or more tool steps. Every group draws one header line; this only says whether it counts tools. */
    val collapses: Boolean,
    /** The model's own description of the step now running, else of the last one done. */
    val headlineText: String? = null,
    val chips: List<Chip> = emptyList(),
    val runs: List<Run> = emptyList(),
    /** Failed tool steps a later step of the group retried with success. */
    val recoveredStepIds: List<String> = emptyList(),
    val todo: Todo? = null,
) {
    /** Only the catalog key is read: a client branches on it, never on the words. */
    public data class Chip(val key: String, val text: String, val failed: Boolean = false) {
        /** The thought-in-flight chip carries no seconds; the client draws its clock. */
        val isRunningThought: Boolean get() = key == RUNNING_THOUGHT_KEY
    }

    public data class HeaderPart(val text: String, val isFailed: Boolean = false)

    /** A plan item the group ran under; its content is the group's headline. */
    public data class Todo(val id: String, val content: String)

    /** One round of an edit-check loop: the steps up to and including the checks that close it. */
    public data class Round(
        val stepIds: List<String>,
        val edits: Int = 0,
        /** Reads and searches between the edits. */
        val lookups: Int = 0,
        val checks: Int = 0,
        /** Failed steps of the round a later step retried with success. */
        val retries: Int = 0,
        /** Finished thoughts that led into the round's steps. */
        val thoughts: Int = 0,
        /** The round ends with a successful check; false for a trailing round nobody checked yet. */
        val checked: Boolean = false,
        val checkMs: Int? = null,
    )

    /** An edit-check loop on one file that folds into one rail row. */
    public data class Run(
        val id: String,
        /** Every tool step of the run in rail order. */
        val stepIds: List<String>,
        val targetPath: String = "",
        /** The file as every row of the turn names it. */
        val targetLabel: String = "",
        /** What the run did: the title of its last edit. */
        val title: String = "",
        val rounds: List<Round> = emptyList(),
    ) {
        val edits: Int get() = rounds.sumOf { it.edits }
    }

    /**
     * The runtime gave the header words of its own (a headline or an activity chip); without them the
     * client names the group by its single call or its thinking, and the time chip alone is no title.
     */
    val namesItsWork: Boolean
        get() = !headlineText.isNullOrBlank() || chips.any { it.key !in TIME_KEYS && !it.isRunningThought }

    /**
     * The headline is always the title; a thought in flight puts its clock right after it instead of
     * replacing it, and the time chip trails only while none runs. The chips line only summarizes rows
     * hidden behind the fold row.
     */
    public fun header(runningThoughtLabel: String?, expanded: Boolean, hasFoldedRows: Boolean): RailHeader {
        val timeChip = chips.firstOrNull { it.key in TIME_KEYS }
        val thoughtRowsShown = expanded && !hasFoldedRows
        val timeText = timeChip?.let { if (thoughtRowsShown && it.key in THOUGHT_TIME_KEYS) null else it.text }
        val activity = chips
            .filter { it.key !in TIME_KEYS && !it.isRunningThought }
            .map { HeaderPart(it.text, it.failed) }
        val clock = runningThoughtLabel
        val trailing = if (clock == null) timeText else null
        val headline = headlineText?.trim() ?: ""
        val showsDiff = RailHeader.showsDiff(expanded, hasFoldedRows)
        return when {
            headline.isNotEmpty() -> RailHeader(
                title = listOf(HeaderPart(headline)) + activity.filter { it.isFailed },
                clock = clock,
                trailing = trailing,
                chipsLine = if (expanded && hasFoldedRows) activity else emptyList(),
                showsDiff = showsDiff,
            )
            activity.isNotEmpty() -> RailHeader(activity, clock, trailing, emptyList(), showsDiff)
            else -> RailHeader(
                title = (clock ?: timeText)?.let { listOf(HeaderPart(it)) } ?: emptyList(),
                clock = null,
                trailing = null,
                chipsLine = emptyList(),
                showsDiff = showsDiff,
            )
        }
    }

    internal companion object {
        const val RUNNING_THOUGHT_KEY = "collapse.thinking"
        val TIME_KEYS = setOf(
            "collapse.worked", "collapse.thought_for", "collapse.thought_for_minutes", "collapse.thought_briefly",
        )

        /** A thought's own duration: once its row is visible, the row says it and the header does not. */
        val THOUGHT_TIME_KEYS = setOf("collapse.thought_for", "collapse.thought_for_minutes", "collapse.thought_briefly")
    }
}

/** What a folding group's header prints: the title, the trailing text beside the diff and the chips line. */
public data class RailHeader(
    val title: List<TurnGroup.HeaderPart>,
    /** A thought in flight: its clock, drawn right after the title. */
    val clock: String? = null,
    val trailing: String?,
    val chipsLine: List<TurnGroup.HeaderPart>,
    /** Whether the header draws the summed diff of its steps beside `trailing`. */
    val showsDiff: Boolean = true,
) {
    public companion object {
        /** Open with every row visible, each row shows its own diff; the header's sum would say it twice. */
        public fun showsDiff(expanded: Boolean, hasFoldedRows: Boolean): Boolean = !expanded || hasFoldedRows
    }
}
