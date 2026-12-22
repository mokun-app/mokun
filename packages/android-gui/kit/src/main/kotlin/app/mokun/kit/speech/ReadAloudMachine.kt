package app.mokun.kit.speech

/** Why a message was not read. */
public enum class ReadAloudProblem {
    /** The device has no installed voice for the language that works without the network. */
    NoOfflineVoice,

    /** The voice files are not on the phone and the computer cannot give them now. */
    Unavailable,

    /** The phone has no room for the voice files. */
    NoSpace,
    Failed,
}

/** Which message is being read, and how far. */
public data class ReadAloudState(
    val messageId: String? = null,
    val sentences: Int = 0,
    val done: Int = 0,
    /** The message the last attempt failed on; cleared by the next toggle. */
    val problemMessageId: String? = null,
    val problem: ReadAloudProblem? = null,
    /** Tells two failures of the same message apart. */
    val problemRun: Int = 0,
) {
    val speaking: Boolean get() = messageId != null
}

public sealed interface ReadAloudEffect {
    /** Say these sentences in order; callbacks carry [run]. */
    public data class Speak(val run: Int, val sentences: List<String>, val languageTag: String?) : ReadAloudEffect

    public data object StopSpeaking : ReadAloudEffect
}

/** One message at a time: a tap on a message that is being read stops it, a tap on another one switches. */
public class ReadAloudMachine {
    public var state: ReadAloudState = ReadAloudState()
        private set

    private var run = 0

    /** [markdown] is the message's text as the transcript holds it. */
    public fun toggle(messageId: String, markdown: String, languageTag: String? = null): List<ReadAloudEffect> {
        if (state.messageId == messageId) return stop()
        val effects = mutableListOf<ReadAloudEffect>()
        if (state.speaking) effects += ReadAloudEffect.StopSpeaking
        val sentences = SpeechText.sentences(SpeechText.fromMarkdown(markdown), languageTag)
        run++
        if (sentences.isEmpty()) {
            state = ReadAloudState()
            return effects
        }
        state = ReadAloudState(messageId = messageId, sentences = sentences.size)
        effects += ReadAloudEffect.Speak(run, sentences, languageTag)
        return effects
    }

    /** Stops reading; with [messageId] only when that message is the one being read. */
    public fun stop(messageId: String? = null): List<ReadAloudEffect> {
        if (!state.speaking || (messageId != null && state.messageId != messageId)) return emptyList()
        run++
        state = ReadAloudState()
        return listOf(ReadAloudEffect.StopSpeaking)
    }

    public fun sentenceDone(run: Int, index: Int) {
        if (run != this.run || !state.speaking) return
        val done = maxOf(state.done, index + 1)
        state = if (done >= state.sentences) ReadAloudState() else state.copy(done = done)
    }

    public fun failed(run: Int, problem: ReadAloudProblem): List<ReadAloudEffect> {
        if (run != this.run || !state.speaking) return emptyList()
        val id = state.messageId
        this.run++
        state = ReadAloudState(problemMessageId = id, problem = problem, problemRun = run)
        return listOf(ReadAloudEffect.StopSpeaking)
    }

    /** The run number the last [toggle] started; the platform's callbacks name it. */
    public val currentRun: Int get() = run
}
