package app.mokun.speech

import app.mokun.kit.speech.SpeechEngine
import java.io.File

/** Mono sound from an engine. */
public class Pcm(public val samples: FloatArray, public val sampleRate: Int) {
    public val seconds: Double get() = samples.size.toDouble() / sampleRate
}

public class SynthesisRequest(public val engine: SpeechEngine, public val text: String, public val language: String, public val sid: Int)

/** Lets the caller stop a synthesis that already runs: the engine asks between its internal steps. */
public class CancelFlag {
    @Volatile
    public var isCancelled: Boolean = false
        private set

    public fun cancel() {
        isCancelled = true
    }
}

/** An engine produced no sound, or could not be loaded. */
public class SynthesisFailure(message: String) : Exception(message)

/** On-device synthesis. Calls suspend until the one native thread has the answer. */
public interface Synthesizer {
    /** Loads [engine] ahead of its first request. */
    public suspend fun prewarm(engine: SpeechEngine, folder: File)

    /** Throws [SynthesisFailure], or a cancellation when [cancel] was set. */
    public suspend fun synthesize(request: SynthesisRequest, folder: File, cancel: CancelFlag): Pcm

    /** Drops the loaded engines (memory); the next request loads them again. */
    public fun unload()
}

/** Plays synthesized chunks one behind the other without a gap. Callbacks come from the player's own thread. */
public interface ChunkPlayer {
    /** Seconds of sound queued and not yet played; synthesis waits on it to stay a little ahead. */
    public val queuedSeconds: Double

    /** The loudness of what plays right now, 0..1; 0 in silence. Read from any thread. */
    public val level: Float

    /** Queues [pcm] at [speed]; [onStarted] when its first sample plays, [onDone] when it was heard to its end. */
    public fun enqueue(pcm: Pcm, speed: Float, onStarted: () -> Unit, onDone: () -> Unit)

    /** Silences the output and drops what is queued; nothing is reported for it. */
    public fun stop()

    public fun release()
}
