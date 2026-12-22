package app.mokun.companion.drawer

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.mokun.client.store.SavedHost
import app.mokun.companion.R
import app.mokun.companion.hosts.friendlyName
import app.mokun.companion.settings.LinkStatus
import app.mokun.companion.settings.dot
import app.mokun.companion.settings.label
import app.mokun.design.components.MokunMenu
import app.mokun.design.components.MokunMenuItem
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** The pinned bottom row: the connected computer (its menu switches or adds one) and the Settings gear. */
@Composable
fun DrawerAccountRow(
    current: SavedHost,
    hosts: List<SavedHost>,
    link: LinkStatus,
    onSelect: (SavedHost) -> Unit,
    onAddComputer: () -> Unit,
    onSettings: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MokunTheme.colors
    var menu by remember { mutableStateOf(false) }
    val status = stringResource(link.label)
    Row(
        modifier
            .fillMaxWidth()
            .drawBehind { drawRect(colors.borderSoft, size = Size(size.width, 1.dp.toPx())) }
            .padding(start = DrawerMetrics.inset, end = Space.s12, top = Space.s6, bottom = Space.s6),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(Space.s8),
    ) {
        Box(Modifier.size(DrawerMetrics.statusDot).background(link.dot, CircleShape))
        Box(Modifier.weight(1f)) {
            Row(
                Modifier.clickable(role = Role.Button) { menu = true }.semantics { stateDescription = status }.padding(vertical = Space.s12),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(Space.s8),
            ) {
                MokunIcon(AppGlyphs.Desktop, null, size = IconSize.large, tint = colors.inkSecondary)
                Text(current.friendlyName(), style = MokunText.chrome(TypeSize.body, FontWeight.Medium), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            HostMenu(menu, { menu = false }, current, hosts, onSelect, onAddComputer)
        }
        Box(Modifier.size(TouchTarget).clickable(role = Role.Button, onClick = onSettings), contentAlignment = Alignment.Center) {
            MokunIcon(AppGlyphs.Gear, stringResource(R.string.drawer_settings), size = IconSize.large, tint = colors.inkSecondary)
        }
    }
}

@Composable
private fun HostMenu(open: Boolean, onDismiss: () -> Unit, current: SavedHost, hosts: List<SavedHost>, onSelect: (SavedHost) -> Unit, onAdd: () -> Unit) {
    MokunMenu(open, onDismiss) {
        hosts.forEach { host ->
            val chosen = host.id == current.id
            MokunMenuItem(host.friendlyName(), { onDismiss(); onSelect(host) }, glyph = AppGlyphs.Check.takeIf { chosen }, selected = chosen)
        }
        MokunMenuItem(stringResource(R.string.hosts_add), { onDismiss(); onAdd() }, glyph = AppGlyphs.Plus)
    }
}
