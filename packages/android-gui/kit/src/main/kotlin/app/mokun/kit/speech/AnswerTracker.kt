package app.mokun.kit.speech

/** One assistant row of the chat that has text. */
public data class AnswerMessage(val id: String, val text: String)

/** What the state stream says of the chat at one moment, reduced to what the voice needs. */
public data class AnswerSnapshot(
    val generating: Boolean,
    val streamingText: String?,
    /** Every assistant row with text, in transcript order. */
    val messages: List<AnswerMessage>,
    /** An approval or a question waits in the chat: the run is not stuck, it waits for the person. */
    val awaitingAsk: Boolean = false,
)

/** What a snapshot adds to the answer being spoken. */
public data class AnswerUpdate(
    val sentences: List<String> = emptyList(),
    /** The run of this turn is over and everything of it was handed out. */
    val finished: Boolean = false,
)

/**
 * Turns the state stream of one turn into the sentences to speak, once each, in order. The turn starts
 * where [baseline] ends: rows and a run that were there when the person's words went out are not its answer.
 * While the run streams, a sentence is handed out once the next one has begun (the last may still grow);
 * when a row is committed, only what the stream did not already cover is.
 */
public class AnswerTracker(
    baseline: AnswerSnapshot,
    private val languageTag: String? = null,
) {
    private val known = baseline.messages.map { it.id }.toMutableSet()
    private var waitingForIdle = baseline.generating
    private var armed = !baseline.generating
    private var sawRun = false
    private var liveHanded = 0
    private var done = false

    public fun observe(snapshot: AnswerSnapshot): AnswerUpdate {
        if (done) return AnswerUpdate()
        if (waitingForIdle) {
            known += snapshot.messages.map { it.id }
            if (snapshot.generating) return AnswerUpdate()
            waitingForIdle = false
            armed = true
            return AnswerUpdate()
        }
        if (snapshot.generating) sawRun = true
        val out = mutableListOf<String>()
        var committed = false
        for (message in snapshot.messages.filter { it.id !in known }) {
            committed = true
            known += message.id
            sawRun = true
            val sentences = SpeechText.sentences(SpeechText.fromMarkdown(message.text), languageTag)
            out += sentences.drop(liveHanded)
            liveHanded = 0
        }
        // A row committed in this very frame may still be shown by the stream too: it is spoken once, from the row.
        val live = if (committed) null else snapshot.streamingText
        if (snapshot.generating) out += streamed(live)
        val finished = armed && sawRun && !snapshot.generating
        if (finished) {
            out += streamed(live, flush = true)
            done = true
        }
        return AnswerUpdate(out, finished)
    }

    private fun streamed(text: String?, flush: Boolean = false): List<String> {
        if (text.isNullOrBlank()) return emptyList()
        val sentences = SpeechText.sentences(SpeechText.fromMarkdown(text), languageTag)
        val ready = if (flush) sentences.size else (sentences.size - 1).coerceAtLeast(0)
        if (ready <= liveHanded) return emptyList()
        val fresh = sentences.subList(liveHanded, ready)
        liveHanded = ready
        return fresh
    }
}
