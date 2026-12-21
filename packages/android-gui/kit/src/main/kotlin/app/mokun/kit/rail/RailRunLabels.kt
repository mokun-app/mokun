package app.mokun.kit.rail

/** One counted fact of a run round: [key] names the phrase, the client words it. */
public data class RoundFact(val key: String, val count: Int)

/** The chrome facts of a run row and its rounds, as keys and counts. */
public object RailRunLabels {
    public const val EDITS: String = "edits"
    public const val SEARCHES: String = "searches"
    public const val CHECKED_IN_BROWSER: String = "checkedInBrowser"
    public const val CHECKED: String = "checked"

    /** What a round did besides its thoughts and its check. */
    public fun roundFacts(edits: Int, lookups: Int): List<RoundFact> = buildList {
        if (edits > 0) add(RoundFact(EDITS, edits))
        if (lookups > 0) add(RoundFact(SEARCHES, lookups))
    }

    /** A checked round names its check in the browser when one of its steps used it. */
    public fun checkKey(steps: List<RailStep>): String =
        if (steps.any { it.icon == RailStep.Icon.BROWSER }) CHECKED_IN_BROWSER else CHECKED
}
