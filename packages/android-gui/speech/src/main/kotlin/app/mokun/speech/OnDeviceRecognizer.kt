package app.mokun.speech

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.speech.RecognitionListener
import android.speech.RecognitionSupport
import android.speech.RecognitionSupportCallback
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import app.mokun.kit.speech.AudioLevel
import java.io.IOException
import java.util.concurrent.Executor
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine

/**
 * The platform's recognizer that runs on the device (`createOnDeviceSpeechRecognizer`). It is the only
 * recognizer this app has: where none exists, [isAvailable] is false and nothing offers dictation, because
 * the other recognizer on a phone may send the sound to a server.
 *
 * One recognizer serves every question and session until [release]. The system gives an app a single connection
 * to its service, so destroying one recognizer cuts off another that has just begun. Words that arrive before a
 * session is ready belong to the one before it and are dropped.
 */
public class OnDeviceRecognizer(private val context: Context) : ListeningEngine {
    private val main = Handler(Looper.getMainLooper())
    private var recognizer: SpeechRecognizer? = null
    private var pipe: Array<ParcelFileDescriptor>? = null
    private var tap: MicCapture? = null

    private var currentSession = 0

    /** The service was gone when a session began, and that session has been given a fresh recognizer once. */
    private var reconnected = false

    override var onEvent: (session: Int, ListeningEvent) -> Unit = { _, _ -> }

    override fun isAvailable(): Boolean = SpeechRecognizer.isOnDeviceRecognitionAvailable(context)

    override val supportsOwnTap: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU

    override val cancellerOn: Boolean get() = tap?.cancellerOn ?: (supportsOwnTap && Canceller.isAvailable())

    override fun start(request: ListeningRequest) {
        reconnected = false
        begin(request)
    }

    private fun begin(request: ListeningRequest) {
        endSession()
        currentSession = request.session
        if (!isAvailable()) return onEvent(request.session, ListeningEvent.Ended(ListeningEnd.Unavailable))
        val listening = connected()
        listening.setRecognitionListener(listener(request))
        val intent = baseIntent(request.languageTag)
        val ownTap = request.ownTap && supportsOwnTap
        if (ownTap && !attachTap(intent)) return onEvent(request.session, ListeningEvent.Ended(ListeningEnd.NoMicrophone))
        if (!ownTap) closeTap()
        listening.startListening(intent)
    }

    override fun stopCapture() {
        recognizer?.stopListening()
        tap?.route(null)
    }

    override fun cancel() {
        endSession()
    }

    override fun release() {
        endSession()
        disconnect()
        closeTap()
    }

    override suspend fun installedLanguages(): List<String>? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || !isAvailable()) return null
        return suspendCancellableCoroutine { continuation ->
            connected().checkRecognitionSupport(
                baseIntent("und"), Executor { main.post(it) },
                object : RecognitionSupportCallback {
                    override fun onSupportResult(recognitionSupport: RecognitionSupport) {
                        continuation.resume(recognitionSupport.installedOnDeviceLanguages)
                    }

                    override fun onError(error: Int) = continuation.resume(null)
                },
            )
        }
    }

    override fun downloadLanguage(languageTag: String): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || !isAvailable()) return false
        connected().triggerModelDownload(baseIntent(languageTag))
        return true
    }

    private fun connected(): SpeechRecognizer =
        recognizer ?: SpeechRecognizer.createOnDeviceSpeechRecognizer(context).also { recognizer = it }

    private fun disconnect() {
        recognizer?.destroy()
        recognizer = null
    }

    private fun baseIntent(languageTag: String): Intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE, languageTag)
        putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
    }

    private fun attachTap(intent: Intent): Boolean {
        val mic = tap ?: MicCapture(::tapLevel).also { tap = it }
        if (!mic.open()) return false
        val fds = try {
            ParcelFileDescriptor.createPipe()
        } catch (_: IOException) {
            return false
        }
        pipe = fds
        mic.route(ParcelFileDescriptor.AutoCloseOutputStream(fds[1]))
        intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, fds[0])
        intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
        intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, android.media.AudioFormat.ENCODING_PCM_16BIT)
        intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, MicCapture.RATE)
        return true
    }

    /** Comes from the tap's thread; the machine reads it on the main one. */
    private fun tapLevel(value: Float) {
        main.post { onEvent(currentSession, ListeningEvent.Level(value)) }
    }

    private fun endSession() {
        recognizer?.cancel()
        tap?.route(null)
        pipe?.forEach { fd ->
            try {
                fd.close()
            } catch (_: IOException) {
                // Closed by the stream already.
            }
        }
        pipe = null
    }

    private fun closeTap() {
        tap?.close()
        tap = null
    }

    private fun listener(request: ListeningRequest) = object : RecognitionListener {
        private val session = request.session
        private var ready = false

        override fun onReadyForSpeech(params: Bundle?) {
            ready = true
            onEvent(session, ListeningEvent.Ready)
        }

        override fun onBeginningOfSpeech() = Unit

        override fun onRmsChanged(rmsdB: Float) {
            if (ready && tap == null) onEvent(session, ListeningEvent.Level(AudioLevel.ofRecognizerDb(rmsdB)))
        }

        override fun onBufferReceived(buffer: ByteArray?) = Unit

        override fun onEndOfSpeech() = Unit

        override fun onError(error: Int) {
            if (session != currentSession) return
            if (error == SpeechRecognizer.ERROR_SERVER_DISCONNECTED) disconnect()
            if (!ready && !reconnected && error == SpeechRecognizer.ERROR_SERVER_DISCONNECTED) {
                reconnected = true
                begin(request)
            } else {
                onEvent(session, ListeningEvent.Ended(endOf(error)))
            }
        }

        override fun onResults(results: Bundle?) {
            if (!ready) return
            best(results)?.let { onEvent(session, ListeningEvent.Final(it)) }
            onEvent(session, ListeningEvent.Ended(ListeningEnd.Normal))
        }

        override fun onPartialResults(partialResults: Bundle?) {
            if (ready) best(partialResults)?.let { onEvent(session, ListeningEvent.Partial(it)) }
        }

        override fun onEvent(eventType: Int, params: Bundle?) = Unit
    }

    private fun best(bundle: Bundle?): String? =
        bundle?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.takeIf { it.isNotBlank() }

    private fun endOf(error: Int): ListeningEnd = when (error) {
        SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> ListeningEnd.NoSpeech
        SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> ListeningEnd.Busy
        SpeechRecognizer.ERROR_AUDIO -> ListeningEnd.NoMicrophone
        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> ListeningEnd.PermissionDenied
        SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED, SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE -> ListeningEnd.LanguageMissing
        SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT, SpeechRecognizer.ERROR_SERVER,
        SpeechRecognizer.ERROR_CANNOT_CHECK_SUPPORT,
        -> ListeningEnd.Unavailable
        else -> ListeningEnd.Other
    }
}
