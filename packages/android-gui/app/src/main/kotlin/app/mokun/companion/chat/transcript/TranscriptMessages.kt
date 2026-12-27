package app.mokun.companion.chat.transcript

import app.mokun.client.wire.ApprovalMode
import app.mokun.client.wire.ChatMessage
import app.mokun.client.wire.LiveTurnPresentation
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.companion.chat.rail.toRailStep
import app.mokun.kit.rail.RailNarration

/** Which stored messages the phone draws, and what each row needs to know about its neighbours. */
internal object TranscriptMessages {
    /** The conversation itself, a compaction divider and an e-mail draft card; tool rows stay on the computer. */
    fun isTranscriptRow(m: ChatMessage): Boolean =
        !m.isControlRow &&
            (m.role == "user" || m.role == "assistant" || (m.role == "system" && m.compaction != null) || m.emailDraft != null) &&
            !isHollowAssistant(m)

    /** An assistant row with nothing to draw: the carrier of a tool call, whose steps sit on the final answer's rail. */
    fun isHollowAssistant(m: ChatMessage): Boolean =
        m.role == "assistant" && m.text.orEmpty().isBlank() && m.turnPresentation == null && m.citations.isEmpty() &&
            m.planApproval != true && m.openWorkCard == null && attachmentChips(m).isEmpty()

    /** E-mail draft cards sit at the end of their turn, after its answer and before the next user message. */
    fun placed(rows: List<ChatMessage>): List<ChatMessage> {
        val placed = ArrayList<ChatMessage>(rows.size)
        val cards = ArrayList<ChatMessage>()
        for (row in rows) {
            if (row.emailDraft != null) {
                cards += row
                continue
            }
            if (row.role == "user") {
                placed += cards
                cards.clear()
            }
            placed += row
        }
        return placed + cards
    }

    /** Ids of rows the rails already paint as mid-turn prose; a row that carries a rail stays. */
    fun coveredIds(messages: List<ChatMessage>, liveTurn: LiveTurnPresentation?): Set<String> {
        val rows = messages.map { RailNarration.Row(it.id, it.turnPresentation?.steps?.mapNotNull(TurnStepSnapshot::toRailStep)) }
        return RailNarration.coveredIds(rows, liveTurn?.steps?.mapNotNull(TurnStepSnapshot::toRailStep).orEmpty())
    }

    /** The newest marked plan turn's card may be answered, and only while the chat is in plan mode. */
    fun planCardId(messages: List<ChatMessage>, mode: ApprovalMode?): String? =
        if (mode == ApprovalMode.Plan) messages.lastOrNull { it.planApproval == true }?.id else null

    /** The checkpoint run of the user message that started the turn each message belongs to. */
    fun revertRunIds(messages: List<ChatMessage>): Map<String, String> {
        val result = HashMap<String, String>()
        var lastUserRun: String? = null
        for (message in messages) {
            lastUserRun?.let { result[message.id] = it }
            if (message.role == "user") lastUserRun = message.checkpointRunId
        }
        return result
    }

    /** Images (`attachmentPaths`), then documents, as the chips of a sent message. */
    fun attachmentChips(m: ChatMessage): List<AttachmentChip> {
        val images = m.attachmentPaths.mapIndexed { index, path ->
            AttachmentChip("img-$index-$path", fileName(path), isImage = true, path = path)
        }
        val documents = m.documentAttachments.mapIndexed { index, doc ->
            val name = doc.filename ?: doc.originalPath?.let(::fileName)
            AttachmentChip("doc-$index-${doc.id ?: name}", name.orEmpty(), isImage = false, path = null)
        }
        return images + documents
    }

    private fun fileName(path: String): String = path.trimEnd('/').substringAfterLast('/')
}

/** One chip on a sent user message: a picture (opens through the chat's file links) or a document. */
internal data class AttachmentChip(val id: String, val name: String, val isImage: Boolean, val path: String?)
