package app.mokun.companion.graph

import androidx.compose.runtime.staticCompositionLocalOf

/** The graph of the running app; a screen outside the app (a test) provides its own. */
val LocalAppGraph = staticCompositionLocalOf<AppGraph> { error("AppGraph is missing") }
