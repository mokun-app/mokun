package app.mokun.companion.chat.rail

import androidx.compose.runtime.Immutable
import app.mokun.client.wire.ChatMessage
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.client.wire.Wire
import app.mokun.kit.rail.StepDetail

/** What a finished tool row opens to: the runtime's read result, a diff, or the verbatim text. */
@Immutable
internal data class StepBody(
    val detail: StepDetail?,
    val diff: String?,
    val output: String?,
    /** The tool message whose full output `fetchMessageDetails` can deliver; null when none. */
    val messageId: String?,
) {
    val isEmpty: Boolean get() = (detail == null || !detail.hasBody) && diff.isNullOrBlank() && output.isNullOrBlank()

    companion object {
        /** Null when the step has nothing to open: a row says its facts once, so it then opens nothing. */
        fun of(step: TurnStepSnapshot, tool: ChatMessage?): StepBody? {
            val detail = tool?.presentation?.detail?.let { Wire.row(StepDetail.serializer(), it) }
            val diff = (step.diff ?: tool?.presentation?.diff)?.takeIf { it.isNotBlank() }
            val output = if (detail?.output == null && detail?.hasFailure != true) tool?.text?.takeIf { it.isNotBlank() } else null
            return StepBody(detail, diff, output, tool?.id).takeUnless { it.isEmpty }
        }
    }
}

/** One line of a unified diff, classified by its first character alone. */
internal enum class DiffKind { Added, Removed, Hunk, Context }

internal data class DiffLine(val kind: DiffKind, val text: String)

internal object DiffLines {
    fun of(diff: String): List<DiffLine> = diff.lines().filterNot { it.startsWith("---") || it.startsWith("+++") }.map { line ->
        when {
            line.startsWith("@@") -> DiffLine(DiffKind.Hunk, line)
            line.startsWith("+") -> DiffLine(DiffKind.Added, line.drop(1))
            line.startsWith("-") -> DiffLine(DiffKind.Removed, line.drop(1))
            else -> DiffLine(DiffKind.Context, line.removePrefix(" "))
        }
    }
}
