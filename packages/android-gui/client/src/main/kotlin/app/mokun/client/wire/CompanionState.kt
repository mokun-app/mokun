package app.mokun.client.wire

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject

internal object LossyMessages : LossyListSerializer<ChatMessage>(ChatMessage.serializer())

internal object LossyTodos : LossyListSerializer<Todo>(Todo.serializer())

internal object LossySkills : LossyListSerializer<ActiveSkill>(ActiveSkill.serializer())

internal object LossyModelChoices : LossyListSerializer<ModelChoice>(ModelChoice.serializer())

internal object LenientThinking : LenientSerializer<ThinkingCapabilities>(ThinkingCapabilities.serializer())

internal object LenientFolderIndex : LenientSerializer<FolderIndexProgress>(FolderIndexProgress.serializer())

internal object LenientDiagnostics : LenientSerializer<ToolDiagnostics>(ToolDiagnostics.serializer())

internal object LenientTurnState : LenientSerializer<LiveTurnPresentation>(LiveTurnPresentation.serializer())

/**
 * The runtime's state as the screens read it: a typed view of the held JSON object (the one the stream
 * merges patches into). Every field is optional, because the same shape reads a full frame and a
 * partial one, and every field that is only a hint reads as absent when its shape is not one this build
 * knows: a reshaped hint never costs the frame that carries the transcript.
 *
 * What the screens of later packages decode further (permission asks, user-input questions, agent
 * roster, talk state, background commands, attachment chips) stays raw JSON here.
 */
@Serializable
public data class CompanionState(
    @Serializable(with = LossyMessages::class) val messages: List<ChatMessage>? = null,
    val sessionId: String? = null,
    val generating: Boolean? = null,
    val generationPhase: String? = null,
    /** Why the last turn failed or stopped. */
    val generationNotice: String? = null,
    /** The runtime's verdict on whether Continue is offered; the phone applies no rule of its own. */
    val canResumeGeneration: Boolean? = null,
    val streamingText: String? = null,
    val streamingReasoning: String? = null,
    val completionTokens: Int? = null,
    val activeModel: String? = null,
    val availableModels: List<String> = emptyList(),
    val activeProvider: String? = null,
    @Serializable(with = LossyModelChoices::class) val modelChoices: List<ModelChoice>? = null,
    val isLoading: Boolean? = null,
    val activeTool: String? = null,
    val activeToolCallId: String? = null,
    @Serializable(with = LenientTurnState::class) val liveTurnPresentation: LiveTurnPresentation? = null,
    @Serializable(with = LenientThinking::class) val chatThinkingCapabilities: ThinkingCapabilities? = null,
    /** The level the active model really runs at; null from older runtimes. */
    val chatThinkingEffective: String? = null,
    @Serializable(with = LenientJsonObject::class) val pendingPermission: JsonObject? = null,
    @Serializable(with = LenientJsonObject::class) val pendingUserInput: JsonObject? = null,
    @Serializable(with = LenientDiagnostics::class) val toolDiagnostics: ToolDiagnostics? = null,
    @Serializable(with = LossyTodos::class) val todos: List<Todo>? = null,
    @Serializable(with = LossySkills::class) val activeSkills: List<ActiveSkill>? = null,
    @Serializable(with = ComposerQueueSerializer::class) val composerQueue: List<ComposerQueueItem> = emptyList(),
    val approvalMode: ApprovalMode = ApprovalMode.AcceptEdits,
    val contextTokens: Int? = null,
    val maxContextTokens: Int? = null,
    /** `assumed` means nothing reported the window. */
    val contextWindowSource: String? = null,
    val contextUsageLevel: String? = null,
    @Serializable(with = LenientFolderIndex::class) val folderIndexProgress: FolderIndexProgress? = null,
    @Serializable(with = SessionActivityMapSerializer::class) val sessionActivity: Map<String, SessionActivity>? = null,
    @Serializable(with = LenientJsonObject::class) val agentsStatus: JsonObject? = null,
    @Serializable(with = LenientJsonArray::class) val backgroundTasks: JsonArray? = null,
    @Serializable(with = LenientJsonArray::class) val attachments: JsonArray? = null,
    /** The focused chat leaves nothing behind. */
    val incognito: Boolean? = null,
    @Serializable(with = LenientJsonObject::class) val talk: JsonObject? = null,
) {
    /** The status of one chat from the activity map; null when the chat is idle and not loaded. */
    public fun activity(sessionId: String): SessionActivity? = sessionActivity?.get(sessionId)

    /**
     * Whether [sessionId] is running. The stream answers for the focused chat; every other chat answers
     * from the activity map, because the stream may carry another, running chat that this one must not inherit.
     */
    public fun isGenerating(sessionId: String): Boolean =
        if (this.sessionId == sessionId) generating == true else activity(sessionId)?.generating == true

    public companion object {
        /**
         * Reads the held JSON object. A field whose shape this build does not know reads as absent: when
         * the whole object does not decode, each field is tried alone and the ones that fail are left out.
         */
        public fun of(held: JsonObject): CompanionState {
            Wire.row(serializer(), held)?.let { return it }
            val readable = held.filter { (key, value) -> Wire.row(serializer(), JsonObject(mapOf(key to value))) != null }
            return Wire.row(serializer(), JsonObject(readable)) ?: CompanionState()
        }
    }
}
