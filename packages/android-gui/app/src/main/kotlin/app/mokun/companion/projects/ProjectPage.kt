package app.mokun.companion.projects

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.clickable
import androidx.compose.ui.semantics.Role
import kotlinx.coroutines.flow.map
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
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.lifecycle.viewmodel.compose.viewModel
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.R
import app.mokun.companion.chats.ChatProjectGroup
import app.mokun.companion.chats.ChatRowAction
import app.mokun.companion.chats.ChatRowPolicy
import app.mokun.companion.drawer.ChatRowCallbacks
import app.mokun.companion.drawer.ChatRowView
import app.mokun.companion.drawer.RowDialog
import app.mokun.companion.drawer.RowDialogs
import app.mokun.companion.seam.HostHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.companion.shell.DraftProject
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.EmptyState
import app.mokun.design.components.MokunButton
import app.mokun.design.components.MokunDialog
import app.mokun.design.components.MokunRow
import app.mokun.design.components.SectionHeader
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** Entry point of one project's page, shown in the drawer under the back bar. */
@Composable
fun ProjectPage(host: HostHandle, projectId: String, shell: ShellActions, modifier: Modifier = Modifier) {
    val calls = rememberProjectCalls(host)
    val model = viewModel<ProjectViewModel>(key = "project/$projectId") {
        ProjectViewModel(projectId, host.chats, calls, host.connection.store.state.map { it.sessionActivity })
    }
    val ui by model.ui.collectAsState()
    ProjectPageContent(ui, model, shell, calls, modifier)
}

/** The page over its state; the entry point above only wires the computer in. */
@Composable
internal fun ProjectPageContent(ui: ProjectUi, model: ProjectViewModel, shell: ShellActions, calls: ProjectCalls, modifier: Modifier = Modifier) {
    val project = ui.project
    Box(modifier.fillMaxSize().testTag("ProjectPage")) {
        if (project == null) {
            EmptyState(stringResource(R.string.project_missing_title), AppGlyphs.Folder, Modifier.align(Alignment.Center), stringResource(R.string.project_missing_message))
        } else {
            ProjectBody(project, ui, model, shell)
        }
    }
    ProjectDialogs(ui, model, calls)
}

@Composable
private fun ProjectBody(project: ChatProjectGroup, ui: ProjectUi, model: ProjectViewModel, shell: ShellActions) {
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
    LazyColumn(Modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = Space.s24)) {
        item(key = "header") { Header(project, ui, model, shell) }
        item(key = "knowledge") { Knowledge(project) }
        item(key = "chats-title") { SectionHeader(stringResource(R.string.project_chats)) }
        if (ui.chats.isEmpty()) {
            item(key = "chats-empty") { Text(stringResource(R.string.project_chats_empty), Modifier.padding(horizontal = Space.s24, vertical = Space.s8), style = MokunText.chrome(TypeSize.label, color = MokunTheme.colors.inkMuted)) }
        }
        items(ui.chats, key = { it.id }) { session ->
            ChatRowView(session, session.id == shell.currentSessionId, ui.activity[session.id], callbacks)
        }
    }
    RowDialogs(rowDialog, { rowDialog = null }, { session, title -> model.rename(session, title) }, { session -> model.delete(session) })
}

@Composable
private fun Header(project: ChatProjectGroup, ui: ProjectUi, model: ProjectViewModel, shell: ShellActions) {
    Column(Modifier.fillMaxWidth().padding(horizontal = Space.s20, vertical = Space.s16), verticalArrangement = Arrangement.spacedBy(Space.s12)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s12)) {
            ProjectBadge(project.icon, project.color)
            Column(Modifier.weight(1f)) {
                Text(project.name, style = MokunText.chrome(TypeSize.heading, FontWeight.SemiBold), maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (project.purpose.isNotEmpty()) Text(project.purpose, style = MokunText.chrome(TypeSize.label, color = MokunTheme.colors.inkSecondary), maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
            if (ui.actions.isNotEmpty()) ActionsMenu(ui.actions, model::perform)
        }
        if (ui.canStartChat) {
            val draft = DraftProject(project.id, project.name, project.icon, project.color, project.workspaceRoot)
            MokunButton(stringResource(R.string.drawer_new_chat_in, project.name), { shell.newChat(draft) }, Modifier.fillMaxWidth().testTag("ProjectNewChat"), glyph = AppGlyphs.NewChat)
        }
    }
}

@Composable
private fun Knowledge(project: ChatProjectGroup) {
    SectionHeader(stringResource(R.string.project_knowledge))
    FactRow(stringResource(R.string.project_instructions), stringResource(if (project.hasInstructions) R.string.project_instructions_set else R.string.project_instructions_none))
    if (project.fileCount > 0) FactRow(stringResource(R.string.project_files_in_context), project.fileCount.toString())
}

@Composable
private fun FactRow(label: String, value: String) {
    Row(Modifier.fillMaxWidth().padding(horizontal = Space.s24, vertical = Space.s8), horizontalArrangement = Arrangement.spacedBy(Space.s12), verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f), style = MokunText.chrome(TypeSize.body))
        Text(value, style = MokunText.chrome(TypeSize.body, color = MokunTheme.colors.inkSecondary), maxLines = 1)
    }
}

/** The overflow menu of a project's actions, as the page and the shell's project list offer it. */
@Composable
fun ProjectActionsMenu(actions: List<ProjectAction>, onPick: (ProjectAction) -> Unit) = ActionsMenu(actions, onPick)

@Composable
private fun ActionsMenu(actions: List<ProjectAction>, onPick: (ProjectAction) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val colors = MokunTheme.colors
    Box {
        Box(Modifier.size(TouchTarget).clickable(role = Role.Button) { open = true }.testTag("ProjectActions"), contentAlignment = Alignment.Center) {
            MokunIcon(AppGlyphs.More, stringResource(R.string.project_actions), size = IconSize.large, tint = colors.inkSecondary)
        }
        DropdownMenu(open, { open = false }, containerColor = colors.panelBackground) {
            actions.forEach { action ->
                DropdownMenuItem(
                    text = { Text(stringResource(actionLabel(action)), style = MokunText.chrome(TypeSize.body, color = if (action == ProjectAction.Delete) colors.danger else colors.ink)) },
                    leadingIcon = { MokunIcon(actionGlyph(action), null, size = IconSize.large, tint = if (action == ProjectAction.Delete) colors.danger else colors.inkSecondary) },
                    onClick = {
                        open = false
                        onPick(action)
                    },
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
