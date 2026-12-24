package app.mokun.companion.chat.composer

import app.mokun.client.api.SendResult
import app.mokun.client.api.REFUSED
import app.mokun.client.wire.SessionSummary
import app.mokun.design.haptics.Haptic
import app.mokun.kit.merge.ComposerTextMerge
import kotlinx.coroutines.flow.MutableSharedFlow

/** Where a text goes while the computer is out of reach; the offline queue of the app supplies it. */
internal fun interface ComposerOutbox {
    /** Keeps [text] for [sessionId] under [id] (the id the send carries, so one that arrived is never sent twice); false when it keeps nothing. */
    fun enqueue(text: String, sessionId: String, id: String): Boolean

    companion object {
        val None = ComposerOutbox { _, _, _ -> false }
    }
}

/** What a send takes out of the composer when it starts, so a failure can put it back. */
internal class SendPlan(
    val text: String,
    val typed: String,
    val chips: List<AttachmentChip>,
    val editId: String?,
    val clientId: String,
    val draft: Boolean,
)

/**
 * Sending, editing and a draft's first send. The text and the chips leave the composer at once; a
 * rejection brings them back, merged with whatever was typed since ([ComposerTextMerge]), and a chip the
 * computer lost falls out. A send that got no answer keeps its id: sending the same text again is the same
 * message to the computer, which admits one id once.
 */
internal class SendFlow(
    private val state: ComposerState,
    private val link: ChatLink,
    private val attachments: AttachmentFlow,
    private val outbox: ComposerOutbox,
    private val servers: () -> List<String>,
    private val haptics: MutableSharedFlow<Haptic>,
    private val newId: () -> String,
    private val onCreated: (SessionSummary) -> Unit,
    private val now: () -> Long,
    private val onSent: () -> Unit,
) {
    /** The id of a send whose answer was lost, with the text it carried. */
    private var lost: Pair<String, String>? = null

    /** Takes the message out of the composer; null when there is nothing to send or it cannot go now. */
    fun begin(): SendPlan? {
        val text = state.text().trim()
        val chips = heldChips()
        if (text.isEmpty() && chips.isEmpty()) return null
        if (state.uploads.value > 0 || state.sending.value) return null
        if (link.draft != null) return beginDraft(text)
        if (!link.isConnected || link.folderAway()) return offline(text, chips)
        haptics.tryEmit(Haptic.Send)
        val editId = state.editing.value
        val plan = SendPlan(text, state.text(), chips, editId, idFor(text, chips, editId), draft = false)
        state.unsent.value = plan
        state.setText("")
        state.post(null)
        state.editing.value = null
        state.chips.value = emptyList()
        return plan
    }

    suspend fun deliver(plan: SendPlan) {
        val sessionId = link.sessionId ?: return
        val result = plan.editId?.let { link.calls.edit(sessionId, it, plan.text, plan.chips.map(AttachmentChip::id)) }
            ?: link.calls.send(sessionId, plan.text, plan.chips.map(AttachmentChip::id), servers(), plan.clientId)
        when (result) {
            SendResult.Sent -> {
                lost = null
                state.unsent.value = null
                onSent()
                link.focus()
            }
            is SendResult.Rejected -> {
                rejected(plan, result, sessionId)
                // Only an answered send lets go: a cancelled one stays with the saved draft.
                state.unsent.value = null
            }
        }
    }

    /** Sets what was picked before the chat existed; a refusal holds the message rather than sending it to another model or mode. */
    private suspend fun applyDraftChoices(sessionId: String): ComposerNotice? {
        state.draftModel.value?.let { row -> link.calls.setModel(sessionId, row.model, row.provider)?.let { return ComposerNotice.Refused(it) } }
        state.draftMode.value?.let { mode -> link.calls.setApprovalMode(sessionId, mode)?.let { return ComposerNotice.ApprovalModeRefused(it) } }
        return null
    }

    /** The draft's chat on the computer, with what was picked for it; one made by an earlier try is used again. */
    private suspend fun makeChat(draft: DraftSpec): MadeChat {
        dropChatMadeFor(draft)
        val sessionId = state.createdSessionId.value ?: link.calls.createSession(draft) ?: return MadeChat.Refused(ComposerNotice.DraftNotCreated)
        state.createdSessionId.value = sessionId
        state.createdFor = draft
        link.display(sessionId)
        return applyDraftChoices(sessionId)?.let(MadeChat::Refused) ?: MadeChat.Ready(sessionId)
    }

    /** A chat an earlier try made with other choices than [draft] is not this draft's chat, nor are the uploads into it. */
    private fun dropChatMadeFor(draft: DraftSpec) {
        if (state.createdFor == null || state.createdFor == draft) return
        state.createdFor = null
        state.createdSessionId.value = null
        attachments.forgetUploads(state.files.value.mapNotNull { it.uploadedId })
    }

    /** Makes the draft's chat before any message, for talk mode; null (with a notice) when that did not work. */
    suspend fun openDraft(): String? {
        val draft = link.draft ?: return null
        if (state.sending.value) return null
        state.sending.value = true
        try {
            return when (val made = makeChat(draft)) {
                is MadeChat.Refused -> null.also {
                    haptics.tryEmit(Haptic.Warning)
                    state.post(made.notice)
                }
                is MadeChat.Ready -> made.id.also { finishDraft(it, draft) }
            }
        } finally {
            state.sending.value = false
        }
    }

    suspend fun deliverDraft(plan: SendPlan) {
        try {
            val draft = link.draft ?: return
            val sessionId = when (val made = makeChat(draft)) {
                is MadeChat.Refused -> return restoreDraft(plan, made.notice)
                is MadeChat.Ready -> made.id
            }
            val ids = when (val up = attachments.uploadHeld(sessionId)) {
                is UploadResult.Failed -> return restoreDraft(plan, up.notice)
                is UploadResult.Uploaded -> up.ids
            }
            when (val result = link.calls.send(sessionId, plan.text, ids, servers(), plan.clientId)) {
                is SendResult.Rejected -> {
                    attachments.forgetUploads(result.missing)
                    if (result.notTaken) lost = plan.text to plan.clientId
                    restoreDraft(plan, noticeOf(result))
                }
                SendResult.Sent -> {
                    state.unsent.value = null
                    finishDraft(sessionId, draft)
                    onSent()
                }
            }
        } finally {
            state.sending.value = false
        }
    }

    private suspend fun finishDraft(sessionId: String, draft: DraftSpec) {
        lost = null
        attachments.clearHeld()
        state.createdSessionId.value = null
        onCreated(summaryOf(sessionId, draft))
    }

    private fun beginDraft(text: String): SendPlan {
        haptics.tryEmit(Haptic.Send)
        val plan = SendPlan(text, state.text(), emptyList(), null, idFor(text, emptyList(), null), draft = true)
        state.sending.value = true
        state.unsent.value = plan
        state.setText("")
        state.post(null)
        return plan
    }

    private fun offline(text: String, chips: List<AttachmentChip>): SendPlan? {
        val cannotWait = if (link.folderAway()) ComposerNotice.FolderAway else ComposerNotice.NeedsConnection
        if (chips.isNotEmpty() || state.editing.value != null) {
            haptics.tryEmit(Haptic.Warning)
            state.post(cannotWait)
            return null
        }
        val id = idFor(text, chips, null)
        if (outbox.enqueue(text, link.sessionId.orEmpty(), id)) {
            haptics.tryEmit(Haptic.Send)
            state.setText("")
            state.post(null)
        } else {
            haptics.tryEmit(Haptic.Warning)
            state.post(cannotWait)
        }
        return null
    }

    private fun rejected(plan: SendPlan, result: SendResult.Rejected, sessionId: String) {
        if (result.notTaken && plan.chips.isEmpty() && plan.editId == null) {
            if (outbox.enqueue(plan.text, sessionId, plan.clientId)) return
            lost = plan.text to plan.clientId
        }
        haptics.tryEmit(Haptic.Warning)
        state.setText(ComposerTextMerge.restored(plan.typed, state.text()))
        if (state.editing.value == null) state.editing.value = plan.editId
        val missing = result.missing.toSet()
        val kept = plan.chips.filter { it.id !in missing }
        val keptIds = kept.map(AttachmentChip::id).toSet()
        state.chips.value = kept + state.chips.value.filter { it.id !in keptIds }
        state.post(noticeOf(result))
    }

    private fun restoreDraft(plan: SendPlan, notice: ComposerNotice) {
        haptics.tryEmit(Haptic.Warning)
        state.setText(ComposerTextMerge.restored(plan.typed, state.text()))
        state.unsent.value = null
        state.post(notice)
    }

    private fun idFor(text: String, chips: List<AttachmentChip>, editId: String?): String =
        lost?.takeIf { it.first == text && chips.isEmpty() && editId == null }?.second ?: newId()

    private fun heldChips(): List<AttachmentChip> = if (link.draft != null) state.files.value.map(::chipOf) else state.chips.value

    private fun summaryOf(id: String, draft: DraftSpec) = SessionSummary(
        id = id,
        projectName = draft.project?.name,
        messageCount = 0,
        updatedAt = now().toDouble(),
        projectId = draft.project?.id ?: draft.repoId,
        kind = if (draft.repoId != null) SessionSummary.CODE_KIND else "chat",
        projectIcon = draft.project?.icon,
        projectColor = draft.project?.color,
    )
}

private sealed interface MadeChat {
    data class Ready(val id: String) : MadeChat

    data class Refused(val notice: ComposerNotice) : MadeChat
}

internal fun noticeOf(rejected: SendResult.Rejected): ComposerNotice = rejected.reason?.let(ComposerNotice::HostSaid) ?: when (rejected.code) {
    SendResult.UNREACHABLE_CODE -> ComposerNotice.NoAnswer
    else -> ComposerNotice.Refused(rejected.code ?: REFUSED)
}

internal fun chipOf(file: StoredFile): AttachmentChip = AttachmentChip(
    id = file.id,
    label = file.filename,
    kind = if (ImagePlan.isRaster(file.filename, null)) "image" else null,
    bytes = file.bytes,
)
