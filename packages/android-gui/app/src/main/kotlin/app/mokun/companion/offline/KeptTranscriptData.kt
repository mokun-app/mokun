package app.mokun.companion.offline

import app.mokun.client.wire.LiveTurnPresentation
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.client.wire.Wire
import app.mokun.companion.chat.transcript.TranscriptData

/**
 * The transcript's reads with the phone's copy behind them: a long text that was fetched is kept, and one
 * the computer cannot deliver (or step data it cannot deliver) reads from the copy when the phone holds it.
 * Actions are passed through untouched.
 */
internal class KeptTranscriptData(private val inner: TranscriptData, private val copy: HostCopy) : TranscriptData by inner {
    override suspend fun fullText(sessionId: String, messageId: String): String? {
        inner.fullText(sessionId, messageId)?.let {
            copy.saveFullText(sessionId, messageId, it)
            return it
        }
        return copy.fullText(sessionId, messageId)
    }

    override suspend fun turnSteps(sessionId: String, turnId: String): List<TurnStepSnapshot>? {
        inner.turnSteps(sessionId, turnId)?.let { return it }
        val turn = copy.turn(sessionId, turnId) ?: return null
        return Wire.row(LiveTurnPresentation.serializer(), turn["turnPresentation"])?.steps?.takeIf { it.isNotEmpty() }
    }
}
