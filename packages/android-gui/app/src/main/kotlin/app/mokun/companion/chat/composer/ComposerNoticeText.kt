package app.mokun.companion.chat.composer

import android.content.Context
import app.mokun.client.wire.HostKind
import app.mokun.companion.R

/** The words of the line under the composer; the computer's own sentence is passed through as it came. */
internal fun ComposerNotice.text(context: Context, kind: HostKind): String {
    val host = context.getString(if (kind == HostKind.Pc) R.string.composer_host_pc else R.string.composer_host_mac)
    return when (this) {
        is ComposerNotice.HostSaid -> reason
        is ComposerNotice.Refused -> context.getString(R.string.composer_refused, code)
        ComposerNotice.NoAnswer -> context.getString(R.string.composer_no_answer_send, host)
        ComposerNotice.NeedsConnection -> context.getString(R.string.composer_needs_connection, host)
        ComposerNotice.DraftNotCreated -> context.getString(R.string.composer_draft_not_created, host)
        is ComposerNotice.TooManyAttachments -> context.getString(R.string.composer_too_many, AttachmentLimits.MAX_PER_MESSAGE, skipped)
        is ComposerNotice.PhotoUnreadable -> context.getString(R.string.composer_photo_unreadable, position)
        ComposerNotice.PhotoNotEncoded -> context.getString(R.string.composer_photo_not_encoded)
        is ComposerNotice.FileUnreadable -> context.getString(R.string.composer_file_unreadable, name)
        is ComposerNotice.FileTooLarge -> context.getString(R.string.composer_file_too_large)
        is ComposerNotice.UploadRejected -> when (why) {
            AttachOutcome.Why.TooLarge -> context.getString(R.string.composer_file_too_large)
            AttachOutcome.Why.NoAnswer -> context.getString(R.string.composer_upload_no_answer, host)
            AttachOutcome.Why.Unreadable -> context.getString(R.string.composer_upload_unreadable, host)
            AttachOutcome.Why.Host -> reason ?: context.getString(R.string.composer_upload_rejected, host)
        }
        is ComposerNotice.ApprovalModeRefused ->
            if (reason == NO_REPLY) context.getString(R.string.composer_mode_no_answer, host) else context.getString(R.string.composer_mode_refused, reason)
        is ComposerNotice.AndMore -> context.getString(R.string.composer_and_more, first.text(context, kind), more)
        is ComposerNotice.ChipLimitation -> "$name: $message"
    }
}

/** The caption under a follow-up the computer would not steer. */
internal fun steerRefusalText(context: Context, reason: String, kind: HostKind): String {
    val host = context.getString(if (kind == HostKind.Pc) R.string.composer_host_pc else R.string.composer_host_mac)
    return when (reason) {
        "attachments_after_run" -> context.getString(R.string.composer_queue_attachments_after)
        "command_after_run" -> context.getString(R.string.composer_queue_command_after)
        "goal_after_run" -> context.getString(R.string.composer_queue_goal_after)
        "mcp_servers_after_run" -> context.getString(R.string.composer_queue_mcp_after)
        "not_found" -> context.getString(R.string.composer_queue_gone)
        NO_REPLY -> context.getString(R.string.composer_queue_no_answer, host)
        else -> context.getString(R.string.composer_queue_refused, reason)
    }
}

private const val NO_REPLY = "no_reply"
