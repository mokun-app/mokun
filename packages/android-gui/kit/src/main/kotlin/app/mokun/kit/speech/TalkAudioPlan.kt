package app.mokun.kit.speech

/** Which devices talk mode's microphone and speaker are, and what that means for echo. */
public data class TalkRoute(
    val output: Output,
    /** The microphone is the phone's own. */
    val inputBuiltIn: Boolean,
    /** Input and output are one device (a headset). */
    val sharesDeviceWithInput: Boolean = false,
) {
    public enum class Output { BuiltIn, Wired, Bluetooth, Usb, Other }

    /** Which devices these are; a change of it means the listening has to be set up again. */
    public val fingerprint: String get() = "$output|$inputBuiltIn|$sharesDeviceWithInput"
}

/** Whether talk may listen while its answer plays. */
public object TalkAudioPlan {
    /** The answer cannot reach the microphone through the air: headphones on a jack or a link, or a headset. */
    public fun isolatesPlayback(route: TalkRoute): Boolean = when (route.output) {
        TalkRoute.Output.Wired, TalkRoute.Output.Bluetooth -> true
        TalkRoute.Output.Usb -> route.sharesDeviceWithInput
        TalkRoute.Output.BuiltIn, TalkRoute.Output.Other -> false
    }

    /**
     * The echo canceller removes the answer well enough only between the phone's own microphone and
     * speaker (one device clock); beside any other output the recognizer would hear the answer and turn
     * it into barge-ins and turns of its own. [cancellerWorks] is what the app saw of the canceller (it
     * exists, is on, and has not been caught letting the voice through), not what the platform promises.
     */
    public fun listensWhilePlaying(route: TalkRoute, cancellerWorks: Boolean): Boolean =
        isolatesPlayback(route) || (cancellerWorks && route.inputBuiltIn && route.output == TalkRoute.Output.BuiltIn)
}

/** The kinds of audio device the route rules tell apart. */
public enum class DeviceKind { BuiltIn, Wired, Bluetooth, Usb, Other }

/** The route talk mode is on, from the devices the system lists. */
public object TalkRoutes {
    /**
     * The platform sends sound to the most specific device it has: a jack beats a Bluetooth link beats USB
     * beats any other sink (HDMI, a line, a dock), and the phone's speaker is last. The microphone is the
     * phone's own unless an external input is present.
     */
    public fun of(outputs: List<DeviceKind>, inputs: List<DeviceKind>): TalkRoute {
        val output = listOf(DeviceKind.Wired, DeviceKind.Bluetooth, DeviceKind.Usb, DeviceKind.Other)
            .firstOrNull { it in outputs }
            ?.let(::outputOf) ?: TalkRoute.Output.BuiltIn
        val external = inputs.any { it != DeviceKind.BuiltIn }
        return TalkRoute(output, inputBuiltIn = !external, sharesDeviceWithInput = output == TalkRoute.Output.Usb && DeviceKind.Usb in inputs)
    }

    private fun outputOf(kind: DeviceKind): TalkRoute.Output = when (kind) {
        DeviceKind.Wired -> TalkRoute.Output.Wired
        DeviceKind.Bluetooth -> TalkRoute.Output.Bluetooth
        DeviceKind.Usb -> TalkRoute.Output.Usb
        DeviceKind.Other -> TalkRoute.Output.Other
        DeviceKind.BuiltIn -> TalkRoute.Output.BuiltIn
    }
}
