package app.mokun.companion.designs

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import app.mokun.companion.R
import app.mokun.companion.hosts.hostNoun
import app.mokun.companion.navigation.pageEnd
import app.mokun.companion.projects.HostLine
import app.mokun.companion.seam.HostHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.EmptyState
import app.mokun.design.components.GroupPart
import app.mokun.design.components.MokunButton
import app.mokun.design.components.MokunRow
import app.mokun.design.components.keyedItemsIndexed
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** Entry point of this page, opened over the main screen; the shell draws the bar above it and [onBack] closes it. */
@Composable
fun DesignsPage(host: HostHandle, shell: ShellActions, onBack: () -> Unit, modifier: Modifier = Modifier) {
    val model = viewModel<DesignsViewModel>(key = "designs/${host.host.id}") {
        DesignsViewModel(DesignCalls { sessionId -> HostLine.over(host.connection.actions, sessionId) })
    }
    val ui by model.ui.collectAsState()
    val hostKind by host.connection.hostKind.collectAsState()
    var viewing by remember { mutableStateOf<DesignSummary?>(null) }
    DesignsContent(ui, model, hostNoun(hostKind), { viewing = it }, modifier)
    viewing?.let { DesignViewer(it, model, host.connection, hostKind, onClose = { viewing = null }) }
}

/** The page over its state; the entry point above only wires the computer in. */
@Composable
internal fun DesignsContent(ui: DesignsUi, model: DesignsViewModel, hostName: String, onOpen: (DesignSummary) -> Unit, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxSize().testTag("DesignsPage")) {
        when {
            ui.designs.isEmpty() && ui.loading -> CircularProgressIndicator(Modifier.align(Alignment.Center), color = MokunTheme.colors.inkMuted)
            ui.designs.isEmpty() && ui.failed -> EmptyState(
                stringResource(R.string.designs_load_failed), AppGlyphs.Warning, Modifier.align(Alignment.Center),
                stringResource(R.string.designs_load_failed_message, hostName),
                action = { MokunButton(stringResource(R.string.action_retry), model::refresh, look = ButtonLook.Bordered) },
            )
            ui.designs.isEmpty() -> EmptyState(stringResource(R.string.designs_empty), AppGlyphs.Designs, Modifier.align(Alignment.Center), stringResource(R.string.designs_empty_message, hostName))
            else -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(top = Space.s8, bottom = pageEnd())) {
                keyedItemsIndexed(ui.designs, key = { design -> design.id }) { index, design ->
                    GroupPart(index == 0, index == ui.designs.lastIndex, dividerStart = ThumbnailTextInset) { DesignRow(design, ui, model, onOpen) }
                }
                item(key = "footer") {
                    Text(
                        stringResource(R.string.designs_footer, hostName),
                        Modifier.padding(horizontal = Space.s40, vertical = Space.s8).navigationBarsPadding(),
                        style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.inkMuted),
                    )
                }
            }
        }
    }
}

@Composable
private fun DesignRow(design: DesignSummary, ui: DesignsUi, model: DesignsViewModel, onOpen: (DesignSummary) -> Unit) {
    LaunchedEffect(design.id) { model.load(design) }
    val first = ui.pages(design).firstOrNull()
    MokunRow(onClick = { onOpen(design) }, Modifier.testTag("DesignRow"), horizontalPadding = Space.s20, verticalPadding = Space.s14, spacing = Space.s12) {
        Thumbnail(first, model)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
            Text(design.name, style = MokunText.chrome(TypeSize.body, FontWeight.Medium), maxLines = 2, overflow = TextOverflow.Ellipsis)
            design.folderName?.let { Text(it, style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.inkMuted), maxLines = 1, overflow = TextOverflow.Ellipsis) }
        }
        MokunIcon(AppGlyphs.CaretRight, null, size = IconSize.toolbar, tint = MokunTheme.colors.inkMuted)
    }
}

private val ThumbnailWidth = 80.dp

/** Where a row's text starts: the card's inset, the thumbnail and the gap; the dividers start there too. */
private val ThumbnailTextInset = Space.s20 + ThumbnailWidth + Space.s12

/** A page's picture, asked of the computer when it first shows; a quiet frame until it arrives or when there is none. */
@Composable
private fun Thumbnail(page: DesignPageRef?, model: DesignsViewModel) {
    var picture by remember(page?.pictureKey) { mutableStateOf<Bitmap?>(null) }
    LaunchedEffect(page?.pictureKey) { picture = page?.let { model.picture(it) } }
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.row)
    Box(Modifier.size(ThumbnailWidth, 56.dp).clip(shape).background(colors.sidebarBackground).border(Space.s1, colors.borderSoft, shape), contentAlignment = Alignment.Center) {
        val shown = picture
        if (shown != null) Image(shown.asImageBitmap(), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        else MokunIcon(AppGlyphs.Image, null, size = IconSize.large, tint = colors.inkMuted)
    }
}
