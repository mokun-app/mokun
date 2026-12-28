package app.mokun.companion.chat.rail

import androidx.compose.runtime.Immutable
import app.mokun.client.wire.ChatMessage
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.client.wire.Wire
import app.mokun.kit.rail.StepDetail

/** What a finished tool row opens to: the result as the runtime read it, or a diff. Raw tool text is written for the model and never shown. */
@Immutable
internal data class StepBody(
    val detail: StepDetail?,
    val diff: String?,
    /** The tool message whose full output `fetchMessageDetails` can deliver; null when none. */
    val messageId: String?,
) {
    val isEmpty: Boolean get() = (detail == null || !detail.hasBody) && diff.isNullOrBlank()

    companion object {
        /** Null when the step has nothing to open: a row says its facts once, so it then opens nothing. */
        fun of(step: TurnStepSnapshot, tool: ChatMessage?): StepBody? {
            val detail = tool?.presentation?.detail?.let { Wire.row(StepDetail.serializer(), it) }
            val diff = (step.diff ?: tool?.presentation?.diff)?.takeIf { it.isNotBlank() }
            return StepBody(detail, diff, tool?.id).takeUnless { it.isEmpty }
        }
    }
}

/** One line of a unified diff, classified by its first character alone. */
internal enum class DiffKind { Added, Removed, Hunk, Context }

internal data class DiffLine(val kind: DiffKind, val text: String)

/** A file header is `--- x`, `+++ y`, `@@`: a changed line that merely starts with those signs is kept. */
private fun startsFile(lines: List<String>, at: Int): Boolean =
    lines[at].startsWith("--- ") && lines.getOrNull(at + 1)?.startsWith("+++ ") == true && lines.getOrNull(at + 2)?.startsWith("@@") == true

private fun headerPath(line: String): String = line.drop(4).substringBefore('\t').trim()

/** One file's part of a joined unified diff; [path] is null for a diff without a file header. */
@Immutable
internal data class FileDiff(val path: String?, val diff: String) {
    val additions: Int get() = DiffLines.of(diff).count { it.kind == DiffKind.Added }
    val deletions: Int get() = DiffLines.of(diff).count { it.kind == DiffKind.Removed }

    /** The runtime capped this file's diff and closed it with a note, so its lines no longer add up to the change. */
    val isCut: Boolean get() = diff.lineSequence().any { it.startsWith("…") }

    companion object {
        fun split(diff: String): List<FileDiff> {
            val lines = diff.lines()
            val starts = lines.indices.filter { startsFile(lines, it) }
            val bounds = (listOf(0) + starts + lines.size).distinct()
            return bounds.zipWithNext().mapNotNull { (from, to) ->
                val body = lines.subList(from, to).joinToString("\n").trimEnd()
                if (body.isBlank()) return@mapNotNull null
                val path = if (from in starts) headerPath(lines[from + 1]).takeUnless { it == "/dev/null" } ?: headerPath(lines[from]) else null
                FileDiff(path, body)
            }
        }
    }
}

internal object DiffLines {
    fun of(diff: String): List<DiffLine> {
        val all = diff.lines()
        val headers = all.indices.filter { startsFile(all, it) }.flatMapTo(HashSet()) { listOf(it, it + 1) }
        return classify(all.filterIndexed { index, _ -> index !in headers })
    }

    private fun classify(lines: List<String>): List<DiffLine> = lines.map { line ->
        when {
            line.startsWith("@@") -> DiffLine(DiffKind.Hunk, line)
            line.startsWith("+") -> DiffLine(DiffKind.Added, line.drop(1))
            line.startsWith("-") -> DiffLine(DiffKind.Removed, line.drop(1))
            else -> DiffLine(DiffKind.Context, line.removePrefix(" "))
        }
    }
}
