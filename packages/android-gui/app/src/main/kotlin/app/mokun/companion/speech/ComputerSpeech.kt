package app.mokun.companion.speech

import app.mokun.client.api.ActionReply
import app.mokun.client.connection.CompanionConnection
import app.mokun.kit.speech.SpeechEngine
import app.mokun.kit.speech.SpeechModelTransport
import app.mokun.kit.speech.SpeechPlayback
import app.mokun.kit.speech.SpeechStatus
import app.mokun.speech.VoiceHost
import app.mokun.speech.VoiceProblem
import java.io.File
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** What a computer last said of its speech plane. [missing]: it answered, but does not know the speech methods (an older computer). */
internal class ComputerStatus {
    val status = MutableStateFlow<SpeechStatus?>(null)

    @Volatile var missing: Boolean = false
}

/**
 * One computer's speech plane, as the phone uses it: the voice and pace it stores (every client speaks alike),
 * the terms the person accepts once, and the model files it gives. This is the [VoiceHost] of the local voice.
 */
internal class ComputerSpeech(
    private val hub: VoiceHub,
    private val connection: CompanionConnection,
    private val kept: ComputerStatus,
) : VoiceHost {
    /** The last status the computer sent; null before the first answer. */
    val status: StateFlow<SpeechStatus?> = kept.status

    /** Asks the computer; keeps and returns the answer, or the last one when it does not answer. */
    suspend fun refresh(): SpeechStatus? {
        when (val reply = connection.actions.call("speechStatus")) {
            is ActionReply.NoAnswer -> Unit
            is ActionReply.Answered -> {
                val fresh = reply.takeIf { it.isOk }?.decodeResult(SpeechStatus.serializer())
                kept.missing = fresh == null && !reply.isOk
                if (fresh != null) kept.status.value = fresh
            }
        }
        return kept.status.value
    }

    /** Saves the voice (null: automatic) and pace in the computer's settings. */
    suspend fun setPreferences(voiceId: String?, speed: Double): Boolean {
        val params = buildJsonObject {
            put("speed", speed)
            put("voiceId", voiceId?.let(::JsonPrimitive) ?: JsonNull)
        }
        if (!succeeded(connection.actions.call("speechSetPreferences", params))) return false
        refresh()
        return true
    }

    private suspend fun acceptTerms(version: Int): Boolean {
        val reply = connection.actions.call("speechAcceptTerms", buildJsonObject { put("version", version) })
        return succeeded(reply).also { if (it) refresh() }
    }

    private fun succeeded(reply: ActionReply): Boolean =
        reply is ActionReply.Answered && reply.isOk && ((reply.result as? JsonObject)?.get("success") as? JsonPrimitive)?.booleanOrNull == true

    override suspend fun prepare(): VoiceProblem? {
        val status = refresh()
        if (status == null) {
            // An older computer has no speech plane: the voice files step then hands over to the system voice.
            if (kept.missing) return null
            return if (hasInstalledModels()) null else VoiceProblem.Unavailable
        }
        if (status.terms.accepted) return null
        if (!hub.prompts.ask(VoicePrompt.Consent(status.terms))) return VoiceProblem.Declined
        return if (acceptTerms(status.terms.version)) null else VoiceProblem.Unavailable
    }

    private suspend fun hasInstalledModels(): Boolean {
        hub.store.refresh()
        return hub.store.installed.value.isNotEmpty()
    }

    override fun playback(): SpeechPlayback = kept.status.value?.playback ?: SpeechPlayback()

    override suspend fun folderOf(engine: SpeechEngine): File =
        hub.store.ensureReady(engine, transport()) { asked, bytes -> hub.prompts.ask(VoicePrompt.Download(asked, bytes)) }

    private fun transport(): SpeechModelTransport {
        if (connection.currentBaseUrl == null) return UnreachableSpeechTransport
        return PinnedSpeechTransport(connection.pinnedHttp.stream) { connection.currentBaseUrl }
    }
}
