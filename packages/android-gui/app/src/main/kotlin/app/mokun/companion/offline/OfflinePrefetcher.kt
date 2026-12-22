package app.mokun.companion.offline

import app.mokun.client.wire.ChatMessage
import app.mokun.client.wire.LiveTurnPresentation
import app.mokun.client.wire.PresentationPhase
import app.mokun.client.wire.SessionSummary
import app.mokun.client.wire.Wire
import app.mokun.kit.offline.OfflinePrefetch
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject

/**
 * The quiet fetch that keeps the newest chats readable without the computer: transcripts of the chats the
 * phone holds no fresh copy of, and for the newest few their long texts and step data. It stops the moment
 * the conditions no longer hold (the app left the screen, a metered network, data saver) or it is cancelled.
 */
class OfflinePrefetcher(
    private val reader: ChatReader,
    private val copy: HostCopy,
    private val conditions: () -> OfflinePrefetch.Conditions,
    /** The chat the live stream writes; it is not fetched. */
    private val onScreen: () -> String?,
) {
    /** One pass over [sessions]; returns the chats written. */
    suspend fun run(sessions: List<SessionSummary>): Int {
        val candidates = sessions.map { OfflinePrefetch.Candidate(it.id, it.updatedAt, it.isDesignProject, it.isArchived) }
        val ages = copy.writtenAges(candidates.map { it.id })
        var written = 0
        for ((rank, target) in OfflinePrefetch.targets(candidates) { ages[it] }.withIndex()) {
            if (!mayContinue()) return written
            if (target.id == onScreen()) continue
            val messages = reader.peek(target.id)?.get("messages") as? JsonArray ?: continue
            if (messages.isEmpty()) continue
            val todos = copy.transcript(target.id)?.todos
            copy.saveTranscript(KeptTranscript(target.id, messages, todos))
            written++
            if (rank < OfflinePrefetch.DETAILED_CHATS) fetchDetails(target.id, messages)
        }
        return written
    }

    private suspend fun fetchDetails(sessionId: String, messages: JsonArray) {
        val facts = messages.mapNotNull(::factsOf)
        val details = OfflinePrefetch.details(facts)
        for (turnId in details.turnIds) {
            if (!mayContinue()) return
            val turn = reader.turn(sessionId, turnId) ?: continue
            if (settled(turn)) copy.saveTurn(sessionId, turnId, turn)
        }
        for (messageId in details.textMessageIds) {
            if (!mayContinue()) return
            reader.fullText(sessionId, messageId)?.let { copy.saveFullText(sessionId, messageId, it) }
        }
    }

    private suspend fun mayContinue(): Boolean {
        currentCoroutineContext().ensureActive()
        return OfflinePrefetch.allows(conditions())
    }

    private fun factsOf(row: kotlinx.serialization.json.JsonElement): OfflinePrefetch.MessageFacts? {
        val message = Wire.row(ChatMessage.serializer(), row) ?: return null
        val turn = message.turnPresentation
        return OfflinePrefetch.MessageFacts(message.id, turn?.turnId, turn?.bodiesDeferred == true, message.textDeferred == true)
    }

    /** Only a turn whose steps all settled is final; a running one would freeze half-done. */
    private fun settled(turn: JsonObject): Boolean {
        val presentation = Wire.row(LiveTurnPresentation.serializer(), turn["turnPresentation"]) ?: return false
        return presentation.steps.isNotEmpty() && presentation.steps.all {
            it.phase == PresentationPhase.Completed || it.phase == PresentationPhase.Failed || it.phase == PresentationPhase.Cancelled
        }
    }
}
