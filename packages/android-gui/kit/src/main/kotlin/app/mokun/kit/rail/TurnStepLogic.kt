package app.mokun.kit.rail

/** Per-file diff numbers of a turn. */
public data class FileChange(val path: String, val displayName: String, val additions: Int, val deletions: Int)

public data class DiffTotal(val additions: Int, val deletions: Int)

/** Pure rules over a turn's steps: icons by tool name, live versus history, the live reasoning, diffs. */
public object TurnStepLogic {
    private val writes = setOf("workspace_write", "workspace_create", "workspace_edit", "workspace_replace", "workspace_append")
    private val reads = setOf("workspace_read", "workspace_pwd", "workspace_ls")
    private val documents = setOf("create_document", "create_spreadsheet", "create_presentation")

    public fun iconForToolName(toolName: String?): RailStep.Icon {
        val name = toolName?.lowercase() ?: ""
        return when {
            name in reads -> RailStep.Icon.READ
            name in writes -> RailStep.Icon.WRITE
            name.startsWith("shell_") -> RailStep.Icon.TERMINAL
            name == "web_search" || name == "deep_research" -> RailStep.Icon.SEARCH
            name == "web_fetch" || name == "web_collect" || name == "download_file" -> RailStep.Icon.WEB
            name.startsWith("git") -> RailStep.Icon.GIT
            name in documents -> RailStep.Icon.DOCUMENT
            name.contains("playwright") || name.contains("browser") -> RailStep.Icon.BROWSER
            name == "recall_memories" || name == "extract_memory" -> RailStep.Icon.MEMORY
            name.startsWith("mcp") -> RailStep.Icon.MCP
            else -> RailStep.Icon.TOOL
        }
    }

    /** A running tool owns the spinner; a running thought only shows while no tool runs. */
    public fun liveRunning(steps: List<RailStep>): List<RailStep> {
        val toolOwnsSpinner = steps.any { it.kind == RailStep.Kind.TOOL && it.inFlight }
        return steps.filter {
            (it.kind == RailStep.Kind.TOOL || it.kind == RailStep.Kind.THINKING) && it.inFlight &&
                !(toolOwnsSpinner && it.kind == RailStep.Kind.THINKING)
        }
    }

    public fun collapsedHistory(steps: List<RailStep>): List<RailStep> =
        steps.filterNot { (it.kind == RailStep.Kind.TOOL || it.kind == RailStep.Kind.THINKING) && it.inFlight }

    /** Reasoning as it may be shown: trimmed, and never a structured envelope. */
    public fun displayableReasoning(text: String?): String {
        val trimmed = (text ?: "").trim()
        return if (trimmed.startsWith("{") || trimmed.startsWith("[")) "" else trimmed
    }

    /** The cumulative live reasoning laid onto the latest thinking step; finished thoughts keep a longer text. */
    public fun overlayLiveReasoning(steps: List<RailStep>, streaming: String?): List<RailStep> {
        val body = displayableReasoning(streaming)
        if (body.isEmpty()) return steps
        val index = steps.indexOfLast { it.kind == RailStep.Kind.THINKING }
        if (index < 0) return steps
        val current = steps[index]
        val currentBody = displayableReasoning(current.reasoning)
        if (currentBody == body) return steps
        if (!current.inFlight && body.codePointCount(0, body.length) < currentBody.codePointCount(0, currentBody.length)) {
            return steps
        }
        return steps.mapIndexed { i, step -> if (i == index) step.copy(reasoning = body) else step }
    }

    public fun diffTotal(steps: List<RailStep>): DiffTotal {
        val eligible = steps.filter { it.countsInDiff == true }
        return DiffTotal(eligible.sumOf { it.additions ?: 0 }, eligible.sumOf { it.deletions ?: 0 })
    }

    /** The files a turn changed, in order of first appearance; null when none can be named. */
    public fun filesChanged(steps: List<RailStep>): List<FileChange>? {
        val byPath = LinkedHashMap<String, IntArray>()
        for (step in steps) {
            if (step.countsInDiff != true) continue
            val path = (step.targetPath ?: step.subtitle)?.trim().orEmpty()
            if (path.isEmpty()) continue
            val sums = byPath.getOrPut(path) { IntArray(2) }
            sums[0] += step.additions ?: 0
            sums[1] += step.deletions ?: 0
        }
        if (byPath.isEmpty()) return null
        return byPath.map { (path, sums) -> FileChange(path, lastPathComponent(path), sums[0], sums[1]) }
    }

    private fun lastPathComponent(path: String): String {
        val trimmed = path.trimEnd('/')
        return if (trimmed.isEmpty()) path.take(1) else trimmed.substringAfterLast('/')
    }

    /** The runtime's own one-liner of a finished row: subtitle, then summary; never a command or a dump. */
    public fun finishedDetail(title: String, subtitle: String?, summary: String?): String? {
        val trimmedTitle = title.trim()
        return listOf(subtitle, summary).asSequence()
            .mapNotNull { it?.trim() }
            .firstOrNull {
                it.isNotEmpty() && it != trimmedTitle && !it.startsWith("$") && !TechnicalDump.looksLikeTechnicalDump(it)
            }
    }
}
