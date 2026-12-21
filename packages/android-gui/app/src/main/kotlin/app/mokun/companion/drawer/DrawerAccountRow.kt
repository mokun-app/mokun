package app.mokun.companion.drawer

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.client.store.SavedHost
import app.mokun.companion.R
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import androidx.compose.ui.unit.dp

/** How the drawer's foot dot reads the connection. */
enum class LinkTone { Up, Waiting, Down }

/** The pinned bottom row: the connected computer (its menu switches or adds one) and the Settings gear. */
@Composable
fun DrawerAccountRow(
    current: SavedHost,
    hosts: List<SavedHost>,
    tone: LinkTone,
    onSelect: (SavedHost) -> Unit,
    onAddComputer: () -> Unit,
    onSettings: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MokunTheme.colors
    var menu by remember { mutableStateOf(false) }
    val dot = when (tone) {
        LinkTone.Up -> colors.success
        LinkTone.Waiting -> colors.warning
        LinkTone.Down -> colors.danger
    }
    Row(
        modifier
            .fillMaxWidth()
            .border(1.dp, colors.borderSoft, androidx.compose.ui.graphics.RectangleShape)
            .padding(start = DrawerMetrics.inset, end = Space.s12),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(Space.s8),
    ) {
        Box(Modifier.size(DrawerMetrics.statusDot).background(dot, CircleShape))
        Box(Modifier.weight(1f)) {
            Row(
                Modifier.clickable(role = Role.Button) { menu = true }.padding(vertical = Space.s12),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(Space.s8),
            ) {
                MokunIcon(AppGlyphs.Desktop, null, size = IconSize.large, tint = colors.inkSecondary)
                Text(current.name, style = MokunText.chrome(TypeSize.body, FontWeight.Medium), maxLines = 1, overflow = TextOverflow.Ellipsis)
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
    val colors = MokunTheme.colors
    DropdownMenu(open, onDismiss, containerColor = colors.panelBackground) {
        hosts.forEach { host ->
            DropdownMenuItem(
                text = { Text(host.name, style = MokunText.chrome(TypeSize.body)) },
                leadingIcon = { if (host.id == current.id) MokunIcon(AppGlyphs.Check, null, size = IconSize.large) },
                onClick = {
                    onDismiss()
                    onSelect(host)
                },
            )
        }
        DropdownMenuItem(
            text = { Text(stringResource(R.string.hosts_add), style = MokunText.chrome(TypeSize.body)) },
            leadingIcon = { MokunIcon(AppGlyphs.Plus, null, size = IconSize.large) },
            onClick = {
                onDismiss()
                onAdd()
            },
        )
    }
}
