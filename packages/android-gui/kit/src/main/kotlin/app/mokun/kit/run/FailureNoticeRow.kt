package app.mokun.kit.run

/** A transcript row that reports a failure, with the finished title, summary and icon the runtime put on it. */
public data class FailureNoticeRow(val text: String?, val title: String?, val summary: String?, val icon: String?) {
    public companion object {
        /** `NoticeKind` values (runtime `contracts/notice-types.ts`) that report a failure. */
        private val kinds = setOf("run_failed", "start_failed", "compaction_failed", "mcp_prompt_failed")

        /** Null for every other row. */
        public fun of(noticeKind: String?, text: String?, title: String?, summary: String?, icon: String?): FailureNoticeRow? =
            if (noticeKind in kinds) FailureNoticeRow(text, title, summary, icon) else null

        /** The newest failure row after the last user message. */
        public fun <M> ofTurn(messages: List<M>, isUser: (M) -> Boolean, row: (M) -> FailureNoticeRow?): FailureNoticeRow? =
            messages.drop(messages.indexOfLast(isUser).coerceAtLeast(0)).asReversed().firstNotNullOfOrNull(row)
    }
}
