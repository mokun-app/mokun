package app.mokun.companion.chat.transcript

import kotlinx.coroutines.flow.combine
import androidx.compose.runtime.Immutable
import app.mokun.client.state.StateStore
import app.mokun.client.wire.CompanionState
import app.mokun.client.wire.TurnStepSnapshot
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** A message's whole text, as far as it was asked for. */
@Immutable
internal sealed interface FullText {
    data object Loading : FullText

    data class Loaded(val text: String) : FullText

    data object Failed : FullText
}

/** What an action on a row answered, for the one-line notice under the transcript. */
internal enum class ActionOutcome { RewindRefused, RevertRefused, RegenerateRefused, TextUnavailable }

/**
 * The transcript's state holder: turns the state stream into immutable [TranscriptUiState], and owns the
 * reads and actions a row asks for. The screen only draws what this holds.
 */
internal class TranscriptModel(
    store: StateStore,
    private val data: TranscriptData,
    /** The chat on screen; the stream follows the computer's focus, so another chat's state draws nothing here. */
    private val chatId: String?,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate),
    /** The phone's copy of the chat, drawn until the computer's own state of it is there. */
    private val kept: suspend (String) -> CompanionState? = { null },
) {
    private val copy = MutableStateFlow<CompanionState?>(null)

    /**
     * The last state the computer sent of this chat. The stream follows the computer's focus, which another
     * phone can move away; what was on screen stays, as settled text since it is no longer updated.
     */
    private var last: CompanionState? = null

    val ui: StateFlow<TranscriptUiState> = combine(store.state, copy, ::rowsOf)
        .stateIn(scope, SharingStarted.Eagerly, rowsOf(store.current(), null))

    init {
        if (chatId != null && store.sessionId != chatId) scope.launch { copy.value = kept(chatId) }
    }

    private fun rowsOf(state: CompanionState, copy: CompanionState?): TranscriptUiState {
        if (chatId == null) return TranscriptBuilder.build(CompanionState())
        val live = state.takeIf { it.sessionId == chatId }
        val shown = live?.also { last = it } ?: last?.settled() ?: copy?.takeIf { it.sessionId == chatId }
        return TranscriptBuilder.build(shown ?: CompanionState())
    }

    private fun CompanionState.settled(): CompanionState = this.copy(
        generating = false,
        liveTurnPresentation = null,
        generationPhase = null,
        generationNotice = null,
        canResumeGeneration = false,
    )

    private val full = MutableStateFlow<Map<String, FullText>>(emptyMap())
    val fullTexts: StateFlow<Map<String, FullText>> = full.asStateFlow()

    private val turns = MutableStateFlow<Map<String, List<TurnStepSnapshot>>>(emptyMap())
    val wholeTurns: StateFlow<Map<String, List<TurnStepSnapshot>>> = turns.asStateFlow()

    private val outcome = MutableStateFlow<ActionOutcome?>(null)
    val lastOutcome: StateFlow<ActionOutcome?> = outcome.asStateFlow()

    fun dismissOutcome() = outcome.update { null }

    /** Asks for a deferred message's whole text once; a failed read may be asked for again. */
    fun loadFullText(messageId: String) {
        val session = ui.value.sessionId ?: return
        if (full.value[messageId] is FullText.Loading || full.value[messageId] is FullText.Loaded) return
        full.update { it + (messageId to FullText.Loading) }
        scope.launch {
            val text = data.fullText(session, messageId)
            full.update { it + (messageId to (text?.let(FullText::Loaded) ?: FullText.Failed)) }
        }
    }

    /** The text a copy or share must use: the preview's whole body when the wire cut it. */
    suspend fun actionText(messageId: String, preview: String, deferred: Boolean): String? {
        if (!deferred) return preview
        (full.value[messageId] as? FullText.Loaded)?.let { return it.text }
        val session = ui.value.sessionId ?: return null
        val text = data.fullText(session, messageId)
        if (text != null) full.update { it + (messageId to FullText.Loaded(text)) }
        else outcome.value = ActionOutcome.TextUnavailable
        return text
    }

    /** Asks for the un-cut steps of a turn whose rail shipped light. */
    fun loadTurn(turnId: String) {
        val session = ui.value.sessionId ?: return
        if (turns.value.containsKey(turnId)) return
        scope.launch { data.turnSteps(session, turnId)?.let { steps -> turns.update { it + (turnId to steps) } } }
    }

    suspend fun stepBodies(messageId: String): StepBodies? = ui.value.sessionId?.let { data.stepBodies(it, messageId) }

    fun rewind(runId: String) = act(ActionOutcome.RewindRefused) { session -> data.rewind(session, runId) }

    fun revertFile(runId: String, path: String) = act(ActionOutcome.RevertRefused) { session -> data.revertFile(session, runId, path) }

    fun regenerate(userId: String, assistantId: String) =
        act(ActionOutcome.RegenerateRefused) { session -> data.regenerate(session, userId, assistantId) }

    private fun act(refused: ActionOutcome, call: suspend (String) -> String?) {
        val session = ui.value.sessionId ?: return
        scope.launch { if (call(session) != null) outcome.value = refused }
    }

    fun close() = scope.cancel()
}
