package app.mokun.companion.designs

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import app.mokun.client.connection.CompanionConnection
import app.mokun.client.wire.HostKind
import app.mokun.companion.R
import app.mokun.companion.files.FullScreenDialog
import app.mokun.companion.files.ViewerContentHost
import app.mokun.companion.files.rememberChatFiles
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.ChromeButton
import app.mokun.design.components.EmptyState
import app.mokun.design.components.MokunButton
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.UiActionTable
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/**
 * One design, read-only: its pages in the locked web view (pinch to zoom; a deck's slides turn with a swipe in
 * the page itself), a menu to pick another page or variant, the page's comments, and its exports.
 */
@Composable
internal fun DesignViewer(design: DesignSummary, model: DesignsViewModel, connection: CompanionConnection, hostKind: HostKind, onClose: () -> Unit) {
    val ui by model.ui.collectAsState()
    androidx.compose.runtime.LaunchedEffect(design.id) { model.load(design, force = true) }
    FullScreenDialog(onClose) {
        BackHandler(onBack = onClose)
        val pages = ui.pages(design)
        var selectedId by remember(design.id) { mutableStateOf<String?>(null) }
        val selected = pages.firstOrNull { it.id == selectedId } ?: pages.firstOrNull()
        Box(Modifier.fillMaxSize().testTag("DesignViewer")) {
            if (selected != null) {
                PageView(design, selected, pages, model, connection, hostKind, onClose) { selectedId = it.id }
            } else {
                EmptyView(design, ui, model, hostKind, onClose)
            }
        }
    }
}

@Composable
private fun PageView(
    design: DesignSummary,
    page: DesignPageRef,
    pages: List<DesignPageRef>,
    model: DesignsViewModel,
    connection: CompanionConnection,
    hostKind: HostKind,
    onClose: () -> Unit,
    onPick: (DesignPageRef) -> Unit,
) {
    val kit = rememberChatFiles(connection, page.sessionId, isCode = false)
    val scope = rememberCoroutineScope()
    val wholePage = stringResource(R.string.designs_whole_page)
    val comments = remember(page.id) { DesignCommentsModel(scope, model.calls, page, wholePage) }
    val state by comments.ui.collectAsState()
    var showComments by remember(page.id) { mutableStateOf(false) }
    androidx.compose.runtime.key(page.pictureKey) {
        ViewerContentHost(
            kit, page.page.ref, hostKind, page.exports, onBack = onClose, onFile = {},
            title = design.name, zoomPages = true,
            trailing = {
                if (pages.size > 1) PageMenu(page, pages, onPick)
                ChromeButton(
                    UiActionTable.getValue("design.comment").rest.codePoint,
                    stringResource(R.string.designs_comments),
                    { showComments = true },
                    Modifier.testTag("DesignComments"),
                )
            },
            footer = if (page.isDeck) {
                { Text(stringResource(R.string.designs_deck_hint), Modifier.fillMaxWidth().padding(vertical = Space.s8), style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.inkMuted), textAlign = TextAlign.Center) }
            } else {
                null
            },
        )
    }
    if (showComments) DesignCommentsSheet(state, comments, onDismiss = { showComments = false })
}

@Composable
private fun PageMenu(current: DesignPageRef, pages: List<DesignPageRef>, onPick: (DesignPageRef) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        ChromeButton(AppGlyphs.Designs, stringResource(R.string.designs_pages), { open = true }, Modifier.testTag("DesignPages"))
        DropdownMenu(open, { open = false }) {
            for (page in pages) {
                DropdownMenuItem(
                    text = { Text(page.page.label, style = MokunText.chrome(TypeSize.label, color = if (page.id == current.id) MokunTheme.colors.accent else MokunTheme.colors.ink)) },
                    onClick = {
                        open = false
                        onPick(page)
                    },
                )
            }
        }
    }
}

@Composable
private fun EmptyView(design: DesignSummary, ui: DesignsUi, model: DesignsViewModel, hostKind: HostKind, onClose: () -> Unit) {
    val hostName = stringResource(if (hostKind == HostKind.Pc) R.string.composer_host_pc else R.string.composer_host_mac)
    androidx.compose.foundation.layout.Column(Modifier.fillMaxSize()) {
        androidx.compose.foundation.layout.Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            ChromeButton(AppGlyphs.CaretLeft, stringResource(R.string.action_back), onClose)
            Text(design.name, style = MokunText.chrome(TypeSize.callout, androidx.compose.ui.text.font.FontWeight.SemiBold), maxLines = 1)
        }
        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
            when {
                design.id in ui.unreachable -> EmptyState(
                    stringResource(R.string.designs_load_failed), AppGlyphs.Warning, Modifier.fillMaxSize(),
                    stringResource(R.string.designs_load_failed_message, hostName),
                    action = { MokunButton(stringResource(R.string.action_retry), { model.load(design, force = true) }, look = ButtonLook.Prominent) },
                )
                ui.units[design.id] != null -> EmptyState(stringResource(R.string.designs_no_pages), AppGlyphs.Designs, Modifier.fillMaxSize(), stringResource(R.string.designs_no_pages_message))
                else -> CircularProgressIndicator(color = MokunTheme.colors.inkMuted)
            }
        }
    }
}
