package app.mokun.speech

import android.media.audiofx.AcousticEchoCanceler

/** What the platform says of echo cancellation; the conversation still checks that it works. */
public object Canceller {
    public fun isAvailable(): Boolean = AcousticEchoCanceler.isAvailable()
}
