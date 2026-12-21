package app.mokun.client.wire

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject

/** What a presentation row is. A kind a newer host adds reads as [Unknown]. */
@Serializable(with = PresentationKindSerializer::class)
public enum class PresentationKind(internal val wire: String) {
    Thinking("thinking"),
    Tool("tool"),
    Answer("answer"),
    Unknown("");
}

/** Where a step stands. A phase a newer host adds reads as [Unknown]. */
@Serializable(with = PresentationPhaseSerializer::class)
public enum class PresentationPhase(internal val wire: String) {
    Pending("pending"),
    Running("running"),
    Completed("completed"),
    Failed("failed"),
    Cancelled("cancelled"),
    Unknown("");
}

/** The glyph family a step asks for; a name this build does not know reads as the generic tool. */
@Serializable(with = PresentationIconSerializer::class)
public enum class PresentationIcon(internal val wire: String) {
    Read("read"),
    Write("write"),
    Terminal("terminal"),
    Web("web"),
    Search("search"),
    Git("git"),
    Document("document"),
    Browser("browser"),
    Memory("memory"),
    Mcp("mcp"),
    Image("image"),
    Tool("tool");
}

internal object PresentationKindSerializer : WireEnumSerializer<PresentationKind>(
    PresentationKind.entries.toTypedArray(), PresentationKind.Unknown, { it.wire }, "PresentationKind",
)

internal object PresentationPhaseSerializer : WireEnumSerializer<PresentationPhase>(
    PresentationPhase.entries.toTypedArray(), PresentationPhase.Unknown, { it.wire }, "PresentationPhase",
)

internal object PresentationIconSerializer : WireEnumSerializer<PresentationIcon>(
    PresentationIcon.entries.toTypedArray(), PresentationIcon.Tool, { it.wire }, "PresentationIcon",
)

/**
 * The structured line of one transcript row (a tool call, a thought, an answer). The deep parts the
 * rail reads ([detail], [mcpApp], [emailDraft]) stay raw JSON here; the rail owners decode them.
 */
@Serializable
public data class MessagePresentation(
    val kind: PresentationKind = PresentationKind.Unknown,
    val phase: PresentationPhase = PresentationPhase.Unknown,
    val title: String = "",
    val subtitle: String? = null,
    val summary: String = "",
    val icon: PresentationIcon = PresentationIcon.Tool,
    val argsPreview: String? = null,
    val targetPath: String? = null,
    val subAgentId: String? = null,
    val command: String? = null,
    val query: String? = null,
    val startedAt: Double? = null,
    val completedAt: Double? = null,
    val thinkingDurationMs: Int? = null,
    val additions: Int? = null,
    val deletions: Int? = null,
    val diff: String? = null,
    @Serializable(with = LenientJsonObject::class) val mcpApp: JsonObject? = null,
    @Serializable(with = LenientJsonObject::class) val emailDraft: JsonObject? = null,
    @Serializable(with = LenientJsonObject::class) val detail: JsonObject? = null,
    val outcome: String? = null,
    val program: String? = null,
)

/** One step of a turn's rail. */
@Serializable
public data class TurnStepSnapshot(
    val id: String,
    val kind: PresentationKind = PresentationKind.Unknown,
    val phase: PresentationPhase = PresentationPhase.Unknown,
    val title: String = "",
    val summary: String = "",
    val subtitle: String? = null,
    val icon: PresentationIcon = PresentationIcon.Tool,
    val reasoning: String? = null,
    val toolCallId: String? = null,
    val toolName: String? = null,
    val argsPreview: String? = null,
    val targetPath: String? = null,
    val subAgentId: String? = null,
    val command: String? = null,
    val startedAt: Double? = null,
    val completedAt: Double? = null,
    val thinkingDurationMs: Int? = null,
    val additions: Int? = null,
    val deletions: Int? = null,
    val diff: String? = null,
    val activity: String? = null,
    @Serializable(with = LenientJsonObject::class) val mcpApp: JsonObject? = null,
    /** Catalog keys of the step's phrases; a client branches on a key, never on the words. */
    @Serializable(with = LenientJsonObject::class) val phrases: JsonObject? = null,
    @Serializable(with = LenientJsonObject::class) val browser: JsonObject? = null,
    val outcome: String? = null,
    val program: String? = null,
    /** The transcript row an answer step stands for. */
    val messageId: String? = null,
    val countsInDiff: Boolean? = null,
)

@Serializable
public data class TurnFilesChangedFile(
    val path: String,
    val displayName: String = "",
    val additions: Int = 0,
    val deletions: Int = 0,
)

@Serializable
public data class TurnFilesChangedSummary(
    @Serializable(with = LossyFiles::class) val files: List<TurnFilesChangedFile> = emptyList(),
    val totalAdditions: Int = 0,
    val totalDeletions: Int = 0,
)

internal object LossyFiles : LossyListSerializer<TurnFilesChangedFile>(TurnFilesChangedFile.serializer())

internal object LossySteps : LossyListSerializer<TurnStepSnapshot>(TurnStepSnapshot.serializer())

internal object LenientFilesChanged : LenientSerializer<TurnFilesChangedSummary>(TurnFilesChangedSummary.serializer())

/** A turn's rail: the finished one on its answer row, the running one in the state. */
@Serializable
public data class LiveTurnPresentation(
    val turnId: String,
    @Serializable(with = LossySteps::class) val steps: List<TurnStepSnapshot> = emptyList(),
    val startedAt: Double = 0.0,
    val collapseSummary: String? = null,
    /** The runtime's step groups; the rail owners decode them. */
    @Serializable(with = LenientJsonArray::class) val groups: JsonArray? = null,
    @Serializable(with = LenientFilesChanged::class) val filesChanged: TurnFilesChangedSummary? = null,
    val bodiesDeferred: Boolean? = null,
)

internal object LenientTurn : LenientSerializer<LiveTurnPresentation>(LiveTurnPresentation.serializer())

internal object LenientMessagePresentation : LenientSerializer<MessagePresentation>(MessagePresentation.serializer())
