package app.mokun.design.haptics

import android.os.Build
import android.view.HapticFeedbackConstants
import android.view.View
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalView

/** The seven named patterns of the app's haptic vocabulary. */
enum class Haptic {
    /** A dry tick for incidental taps. */
    Tap,

    /** A crisp thunk when a message leaves. */
    Send,

    /** A weightier bump for stopping a run. */
    Stop,

    /** A soft detent for toggles and mode switches. */
    Selection,

    /** A satisfying confirm. */
    Success,

    /** A gentle "are you sure". */
    Warning,

    /** Pressing in: long press, voice start. */
    Press,
}

/** The platform feedback constant of a pattern; newer constants where the system has them. */
fun Haptic.constant(sdk: Int = Build.VERSION.SDK_INT): Int = when (this) {
    Haptic.Tap -> HapticFeedbackConstants.CLOCK_TICK
    Haptic.Send -> if (sdk >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.CLOCK_TICK
    Haptic.Stop -> HapticFeedbackConstants.LONG_PRESS
    Haptic.Selection -> if (sdk >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) HapticFeedbackConstants.SEGMENT_TICK else HapticFeedbackConstants.CLOCK_TICK
    Haptic.Success -> if (sdk >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.CONTEXT_CLICK
    Haptic.Warning -> if (sdk >= Build.VERSION_CODES.R) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS
    Haptic.Press -> HapticFeedbackConstants.VIRTUAL_KEY
}

/**
 * Plays patterns on a view. The system's own touch-feedback switch always wins (no flag overrides it); the
 * app's switch is [enabled].
 */
class MokunHaptics(private val view: View?, private val enabled: () -> Boolean = { true }) {
    fun perform(pattern: Haptic) {
        if (!enabled()) return
        view?.performHapticFeedback(pattern.constant())
    }
}

val LocalHaptics = compositionLocalOf { MokunHaptics(null) }

@Composable
fun rememberHaptics(enabled: () -> Boolean = { true }): MokunHaptics {
    val view = LocalView.current
    return remember(view) { MokunHaptics(view, enabled) }
}
