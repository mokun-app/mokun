package app.mokun.companion.hosts

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.client.store.SavedHost
import app.mokun.companion.R
import app.mokun.design.components.MokunDialog
import app.mokun.design.components.MokunRow
import app.mokun.design.components.MokunTextField
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** Which question the list is asking. */
private sealed interface HostDialog {
    data class Rename(val host: SavedHost) : HostDialog

    data class Remove(val host: SavedHost) : HostDialog
}

/** The saved computers: a tap selects, a long press opens rename, pair again and remove. */
@Composable
fun HostListScreen(vm: HostListViewModel, onAdd: () -> Unit, onPairAgain: (SavedHost) -> Unit, onSelected: () -> Unit, modifier: Modifier = Modifier) {
    val rows by vm.rows.collectAsState()
    var dialog by remember { mutableStateOf<HostDialog?>(null) }
    Column(modifier.fillMaxSize()) {
        LazyColumn(Modifier.weight(1f)) {
            items(rows.orEmpty(), key = { it.host.id }) { row ->
                HostRowView(
                    row, onClick = { vm.select(row.host); onSelected() },
                    onRename = { dialog = HostDialog.Rename(row.host) },
                    onPairAgain = { onPairAgain(row.host) },
                    onRemove = { dialog = HostDialog.Remove(row.host) },
                )
            }
            item(key = "add") {
                MokunRow(onClick = onAdd, horizontalPadding = Space.s24) {
                    MokunIcon(AppGlyphs.Plus, null, size = IconSize.large, tint = MokunTheme.colors.accent)
                    Text(stringResource(R.string.hosts_add), style = MokunText.chrome(TypeSize.body, color = MokunTheme.colors.accent))
                }
            }
        }
    }
    when (val d = dialog) {
        is HostDialog.Rename -> RenameHost(d.host, { dialog = null }, vm::rename)
        is HostDialog.Remove -> MokunDialog(
            title = stringResource(R.string.hosts_remove_title, d.host.name),
            message = stringResource(R.string.hosts_remove_message),
            confirmLabel = stringResource(R.string.hosts_remove),
            dismissLabel = stringResource(R.string.action_cancel),
            destructive = true,
            onConfirm = { vm.remove(d.host); dialog = null },
            onDismiss = { dialog = null },
        )
        null -> Unit
    }
}

@Composable
private fun HostRowView(row: HostRow, onClick: () -> Unit, onRename: () -> Unit, onPairAgain: () -> Unit, onRemove: () -> Unit) {
    val colors = MokunTheme.colors
    var menu by remember { mutableStateOf(false) }
    val rename = stringResource(R.string.action_rename)
    val again = stringResource(R.string.action_pair_again)
    val remove = stringResource(R.string.hosts_remove)
    val summary = listOfNotNull(row.host.name, stringResource(R.string.hosts_needs_pairing).takeIf { row.host.needsPairing }).joinToString(", ")
    androidx.compose.foundation.layout.Box {
        MokunRow(
            onClick = onClick, onLongClick = { menu = true }, selected = row.selected, horizontalPadding = Space.s24,
            modifier = Modifier.clearAndSetSemantics {
                contentDescription = summary
                customActions = listOf(
                    CustomAccessibilityAction(rename) { onRename(); true },
                    CustomAccessibilityAction(again) { onPairAgain(); true },
                    CustomAccessibilityAction(remove) { onRemove(); true },
                )
            },
        ) {
            MokunIcon(AppGlyphs.Desktop, null, size = IconSize.large, tint = colors.inkSecondary)
            Column(Modifier.weight(1f)) {
                Text(row.host.name, style = MokunText.chrome(TypeSize.body, FontWeight.Medium, colors.ink), maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (row.host.needsPairing) Text(stringResource(R.string.hosts_needs_pairing), style = MokunText.chrome(TypeSize.caption, color = colors.warning))
            }
            if (row.selected) MokunIcon(AppGlyphs.Check, null, size = IconSize.large, tint = colors.accent)
        }
        DropdownMenu(menu, { menu = false }, containerColor = colors.panelBackground) {
            HostMenuItem(rename, AppGlyphs.Rename) { menu = false; onRename() }
            HostMenuItem(again, AppGlyphs.Retry) { menu = false; onPairAgain() }
            HostMenuItem(remove, AppGlyphs.Trash, danger = true) { menu = false; onRemove() }
        }
    }
}

@Composable
private fun HostMenuItem(label: String, glyph: Int, danger: Boolean = false, onClick: () -> Unit) {
    val colors = MokunTheme.colors
    DropdownMenuItem(
        text = { Text(label, style = MokunText.chrome(TypeSize.body, color = if (danger) colors.danger else colors.ink)) },
        leadingIcon = { MokunIcon(glyph, null, size = IconSize.large, tint = if (danger) colors.danger else colors.inkSecondary) },
        onClick = onClick,
    )
}

@Composable
private fun RenameHost(host: SavedHost, onDismiss: () -> Unit, onSave: (SavedHost, String) -> Unit) {
    var text by remember(host.id) { mutableStateOf(host.name) }
    MokunDialog(
        title = stringResource(R.string.hosts_rename_title),
        confirmLabel = stringResource(R.string.action_save),
        dismissLabel = stringResource(R.string.action_cancel),
        onConfirm = { if (text.isNotBlank()) onSave(host, text); onDismiss() },
        onDismiss = onDismiss,
        body = { MokunTextField(text, { text = it }, stringResource(R.string.hosts_rename_hint)) },
    )
}
