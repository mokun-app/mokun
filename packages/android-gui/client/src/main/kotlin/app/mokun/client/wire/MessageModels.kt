package app.mokun.client.wire

import app.mokun.kit.run.FailureNoticeRow
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** The id of one tool call an assistant row made. */
@Serializable
public data class ChatToolCallRef(val id: String? = null)

/** Marks a message as part of a talk session; every message of one session carries the same `startedAt`. */
@Serializable
public data class TalkStamp(val startedAt: Double)

/** A source behind an assistant answer: a web page, or a `file://` path on the computer. */
@Serializable
public data class MessageCitation(
    val url: String,
    val title: String? = null,
    val snippet: String? = null,
    /** The site's icon as a raster `data:` URL, set only on a page the runtime loaded. */
    val favicon: String? = null,
)

/** A document chip on a sent user message. */
@Serializable
public data class MessageDocumentAttachment(
    val id: String? = null,
    val filename: String? = null,
    val originalPath: String? = null,
    val sourceBytes: Int? = null,
    val kind: String? = null,
    val detectedMediaType: String? = null,
)

internal object LossyToolCalls : LossyListSerializer<ChatToolCallRef>(ChatToolCallRef.serializer())

internal object LossyCitations : LossyListSerializer<MessageCitation>(MessageCitation.serializer())

internal object LossyDocuments : LossyListSerializer<MessageDocumentAttachment>(MessageDocumentAttachment.serializer())

internal object LenientTalk : LenientSerializer<TalkStamp>(TalkStamp.serializer())

/**
 * One transcript row. Every field but [id] and [role] is optional; a field this build cannot read
 * reads as absent and the row stays. The structured extras the rail and cards read stay raw JSON.
 */
@Serializable
public data class ChatMessage(
    val id: String,
    val role: String = "",
    val text: String? = null,
    val reasoning: String? = null,
    val createdAt: Double? = null,
    val order: Long? = null,
    /** Set on a user message that started a checkpointed run (a rewind target). */
    val checkpointRunId: String? = null,
    val toolCallId: String? = null,
    val toolName: String? = null,
    @Serializable(with = LossyToolCalls::class) val toolCalls: List<ChatToolCallRef> = emptyList(),
    val isError: Boolean? = null,
    @Serializable(with = LenientMessagePresentation::class) val presentation: MessagePresentation? = null,
    /** Set on the assistant message that finished a turn: the finished rail. */
    @Serializable(with = LenientTurn::class) val turnPresentation: LiveTurnPresentation? = null,
    val reasoningDeferred: Boolean? = null,
    /** A user or assistant body over the wire cap arrives as a preview; `fetchMessageDetails` has the rest. */
    val textDeferred: Boolean? = null,
    @Serializable(with = LenientJsonObject::class) val openWorkCard: JsonObject? = null,
    val attachmentPaths: List<String> = emptyList(),
    @Serializable(with = LossyDocuments::class) val documentAttachments: List<MessageDocumentAttachment> = emptyList(),
    @Serializable(with = LossyCitations::class) val citations: List<MessageCitation> = emptyList(),
    val planApproval: Boolean? = null,
    @Serializable(with = LenientJsonObject::class) val compaction: JsonObject? = null,
    @Serializable(with = LenientJsonObject::class) val subAgentRun: JsonObject? = null,
    /** The actions the runtime offers on this row while the chat is idle; names unknown here are ignored. */
    val actions: List<String> = emptyList(),
    @Serializable(with = LenientTalk::class) val talk: TalkStamp? = null,
    /** Kind of a system notice and, for a failure, its finished title, summary and icon. */
    val noticeKind: String? = null,
    @Serializable(with = LenientJsonObject::class) val noticeArgs: JsonObject? = null,
    /** Runtime `StoreMessageAudience`; absent means the person. */
    val audience: String? = null,
) {
    /** A harness-only row: never drawn and never the body of a step. */
    public val isControlRow: Boolean get() = audience == "control"

    public val failureRow: FailureNoticeRow?
        get() = FailureNoticeRow.of(noticeKind, text, noticeArg("title"), noticeArg("summary"), noticeArg("icon"))

    /** Other notice kinds share the object, so a value of another type reads as absent. */
    private fun noticeArg(key: String): String? = (noticeArgs?.get(key) as? JsonPrimitive)?.takeIf { it.isString }?.content

    /** The runtime offers [action] on this row and no run is in flight (it refuses all of them then). */
    public fun offers(action: String, generating: Boolean): Boolean = !generating && action in actions

    public val emailDraft: JsonObject? get() = presentation?.emailDraft
}
