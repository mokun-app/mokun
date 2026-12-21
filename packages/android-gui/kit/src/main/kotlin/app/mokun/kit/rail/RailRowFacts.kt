package app.mokun.kit.rail

/** What one collapsed tool-rail row prints besides its title: a row says each fact once. */
public data class RailRowFacts(
    val detail: String?,
    val programs: List<String>,
    val morePrograms: Int,
    val outcome: String?,
) {
    public companion object {
        public const val MAX_PROGRAMS: Int = 3

        public fun resolve(
            title: String,
            detail: String?,
            programs: List<String>,
            outcome: String?,
            running: Boolean,
            failed: Boolean,
            merged: Boolean,
            maxPrograms: Int = MAX_PROGRAMS,
        ): RailRowFacts {
            val titleKey = normalized(title)
            val detailText = detail ?: ""
            val keptDetail =
                if (normalized(detailText).isEmpty() || titleKey.contains(normalized(detailText))) null
                else detailText.trim()
            val detailKey = keptDetail?.let(::normalized) ?: ""

            val words = wordSet(titleKey).toMutableSet().apply { addAll(wordSet(detailKey)) }
            val seen = mutableSetOf<String>()
            val distinct = mutableListOf<String>()
            for (program in programs) {
                val trimmed = program.trim()
                val key = normalized(trimmed)
                if (key.isEmpty() || key in words || !seen.add(key)) continue
                distinct.add(trimmed)
            }

            val outcomeText = outcome?.trim() ?: ""
            val keptOutcome =
                if (!running && !failed && !merged && outcomeText.isNotEmpty()) {
                    val key = normalized(outcomeText)
                    if (!titleKey.contains(key) && !detailKey.contains(key)) outcomeText else null
                } else null
            return RailRowFacts(
                detail = keptDetail,
                programs = distinct.take(maxPrograms),
                morePrograms = maxOf(0, distinct.size - maxPrograms),
                outcome = keptOutcome,
            )
        }

        /** Case-insensitive, whitespace-collapsed. */
        private fun normalized(text: String): String =
            text.lowercase().split(Regex("\\s+")).filter { it.isNotEmpty() }.joinToString(" ")

        /** Maximal runs of letters, digits, `.`, `_` and `-`. */
        private fun wordSet(text: String): List<String> =
            text.split(Regex("[^\\p{L}\\p{N}._-]")).filter { it.isNotEmpty() }
    }
}
