package app.mokun.companion.speech

import android.content.ComponentCallbacks2
import android.content.Context
import android.content.res.Configuration
import app.mokun.client.connection.CompanionConnection
import app.mokun.speech.SherpaSynthesizer
import app.mokun.speech.SpeechModelStore
import app.mokun.speech.Synthesizer
import java.io.File

/**
 * What the phone's voice shares across read-aloud, talk mode and Settings: the downloaded models, the one
 * on-device engine (hundreds of MB while loaded), and the questions put to the person. One per process; the
 * models sit in app-private storage, which the backup rules leave out.
 */
internal class VoiceHub private constructor(context: Context) {
    val store = SpeechModelStore(File(context.filesDir, "speech-models"))
    val synthesizer: Synthesizer = SherpaSynthesizer()
    val prompts = VoicePrompts()

    private val statuses = mutableMapOf<String, ComputerStatus>()

    init {
        context.registerComponentCallbacks(
            object : ComponentCallbacks2 {
                override fun onTrimMemory(level: Int) {
                    // From the moment the screen is hidden nothing speaks; the engine loads again on the next sentence.
                    if (level >= ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) synthesizer.unload()
                }

                override fun onConfigurationChanged(newConfig: Configuration) = Unit

                @Deprecated("Replaced by onTrimMemory")
                override fun onLowMemory() = synthesizer.unload()
            },
        )
    }

    /** The speech plane of [connection]'s computer; its last status is kept per computer. */
    fun speechFor(connection: CompanionConnection): ComputerSpeech {
        val kept = synchronized(statuses) { statuses.getOrPut(connection.host.id) { ComputerStatus() } }
        return ComputerSpeech(this, connection, kept)
    }

    companion object {
        @Volatile private var instance: VoiceHub? = null

        fun of(context: Context): VoiceHub =
            instance ?: synchronized(this) { instance ?: VoiceHub(context.applicationContext).also { instance = it } }
    }
}
