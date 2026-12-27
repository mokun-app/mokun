package app.mokun.kit.rail

import kotlinx.serialization.Serializable

/** One labelled fact of a tool result, already in the UI language. */
@Serializable
public data class StepDetailFact(val label: String, val value: String)

/** One verified check of a result; failed ones come first. */
@Serializable
public data class StepDetailCheck(
    val label: String,
    val passed: Boolean,
    /** The label is a selector or expression, drawn monospaced. */
    val code: Boolean? = null,
    /** Why a failed check failed, one line. */
    val note: String? = null,
)

/** One record of a listed result: its name and a few readable values. */
@Serializable
public data class StepDetailRecord(
    val title: String,
    val fields: List<StepDetailFact>? = null,
    /** The page this record opens: its title is a link, `site` (its host) sits quietly after it. */
    val url: String? = null,
    val site: String? = null,
    /** A short excerpt of the page. */
    val snippet: String? = null,
)

/** A result that lists records, read for people; `rawLabel` reveals the verbatim output. */
@Serializable
public data class StepDetailList(
    val records: List<StepDetailRecord>,
    val moreLabel: String? = null,
    val rawLabel: String,
)

/** Verbatim output cut to a preview. */
@Serializable
public data class StepDetailOutput(
    val preview: String,
    val truncated: Boolean,
    val command: String? = null,
    val exitCode: Int? = null,
    /** Set when the output is verbatim data behind a control of its own, with or without a list. */
    val rawLabel: String? = null,
)

/** What a finished tool row shows when it opens. */
@Serializable
public data class StepDetail(
    val facts: List<StepDetailFact>? = null,
    val checks: List<StepDetailCheck>? = null,
    val list: StepDetailList? = null,
    val output: StepDetailOutput? = null,
    val failure: String? = null,
    val failureTruncated: Boolean? = null,
    val images: List<String>? = null,
) {
    /** The blocks a client draws, in the order it draws them: the failure comes first. */
    public enum class Block { FAILURE, FACTS, CHECKS, LIST, OUTPUT, IMAGES }

    val hasFacts: Boolean get() = !facts.isNullOrEmpty()
    val hasChecks: Boolean get() = !checks.isNullOrEmpty()
    val hasFailure: Boolean get() = !failure.isNullOrEmpty()
    val hasBody: Boolean get() = blocks.isNotEmpty()

    val blocks: List<Block>
        get() = listOfNotNull(
            Block.FAILURE.takeIf { hasFailure },
            Block.FACTS.takeIf { hasFacts },
            Block.CHECKS.takeIf { hasChecks },
            Block.LIST.takeIf { list != null },
            Block.OUTPUT.takeIf { output != null },
            Block.IMAGES.takeIf { !images.isNullOrEmpty() },
        )

    /** The raw control's label when the output sits behind it; null when it is shown directly or absent. */
    val rawControlLabel: String?
        get() = StepDetailRawControl.label(
            hasOutput = output != null,
            hasList = list != null,
            outputRawLabel = output?.rawLabel,
            listRawLabel = list?.rawLabel,
        )

    /** An output with no raw control is what a program printed or a text read: shown as is. */
    val showsOutputDirectly: Boolean get() = output != null && rawControlLabel == null

    /**
     * The failure's own first line: the row says what really went wrong, not a stock sentence. A run
     * whose failed check says why carries no failure text: that check's reason is the line, after its
     * label unless the label is code.
     */
    val failureHeadline: String?
        get() {
            val line = failure?.lineSequence()?.firstOrNull()?.trim()
            if (!line.isNullOrEmpty()) return line
            val check = checks?.firstOrNull { !it.passed && !it.note.isNullOrEmpty() } ?: return null
            val note = check.note ?: return null
            return if (check.code == true) note else "${check.label}: $note"
        }
}

/** The raw-output control of an opened tool row: the output sits behind it iff the detail has a list or the output carries its own label. */
public object StepDetailRawControl {
    public fun label(hasOutput: Boolean, hasList: Boolean, outputRawLabel: String?, listRawLabel: String?): String? {
        if (!hasOutput || !(hasList || outputRawLabel != null)) return null
        return outputRawLabel ?: listRawLabel
    }
}
