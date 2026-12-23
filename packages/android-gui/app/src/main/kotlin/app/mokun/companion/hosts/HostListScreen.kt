package app.mokun.companion.hosts

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.client.connection.ConnectionState
import app.mokun.client.store.SavedHost
import app.mokun.companion.R
import app.mokun.companion.graph.HostSession
import app.mokun.companion.graph.LocalAppGraph
import app.mokun.companion.navigation.pageEnd
import app.mokun.companion.settings.ConnectionStatusLine
import app.mokun.companion.settings.LinkStatus
import app.mokun.companion.settings.label
import app.mokun.companion.settings.link
import app.mokun.design.components.GroupCard
import app.mokun.design.components.GroupDivider
import app.mokun.design.components.GroupFooter
import app.mokun.design.components.GroupRow
import app.mokun.design.components.MokunDialog
import app.mokun.design.components.MokunRow
import app.mokun.design.components.MokunTextField
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import kotlinx.coroutines.flow.MutableStateFlow

/** Which question the list is asking. */
private sealed interface HostDialog {
    data class Rename(val host: SavedHost) : HostDialog

    data class Remove(val host: SavedHost) : HostDialog
}

/** The saved computers: a tap selects, a long press opens rename, pair again and remove. */
@Composable
fun HostListScreen(vm: HostListViewModel, onAdd: () -> Unit, onPairAgain: (SavedHost) -> Unit, onSelected: () -> Unit, modifier: Modifier = Modifier) {
    val rows by vm.rows.collectAsState()
    val graph = LocalAppGraph.current
    val selected = rows?.firstOrNull { it.selected }?.host
    val renewed by graph.renewals.collectAsState()
    val session by produceState<HostSession?>(null, selected?.id, renewed) { value = selected?.let { graph.sessionFor(it) } }
    val state by remember(session) { session?.connection?.state ?: MutableStateFlow(ConnectionState.Idle) }.collectAsState()
    HostListContent(
        rows.orEmpty(), state.link(), onAdd, onPairAgain, onSelected, vm,
        onRetry = { session?.connection?.retryNow() }, modifier = modifier,
    )
}

/** The list over its state: the entry point above only reads the connection of the selected computer in. */
@Composable
internal fun HostListContent(
    rows: List<HostRow>,
    link: LinkStatus,
    onAdd: () -> Unit,
    onPairAgain: (SavedHost) -> Unit,
    onSelected: () -> Unit,
    vm: HostListViewModel,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var dialog by remember { mutableStateOf<HostDialog?>(null) }
    val ordered = rows.sortedByDescending { it.selected }
    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState()).testTag("HostList").padding(top = Space.s8, bottom = pageEnd())) {
        GroupCard {
            ordered.forEach { row ->
                key(row.host.id) {
                    HostRowView(
                        row, link, onClick = { vm.select(row.host); onSelected() }, onRetry = onRetry,
                        onRename = { dialog = HostDialog.Rename(row.host) },
                        onPairAgain = { onPairAgain(row.host) },
                        onRemove = { dialog = HostDialog.Remove(row.host) },
                    )
                    GroupDivider()
                }
            }
            GroupRow(stringResource(R.string.hosts_add), Modifier.testTag("HostAdd"), AppGlyphs.Plus, onClick = onAdd)
        }
        GroupFooter(stringResource(R.string.hosts_footer_enable))
        GroupFooter(stringResource(R.string.hosts_footer_remove), Modifier.padding(top = Space.s8))
    }
    val context = LocalContext.current
    when (val d = dialog) {
        is HostDialog.Rename -> RenameHost(d.host, HostNames.label(context, d.host), { dialog = null }, vm::rename)
        is HostDialog.Remove -> MokunDialog(
            title = stringResource(R.string.hosts_remove_title, HostNames.label(context, d.host)),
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
private fun HostRowView(row: HostRow, link: LinkStatus, onClick: () -> Unit, onRetry: () -> Unit, onRename: () -> Unit, onPairAgain: () -> Unit, onRemove: () -> Unit) {
    val colors = MokunTheme.colors
    var menu by remember { mutableStateOf(false) }
    val rename = stringResource(R.string.action_rename)
    val again = stringResource(R.string.action_pair_again)
    val remove = stringResource(R.string.hosts_remove)
    val retry = stringResource(R.string.action_retry)
    val retries = row.selected && link == LinkStatus.NotConnected
    val name = row.host.friendlyName()
    val summary = listOfNotNull(name, when {
        row.host.needsPairing -> stringResource(R.string.hosts_needs_pairing)
        row.selected -> stringResource(link.label)
        else -> null
    }).joinToString(", ")
    Box {
        MokunRow(
            onClick = onClick, onLongClick = { menu = true }, horizontalPadding = Space.s20, verticalPadding = Space.s10, spacing = Space.s12,
            modifier = Modifier.clearAndSetSemantics {
                contentDescription = summary
                selected = row.selected
                role = Role.Button
                onClick { onClick(); true }
                customActions = listOfNotNull(
                    CustomAccessibilityAction(retry) { onRetry(); true }.takeIf { retries },
                    CustomAccessibilityAction(rename) { onRename(); true },
                    CustomAccessibilityAction(again) { onPairAgain(); true },
                    CustomAccessibilityAction(remove) { onRemove(); true },
                )
            },
        ) {
            Box(Modifier.size(IconSize.display), Alignment.Center) { MokunIcon(AppGlyphs.Desktop, null, size = IconSize.empty, tint = colors.inkSecondary) }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
                Text(name, style = MokunText.chrome(TypeSize.body, FontWeight.Medium, colors.ink), maxLines = 1, overflow = TextOverflow.Ellipsis)
                when {
                    row.host.needsPairing -> Text(stringResource(R.string.hosts_needs_pairing), style = MokunText.chrome(TypeSize.caption, color = colors.warning))
                    row.selected -> ConnectionStatusLine(link)
                    else -> Text(row.host.baseUrl.substringAfter("://"), style = MokunText.mono(TypeSize.caption, colors.inkMuted), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            if (retries) {
                Text(
                    retry,
                    Modifier.clickable(role = Role.Button, onClick = onRetry).defaultMinSize(minHeight = TouchTarget).wrapContentHeight(Alignment.CenterVertically),
                    style = MokunText.chrome(TypeSize.label, FontWeight.SemiBold, colors.ink),
                )
            } else if (row.selected) {
                MokunIcon(AppGlyphs.Check, null, size = IconSize.large, tint = colors.ink)
            }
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
private fun RenameHost(host: SavedHost, shown: String, onDismiss: () -> Unit, onSave: (SavedHost, String) -> Unit) {
    var text by remember(host.id) { mutableStateOf(shown) }
    MokunDialog(
        title = stringResource(R.string.hosts_rename_title),
        confirmLabel = stringResource(R.string.action_save),
        dismissLabel = stringResource(R.string.action_cancel),
        onConfirm = { if (text.isNotBlank()) onSave(host, text); onDismiss() },
        onDismiss = onDismiss,
        body = { MokunTextField(text, { text = it }, stringResource(R.string.hosts_rename_hint)) },
    )
}
