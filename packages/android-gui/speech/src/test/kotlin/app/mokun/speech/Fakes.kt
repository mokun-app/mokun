package app.mokun.speech

import app.mokun.kit.speech.AnswerSnapshot
import app.mokun.kit.speech.TalkEvent
import app.mokun.kit.speech.TalkRoute
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

class FakeListening : ListeningEngine {
    var available = true
    val started = mutableListOf<ListeningRequest>()
    var cancels = 0
    var stops = 0
    var released = false
    var installed: List<String>? = null
    var downloads = mutableListOf<String>()
    override var onEvent: (Int, ListeningEvent) -> Unit = { _, _ -> }
    override val supportsOwnTap = true
    override val cancellerOn = true

    override fun isAvailable() = available

    override fun start(request: ListeningRequest) {
        started += request
    }

    override fun stopCapture() {
        stops++
    }

    override fun cancel() {
        cancels++
    }

    override fun release() {
        released = true
    }

    override suspend fun installedLanguages() = installed

    override fun downloadLanguage(languageTag: String): Boolean = downloads.add(languageTag)

    fun emit(session: Int, event: ListeningEvent) = onEvent(session, event)
}

class FakeVoice : VoiceEngine {
    data class Said(val run: Int, val first: Int, val sentences: List<String>, val tag: String?)

    override var sink: VoiceSink? = null
    val said = mutableListOf<Said>()
    var stops = 0
    var shutdowns = 0

    override fun speak(run: Int, firstIndex: Int, sentences: List<String>, languageTag: String?) {
        said += Said(run, firstIndex, sentences, languageTag)
    }

    override fun stop() {
        stops++
    }

    override fun shutdown() {
        shutdowns++
    }
}

class FakeAudio(var route: TalkRoute = TalkRoute(TalkRoute.Output.Wired, inputBuiltIn = true)) : AudioEnvironment {
    override var onEvent: (TalkEvent) -> Unit = {}
    var grant = true
    var acquired = false
    var released = false

    override fun acquire(): Boolean = grant.also { acquired = it }

    override fun currentRoute(): TalkRoute = route

    override fun release() {
        released = true
    }
}

class FakeHost : TalkHost {
    val sent = mutableListOf<Pair<String, String>>()
    var accept = true
    private val flow = MutableStateFlow(AnswerSnapshot(false, null, emptyList()))
    override val snapshots: StateFlow<AnswerSnapshot> = flow

    override suspend fun send(text: String, clientMessageId: String): Boolean {
        sent += text to clientMessageId
        return accept
    }

    fun show(snapshot: AnswerSnapshot) {
        flow.value = snapshot
    }
}

class FakeFocus : ReadingFocus {
    var grant = true
    var held = false
    var onLost: () -> Unit = {}

    override fun acquire(onLost: () -> Unit): Boolean {
        this.onLost = onLost
        held = grant
        return grant
    }

    override fun release() {
        held = false
    }
}
