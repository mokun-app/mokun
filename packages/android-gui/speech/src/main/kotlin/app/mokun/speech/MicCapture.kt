package app.mokun.speech

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import app.mokun.kit.speech.AudioLevel
import java.io.IOException
import java.io.OutputStream

/**
 * The app's own microphone tap: voice-communication source (the one the platform's echo canceller works
 * on) read on a thread of its own, its level reported, its sound written to the stream of the listening
 * session. One tap serves every session of a conversation.
 */
internal class MicCapture(private val onLevel: (Float) -> Unit) {
    private var record: AudioRecord? = null
    private var echo: AcousticEchoCanceler? = null
    private var noise: NoiseSuppressor? = null
    private var thread: Thread? = null

    @Volatile private var sink: OutputStream? = null

    @Volatile private var running = false

    /** The echo canceller exists and is on. Whether it removes the voice is for the machine to find out. */
    val cancellerOn: Boolean get() = echo?.enabled == true

    /** Starts reading; false when the microphone cannot be opened (no permission, taken by a call). */
    @SuppressLint("MissingPermission") // The app asks for the microphone; a refusal lands in the catch below.
    fun open(): Boolean {
        if (record != null) return true
        val bytes = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        if (bytes <= 0) return false
        val created = try {
            AudioRecord(
                MediaRecorder.AudioSource.VOICE_COMMUNICATION, RATE, AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT, maxOf(bytes, FRAME_SAMPLES * 4),
            )
        } catch (_: SecurityException) {
            return false
        } catch (_: IllegalArgumentException) {
            return false
        }
        if (created.state != AudioRecord.STATE_INITIALIZED) {
            created.release()
            return false
        }
        record = created
        if (AcousticEchoCanceler.isAvailable()) echo = AcousticEchoCanceler.create(created.audioSessionId)?.also { it.enabled = true }
        if (NoiseSuppressor.isAvailable()) noise = NoiseSuppressor.create(created.audioSessionId)?.also { it.enabled = true }
        return try {
            created.startRecording()
            running = true
            thread = Thread({ pump(created) }, "mokun-mic").also { it.start() }
            true
        } catch (_: IllegalStateException) {
            close()
            false
        }
    }

    /** Sends the sound to [stream] from now on (null: nowhere); a stream that breaks is dropped. */
    fun route(stream: OutputStream?) {
        val old = sink
        sink = stream
        if (old != null && old !== stream) closeQuietly(old)
    }

    fun close() {
        running = false
        route(null)
        thread?.interrupt()
        thread = null
        echo?.release()
        noise?.release()
        echo = null
        noise = null
        record?.let {
            try {
                it.stop()
            } catch (_: IllegalStateException) {
                // Never started: nothing to stop.
            }
            it.release()
        }
        record = null
    }

    private fun pump(audio: AudioRecord) {
        val frame = ShortArray(FRAME_SAMPLES)
        val bytes = ByteArray(FRAME_SAMPLES * 2)
        while (running) {
            val read = audio.read(frame, 0, frame.size)
            if (read <= 0) {
                if (read < 0) return
                continue
            }
            onLevel(AudioLevel.ofPcm16(frame, read))
            val out = sink ?: continue
            for (i in 0 until read) {
                bytes[2 * i] = (frame[i].toInt() and 0xFF).toByte()
                bytes[2 * i + 1] = (frame[i].toInt() shr 8).toByte()
            }
            try {
                out.write(bytes, 0, read * 2)
            } catch (_: IOException) {
                if (sink === out) sink = null
            }
        }
    }

    private fun closeQuietly(stream: OutputStream) {
        try {
            stream.close()
        } catch (_: IOException) {
            // The reader is gone already.
        }
    }

    companion object {
        const val RATE = 16_000

        /** 20 ms of sound: the level reaches the utterance detector often enough. */
        const val FRAME_SAMPLES = 320
    }
}
