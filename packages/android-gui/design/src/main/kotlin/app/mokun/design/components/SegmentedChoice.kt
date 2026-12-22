package app.mokun.design.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.mokun.design.haptics.Haptic
import app.mokun.design.haptics.LocalHaptics
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** A few choices side by side on one muted track, the chosen one raised on white. */
@Composable
fun <T> SegmentedChoice(choices: List<Choice<T>>, selected: T, onSelect: (T) -> Unit, modifier: Modifier = Modifier) {
    val colors = MokunTheme.colors
    Row(modifier.fillMaxWidth().background(colors.panelMuted, CircleShape).padding(Space.s2).selectableGroup()) {
        choices.forEach { choice -> Segment(choice.label, choice.value == selected) { onSelect(choice.value) } }
    }
}

@Composable
private fun RowScope.Segment(label: String, selected: Boolean, onClick: () -> Unit) {
    val colors = MokunTheme.colors
    val haptics = LocalHaptics.current
    Box(
        Modifier.weight(1f).clip(CircleShape)
            .let { if (selected) it.background(colors.panelBackground, CircleShape) else it }
            .selectable(selected, role = Role.Tab) {
                haptics.perform(Haptic.Selection)
                onClick()
            }
            .heightIn(min = 36.dp).padding(horizontal = Space.s8),
        contentAlignment = Alignment.Center,
    ) { Text(label, style = MokunText.chrome(TypeSize.label, if (selected) FontWeight.SemiBold else FontWeight.Normal), maxLines = 1, overflow = TextOverflow.Ellipsis) }
}
