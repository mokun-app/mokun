package app.mokun.speech

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import app.mokun.kit.speech.DeviceKind
import app.mokun.kit.speech.TalkEvent
import app.mokun.kit.speech.TalkRoute
import app.mokun.kit.speech.TalkRoutes

/**
 * What the device's audio does around a conversation: the focus other apps and calls take, the headphones
 * that are pulled out, a call that starts, the devices that come and go. The conversation holds the focus
 * from [acquire] to [release] and speaks over a Bluetooth headset through its communication device.
 */
public class AndroidAudioEnvironment(
    context: Context,
    /** Whether the microphone tap has an echo canceller on; asked when the route changes. */
    private val cancellerOn: () -> Boolean = { false },
) : AudioEnvironment {
    private val appContext = context.applicationContext
    private val audio = appContext.getSystemService(AudioManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private var focus: AudioFocusRequest? = null
    private var held = false
    private var routedToBluetooth = false

    override var onEvent: (TalkEvent) -> Unit = {}

    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        when (change) {
            AudioManager.AUDIOFOCUS_LOSS -> onEvent(TalkEvent.FocusLost(permanent = true))
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> onEvent(TalkEvent.FocusLost(permanent = false))
            AudioManager.AUDIOFOCUS_GAIN -> onEvent(TalkEvent.FocusGained)
        }
    }

    private val noisy = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) onEvent(TalkEvent.BecomingNoisy)
        }
    }

    private val devices = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>) = routeMoved()

        override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>) = routeMoved()
    }

    private var inCall = false
    private val mode = AudioManager.OnModeChangedListener { now ->
        val call = now == AudioManager.MODE_IN_CALL || now == AudioManager.MODE_RINGTONE || now == AudioManager.MODE_CALL_SCREENING
        if (call == inCall) return@OnModeChangedListener
        inCall = call
        onEvent(if (call) TalkEvent.FocusLost(permanent = false) else TalkEvent.FocusGained)
    }

    override fun acquire(): Boolean {
        if (held) return true
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(
                AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build(),
            )
            .setOnAudioFocusChangeListener(focusListener, main)
            .build()
        if (audio.requestAudioFocus(request) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) return false
        focus = request
        held = true
        appContext.registerReceiver(noisy, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), Context.RECEIVER_NOT_EXPORTED)
        audio.registerAudioDeviceCallback(devices, main)
        audio.addOnModeChangedListener({ main.post(it) }, mode)
        useBluetoothHeadset()
        return true
    }

    override fun currentRoute(): TalkRoute = TalkRoutes.of(
        audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).map { kindOf(it.type) },
        audio.getDevices(AudioManager.GET_DEVICES_INPUTS).map { kindOf(it.type) },
    )

    override fun release() {
        if (!held) return
        held = false
        unregister(noisy)
        audio.unregisterAudioDeviceCallback(devices)
        audio.removeOnModeChangedListener(mode)
        if (routedToBluetooth) {
            audio.clearCommunicationDevice()
            audio.mode = AudioManager.MODE_NORMAL
            routedToBluetooth = false
        }
        focus?.let(audio::abandonAudioFocusRequest)
        focus = null
    }

    private fun unregister(receiver: BroadcastReceiver) {
        try {
            appContext.unregisterReceiver(receiver)
        } catch (_: IllegalArgumentException) {
            // Never registered: acquire was refused before it.
        }
    }

    private fun routeMoved() {
        useBluetoothHeadset()
        onEvent(TalkEvent.RouteChanged(currentRoute(), cancellerOn()))
    }

    /** A Bluetooth headset has a microphone only on its call link: make it the communication device. */
    private fun useBluetoothHeadset() {
        val headset = audio.availableCommunicationDevices.firstOrNull {
            it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || it.type == AudioDeviceInfo.TYPE_BLE_HEADSET
        }
        if (headset == null) {
            if (routedToBluetooth) {
                audio.clearCommunicationDevice()
                audio.mode = AudioManager.MODE_NORMAL
                routedToBluetooth = false
            }
            return
        }
        if (routedToBluetooth) return
        audio.mode = AudioManager.MODE_IN_COMMUNICATION
        routedToBluetooth = try {
            audio.setCommunicationDevice(headset)
        } catch (_: SecurityException) {
            false
        }
        if (!routedToBluetooth) audio.mode = AudioManager.MODE_NORMAL
    }

    private fun kindOf(type: Int): DeviceKind = when (type) {
        AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES -> DeviceKind.Wired
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLE_HEADSET,
        AudioDeviceInfo.TYPE_BLE_SPEAKER, AudioDeviceInfo.TYPE_BLE_BROADCAST, AudioDeviceInfo.TYPE_HEARING_AID,
        -> DeviceKind.Bluetooth
        AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_ACCESSORY -> DeviceKind.Usb
        AudioDeviceInfo.TYPE_HDMI, AudioDeviceInfo.TYPE_HDMI_ARC, AudioDeviceInfo.TYPE_HDMI_EARC, AudioDeviceInfo.TYPE_DOCK,
        AudioDeviceInfo.TYPE_LINE_ANALOG, AudioDeviceInfo.TYPE_LINE_DIGITAL, AudioDeviceInfo.TYPE_AUX_LINE,
        AudioDeviceInfo.TYPE_IP, AudioDeviceInfo.TYPE_BUS,
        -> DeviceKind.Other
        // Its own speakers and microphones, and the inner ones every phone lists (call audio, the echo reference).
        else -> DeviceKind.BuiltIn
    }
}
