package app.mokun.companion.library

import android.text.format.DateUtils
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.lifecycle.viewmodel.compose.viewModel
import app.mokun.companion.R
import app.mokun.companion.chat.info.FileOrigin
import app.mokun.companion.files.ChatFileViewer
import app.mokun.companion.files.FileGlyphs
import app.mokun.companion.files.rememberChatFiles
import app.mokun.companion.projects.HostLine
import app.mokun.companion.seam.HostHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.EmptyState
import app.mokun.design.components.MokunButton
import app.mokun.design.components.MokunTextField
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.lists.LibraryCategory
import app.mokun.kit.lists.ProjectFilesFilter

/** Entry point of this page, opened over the main screen; the shell draws the bar above it and [onBack] closes it. */
@Composable
fun LibraryPage(host: HostHandle, shell: ShellActions, onBack: () -> Unit, modifier: Modifier = Modifier) {
    val model = viewModel<LibraryViewModel>(key = "library/${host.host.id}") {
        LibraryViewModel(HostLine.over(host.connection.actions), host.chats.sessions)
    }
    val ui by model.ui.collectAsState()
    val hostKind by host.connection.hostKind.collectAsState()
    var opened by remember { mutableStateOf<LibraryRowUi?>(null) }
    LibraryContent(ui, model, hostName = stringResource(if (hostKind == app.mokun.client.wire.HostKind.Pc) R.string.composer_host_pc else R.string.composer_host_mac), onOpen = { opened = it }, modifier)
    opened?.let { row ->
        val kit = rememberChatFiles(host.connection, row.readVia.orEmpty(), isCode = false)
        ChatFileViewer(kit, row.entry.path, hostKind, onClose = { opened = null })
    }
}

/** The page over its state; the entry point above only wires the computer in. */
@Composable
internal fun LibraryContent(ui: LibraryUi, model: LibraryViewModel, hostName: String, onOpen: (LibraryRowUi) -> Unit, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxSize().testTag("LibraryPage")) {
        if (ui.hasFiles) {
            Column(Modifier.padding(horizontal = Space.s16), verticalArrangement = Arrangement.spacedBy(Space.s8)) {
                MokunTextField(
                    ui.query, model::search, stringResource(R.string.library_search), Modifier.fillMaxWidth().testTag("LibrarySearch"),
                    leading = { MokunIcon(AppGlyphs.Search, null, size = IconSize.toolbar, tint = MokunTheme.colors.inkMuted) },
                )
                FilterBar(ui, model)
            }
        }
        Box(Modifier.weight(1f).fillMaxWidth()) { Body(ui, model, hostName, onOpen) }
    }
}

@Composable
private fun Body(ui: LibraryUi, model: LibraryViewModel, hostName: String, onOpen: (LibraryRowUi) -> Unit) {
    when {
        ui.listing == null && ui.loading -> Box(Modifier.fillMaxSize(), Alignment.Center) { CircularProgressIndicator(color = MokunTheme.colors.inkMuted) }
        ui.listing == null -> EmptyState(
            stringResource(R.string.library_failed), AppGlyphs.Books, Modifier.fillMaxSize(),
            action = { MokunButton(stringResource(R.string.action_retry), model::refresh, look = ButtonLook.Bordered) },
        )
        !ui.hasFiles -> EmptyState(stringResource(R.string.library_empty), AppGlyphs.Books, Modifier.fillMaxSize(), stringResource(R.string.library_empty_message))
        ui.rows.isEmpty() -> EmptyState(stringResource(R.string.library_no_match), AppGlyphs.Search, Modifier.fillMaxSize())
        else -> LazyColumn(Modifier.fillMaxSize().testTag("LibraryList"), contentPadding = PaddingValues(top = Space.s8)) {
            items(ui.rows, key = { it.entry.id }) { FileRow(it, ui, hostName, onOpen) }
            if (ui.listing.truncated) item(key = "truncated") {
                Text(
                    stringResource(R.string.library_truncated),
                    Modifier.padding(horizontal = Space.s20, vertical = Space.s12).navigationBarsPadding(),
                    style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.inkMuted),
                )
            }
        }
    }
}

@Composable
private fun FilterBar(ui: LibraryUi, model: LibraryViewModel) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.s8)) {
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.CenterVertically) {
            for ((filter, count) in ui.kindChips) Chip("${stringResource(kindTitle(filter))} $count", ui.kind == filter) { model.pickKind(filter) }
            if (ui.categories.size > 1) TypeMenu(ui, model)
        }
        if (ui.projectChips.isNotEmpty()) {
            val label = stringResource(R.string.library_filter_project)
            Row(Modifier.horizontalScroll(rememberScrollState()).semantics { contentDescription = label }, horizontalArrangement = Arrangement.spacedBy(Space.s8)) {
                for (chip in ui.projectChips) Chip("${chip.name} ${chip.count}", ui.projectId == chip.id) { model.pickProject(chip.id) }
            }
        }
    }
}

@Composable
private fun TypeMenu(ui: LibraryUi, model: LibraryViewModel) {
    var open by remember { mutableStateOf(false) }
    val label = stringResource(R.string.library_filter_type)
    Box {
        Chip(ui.category?.let { stringResource(categoryTitle(it)) } ?: stringResource(R.string.library_all_types), ui.category != null, Modifier.testTag("LibraryTypeChip").semantics { contentDescription = label }) { open = true }
        DropdownMenu(open, { open = false }) {
            DropdownMenuItem({ Text(stringResource(R.string.library_all_types), style = MokunText.chrome(TypeSize.label)) }, { open = false; model.pickCategory(null) })
            for (category in ui.categories) {
                DropdownMenuItem({ Text(stringResource(categoryTitle(category)), style = MokunText.chrome(TypeSize.label)) }, { open = false; model.pickCategory(category) })
            }
        }
    }
}

@Composable
private fun Chip(text: String, selected: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(TouchTarget)
    Box(
        modifier.defaultMinSize(minHeight = TouchTarget).semantics { this.selected = selected }.clickable(role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text,
            Modifier.background(if (selected) colors.rowSelectedFill else colors.panelBackground, shape)
                .border(Space.s1, if (selected) colors.border else colors.borderSoft, shape)
                .padding(horizontal = Space.s12, vertical = Space.s6),
            style = MokunText.chrome(TypeSize.caption, if (selected) FontWeight.SemiBold else FontWeight.Medium),
            maxLines = 1,
        )
    }
}

@Composable
private fun FileRow(row: LibraryRowUi, ui: LibraryUi, hostName: String, onOpen: (LibraryRowUi) -> Unit) {
    val colors = MokunTheme.colors
    val opens = row.readVia != null
    val subtitle = if (opens) subtitle(row, showProject = ui.projectId == null) else stringResource(R.string.library_open_on_host, hostName)
    val base = Modifier.fillMaxWidth().defaultMinSize(minHeight = TouchTarget)
    Row(
        (if (opens) base.clickable(role = Role.Button) { onOpen(row) } else base).padding(horizontal = Space.s20, vertical = Space.s8).testTag("LibraryRow"),
        horizontalArrangement = Arrangement.spacedBy(Space.s12),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        MokunIcon(FileGlyphs.forPath(row.entry.path), null, size = IconSize.large, tint = colors.inkSecondary)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
            Text(row.entry.name, style = MokunText.chrome(TypeSize.body, FontWeight.Medium), maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (subtitle.isNotEmpty()) Text(subtitle, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted), maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        if (ui.kind == ProjectFilesFilter.ALL && row.entry.inContext) {
            Text(
                stringResource(R.string.library_in_context),
                Modifier.background(colors.borderSoft, RoundedCornerShape(TouchTarget)).padding(horizontal = Space.s6, vertical = Space.s2),
                style = MokunText.chrome(TypeSize.caption, FontWeight.Medium, colors.inkSecondary),
            )
        }
    }
}

/** The project (when every project shows), where the file came from, and when it changed. */
@Composable
private fun subtitle(row: LibraryRowUi, showProject: Boolean): String {
    val entry = row.entry
    val source = entry.sessionTitle?.takeIf { it.isNotBlank() } ?: when (val origin = entry.origin) {
        is FileOrigin.Design -> stringResource(R.string.info_file_from_design, origin.name)
        is FileOrigin.Automation -> stringResource(R.string.info_file_from_automation, origin.name)
        FileOrigin.User -> stringResource(R.string.info_file_by_you)
        else -> null
    }
    val modified = entry.modifiedAt?.takeIf { it > 0 }?.let { DateUtils.getRelativeTimeSpanString(it.toLong(), System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS, DateUtils.FORMAT_ABBREV_RELATIVE).toString() }
    return listOfNotNull(row.projectName.takeIf { showProject }?.takeIf { it.isNotBlank() }, source, modified).joinToString(" · ")
}

private fun kindTitle(filter: ProjectFilesFilter): Int = when (filter) {
    ProjectFilesFilter.ALL -> R.string.library_filter_all
    ProjectFilesFilter.KEPT -> R.string.library_filter_kept
    ProjectFilesFilter.IN_CONTEXT -> R.string.library_filter_in_context
    ProjectFilesFilter.FROM_CHATS -> R.string.library_filter_from_chats
}

private fun categoryTitle(category: LibraryCategory): Int = when (category) {
    LibraryCategory.DOCUMENTS -> R.string.library_cat_documents
    LibraryCategory.PRESENTATIONS -> R.string.library_cat_presentations
    LibraryCategory.SPREADSHEETS -> R.string.library_cat_spreadsheets
    LibraryCategory.DASHBOARDS -> R.string.library_cat_dashboards
    LibraryCategory.IMAGES -> R.string.library_cat_images
    LibraryCategory.WEB_PAGES -> R.string.library_cat_web_pages
    LibraryCategory.OTHER -> R.string.library_cat_other
}
