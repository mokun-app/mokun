package app.mokun.companion.projects

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.lifecycle.viewmodel.compose.viewModel
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.R
import app.mokun.companion.chats.ChatProjectGroup
import app.mokun.companion.chats.ChatRowAction
import app.mokun.companion.drawer.ChatRowCallbacks
import app.mokun.companion.drawer.ChatRowView
import app.mokun.companion.drawer.DrawerMetrics
import app.mokun.companion.drawer.DrawerNavRow
import app.mokun.companion.drawer.RowDialog
import app.mokun.companion.drawer.RowDialogs
import app.mokun.companion.seam.HostHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.companion.shell.DraftProject
import app.mokun.companion.shell.PageBar
import app.mokun.design.components.EmptyState
import app.mokun.design.components.MokunDialog
import app.mokun.design.components.MokunMenu
import app.mokun.design.components.MokunMenuItem
import app.mokun.design.components.SectionHeader
import app.mokun.design.components.keyedItems
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import kotlinx.coroutines.flow.map

/** Entry point of one project's page, shown in the drawer: the back bar with its name and actions, then the page. */
@Composable
fun ProjectPage(host: HostHandle, projectId: String, shell: ShellActions, onBack: () -> Unit, modifier: Modifier = Modifier) {
    val calls = rememberProjectCalls(host)
    val model = viewModel<ProjectViewModel>(key = "project/$projectId") {
        ProjectViewModel(projectId, host.chats, calls, host.connection.store.state.map { it.sessionActivity })
    }
    val ui by model.ui.collectAsState()
    ProjectPageContent(ui, model, shell, calls, modifier, onBack)
}

/** The page over its state; the entry point above only wires the computer in. */
@Composable
internal fun ProjectPageContent(ui: ProjectUi, model: ProjectViewModel, shell: ShellActions, calls: ProjectCalls, modifier: Modifier = Modifier, onBack: () -> Unit = {}) {
    val project = ui.project
    Column(modifier.fillMaxSize().testTag("ProjectPage")) {
        PageBar(project?.name.orEmpty(), onBack) { if (ui.actions.isNotEmpty()) ActionsMenu(ui.actions, model::perform) }
        if (project == null) {
            EmptyState(stringResource(R.string.project_missing_title), AppGlyphs.Folder, Modifier.fillMaxSize(), stringResource(R.string.project_missing_message))
        } else {
            ProjectBody(project, ui, model, shell, calls)
        }
    }
    ProjectDialogs(ui, model, calls)
}

@Composable
private fun ProjectBody(project: ChatProjectGroup, ui: ProjectUi, model: ProjectViewModel, shell: ShellActions, calls: ProjectCalls) {
    var rowDialog by remember { mutableStateOf<RowDialog?>(null) }
    val callbacks = remember(shell, model) {
        object : ChatRowCallbacks {
            override fun open(session: SessionSummary) = shell.openChat(session)

            override fun perform(action: ChatRowAction, session: SessionSummary) = when (action) {
                ChatRowAction.Rename -> rowDialog = RowDialog.Rename(session)
                ChatRowAction.Delete -> rowDialog = RowDialog.Delete(session)
                else -> model.perform(action, session)
            }
        }
    }
    val instructions = rememberInstructions(project, calls)
    LazyColumn(Modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = Space.s24)) {
        item(key = "entry") { EntryRow(project, ui, model, shell) }
        item(key = "knowledge") { Knowledge(project, instructions, canEdit = ProjectAction.Edit in ui.actions) { model.perform(ProjectAction.Edit) } }
        keyedItems(ui.chats, key = { it.id }) { session ->
            ChatRowView(session, session.id == shell.currentSessionId, ui.activity[session.id], callbacks)
        }
    }
    RowDialogs(rowDialog, { rowDialog = null }, { session, title -> model.rename(session, title) }, { session -> model.delete(session) })
}

/** The project's instructions as the computer holds them; null until they are read, or when they cannot be. */
@Composable
private fun rememberInstructions(project: ChatProjectGroup, calls: ProjectCalls): String? {
    var text by remember(project.id) { mutableStateOf<String?>(null) }
    LaunchedEffect(project.id, project.hasInstructions) {
        text = (calls.detail(project.id) as? HostResult.Done)?.value?.instructions?.trim()
    }
    return text
}

/** "New chat in <name>"; an archived project offers "Restore project" instead. */
@Composable
private fun EntryRow(project: ChatProjectGroup, ui: ProjectUi, model: ProjectViewModel, shell: ShellActions) {
    if (project.archived) {
        if (ProjectAction.Restore in ui.actions) {
            DrawerNavRow(stringResource(R.string.project_restore), AppGlyphs.Restore, { model.perform(ProjectAction.Restore) }, Modifier.testTag("ProjectRestore"))
        }
    } else if (ui.canStartChat) {
        val draft = DraftProject(project.id, project.name, project.icon, project.color, project.workspaceRoot)
        DrawerNavRow(stringResource(R.string.drawer_new_chat_in, project.name), AppGlyphs.Plus, { shell.newChat(draft) }, Modifier.testTag("ProjectNewChat"), isPrimary = true)
    }
}

/** What the project holds, as its record states it: its purpose, its instructions, the files it keeps in context. */
@Composable
private fun Knowledge(project: ChatProjectGroup, instructions: String?, canEdit: Boolean, onEdit: () -> Unit) {
    val colors = MokunTheme.colors
    val text = instructions.orEmpty()
    if (project.purpose.isEmpty() && text.isEmpty() && project.fileCount == 0 && !project.pinned && !canEdit) return
    Column(Modifier.fillMaxWidth()) {
        SectionHeader(stringResource(R.string.project_knowledge), horizontalPadding = DrawerMetrics.inset)
        if (project.purpose.isNotEmpty()) {
            Text(project.purpose, Modifier.fillMaxWidth().padding(horizontal = DrawerMetrics.inset, vertical = DrawerMetrics.rowPadding), style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary))
        }
        if (text.isNotEmpty() || canEdit || project.hasInstructions) {
            val shown = text.ifEmpty { stringResource(if (project.hasInstructions && instructions == null) R.string.project_instructions_set else R.string.project_instructions_none) }
            Column(
                Modifier.fillMaxWidth().let { if (canEdit) it.clickable(role = Role.Button, onClick = onEdit) else it }.defaultMinSize(minHeight = TouchTarget)
                    .padding(horizontal = DrawerMetrics.inset, vertical = DrawerMetrics.rowPadding).testTag("ProjectInstructions"),
                verticalArrangement = Arrangement.spacedBy(Space.s2),
            ) {
                Text(stringResource(R.string.project_instructions), style = MokunText.chrome(DrawerMetrics.titleSize))
                Text(shown, style = MokunText.chrome(TypeSize.label, color = colors.inkMuted), maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
        }
        if (project.fileCount > 0) FactRow(stringResource(R.string.project_files_in_context), project.fileCount.toString())
        if (project.pinned) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = DrawerMetrics.inset, vertical = DrawerMetrics.rowPadding),
                horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.CenterVertically,
            ) {
                MokunIcon(AppGlyphs.Pin, null, size = IconSize.toolbar, tint = colors.inkMuted)
                Text(stringResource(R.string.row_pinned), style = MokunText.chrome(TypeSize.label, color = colors.inkMuted))
            }
        }
    }
}

@Composable
private fun FactRow(label: String, value: String) {
    val colors = MokunTheme.colors
    Row(Modifier.fillMaxWidth().padding(horizontal = DrawerMetrics.inset, vertical = DrawerMetrics.rowPadding), verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f), style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary))
        Text(value, style = MokunText.chrome(TypeSize.label, FontWeight.Medium, colors.inkMuted), maxLines = 1)
    }
}

@Composable
private fun ActionsMenu(actions: List<ProjectAction>, onPick: (ProjectAction) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        Box(Modifier.size(TouchTarget).clickable(role = Role.Button) { open = true }.testTag("ProjectActions"), contentAlignment = Alignment.Center) {
            MokunIcon(AppGlyphs.More, stringResource(R.string.project_actions), size = IconSize.empty, tint = MokunTheme.colors.ink)
        }
        MokunMenu(open, { open = false }) {
            actions.forEach { action ->
                MokunMenuItem(
                    stringResource(actionLabel(action)), { open = false; onPick(action) },
                    glyph = actionGlyph(action), destructive = action == ProjectAction.Delete,
                )
            }
        }
    }
}

private fun actionLabel(action: ProjectAction): Int = when (action) {
    ProjectAction.Edit -> R.string.project_edit
    ProjectAction.Pin -> R.string.action_pin
    ProjectAction.Unpin -> R.string.action_unpin
    ProjectAction.Archive -> R.string.action_archive
    ProjectAction.Restore -> R.string.action_restore
    ProjectAction.Delete -> R.string.project_delete
}

private fun actionGlyph(action: ProjectAction): Int = when (action) {
    ProjectAction.Edit -> AppGlyphs.Rename
    ProjectAction.Pin, ProjectAction.Unpin -> AppGlyphs.Pin
    ProjectAction.Archive -> AppGlyphs.Archive
    ProjectAction.Restore -> AppGlyphs.Restore
    ProjectAction.Delete -> AppGlyphs.Trash
}

@Composable
private fun ProjectDialogs(ui: ProjectUi, model: ProjectViewModel, calls: ProjectCalls) {
    if (ui.confirmDelete) {
        MokunDialog(
            title = stringResource(R.string.project_delete_title),
            message = stringResource(R.string.project_delete_message),
            confirmLabel = stringResource(R.string.project_delete_confirm),
            dismissLabel = stringResource(R.string.action_cancel),
            destructive = true,
            onConfirm = model::confirmDelete,
            onDismiss = model::dismissDelete,
        )
    }
    ui.failure?.let { failure ->
        MokunDialog(
            title = stringResource(R.string.project_change_failed),
            message = failureText(failure, creating = false),
            confirmLabel = stringResource(R.string.project_dismiss),
            dismissLabel = stringResource(R.string.action_cancel),
            onConfirm = model::dismissFailure,
            onDismiss = model::dismissFailure,
        )
    }
    val project = ui.project
    if (ui.editing && project != null) {
        val scope = rememberCoroutineScope()
        val editor = remember(project.id) { ProjectEditor.edit(scope, calls, project) }
        ProjectEditSheet(editor, onDismiss = model::dismissEditor, onSaved = { model.saved() })
    }
}
