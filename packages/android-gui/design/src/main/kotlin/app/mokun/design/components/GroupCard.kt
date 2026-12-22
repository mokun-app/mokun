package app.mokun.design.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.mokun.design.haptics.Haptic
import app.mokun.design.haptics.LocalHaptics
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** The height of a one-line row in a group. */
val GroupRowHeight = 52.dp

/** Where a row's text starts, behind its glyph; dividers start there too. */
val GroupTextInset = 60.dp

/** The white card that holds the rows of one group, inset from the screen's edges like the iPhone's grouped list. */
@Composable
fun GroupCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val shape = RoundedCornerShape(Radius.group)
    Column(
        modifier.padding(horizontal = Space.s20).fillMaxWidth().clip(shape).background(MokunTheme.colors.panelBackground, shape),
        content = content,
    )
}

/** One row's share of a [GroupCard], for a long group whose rows a lazy list draws one by one. */
@Composable
fun GroupPart(first: Boolean, last: Boolean, modifier: Modifier = Modifier, dividerStart: Dp = GroupTextInset, content: @Composable ColumnScope.() -> Unit) {
    val top = if (first) Radius.group else Space.s0
    val bottom = if (last) Radius.group else Space.s0
    val shape = RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom)
    Column(modifier.padding(horizontal = Space.s20).fillMaxWidth().clip(shape).background(MokunTheme.colors.panelBackground, shape)) {
        content()
        if (!last) GroupDivider(dividerStart)
    }
}

/** The rows of one group in a lazy list, sharing a card. */
fun <T> LazyListScope.groupItems(items: List<T>, key: (T) -> Any, dividerStart: Dp = GroupTextInset, content: @Composable (T) -> Unit) {
    itemsIndexed(items, key = { _, item -> key(item) }) { index, item ->
        GroupPart(index == 0, index == items.lastIndex, dividerStart = dividerStart) { content(item) }
    }
}

/** One lone row of a lazy list as a card of its own. */
fun LazyListScope.groupItem(key: Any, content: @Composable () -> Unit) {
    item(key = key) { GroupPart(first = true, last = true) { content() } }
}

/** The hairline between two rows of a group. */
@Composable
fun GroupDivider(start: Dp = GroupTextInset) {
    Box(Modifier.padding(start = start, end = Space.s20).fillMaxWidth().height(1.dp).background(MokunTheme.colors.borderSoft))
}

/** The title over a group; in [capitals] inside a sheet, as the iPhone sets it there. */
@Composable
fun GroupHeader(title: String, modifier: Modifier = Modifier, capitals: Boolean = false) {
    Text(
        if (capitals) title.uppercase(LocalConfiguration.current.locales[0]) else title,
        modifier.semantics { heading() }.padding(start = Space.s40, end = Space.s40, top = Space.s24, bottom = Space.s10),
        style = MokunText.chrome(if (capitals) TypeSize.caption else TypeSize.label, FontWeight.SemiBold, MokunTheme.colors.inkSecondary)
            .let { if (capitals) it.copy(letterSpacing = CAPITALS_SPACING) else it },
    )
}

/** Capitals need air between them. @provenance design */
private val CAPITALS_SPACING = 0.8.sp

/** The explanation under a group. */
@Composable
fun GroupFooter(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        modifier.padding(start = Space.s40, end = Space.s40, top = Space.s8),
        style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.inkMuted),
    )
}

/** Large system text leaves no room for a value beside its title: it goes under it, as the iPhone does. */
@Composable
private fun stacksValues(): Boolean = LocalDensity.current.fontScale >= STACKING_FONT_SCALE

/** Where the iPhone's accessibility text sizes begin. @provenance design */
private const val STACKING_FONT_SCALE = 1.5f

/**
 * One row of a group: glyph, title, an optional [detail] line under it and what stands at the end. [value] is
 * the muted value; [below] stands under the title; [opens] draws the chevron of a row that leads to a page.
 */
@Composable
fun GroupRow(
    title: String,
    modifier: Modifier = Modifier,
    glyph: Int? = null,
    detail: String? = null,
    value: String? = null,
    opens: Boolean = false,
    titleColor: Color = MokunTheme.colors.ink,
    onClick: (() -> Unit)? = null,
    below: (@Composable () -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    val colors = MokunTheme.colors
    val stacked = stacksValues()
    val haptics = LocalHaptics.current
    Row(
        modifier.fillMaxWidth()
            .let { row ->
                if (onClick == null) row else row.clickable(role = Role.Button) {
                    haptics.perform(Haptic.Selection)
                    onClick()
                }
            }
            .defaultMinSize(minHeight = GroupRowHeight)
            .padding(horizontal = Space.s20, vertical = Space.s10),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s12),
    ) {
        if (glyph != null) Box(Modifier.size(IconSize.display), Alignment.Center) { MokunIcon(glyph, null, size = IconSize.empty, tint = colors.inkSecondary) }
        Column(Modifier.weight(1f)) {
            Text(title, style = MokunText.chrome(TypeSize.body, color = titleColor))
            if (detail != null) Text(detail, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted))
            if (value != null && stacked) Text(value, style = MokunText.chrome(TypeSize.body, color = colors.inkMuted))
            below?.invoke()
        }
        if (value != null && !stacked) Text(value, style = MokunText.chrome(TypeSize.body, color = colors.inkMuted), maxLines = 1, overflow = TextOverflow.Ellipsis)
        trailing?.invoke()
        if (opens) MokunIcon(AppGlyphs.CaretRight, null, size = IconSize.toolbar, tint = colors.inkMuted)
    }
}

/** A row whose switch is the whole row. */
@Composable
fun GroupSwitchRow(title: String, on: Boolean, onChange: (Boolean) -> Unit, modifier: Modifier = Modifier, glyph: Int? = null, detail: String? = null) {
    val haptics = LocalHaptics.current
    GroupRow(
        title,
        modifier.toggleable(on, role = Role.Switch) {
            haptics.perform(Haptic.Selection)
            onChange(it)
        },
        glyph, detail,
        trailing = { MokunSwitch(on) },
    )
}

/** One choice of a [GroupChoiceRow]. */
data class Choice<T>(val value: T, val label: String)

/** A row that shows the chosen value and opens the others in a menu. */
@Composable
fun <T> GroupChoiceRow(title: String, choices: List<Choice<T>>, selected: T, onSelect: (T) -> Unit, modifier: Modifier = Modifier, glyph: Int? = null) {
    var open by remember { mutableStateOf(false) }
    val chosen: @Composable () -> Unit = {
        Box {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s4)) {
                Text(choices.firstOrNull { it.value == selected }?.label.orEmpty(), style = MokunText.chrome(TypeSize.body), maxLines = 1)
                MokunIcon(AppGlyphs.CaretUpDown, null, size = IconSize.toolbar)
            }
            MokunMenu(open, { open = false }) {
                choices.forEach { choice ->
                    MokunMenuItem(choice.label, { open = false; onSelect(choice.value) }, glyph = AppGlyphs.Check.takeIf { choice.value == selected }, selected = choice.value == selected)
                }
            }
        }
    }
    val stacked = stacksValues()
    GroupRow(title, modifier, glyph, onClick = { open = true }, below = chosen.takeIf { stacked }, trailing = chosen.takeUnless { stacked })
}
