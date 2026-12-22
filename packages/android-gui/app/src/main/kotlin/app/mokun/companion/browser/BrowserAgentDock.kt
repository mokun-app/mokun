package app.mokun.companion.browser

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.companion.R
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** The one status line over the page while the agent works or the person drives: who drives, the live step, Stop and the hand-over. */
@Composable
internal fun BrowserAgentDock(state: BrowserPaneState, onStop: () -> Unit, onDrive: (String) -> Unit) {
    val colors = MokunTheme.colors
    val driving = state.userDriving
    val headline = stringResource(if (driving) R.string.browser_dock_you else R.string.browser_dock_mokun)
    val intent = state.agentIntent
    val detail = listOfNotNull(
        if (!driving && intent?.stepIndex != null && intent.stepTotal != null) stringResource(R.string.browser_dock_step, intent.stepIndex, intent.stepTotal) else null,
        state.lastAction?.label,
    ).joinToString(" · ").ifEmpty { null }
    Row(
        Modifier.fillMaxWidth().background(colors.panelMuted).padding(horizontal = Space.s12, vertical = Space.s6).testTag("BrowserAgentDock"),
        horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.CenterVertically,
    ) {
        if (!driving) CircularProgressIndicator(Modifier.size(IconSize.control), color = colors.inkSecondary, strokeWidth = Space.s2)
        Column(Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }, verticalArrangement = Arrangement.spacedBy(Space.s2)) {
            Text(headline, style = MokunText.chrome(TypeSize.caption, FontWeight.SemiBold))
            if (detail != null) Text(detail, style = MokunText.chrome(TypeSize.badge, color = colors.inkMuted), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        MokunButton(stringResource(R.string.browser_dock_stop), onStop, Modifier.testTag("BrowserAgentStop"), look = ButtonLook.Destructive)
        if (driving) {
            MokunButton(stringResource(R.string.browser_dock_resume), { onDrive("release") }, Modifier.testTag("BrowserAgentRelease"), look = ButtonLook.Bordered)
        } else {
            MokunButton(stringResource(R.string.browser_dock_take), { onDrive("take") }, Modifier.testTag("BrowserAgentTake"), look = ButtonLook.Bordered)
        }
    }
}
