package app.mokun.companion.drawer

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import app.mokun.companion.R
import app.mokun.design.components.BreathingDot
import app.mokun.design.theme.MokunTheme

/** The small dot of a chat row: breathing while it runs, the accent while it waits for the person, the danger tone after a failure. */
@Composable
fun ActivityBadge(indicator: ActivityIndicator?, modifier: Modifier = Modifier) {
    val colors = MokunTheme.colors
    val label = when (indicator) {
        ActivityIndicator.Waiting -> stringResource(R.string.activity_waiting)
        ActivityIndicator.Running -> stringResource(R.string.activity_running)
        ActivityIndicator.Failed -> stringResource(R.string.activity_failed)
        null -> return
    }
    when (indicator) {
        ActivityIndicator.Running -> BreathingDot(colors.accent, DrawerMetrics.statusDot, label, modifier)
        else -> Box(
            modifier
                .size(DrawerMetrics.statusDot)
                .background(if (indicator == ActivityIndicator.Failed) colors.danger else colors.accent, CircleShape)
                .semantics { contentDescription = label },
        )
    }
}
