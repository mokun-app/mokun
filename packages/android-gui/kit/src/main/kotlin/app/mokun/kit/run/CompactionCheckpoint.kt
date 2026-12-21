package app.mokun.kit.run

import kotlinx.serialization.Serializable

/** One section of the digest card a completed checkpoint carries: a heading (maybe empty) and its items. */
@Serializable
public data class CompactionDigestSection(val heading: String, val items: List<String>, val code: Boolean = false)

/** The record a `context_compacted` transcript row carries, updated in place by the runtime. */
@Serializable
public data class CompactionCheckpoint(
    /** `running` | `completed` | `failed` */
    val status: String,
    /** `auto` | `manual` | `overflow` */
    val trigger: String,
    /** The bridge text the model continued from; absent while running or failed. */
    val summary: String? = null,
    val digest: List<CompactionDigestSection>? = null,
)

/** What a compaction divider offers for its checkpoint state. */
public data class CompactionDividerDisplay(
    val isRunning: Boolean,
    val isFailed: Boolean,
    /** The digest card's sections of a completed checkpoint, empty sections dropped. */
    val sections: List<CompactionDigestSection>,
    /** The bridge text, shown as plain text only when the runtime sent no digest. */
    val summary: String?,
) {
    val isExpandable: Boolean get() = sections.isNotEmpty() || summary != null

    public companion object {
        public fun of(checkpoint: CompactionCheckpoint): CompactionDividerDisplay {
            val completed = checkpoint.status == "completed"
            val sections = if (completed) checkpoint.digest.orEmpty().filter { it.items.isNotEmpty() } else emptyList()
            val summary = checkpoint.summary?.trim()
            return CompactionDividerDisplay(
                isRunning = checkpoint.status == "running",
                isFailed = checkpoint.status == "failed",
                sections = sections,
                summary = if (completed && sections.isEmpty() && !summary.isNullOrEmpty()) summary else null,
            )
        }
    }
}
