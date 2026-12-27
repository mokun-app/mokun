package app.mokun.client.wire

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** One chat row of `listSessions` (`peekSession` and `createSession` carry the same ids). */
@Serializable
public data class SessionSummary(
    val id: String,
    val title: String? = null,
    val projectName: String? = null,
    val messageCount: Int? = null,
    /** Milliseconds since 1970. */
    val updatedAt: Double? = null,
    val projectId: String? = null,
    val workspaceRoot: String? = null,
    /** `chat` or `code`; a kind a newer host adds is kept as written. */
    val kind: String? = null,
    val projectIcon: String? = null,
    val projectColor: String? = null,
    val projectPinned: Boolean? = null,
    /** Runtime filing: archived chats leave the main list, pinned ones lead it. */
    val archivedAt: Double? = null,
    val pinnedAt: Double? = null,
    @Serializable(with = LenientRunOrigin::class) val origin: RunOrigin? = null,
    /** The chat's last answer sentence, cut by the runtime. */
    val preview: String? = null,
    /** The chat's project is a Design-tab project; the phone lists none of those. */
    val projectDesign: Boolean? = null,
    /** A code chat whose folder is on a drive the computer does not have mounted: it exists, but cannot run now. */
    val unavailable: Boolean = false,
) {
    public val isArchived: Boolean get() = archivedAt != null
    public val isPinned: Boolean get() = pinnedAt != null
    public val isCode: Boolean get() = kind == CODE_KIND
    public val isDesignProject: Boolean get() = projectDesign == true

    /**
     * For a computer that sends no `unlisted` ids: whether this row leaving the chat list says the phone may
     * no longer see the chat. The computer lists an empty chat only while it is focused and an agent's run chat only while it matters, so theirs does not; a
     * code run chat still leaves with the other code chats.
     */
    public val leavesListOnlyWhenGone: Boolean get() = messageCount != 0 && (isCode || origin?.isRun != true)

    /** The chat sits in a project of its own; the shared chat space is no project. */
    public val hasProject: Boolean get() = projectId?.let { it != GENERIC_PROJECT_ID } ?: false

    public companion object {
        public const val CODE_KIND: String = "code"
        public const val GENERIC_PROJECT_ID: String = "default-chat"
    }
}

/** Which agent started a chat and how; a shape this build cannot read is no run. */
@Serializable
public data class RunOrigin(val agent: String = "", val trigger: String = "") {
    public val isRun: Boolean get() = agent.isNotEmpty()
}

internal object LenientRunOrigin : LenientSerializer<RunOrigin>(RunOrigin.serializer())

/** Parsers for the session replies. */
public object SessionReplies {
    /** `listSessions`: rows in the runtime's order; null when the reply is not a list at all. */
    public fun sessions(result: JsonObject?): List<SessionSummary>? =
        (result?.get("sessions") as? JsonArray)?.let { Wire.rows(SessionSummary.serializer(), it) }

    /** Ids of chats that exist although [sessions] leaves them out; null from an older computer. */
    public fun unlisted(result: JsonObject?): Set<String>? = (result?.get("unlisted") as? JsonArray)
        ?.mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content }
        ?.toSet()

    /** `peekSession`: the transcript rows of the chat; empty when the reply carries none. */
    public fun peeked(result: JsonObject?): List<ChatMessage> = Wire.rows(ChatMessage.serializer(), result?.get("messages"))
}
