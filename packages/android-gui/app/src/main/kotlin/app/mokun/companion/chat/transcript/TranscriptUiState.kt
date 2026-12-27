package app.mokun.companion.chat.transcript

import androidx.compose.runtime.Immutable
import app.mokun.client.wire.ChatMessage
import app.mokun.client.wire.TurnFilesChangedSummary
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.companion.chat.rail.LivePlanItem
import app.mokun.companion.chat.rail.LiveStatus
import app.mokun.kit.rail.TurnGroup
import app.mokun.kit.run.GenerationNotice

/** One turn's rail: its steps, the runtime's groups over them and the files it changed. */
@Immutable
internal data class TurnUi(
    val turnId: String?,
    val steps: List<TurnStepSnapshot>,
    val groups: List<TurnGroup>,
    val filesChanged: TurnFilesChangedSummary?,
    /** The wire shipped thoughts cut short; the sheet asks for the whole steps when it opens. */
    val bodiesDeferred: Boolean,
)

/** What the running turn shows: its rail so far, what it waits for and the answer being written. */
@Immutable
internal data class LiveUi(
    val turn: TurnUi?,
    val status: LiveStatus,
    val plan: LivePlanItem?,
    val streamingText: String,
)

/** The tool-result messages of the chat by call id; a step's body lives on its message. */
@Immutable
internal class ToolIndex(private val byCallId: Map<String, ChatMessage>) {
    operator fun get(step: TurnStepSnapshot): ChatMessage? = step.toolCallId?.let(byCallId::get)

    companion object {
        val Empty = ToolIndex(emptyMap())

        fun of(messages: List<ChatMessage>): ToolIndex =
            ToolIndex(messages.filter { !it.isControlRow && !it.toolCallId.isNullOrEmpty() }.associateBy { it.toolCallId!! })
    }
}

@Immutable
internal sealed interface RowUi {
    val key: String

    @Immutable
    data class Msg(
        override val key: String,
        val message: ChatMessage,
        val turn: TurnUi?,
        /** The checkpoint run a file of this turn can be undone against; null when none. */
        val revertRunId: String?,
        /** The newest plan card, answerable while the chat is in plan mode. */
        val isPlanCard: Boolean,
        /** "Conversation · N min." above the first message of a spoken conversation. */
        val talkMinutes: Int?,
        /** The user message an assistant answer replies to, for "Regenerate". */
        val repliesTo: String?,
    ) : RowUi

    @Immutable
    data class Live(override val key: String, val live: LiveUi) : RowUi
}

@Immutable
internal data class TranscriptUiState(
    val sessionId: String?,
    val rows: List<RowUi>,
    val tools: ToolIndex,
    val answering: Boolean,
    val notice: GenerationNotice?,
    val canResume: Boolean,
    val isEmpty: Boolean,
) {
    companion object {
        val Initial = TranscriptUiState(null, emptyList(), ToolIndex.Empty, false, null, false, true)
    }
}
