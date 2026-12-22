package app.mokun.speech

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.media.PlaybackParams
import app.mokun.kit.speech.AudioLevel
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.roundToLong

/** Which of the phone's audio paths a voice plays on. */
public enum class VoiceUse {
    /** A message read out loud: the assistant's speech. */
    ReadAloud,

    /** A conversation: the voice-communication path, the one the microphone's echo canceller listens to. */
    Talk,
}

/**
 * Streams float sound through one [AudioTrack] fed by a thread of its own. Chunks follow each other in the
 * track's buffer, so there is no gap; "started" and "done" are the track's playback position passing a
 * chunk's first and last frame. The speed changes the pace and keeps the pitch. A chunk of another sample
 * rate waits for the one before it and gets a track of its own rate.
 */
public class AudioTrackPlayer(private val use: VoiceUse) : ChunkPlayer {
    private class Item(
        val pcm: Pcm,
        val speed: Float,
        val onStarted: () -> Unit,
        val onDone: () -> Unit,
        val generation: Int,
    )

    private class Written(val item: Item, val startFrame: Long, val endFrame: Long, var started: Boolean = false)

    private val inbox = LinkedBlockingQueue<Item>()
    private val queuedMs = AtomicLong()

    @Volatile private var generation = 0

    @Volatile private var closed = false

    @Volatile private var live: AudioTrack? = null

    @Volatile override var level: Float = 0f
        private set
    private val thread = Thread(::run, "mokun-voice-out").apply { isDaemon = true }

    override val queuedSeconds: Double get() = queuedMs.get() / MS_PER_SECOND

    init {
        thread.start()
    }

    override fun enqueue(pcm: Pcm, speed: Float, onStarted: () -> Unit, onDone: () -> Unit) {
        queuedMs.addAndGet(millis(pcm))
        inbox.put(Item(pcm, speed, onStarted, onDone, generation))
    }

    override fun stop() {
        generation++
        inbox.clear()
        queuedMs.set(0)
        try {
            live?.pause()
        } catch (_: IllegalStateException) {
            // The track is being replaced; the thread flushes it.
        }
    }

    override fun release() {
        closed = true
        stop()
        thread.interrupt()
    }

    private fun run() {
        val written = ArrayDeque<Written>()
        var track: AudioTrack? = null
        var frames = 0L
        var seen = generation
        var idleSince = 0L
        try {
            while (!closed) {
                if (seen != generation) {
                    seen = generation
                    track?.let(::silence)
                    written.clear()
                    frames = 0
                    continue
                }
                report(track, written)
                val item = inbox.poll(if (written.isEmpty()) IDLE_POLL_MS else BUSY_POLL_MS, java.util.concurrent.TimeUnit.MILLISECONDS)
                if (item == null) {
                    if (written.isEmpty() && track != null && System.nanoTime() - idleSince > IDLE_RELEASE_NS) {
                        track.release()
                        track = null
                        live = null
                    }
                    continue
                }
                if (item.generation != generation) continue
                if (track != null && track.sampleRate != item.pcm.sampleRate) {
                    drain(track, written) { seen != generation || closed }
                    track.release()
                    track = null
                    live = null
                    frames = 0
                }
                val target = track ?: create(item.pcm.sampleRate).also {
                    track = it
                    live = it
                    frames = 0
                }
                frames = play(target, item, frames, written) { seen != generation || closed }
                idleSince = System.nanoTime()
            }
        } catch (_: InterruptedException) {
            // Released.
        } finally {
            track?.release()
            live = null
        }
    }

    private fun create(rate: Int): AudioTrack {
        val minimum = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_FLOAT)
        val bytes = maxOf(minimum, rate * Float.SIZE_BYTES / BUFFER_DIVISOR)
        val usage = when (use) {
            VoiceUse.ReadAloud -> AudioAttributes.USAGE_ASSISTANT
            VoiceUse.Talk -> AudioAttributes.USAGE_VOICE_COMMUNICATION
        }
        return AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder().setUsage(usage).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .setAudioFormat(
                AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_FLOAT).setSampleRate(rate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build(),
            )
            .setTransferMode(AudioTrack.MODE_STREAM)
            .setBufferSizeInBytes(bytes)
            .build()
    }

    /** Writes the chunk in slices that notice a stop; returns the frames written to the track so far. */
    private fun play(track: AudioTrack, item: Item, before: Long, written: ArrayDeque<Written>, cancelled: () -> Boolean): Long {
        track.playbackParams = PlaybackParams().setSpeed(item.speed).setPitch(1f)
        if (track.playState != AudioTrack.PLAYSTATE_PLAYING) track.play()
        val samples = item.pcm.samples
        written.addLast(Written(item, before, before + samples.size))
        var at = 0
        while (at < samples.size && !cancelled()) {
            val n = track.write(samples, at, minOf(SLICE_FRAMES, samples.size - at), AudioTrack.WRITE_NON_BLOCKING)
            if (n < 0) break
            at += n
            if (n == 0) Thread.sleep(WRITE_RETRY_MS) else report(track, written)
        }
        return before + samples.size
    }

    /** Tells what the playback position has passed, and measures what it is on. */
    private fun report(track: AudioTrack?, written: ArrayDeque<Written>) {
        if (track == null || written.isEmpty()) return
        val head = track.playbackHeadPosition.toLong() and UINT_MASK
        tell(head, written)
        level = written.firstOrNull()?.let { loudness(it, head) } ?: 0f
    }

    private fun loudness(playing: Written, head: Long): Float {
        val pcm = playing.item.pcm
        return AudioLevel.ofFloat(pcm.samples, (head - playing.startFrame).toInt(), pcm.sampleRate / LEVEL_WINDOWS_PER_SECOND)
    }

    private fun tell(head: Long, written: ArrayDeque<Written>) {
        while (written.isNotEmpty()) {
            val first = written.first()
            if (!first.started && head >= first.startFrame) {
                first.started = true
                first.item.onStarted()
            }
            if (head < first.endFrame) return
            written.removeFirst()
            queuedMs.addAndGet(-millis(first.item.pcm))
            first.item.onDone()
        }
    }

    private fun drain(track: AudioTrack, written: ArrayDeque<Written>, cancelled: () -> Boolean) {
        while (written.isNotEmpty() && !cancelled()) {
            report(track, written)
            Thread.sleep(BUSY_POLL_MS)
        }
    }

    private fun silence(track: AudioTrack) {
        level = 0f
        try {
            track.pause()
            track.flush()
        } catch (_: IllegalStateException) {
            // Already released.
        }
    }

    private fun millis(pcm: Pcm): Long = (pcm.seconds * MS_PER_SECOND).roundToLong()

    private companion object {
        const val MS_PER_SECOND = 1000.0

        /**
         * Loudness is measured over a twentieth of a second: a syllable, not a single wave.
         * @provenance design
         */
        const val LEVEL_WINDOWS_PER_SECOND = 20

        /** The playback position is an unsigned 32-bit count of frames. */
        const val UINT_MASK = 0xFFFFFFFFL

        /**
         * Frames per write: about a tenth of a second, so a stop is heard at once.
         * @provenance design
         */
        const val SLICE_FRAMES = 2_400

        /**
         * Wait before a write that found the buffer full is tried again.
         * @provenance design
         */
        const val WRITE_RETRY_MS = 5L

        /**
         * How often the playback position is read while sound is queued.
         * @provenance design
         */
        const val BUSY_POLL_MS = 15L

        /**
         * How long the thread waits for a chunk while nothing is queued.
         * @provenance design
         */
        const val IDLE_POLL_MS = 250L

        /**
         * A track idle for this long is released, with its audio resources.
         * @provenance design
         */
        const val IDLE_RELEASE_NS = 5_000_000_000L

        /**
         * The track buffers half a second.
         * @provenance design
         */
        const val BUFFER_DIVISOR = 2
    }
}
