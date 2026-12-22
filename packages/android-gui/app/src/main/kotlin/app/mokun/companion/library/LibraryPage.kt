package app.mokun.companion.library

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.lifecycle.viewmodel.compose.viewModel
import app.mokun.companion.R
import app.mokun.companion.automations.RunAge
import app.mokun.companion.chat.info.FileOrigin
import app.mokun.companion.files.ChatFileViewer
import app.mokun.companion.files.rememberChatFiles
import app.mokun.companion.hosts.hostNoun
import app.mokun.companion.navigation.pageEnd
import app.mokun.companion.projects.HostLine
import app.mokun.companion.projects.ProjectGlyph
import app.mokun.companion.seam.HostHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.EmptyState
import app.mokun.design.components.GroupPart
import app.mokun.design.components.GroupRowHeight
import app.mokun.design.components.MokunButton
import app.mokun.design.components.MokunMenu
import app.mokun.design.components.MokunMenuItem
import app.mokun.design.components.keyedItemsIndexed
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
        LibraryViewModel(HostLine.over(host.connection.actions), host.chats.sessions, host.chats.catalog)
    }
    val ui by model.ui.collectAsState()
    val hostKind by host.connection.hostKind.collectAsState()
    var opened by remember { mutableStateOf<LibraryRowUi?>(null) }
    LibraryContent(ui, model, hostName = hostNoun(hostKind), onOpen = { opened = it }, modifier)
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
            Column(Modifier.padding(horizontal = Space.s20), verticalArrangement = Arrangement.spacedBy(Space.s4)) {
                SearchPill(ui.query, model::search)
                FilterBar(ui, model)
            }
        }
        Box(Modifier.weight(1f).fillMaxWidth()) { Body(ui, model, hostName, onOpen) }
    }
}

/** The search field the iPhone's list wears: a muted pill, the glyph in front. */
@Composable
private fun SearchPill(query: String, onChange: (String) -> Unit) {
    val colors = MokunTheme.colors
    val clear = stringResource(R.string.library_clear_filter)
    BasicTextField(
        value = query,
        onValueChange = onChange,
        modifier = Modifier.fillMaxWidth().testTag("LibrarySearch"),
        singleLine = true,
        textStyle = MokunText.chrome(TypeSize.body),
        cursorBrush = SolidColor(colors.ink),
        decorationBox = { inner ->
            Row(
                Modifier.fillMaxWidth().defaultMinSize(minHeight = TouchTarget).background(colors.panelMuted, CircleShape).padding(start = Space.s14),
                horizontalArrangement = Arrangement.spacedBy(Space.s8),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                MokunIcon(AppGlyphs.Search, null, size = IconSize.toolbar, tint = colors.ink)
                Box(Modifier.weight(1f)) {
                    if (query.isEmpty()) Text(stringResource(R.string.library_search), style = MokunText.chrome(TypeSize.body, color = colors.inkMuted), maxLines = 1)
                    inner()
                }
                if (query.isNotEmpty()) {
                    Box(Modifier.size(TouchTarget).clickable(role = Role.Button) { onChange("") }.semantics { contentDescription = clear }, Alignment.Center) {
                        MokunIcon(AppGlyphs.ClearField, null, size = IconSize.title, tint = colors.inkMuted)
                    }
                }
            }
        },
    )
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
        else -> LazyColumn(Modifier.fillMaxSize().testTag("LibraryList"), contentPadding = PaddingValues(top = Space.s8, bottom = pageEnd())) {
            keyedItemsIndexed(ui.rows, key = { row -> row.entry.id }) { index, row ->
                GroupPart(index == 0, index == ui.rows.lastIndex) { FileRow(row, ui, hostName, onOpen) }
            }
            item(key = "end") {
                Box(Modifier.navigationBarsPadding()) {
                    if (ui.listing.truncated) {
                        Text(
                            stringResource(R.string.library_truncated),
                            Modifier.padding(horizontal = Space.s40, vertical = Space.s12),
                            style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.inkMuted),
                        )
                    } else {
                        Spacer(Modifier.height(Space.s24))
                    }
                }
            }
        }
    }
}

@Composable
private fun FilterBar(ui: LibraryUi, model: LibraryViewModel) {
    Column {
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.CenterVertically) {
            for ((filter, count) in ui.kindChips) LibraryChip("${stringResource(kindTitle(filter))} $count", ui.kind == filter) { model.pickKind(filter) }
            if (ui.categories.size > 1) TypeMenu(ui, model)
        }
        if (ui.projectChips.isNotEmpty()) {
            val label = stringResource(R.string.library_filter_project)
            val showAll = stringResource(R.string.library_show_all_projects)
            Row(Modifier.horizontalScroll(rememberScrollState()).semantics { contentDescription = label }, horizontalArrangement = Arrangement.spacedBy(Space.s8)) {
                for (chip in ui.projectChips) {
                    val chosen = ui.projectId == chip.id
                    LibraryChip(
                        "${chip.name} ${chip.count}", chosen,
                        glyph = { ink -> ProjectGlyph(chip.icon, chip.color, size = IconSize.toolbar, tint = if (chosen) ink else null) },
                        removeLabel = showAll.takeIf { chosen },
                    ) { model.pickProject(chip.id) }
                }
            }
        }
    }
}

@Composable
private fun TypeMenu(ui: LibraryUi, model: LibraryViewModel) {
    var open by remember { mutableStateOf(false) }
    val label = stringResource(R.string.library_filter_type)
    Box {
        LibraryChip(
            ui.category?.let { stringResource(categoryTitle(it)) } ?: stringResource(R.string.library_all_types), ui.category != null,
            Modifier.testTag("LibraryTypeChip").semantics { contentDescription = label },
            glyph = { ink -> MokunIcon(FILTER_GLYPH, null, size = IconSize.toolbar, tint = ink) },
        ) { open = true }
        MokunMenu(open, { open = false }) {
            MokunMenuItem(stringResource(R.string.library_all_types), { open = false; model.pickCategory(null) }, selected = ui.category == null, glyph = AppGlyphs.Check.takeIf { ui.category == null })
            for (category in ui.categories) {
                MokunMenuItem(stringResource(categoryTitle(category)), { open = false; model.pickCategory(category) }, selected = ui.category == category, glyph = AppGlyphs.Check.takeIf { ui.category == category })
            }
        }
    }
}

@Composable
private fun FileRow(row: LibraryRowUi, ui: LibraryUi, hostName: String, onOpen: (LibraryRowUi) -> Unit) {
    val colors = MokunTheme.colors
    val opens = row.readVia != null
    val subtitle = if (opens) subtitle(row, showProject = ui.projectId == null) else stringResource(R.string.library_open_on_host, hostName)
    val base = Modifier.fillMaxWidth().defaultMinSize(minHeight = GroupRowHeight)
    Row(
        (if (opens) base.clickable(role = Role.Button) { onOpen(row) } else base).padding(horizontal = Space.s20, vertical = Space.s16).testTag("LibraryRow"),
        horizontalArrangement = Arrangement.spacedBy(Space.s12),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(IconSize.display), Alignment.Center) { MokunIcon(LibraryGlyphs.forPath(row.entry.path), null, size = IconSize.large, tint = colors.inkSecondary) }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
            Text(row.entry.name, style = MokunText.chrome(TypeSize.body, FontWeight.Medium), maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (subtitle.isNotEmpty()) Text(subtitle, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (ui.kind == ProjectFilesFilter.ALL && row.entry.inContext) {
            Text(
                stringResource(R.string.library_in_context),
                Modifier.background(colors.borderSoft, CircleShape).padding(horizontal = Space.s6, vertical = Space.s2),
                style = MokunText.chrome(TypeSize.caption, FontWeight.Medium, colors.inkSecondary),
            )
        }
    }
}

/** The project (when every project shows), where the file came from, and when it changed. */
@Composable
private fun subtitle(row: LibraryRowUi, showProject: Boolean): String {
    val entry = row.entry
    val locale = LocalConfiguration.current.locales[0]
    val source = entry.sessionTitle?.takeIf { it.isNotBlank() } ?: when (val origin = entry.origin) {
        is FileOrigin.Design -> stringResource(R.string.info_file_from_design, origin.name)
        is FileOrigin.Automation -> stringResource(R.string.info_file_from_automation, origin.name)
        FileOrigin.User -> stringResource(R.string.info_file_by_you)
        else -> null
    }
    val modified = entry.modifiedAt?.takeIf { it > 0 }?.let { RunAge.ago(it.toLong(), System.currentTimeMillis(), locale, abbreviated = true) }
    return listOfNotNull(row.projectName.takeIf { showProject }?.takeIf { it.isNotBlank() }, source, modified).joinToString(" · ")
}

/** Phosphor `sliders-horizontal`, the type filter's mark. */
private const val FILTER_GLYPH = 0xE434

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
