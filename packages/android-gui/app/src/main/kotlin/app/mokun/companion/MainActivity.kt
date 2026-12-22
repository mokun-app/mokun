package app.mokun.companion

import app.mokun.companion.notify.NotificationTap
import app.mokun.companion.notify.LocalNotifyHub
import android.app.UiModeManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.content.res.Resources
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.sp
import app.mokun.companion.graph.LocalAppGraph
import app.mokun.companion.navigation.AppNavigation
import app.mokun.companion.navigation.PendingLink
import app.mokun.companion.offline.OfflineRefreshWork
import app.mokun.companion.pairing.UsedPairingLink
import app.mokun.companion.settings.rememberAppPrefs
import app.mokun.design.motion.LocalReducedMotion
import app.mokun.design.motion.rememberReducedMotion
import app.mokun.design.haptics.LocalHaptics
import app.mokun.design.haptics.rememberHaptics
import app.mokun.design.theme.LocalChatTextSize
import app.mokun.design.theme.MokunTheme
import app.mokun.kit.link.CompanionDeepLink

class MainActivity : ComponentActivity() {
    private val pending = PendingLink()

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(transparentBars { it.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES })
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) take(intent)
        val graph = (application as MokunApplication).graph
        OfflineRefreshWork.schedule(applicationContext)
        setContent {
            val prefs = rememberAppPrefs()
            val dark = prefs.appearance.isDark(isSystemInDarkTheme())
            LaunchedEffect(dark) { systemBars(dark) }
            val haptics by rememberUpdatedState(prefs.haptics)
            MokunTheme(darkTheme = dark, increasedContrast = rememberIncreasedContrast()) {
                CompositionLocalProvider(
                    LocalAppGraph provides graph,
                    LocalNotifyHub provides graph.notify,
                    LocalReducedMotion provides rememberReducedMotion().value,
                    LocalHaptics provides rememberHaptics { haptics },
                    LocalChatTextSize provides prefs.chatTextSize.sp,
                ) { AppNavigation(pending) }
            }
        }
    }

    /** The clock and the gesture bar follow the app's own ground, which may be held against the system's. */
    private fun systemBars(dark: Boolean) {
        val style = transparentBars { dark }
        enableEdgeToEdge(style, style)
    }

    private fun transparentBars(dark: (Resources) -> Boolean) = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT, dark)

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        take(intent)
    }

    /** A pairing link opened from outside waits for the navigation to take it; a share link is the composer's. */
    private fun take(intent: Intent?) {
        (application as MokunApplication).graph.notify.taps.deliver(NotificationTap.parse(intent))
        val url = intent?.dataString ?: return
        if (CompanionDeepLink.route(url) is CompanionDeepLink.Pair && !UsedPairingLink(this).isUsed(url)) pending.link.value = url
    }
}

/** The system's contrast setting (Android 14 and later); it follows the person changing it while the app runs. */
@Composable
fun rememberIncreasedContrast(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return false
    val manager = LocalContext.current.getSystemService(Context.UI_MODE_SERVICE) as UiModeManager
    var increased by remember { mutableStateOf(manager.contrast > 0f) }
    val executor = LocalContext.current.mainExecutor
    DisposableEffect(manager) {
        val listener = UiModeManager.ContrastChangeListener { contrast -> increased = contrast > 0f }
        manager.addContrastChangeListener(executor, listener)
        onDispose { manager.removeContrastChangeListener(listener) }
    }
    return increased
}
