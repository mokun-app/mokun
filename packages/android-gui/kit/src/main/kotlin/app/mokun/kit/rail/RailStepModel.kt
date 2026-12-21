package app.mokun.kit.rail

/** One step of a turn's rail as the host sends it; times are milliseconds since the epoch. */
public data class RailStep(
    val id: String,
    val kind: Kind,
    val phase: Phase,
    val title: String = "",
    val summary: String = "",
    val subtitle: String? = null,
    val icon: Icon = Icon.TOOL,
    val reasoning: String? = null,
    val toolCallId: String? = null,
    val toolName: String? = null,
    val argsPreview: String? = null,
    val targetPath: String? = null,
    val startedAt: Double? = null,
    val completedAt: Double? = null,
    val thinkingDurationMs: Long? = null,
    val additions: Int? = null,
    val deletions: Int? = null,
    val subAgentId: String? = null,
    /** Whether `additions` / `deletions` belong in a diff total; the runtime decides, never the client. */
    val countsInDiff: Boolean? = null,
    /** `answer` steps: the transcript message whose prose the rail paints. */
    val messageId: String? = null,
) {
    public enum class Kind { THINKING, TOOL, ANSWER }

    public enum class Phase { PENDING, RUNNING, COMPLETED, FAILED, CANCELLED }

    public enum class Icon { READ, WRITE, TERMINAL, WEB, SEARCH, GIT, DOCUMENT, BROWSER, MEMORY, MCP, IMAGE, TOOL }

    /** Still in flight. */
    val inFlight: Boolean get() = phase == Phase.RUNNING || phase == Phase.PENDING
}
