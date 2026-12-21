package app.mokun.kit.rail

/** Adjacent-thinking merge and tool-title parsing for the turn rail. */
public object TurnStepCoalesce {
    public fun coalesceThinking(steps: List<RailStep>): List<RailStep> {
        val merged = ArrayList<RailStep>()
        for (step in steps) {
            val last = merged.lastOrNull()
            if (step.kind != RailStep.Kind.THINKING || last == null || last.kind != RailStep.Kind.THINKING) {
                merged.add(step)
                continue
            }
            val duration = (last.thinkingDurationMs ?: 0L) + (step.thinkingDurationMs ?: 0L)
            merged[merged.size - 1] = last.copy(
                phase = if (last.phase == RailStep.Phase.RUNNING || step.phase == RailStep.Phase.RUNNING) {
                    RailStep.Phase.RUNNING
                } else {
                    step.phase
                },
                title = step.title.ifEmpty { last.title },
                summary = step.summary.ifEmpty { last.summary },
                subtitle = step.subtitle ?: last.subtitle,
                icon = step.icon,
                reasoning = joinReasoning(last.reasoning, step.reasoning),
                toolCallId = null,
                toolName = null,
                argsPreview = null,
                startedAt = last.startedAt ?: step.startedAt,
                completedAt = step.completedAt ?: last.completedAt,
                thinkingDurationMs = if (duration > 0) duration else null,
            )
        }
        return merged
    }

    /** A growing thought keeps its longest text; unrelated ones are joined by a blank line. */
    private fun joinReasoning(first: String?, second: String?): String? {
        val a = first ?: ""
        val b = second ?: ""
        return when {
            a.isEmpty() -> b.ifEmpty { null }
            b.isEmpty() || a.startsWith(b) -> a
            b.startsWith(a) -> b
            else -> "$a\n\n$b"
        }
    }

    /**
     * "Searched web (3)" gives "Searched web". A title that reads as its base repeated N times in the
     * UI language gives the base too: [repeatedTitle] is that language's template, and the title must
     * round-trip through it, so a comma that is only part of a name stays.
     */
    public fun toolTitleBase(title: String, repeatedTitle: ((String, Int) -> String)? = null): String {
        val open = title.lastIndexOf('(')
        if (title.endsWith(")") && open >= 0) {
            val digits = title.substring(open + 1, title.length - 1)
            val stripped = digits.isNotEmpty() && digits.all { it in '0'..'9' }
            return (if (stripped) title.substring(0, open) else title).trim()
        }
        val repeated = repeatedTitle?.let { repeatedBase(title, it) }
        return repeated ?: title.trim()
    }

    private val commas = setOf(','.code, 0x3001, 0xFF0C)

    private fun repeatedBase(title: String, repeatedTitle: (String, Int) -> String): String? {
        val points = title.codePoints().toArray()
        val isDigit = { cp: Int -> Character.getType(cp) == Character.DECIMAL_DIGIT_NUMBER.toInt() }
        val lastDigit = points.indexOfLast(isDigit)
        if (lastDigit < 0) return null
        var first = lastDigit
        while (first > 0 && isDigit(points[first - 1])) first--
        val digits = String(points, first, lastDigit - first + 1)
        val count = digits.takeIf { d -> d.all { it in '0'..'9' } }?.toIntOrNull() ?: return null
        val comma = points.take(first).indexOfLast { it in commas }
        if (first == 0 || comma < 0) return null
        val base = String(points, 0, comma).trim()
        return base.takeIf { repeatedTitle(base, count) == title }
    }
}
