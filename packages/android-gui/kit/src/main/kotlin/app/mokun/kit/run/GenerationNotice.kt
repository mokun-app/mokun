package app.mokun.kit.run

/**
 * Why the last run failed or stopped, from the failure row of the turn or the broadcast phase and notice.
 * The runtime finishes a failure's title and summary on its row; [of] splits a `Title: detail` scalar
 * (`contracts/run-presentation.json`) and never re-derives a cause from a raw body.
 */
public data class GenerationNotice(
    val kind: Kind,
    val title: String?,
    val detail: String?,
    /** The failure row's icon: `alert`, `offline` or `unloaded`. */
    val icon: String? = null,
) {
    public enum class Kind { FAILED, STOPPED }

    /** True when [title] is absent and the client shows its own stock title for [kind]. */
    val usesStockTitle: Boolean get() = title == null

    public companion object {
        /** Bounds of a title in Latin-letter units: shorter is an interjection, longer a sentence. */
        public const val MIN_TITLE_WIDTH: Int = 4
        public const val MAX_TITLE_WIDTH: Int = 48

        private val errorPrefix = Regex("^Error:\\s*", RegexOption.IGNORE_CASE)

        /**
         * What a client shows: a failed run reads its row's title, summary and icon as they are, and without
         * them the row's text or else the notice, unsplit. A stopped run reads its notice.
         */
        public fun live(phase: String?, notice: String?, generating: Boolean, row: FailureNoticeRow?): GenerationNotice? {
            val scalar = of(phase, notice, generating) ?: return null
            if (scalar.kind != Kind.FAILED) return scalar
            val title = row?.title
            if (!title.isNullOrEmpty()) return GenerationNotice(Kind.FAILED, title, row.summary?.takeIf { it.isNotEmpty() }, row.icon)
            val text = listOfNotNull(row?.text, notice).map { it.trim() }.firstOrNull { it.isNotEmpty() }
            return GenerationNotice(Kind.FAILED, text, null)
        }

        /** Null unless the run is idle in the failed or stopped phase. */
        public fun of(phase: String?, notice: String?, generating: Boolean): GenerationNotice? {
            if (generating) return null
            val kind = when (phase) {
                "failed" -> Kind.FAILED
                "stopped" -> Kind.STOPPED
                else -> return null
            }
            val text = (notice ?: "").trim().replaceFirst(errorPrefix, "")
            if (text.isEmpty()) return GenerationNotice(kind, null, null)
            splitTitle(text)?.let { (title, detail) -> return GenerationNotice(kind, title, detail) }
            // A short stop notice is its own title, in whatever language the runtime wrote it.
            if (kind == Kind.STOPPED && displayWidth(text) <= MAX_TITLE_WIDTH) return GenerationNotice(kind, text, null)
            return GenerationNotice(kind, null, text)
        }

        /** `Title: detail` when the title is short prose, not a URL or a JSON dump; full-width colons count. */
        public fun splitTitle(text: String): Pair<String, String>? {
            if (text.contains('{') && (text.contains('"') || text.contains('\''))) return null
            val ascii = text.indexOf(": ").takeIf { it >= 0 }?.let { it to 2 }
            val wide = text.indexOf('：').takeIf { it >= 0 }?.let { it to 1 }
            val (at, length) = listOfNotNull(ascii, wide).minByOrNull { it.first } ?: return null
            val title = text.substring(0, at).trim()
            val detail = text.substring(at + length).trim()
            val fits = displayWidth(title) in MIN_TITLE_WIDTH..MAX_TITLE_WIDTH
            return if (fits && !title.contains("://") && detail.isNotEmpty() && !title.contains('\n')) title to detail else null
        }

        /** Width in Latin-letter units: an ideograph, kana, hangul or full-width form counts two. */
        public fun displayWidth(text: String): Int = text.codePoints().toArray().sumOf { cp ->
            val wide = Character.isIdeographic(cp) || cp in 0x3040..0x30FF || cp in 0xAC00..0xD7AF || cp in 0xFF01..0xFF60
            if (wide) 2 else 1
        }
    }
}
