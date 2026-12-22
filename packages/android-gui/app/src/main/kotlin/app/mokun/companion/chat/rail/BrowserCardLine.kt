package app.mokun.companion.chat.rail

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import app.mokun.client.wire.PresentationPhase
import app.mokun.companion.R
import app.mokun.companion.browser.BrowserTarget
import app.mokun.design.components.BreathingDot
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** One stretch of browser calls (the runtime folds them, this draws): where it was, what it did, and the page one tap away. */
@Composable
internal fun BrowserCardLine(card: BrowserCard, onShow: (BrowserTarget) -> Unit) {
    val colors = MokunTheme.colors
    val failed = card.phase == PresentationPhase.Failed
    val running = card.phase == PresentationPhase.Running || card.phase == PresentationPhase.Pending
    Row(Modifier.fillMaxWidth().padding(vertical = Space.s10).testTag("BrowserCard"), horizontalArrangement = Arrangement.spacedBy(Space.s12)) {
        Box(Modifier.width(GlyphColumn), contentAlignment = Alignment.Center) {
            if (running) {
                BreathingDot(colors.accent, IconSize.statusDot, stringResource(R.string.tr_running))
            } else {
                MokunIcon(if (failed) AppGlyphs.Close else AppGlyphs.Compass, null, size = IconSize.title, tint = if (failed) colors.danger else colors.inkMuted)
            }
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
            Text(card.title, style = MokunText.chrome(TypeSize.label, FontWeight.SemiBold, if (failed) colors.danger else colors.ink), maxLines = 1, overflow = TextOverflow.MiddleEllipsis)
            if (card.steps.isNotEmpty()) StepLabels(card.steps.map { it.label })
            if (card.showUrl != null || card.showTabId != null) {
                Text(
                    stringResource(R.string.tr_show_in_browser),
                    Modifier.clickable(role = Role.Button) { onShow(BrowserTarget(tabId = card.showTabId)) }.heightIn(min = TouchTarget).wrapContentHeight(Alignment.CenterVertically),
                    style = MokunText.chrome(TypeSize.label, color = colors.accent),
                )
            }
        }
    }
}

/** What the calls did, the newest one strong. */
@Composable
private fun StepLabels(labels: List<String>) {
    val colors = MokunTheme.colors
    val text = buildAnnotatedString {
        labels.dropLast(1).forEach { append("$it · ") }
        withStyle(SpanStyle(color = colors.inkSecondary, fontWeight = FontWeight.SemiBold)) { append(labels.last()) }
    }
    Text(text, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted), maxLines = 2, overflow = TextOverflow.Ellipsis)
}
