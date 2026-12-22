package app.mokun.companion.chat.composer

import androidx.compose.runtime.Immutable
import app.mokun.client.wire.ApprovalMode
import app.mokun.client.wire.ChatToolCatalogEntry
import app.mokun.client.wire.HostKind

/** The buttons at the field's end. Nothing when idle and empty: there is no dictation on this phone. */
internal enum class Trailing { Send, SendAndStop, Stop, None }

internal object ComposerButtons {
    fun of(generating: Boolean, canSubmit: Boolean): Trailing = when {
        generating && canSubmit -> Trailing.SendAndStop
        generating -> Trailing.Stop
        canSubmit -> Trailing.Send
        else -> Trailing.None
    }

    /** Nothing leaves while a file uploads or a draft's first send runs; there must be a text or a file. */
    fun canSubmit(hasText: Boolean, hasFiles: Boolean, uploading: Boolean, sending: Boolean): Boolean =
        !uploading && !sending && (hasText || hasFiles)
}

/** What the composer shows; the screen computes nothing. */
@Immutable
internal data class ComposerUi(
    val generating: Boolean = false,
    val trailing: Trailing = Trailing.None,
    val canSubmit: Boolean = false,
    val editing: Boolean = false,
    val uploading: Boolean = false,
    val sending: Boolean = false,
    val chips: List<AttachmentChip> = emptyList(),
    val queue: List<QueueRow> = emptyList(),
    val notice: ComposerNotice? = null,
    val queueRefusal: QueueRefusal? = null,
    val connected: Boolean = true,
    val canAttachMore: Boolean = true,
    val approvalMode: ApprovalMode = ApprovalMode.AcceptEdits,
    val hostKind: HostKind = HostKind.Mac,
    val isCode: Boolean = false,
)

/** What the plus sheet shows; loaded when it opens. */
@Immutable
internal data class PlusUi(
    val thinking: List<ThinkingChoice> = emptyList(),
    val thinkingShown: String = "",
    val thinkingLabel: String? = null,
    val thinkingControllable: Boolean = true,
    val modelGroups: List<ModelGroup> = emptyList(),
    val modelLabel: String? = null,
    val servers: List<McpServerRow> = emptyList(),
    val enabledServers: Set<String> = emptySet(),
    val commands: List<CommandHint> = emptyList(),
    val commandsLoaded: Boolean = false,
    val serversLoaded: Boolean = false,
    val confirmFullAuto: Boolean = false,
    val catalog: List<ChatToolCatalogEntry> = emptyList(),
    val approvalMode: ApprovalMode = ApprovalMode.AcceptEdits,
    val projectName: String? = null,
    val hostKind: HostKind = HostKind.Mac,
)
