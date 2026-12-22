package app.mokun.companion.chat.transcript

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import app.mokun.client.wire.TurnFilesChangedFile
import app.mokun.companion.chat.markdown.MarkdownEnv
import app.mokun.companion.chat.markdown.MarkdownView
import app.mokun.companion.chat.rail.FinishedActivityLine
import app.mokun.companion.chat.rail.LiveActivityLine
import app.mokun.companion.chat.rail.TurnActivitySummary
import app.mokun.design.tokens.Space

/** What a row asks of the list: the shared pieces, so a row is a function of its data alone. */
internal class RowContext(
    val env: MarkdownEnv,
    val callbacks: TranscriptCallbacks,
    val actions: RowActions,
    val fullTexts: Map<String, FullText>,
    val generating: Boolean,
    val tools: ToolIndex,
    val loadFull: (String) -> Unit,
    val openSteps: (rowKey: String) -> Unit,
    val revert: (runId: String, TurnFilesChangedFile) -> Unit,
    val nowMs: () -> Long,
)

@Composable
internal fun TranscriptRowView(row: RowUi, ctx: RowContext) {
    when (row) {
        is RowUi.Live -> LiveRowView(row, ctx)
        is RowUi.Msg -> MessageRowView(row, ctx)
    }
}

@Composable
private fun MessageRowView(row: RowUi.Msg, ctx: RowContext) {
    val message = row.message
    Column(Modifier.fillMaxWidth().testTag("row-${row.key}"), verticalArrangement = Arrangement.spacedBy(Space.s8)) {
        row.talkMinutes?.let { TalkDivider(it) }
        val full = ctx.fullTexts[message.id]
        when {
            message.role == "system" && message.compaction != null -> CompactionRow(message.text.orEmpty(), message.compaction!!)
            message.emailDraft != null -> EmailDraftCard(message, ctx.callbacks.onOpenMail)
            message.role == "user" -> UserMessage(message, full, ctx.generating, ctx.actions) { ctx.loadFull(message.id) }
            else -> AssistantMessage(row, full, ctx)
        }
    }
}

@Composable
private fun AssistantMessage(row: RowUi.Msg, full: FullText?, ctx: RowContext) {
    val message = row.message
    val turn = row.turn
    val summary = remember(turn) { turn?.let { TurnActivitySummary.of(it.steps, it.groups, ctx.nowMs()) } }
    if (turn != null && summary != null) FinishedActivityLine(turn, summary, ctx.tools, onOpen = { ctx.openSteps(row.key) })
    AssistantText(message, full, ctx.env, ctx.generating, ctx.actions) { ctx.loadFull(message.id) }
    message.openWorkCard?.let { OpenWorkCard(it) }
    if (message.text.orEmpty().isNotEmpty()) AnswerActions(message, ctx.generating, ctx.actions)
    turn?.filesChanged?.takeIf { it.files.isNotEmpty() }?.let { files ->
        val runId = row.revertRunId
        FilesChangedCard(files, ctx.callbacks.onOpenFile, if (runId != null && !ctx.generating) ({ file -> ctx.revert(runId, file) }) else null)
    }
    if (row.isPlanCard) ctx.callbacks.planCard?.invoke(message)
}

/** The answer being written: the running turn's line, then the words so far. */
@Composable
private fun LiveRowView(row: RowUi.Live, ctx: RowContext) {
    Column(Modifier.fillMaxWidth().testTag("row-live"), verticalArrangement = Arrangement.spacedBy(Space.s8)) {
        LiveActivityLine(row.live, onOpen = { ctx.openSteps(row.key) })
        if (row.live.streamingText.isNotEmpty()) MarkdownView(row.live.streamingText, ctx.env)
    }
}
