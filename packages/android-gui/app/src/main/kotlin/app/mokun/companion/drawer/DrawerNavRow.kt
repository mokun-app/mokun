package app.mokun.companion.drawer

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import app.mokun.companion.R
import app.mokun.design.components.MokunRow
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space

/** One navigation row of the drawer: a glyph, the label and, when something waits for the person, the accent dot. */
@Composable
fun DrawerNavRow(
    title: String,
    glyph: Int,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    needsYou: Boolean = false,
    isPrimary: Boolean = false,
    bottomGap: Dp = Space.s0,
) {
    val colors = MokunTheme.colors
    MokunRow(
        onClick = onClick,
        modifier = modifier.padding(bottom = bottomGap),
        horizontalPadding = DrawerMetrics.inset,
        verticalPadding = DrawerMetrics.navPadding,
        spacing = DrawerMetrics.glyphSpacing,
        fillInset = DrawerMetrics.fillInset,
    ) {
        Box(Modifier.size(DrawerMetrics.glyph), contentAlignment = Alignment.Center) {
            if (isPrimary) AccentPlus() else MokunIcon(glyph, null, size = DrawerMetrics.glyphFont, tint = colors.ink)
        }
        Text(title, Modifier.weight(1f), style = MokunText.chrome(DrawerMetrics.titleSize), maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (needsYou) {
            val label = stringResource(R.string.activity_waiting)
            Box(Modifier.size(DrawerMetrics.statusDot).background(colors.accent, CircleShape).semantics { contentDescription = label })
        }
    }
}

/** The apricot plus circle of the primary row, larger than the glyph slot it sits in so the label stays in line. */
@Composable
private fun AccentPlus() {
    val roles = MokunTheme.colors.roles
    Box(
        Modifier
            .requiredSize(DrawerMetrics.primaryGlyph)
            .background(Brush.verticalGradient(listOf(Color(roles.accentFillTop), Color(roles.accentFillBottom))), CircleShape),
        contentAlignment = Alignment.Center,
    ) { MokunIcon(AppGlyphs.Plus, null, size = IconSize.toolbar, tint = Color(roles.onAccent)) }
}

/** A quiet link row at the foot of a list, like the Archive row of the chat list. */
@Composable
fun DrawerFootRow(title: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    MokunRow(onClick = onClick, modifier = modifier.padding(top = DrawerMetrics.groupGap), horizontalPadding = DrawerMetrics.inset, verticalPadding = Space.s16) {
        Text(title, Modifier.weight(1f), style = MokunText.chrome(app.mokun.design.tokens.TypeSize.label, color = MokunTheme.colors.inkMuted), maxLines = 1)
    }
}
