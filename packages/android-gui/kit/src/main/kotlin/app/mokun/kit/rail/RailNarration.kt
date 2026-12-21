package app.mokun.kit.rail

/**
 * Mid-turn prose that the turn's rail already paints. The runtime puts the prose of an assistant row
 * into its turn's rail as an answer step that names the row, so drawing the row too shows the same
 * sentence twice. The row that carries the rail is never hidden: hiding it would hide the whole turn.
 */
public object RailNarration {
    /** A transcript row: its id and the answer steps of the rail it carries, null when it carries none. */
    public data class Row(val id: String, val rail: List<RailStep>? = null)

    public fun coveredIds(rows: List<Row>, liveSteps: List<RailStep>): Set<String> {
        val painted = paintedIds(liveSteps) + rows.flatMap { paintedIds(it.rail.orEmpty()) }
        return painted - rows.filter { it.rail != null }.map { it.id }.toSet()
    }

    /** The rail steps a row draws above its own text: its own answer step is the text itself. */
    public fun railSteps(steps: List<RailStep>, ownId: String): List<RailStep> =
        steps.filter { it.kind != RailStep.Kind.ANSWER || it.messageId != ownId }

    private fun paintedIds(steps: List<RailStep>): Set<String> =
        steps.mapNotNull { if (it.kind == RailStep.Kind.ANSWER) it.messageId else null }.toSet()
}
