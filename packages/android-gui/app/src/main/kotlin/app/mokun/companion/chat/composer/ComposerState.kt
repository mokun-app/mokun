package app.mokun.companion.chat.composer

import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.setTextAndPlaceCursorAtEnd
import app.mokun.client.wire.ApprovalMode
import app.mokun.kit.merge.ComposerTextMerge
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update

/**
 * The state of one composer that its flows share: the field, what is attached, what is being edited
 * and the one notice. The field is a [TextFieldState] that lives as long as the chat's model, so a
 * recomposition, a button changing its look or a turn starting never touches what is being typed (an
 * IME's composing text included).
 */
internal class ComposerState {
    val field = TextFieldState()

    /** The field's text as a flow, for the parts of the model that react to it. */
    val textFlow = MutableStateFlow("")

    val notice = MutableStateFlow<ComposerNotice?>(null)

    /** Files of this chat already on the computer, waiting for the send. */
    val chips = MutableStateFlow<List<AttachmentChip>>(emptyList())

    /** Files of a draft chat, held on the phone until the first send. */
    val files = MutableStateFlow<List<StoredFile>>(emptyList())

    /** The message being edited, null when the field holds a new message. */
    val editing = MutableStateFlow<String?>(null)

    /** Uploads under way. */
    val uploads = MutableStateFlow(0)

    /** A draft's first send is under way (it creates the chat, uploads and sends). */
    val sending = MutableStateFlow(false)

    /** The send that left the field and has not been answered; saved with the draft until it is. */
    val unsent = MutableStateFlow<SendPlan?>(null)

    /** The chat a draft's first send created. */
    val createdSessionId = MutableStateFlow<String?>(null)

    /** The draft choices [createdSessionId] was made with. */
    var createdFor: DraftSpec? = null

    /** The model and the approval mode picked for a draft; its first send sets them on the chat it creates. */
    val draftModel = MutableStateFlow<ModelRow?>(null)
    val draftMode = MutableStateFlow<ApprovalMode?>(null)

    /** The text now; the field is the one truth, [textFlow] follows it. */
    fun text(): String = field.text.toString()

    /** Replaces the text from outside the field (a restored draft, a command, a rejected send). */
    fun setText(value: String) {
        field.setTextAndPlaceCursorAtEnd(value)
        textFlow.value = value
    }

    /** The field changed by typing. */
    fun typed(value: String) {
        textFlow.value = value
    }

    fun post(notice: ComposerNotice?) {
        this.notice.value = notice
    }

    fun addChips(more: List<AttachmentChip>) = chips.update { it + more }

    /**
     * What is saved of the composer under [draft]'s choices. A chat made with other choices is left out, with
     * the uploads into it: after a restart it would pass for this draft's chat. A send still [unsent] is part
     * of it, so what was taken out of the field is there again if the composer ends before the answer.
     */
    fun record(draft: DraftSpec?): DraftRecord {
        val pending = unsent.value
        val text = pending?.let { ComposerTextMerge.restored(it.typed, textFlow.value) } ?: textFlow.value
        val held = (pending?.chips.orEmpty() + chips.value).distinctBy { it.id }
        if (createdFor == null || createdFor == draft) return DraftRecord(text, createdSessionId.value, held, files.value)
        return DraftRecord(text, null, held, files.value.map { it.copy(uploadedId = null) })
    }
}
