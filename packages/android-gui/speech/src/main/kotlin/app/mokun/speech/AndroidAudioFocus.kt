package app.mokun.speech

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Handler
import android.os.Looper

/** The audio focus a reading holds while it speaks. */
public interface ReadingFocus {
    /** Takes the focus; false when the system refuses. [onLost] runs when another app, a call or pulled headphones end the reading. */
    public fun acquire(onLost: () -> Unit): Boolean

    public fun release()
}

/** A reading may be ducked by nothing and ends when anything else wants the audio or the headphones go. */
public class AndroidAudioFocus(context: Context) : ReadingFocus {
    private val appContext = context.applicationContext
    private val audio = appContext.getSystemService(AudioManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private var request: AudioFocusRequest? = null
    private var lost: () -> Unit = {}
    private var receiver: BroadcastReceiver? = null

    override fun acquire(onLost: () -> Unit): Boolean {
        release()
        lost = onLost
        val built = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
            .setAudioAttributes(
                AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build(),
            )
            .setOnAudioFocusChangeListener({ change -> if (change < 0) lost() }, main)
            .build()
        if (audio.requestAudioFocus(built) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) return false
        request = built
        val noisy = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) = lost()
        }
        appContext.registerReceiver(noisy, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), Context.RECEIVER_NOT_EXPORTED)
        receiver = noisy
        return true
    }

    override fun release() {
        receiver?.let {
            try {
                appContext.unregisterReceiver(it)
            } catch (_: IllegalArgumentException) {
                // Already gone with the context.
            }
        }
        receiver = null
        request?.let(audio::abandonAudioFocusRequest)
        request = null
    }
}
