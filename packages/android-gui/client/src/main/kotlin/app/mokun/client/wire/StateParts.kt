package app.mokun.client.wire

import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonObject

/** How much this chat asks before acting. Missing, `null` or an unknown future mode reads as the runtime default. */
@Serializable(with = ApprovalModeSerializer::class)
public enum class ApprovalMode(public val wire: String) {
    Ask("ask"),
    AcceptEdits("accept-edits"),
    FullAuto("full-auto"),
    Plan("plan"),
}

internal object ApprovalModeSerializer : WireEnumSerializer<ApprovalMode>(
    ApprovalMode.entries.toTypedArray(), ApprovalMode.AcceptEdits, { it.wire }, "ApprovalMode",
)

/** One live chat's status (`sessionActivity`); a chat absent from the map is idle and not loaded. */
@Serializable
public data class SessionActivity(
    val status: ActivityStatus = ActivityStatus.Idle,
    val generating: Boolean = false,
    val phase: String = "idle",
    val pendingPermission: Boolean = false,
    val pendingUserInput: Boolean = false,
    val error: String? = null,
    /** How the last run ended: `completed`, `failed`, `blocked`, `cancelled`; null while unknown. */
    val outcome: String? = null,
)

/** The runtime's one status word; it ranks asks over the spinner over a failure. */
@Serializable(with = ActivityStatusSerializer::class)
public enum class ActivityStatus(public val wire: String) {
    WaitingPermission("waiting_permission"),
    WaitingInput("waiting_input"),
    Running("running"),
    Failed("failed"),
    Idle("idle"),
}

internal object ActivityStatusSerializer : WireEnumSerializer<ActivityStatus>(
    ActivityStatus.entries.toTypedArray(), ActivityStatus.Idle, { it.wire }, "ActivityStatus",
)

/** The plan item list (`todos`). */
@Serializable
public data class Todo(
    val id: String,
    val content: String = "",
    /** `pending`, `in_progress`, `completed`, `cancelled`. */
    val status: String = "pending",
    val kind: String? = null,
    /** False marks a plan of an earlier turn: history, never the step in play. Absent reads as current. */
    val current: Boolean? = null,
) {
    public val isCurrent: Boolean get() = current ?: true
}

/** A skill injected or loaded for this turn. */
@Serializable
public data class ActiveSkill(val id: String, val name: String = "")

/** One follow-up queued while a turn generates, first in first out. */
@Serializable
public data class ComposerQueueItem(
    /** Null only for a legacy single-object payload: it can be removed but not steered or edited by id. */
    val id: String? = null,
    val text: String = "",
    val imageAttachmentIds: List<String> = emptyList(),
    val documentAttachmentIds: List<String> = emptyList(),
    val queuedAt: Double? = null,
    val steer: Boolean? = null,
    /** Runtime-owned: false when attachments, commands or new MCP servers make the item run after the turn. */
    val steerable: Boolean? = null,
    val steerBlockedReason: String? = null,
) {
    public val isSteerable: Boolean get() = steerable ?: true
    public val isSteering: Boolean get() = steer == true
    public val canSteer: Boolean get() = id != null && isSteerable && !isSteering
    public val hasAttachments: Boolean get() = imageAttachmentIds.isNotEmpty() || documentAttachmentIds.isNotEmpty()
}

/** An array (current), a single legacy object (one item), anything else (none); unreadable items are skipped. */
internal object ComposerQueueSerializer : KSerializer<List<ComposerQueueItem>> {
    override val descriptor: SerialDescriptor = PrimitiveSerialDescriptor("ComposerQueue", PrimitiveKind.STRING)

    override fun deserialize(decoder: Decoder): List<ComposerQueueItem> {
        val reader = decoder as? JsonDecoder ?: throw SerializationException("Only JSON is read")
        return when (val element = reader.decodeJsonElement()) {
            is JsonArray -> Wire.rows(ComposerQueueItem.serializer(), element)
            is JsonObject -> listOfNotNull(Wire.row(ComposerQueueItem.serializer(), element))
            else -> emptyList()
        }
    }

    override fun serialize(encoder: Encoder, value: List<ComposerQueueItem>) = throw SerializationException("Read only")
}

/** `sessionActivity` by chat id; an entry that cannot be read is skipped, the map stays. */
internal object SessionActivityMapSerializer : KSerializer<Map<String, SessionActivity>?> {
    override val descriptor: SerialDescriptor = PrimitiveSerialDescriptor("SessionActivityMap", PrimitiveKind.STRING)

    override fun deserialize(decoder: Decoder): Map<String, SessionActivity>? {
        val reader = decoder as? JsonDecoder ?: throw SerializationException("Only JSON is read")
        val map = reader.decodeJsonElement() as? JsonObject ?: return null
        val rows = LinkedHashMap<String, SessionActivity>()
        for ((id, element) in map) Wire.row(SessionActivity.serializer(), element)?.let { rows[id] = it }
        return rows
    }

    override fun serialize(encoder: Encoder, value: Map<String, SessionActivity>?) = throw SerializationException("Read only")
}

/** Thinking-level capabilities of the active model. */
@Serializable
public data class ThinkingCapabilities(
    val controllable: Boolean? = null,
    @Serializable(with = LossyThinkingLevels::class) val levels: List<ThinkingLevel> = emptyList(),
    val defaultLevelId: String? = null,
) {
    public val isControllable: Boolean get() = controllable ?: false
}

@Serializable
public data class ThinkingLevel(val id: String, val label: String = "")

internal object LossyThinkingLevels : LossyListSerializer<ThinkingLevel>(ThinkingLevel.serializer())

/** One entry of the model picker; older hosts omit the whole list. */
@Serializable
public data class ModelChoice(
    val provider: String,
    val providerLabel: String = "",
    val model: String,
    /** Why a checked model is paused on the computer; a reason this build does not know still pauses it. */
    val paused: String? = null,
)

/** The slice of `folderIndexProgress` the phone shows (a read-only chip). */
@Serializable
public data class FolderIndexProgress(
    /** `idle`, `scanning`, `extracting`, `embedding`, `ready`, `paused`, `error`. */
    val stage: String,
    val searchableFiles: Int = 0,
    val totalFiles: Int = 0,
    val etaSeconds: Int? = null,
)

/** A chat-surface capability group (read-only). */
@Serializable
public data class ChatToolCatalogEntry(
    val id: String,
    val label: String = "",
    val summary: String? = null,
    val toolNames: List<String> = emptyList(),
)

@Serializable
public data class ToolDiagnostics(
    @Serializable(with = LossyCatalog::class) val chatToolCatalog: List<ChatToolCatalogEntry> = emptyList(),
)

internal object LossyCatalog : LossyListSerializer<ChatToolCatalogEntry>(ChatToolCatalogEntry.serializer())
