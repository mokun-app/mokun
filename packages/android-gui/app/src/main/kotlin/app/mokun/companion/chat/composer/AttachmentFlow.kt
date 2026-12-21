package app.mokun.companion.chat.composer

import kotlinx.coroutines.flow.update

/** One batch's end: how many went on and what did not, as the notice to show. */
internal class BatchOutcome(val attached: Int, val failures: List<ComposerNotice>)

/**
 * Putting files on the chat's composer: photos, camera shots, documents and pastes. The limits are
 * checked before a file is read, a draft chat keeps the file on the phone until its first send, an open
 * chat uploads it at once through `attach`.
 */
internal class AttachmentFlow(
    private val state: ComposerState,
    private val link: ChatLink,
    private val prep: AttachmentPrep,
    private val files: DraftFiles,
    private val clock: () -> Long,
) {
    val isDraft: Boolean get() = link.draft != null

    /** The files on the composer, the host's chips or the draft's held files. */
    fun count(): Int = state.chips.value.size + state.files.value.size

    private fun slots(): Int = (AttachmentLimits.MAX_PER_MESSAGE - count()).coerceAtLeast(0)

    suspend fun photos(items: List<PickedItem>): BatchOutcome = counted {
        val (accepted, skipped) = split(items)
        val failures = skipped.toMutableList()
        var attached = 0
        accepted.forEachIndexed { index, item ->
            val name = "photo-${clock() / MILLIS_PER_SECOND}-${index + 1}.jpg"
            when (val made = prep.photo(item, name)) {
                is Prepared.Failed -> failures += made.notice.atPosition(index + 1)
                is Prepared.Ready -> admit(made.filename, made.bytes)?.let { failures += it } ?: run { attached++ }
            }
        }
        BatchOutcome(attached, failures)
    }

    suspend fun documents(items: List<PickedItem>): BatchOutcome = counted {
        val (accepted, skipped) = split(items)
        val failures = skipped.toMutableList()
        val ready = ArrayList<Prepared.Ready>()
        for (item in accepted) {
            when (val made = prep.file(item)) {
                is Prepared.Failed -> failures += made.notice
                is Prepared.Ready -> ready += made
            }
        }
        var attached = 0
        for (file in ready) admit(file.filename, file.bytes)?.let { failures += it } ?: run { attached++ }
        BatchOutcome(attached, failures)
    }

    /** Takes one chip off: the draft forgets its file, an open chat tells the computer to let go of it. */
    suspend fun remove(id: String) {
        state.files.value.firstOrNull { it.id == id }?.let { held ->
            state.files.update { list -> list.filterNot { it.id == id } }
            files.delete(held)
            return
        }
        state.chips.update { list -> list.filterNot { it.id == id } }
        link.calls.detach(id)
    }

    /** Uploads what the draft holds and the computer does not have yet; the first failure stops it and keeps every chip. */
    suspend fun uploadHeld(sessionId: String): UploadResult {
        for (held in state.files.value.filter { it.uploadedId == null }) {
            val bytes = files.read(held) ?: return UploadResult.Failed(ComposerNotice.FileUnreadable(held.filename))
            when (val outcome = link.calls.attach(sessionId, held.filename, bytes)) {
                is AttachOutcome.Attached -> state.files.update { list -> list.map { if (it.id == held.id) it.copy(uploadedId = outcome.chip.id) else it } }
                is AttachOutcome.Rejected -> return UploadResult.Failed(ComposerNotice.UploadRejected(held.filename, outcome.kind, outcome.reason))
            }
        }
        return UploadResult.Uploaded(state.files.value.mapNotNull { it.uploadedId })
    }

    /** What the computer lost since: those uploads are made again by the next send. */
    fun forgetUploads(missing: List<String>) {
        val gone = missing.toSet()
        state.files.update { list -> list.map { if (it.uploadedId in gone) it.copy(uploadedId = null) else it } }
    }

    suspend fun clearHeld() {
        val held = state.files.value
        state.files.value = emptyList()
        held.forEach { files.delete(it) }
    }

    private suspend fun admit(filename: String, bytes: ByteArray): ComposerNotice? {
        if (slots() <= 0) return ComposerNotice.TooManyAttachments(1)
        if (AttachmentLimits.isOversize(bytes.size.toLong())) return ComposerNotice.FileTooLarge(filename, bytes.size.toLong())
        if (isDraft) {
            state.files.update { it + files.keep(link.chatKey, filename, bytes) }
            return null
        }
        val sessionId = link.sessionId ?: return ComposerNotice.NoAnswer
        return when (val outcome = link.calls.attach(sessionId, filename, bytes)) {
            is AttachOutcome.Attached -> { state.addChips(listOf(outcome.chip)); null }
            is AttachOutcome.Rejected -> ComposerNotice.UploadRejected(filename, outcome.kind, outcome.reason)
        }
    }

    private fun <T> split(items: List<T>): Pair<List<T>, List<ComposerNotice>> {
        val room = slots()
        if (items.size <= room) return items to emptyList()
        return items.take(room) to listOf(ComposerNotice.TooManyAttachments(items.size - room))
    }

    private suspend fun counted(block: suspend () -> BatchOutcome): BatchOutcome {
        state.uploads.update { it + 1 }
        try {
            return block()
        } finally {
            state.uploads.update { it - 1 }
        }
    }

    private fun ComposerNotice.atPosition(position: Int): ComposerNotice =
        if (this is ComposerNotice.PhotoUnreadable) copy(position = position) else this

    private companion object {
        const val MILLIS_PER_SECOND = 1000L
    }
}

internal sealed interface UploadResult {
    data class Uploaded(val ids: List<String>) : UploadResult

    data class Failed(val notice: ComposerNotice) : UploadResult
}
