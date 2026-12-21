package app.mokun.companion.chat.transcript

import androidx.compose.runtime.Immutable
import app.mokun.client.wire.ChatMessage

/**
 * One row of the transcript's lazy list: a stored message, or the answer the running turn is writing
 * (its activity line and its stream).
 */
@Immutable
internal sealed interface TranscriptRow {
    val key: String

    @Immutable
    data class Message(val message: ChatMessage, override val key: String) : TranscriptRow

    @Immutable
    data class LiveAnswer(override val key: String) : TranscriptRow

    companion object {
        const val ANSWER_PREFIX = "answer:"

        /**
         * The live answer and the finished answer that replaces it share one key, built from the user
         * message they answer. Under a new key the finished row would start with no measured height: the
         * list jumps, and a reader inside a long answer lands somewhere else.
         */
        fun items(rows: List<ChatMessage>, answering: Boolean): List<TranscriptRow> {
            val lastUser = rows.indexOfLast { it.role == "user" }
            val answerKey = ANSWER_PREFIX + (if (lastUser >= 0) rows[lastUser].id else "")
            if (answering) return rows.map { Message(it, it.id) } + LiveAnswer(answerKey)
            val last = rows.lastIndex
            if (last < 0 || rows[last].role != "assistant") return rows.map { Message(it, it.id) }
            return rows.mapIndexed { index, row -> Message(row, if (index == last) answerKey else row.id) }
        }
    }
}
