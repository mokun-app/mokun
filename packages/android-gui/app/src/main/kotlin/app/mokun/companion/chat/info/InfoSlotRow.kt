package app.mokun.companion.chat.info

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import app.mokun.companion.R
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Opacity
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

internal fun InfoSlot.label(): Int = when (this) {
    InfoSlot.Overview -> R.string.info_overview
    InfoSlot.Files -> R.string.info_files
    InfoSlot.Agents -> R.string.info_agents
    InfoSlot.Background -> R.string.info_background
    InfoSlot.Tools -> R.string.info_tools
}

private fun InfoSlot.glyph(): Int = when (this) {
    InfoSlot.Overview -> AppGlyphs.Grid
    InfoSlot.Files -> AppGlyphs.FileText
    InfoSlot.Agents -> AppGlyphs.Robot
    InfoSlot.Background -> AppGlyphs.Clock
    InfoSlot.Tools -> AppGlyphs.Puzzle
}

/** The icon row that pages the sheet: one glyph per place, a count on the ones where something is running. */
@Composable
internal fun InfoSlotRow(slots: List<InfoSlot>, selected: InfoSlot, running: Map<InfoSlot, Int>, onSelect: (InfoSlot) -> Unit) {
    val colors = MokunTheme.colors
    Row(Modifier.fillMaxWidth().padding(horizontal = Space.s20, vertical = Space.s4), horizontalArrangement = Arrangement.spacedBy(Space.s2)) {
        slots.forEach { slot ->
            val on = slot == selected
            val label = stringResource(slot.label())
            val count = running[slot] ?: 0
            val runningText = if (count > 0) stringResource(R.string.info_running_count, count) else null
            Box(
                Modifier.weight(1f).height(TouchTarget).testTag("InfoSlot-${slot.name}")
                    .background(if (on) colors.ink.copy(alpha = Opacity.hoverFill) else androidx.compose.ui.graphics.Color.Transparent, RoundedCornerShape(Radius.control))
                    .selectable(on, role = Role.Tab) { onSelect(slot) }
                    .clearAndSetSemantics { contentDescription = label; runningText?.let { stateDescription = it } },
                contentAlignment = Alignment.Center,
            ) {
                MokunIcon(slot.glyph(), null, size = IconSize.large, tint = if (on) colors.ink else colors.inkMuted)
                if (count > 0) Badge(count, Modifier.align(Alignment.TopEnd).padding(Space.s4))
            }
        }
    }
}

@Composable
private fun Badge(count: Int, modifier: Modifier) {
    val roles = MokunTheme.colors
    Box(modifier.widthIn(min = Space.s14).background(roles.accent, CircleShape).padding(horizontal = Space.s4), contentAlignment = Alignment.Center) {
        Text(count.toString(), style = MokunText.chrome(TypeSize.micro, FontWeight.SemiBold, roles.onAccent), maxLines = 1)
    }
}
