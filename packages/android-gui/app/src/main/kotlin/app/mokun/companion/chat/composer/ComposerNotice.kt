package app.mokun.companion.chat.composer

import androidx.compose.runtime.Immutable

/**
 * The one line under the transcript when something did not simply work. The model says what happened; the
 * screen words it from string resources, and the computer's own sentence is passed through as it came.
 */
@Immutable
internal sealed interface ComposerNotice {
    /** The computer refused with this sentence. */
    data class HostSaid(val reason: String) : ComposerNotice

    /** The computer never answered, or a stable code of the client that has no sentence of its own. */
    data class Refused(val code: String) : ComposerNotice

    data object NoAnswer : ComposerNotice

    data object NeedsConnection : ComposerNotice

    /** What was to be sent cannot wait, and the chat's folder is not there on the computer. */
    data object FolderAway : ComposerNotice

    data object DraftNotCreated : ComposerNotice

    data class TooManyAttachments(val skipped: Int) : ComposerNotice

    data class PhotoUnreadable(val position: Int) : ComposerNotice

    data object PhotoNotEncoded : ComposerNotice

    data class FileUnreadable(val name: String) : ComposerNotice

    data class FileTooLarge(val name: String, val bytes: Long) : ComposerNotice

    data class UploadRejected(val name: String, val why: AttachOutcome.Why, val reason: String?) : ComposerNotice

    data class ApprovalModeRefused(val reason: String) : ComposerNotice

    /** The first of several failures, and how many more there were. */
    data class AndMore(val first: ComposerNotice, val more: Int) : ComposerNotice

    /** A limited chip tapped: the computer's sentence about that file. */
    data class ChipLimitation(val name: String, val message: String) : ComposerNotice

    companion object {
        fun of(failures: List<ComposerNotice>): ComposerNotice? = when (failures.size) {
            0 -> null
            1 -> failures[0]
            else -> AndMore(failures[0], failures.size - 1)
        }
    }
}
