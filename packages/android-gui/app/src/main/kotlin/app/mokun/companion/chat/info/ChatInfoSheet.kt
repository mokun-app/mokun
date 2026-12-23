package app.mokun.companion.chat.info

import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import app.mokun.companion.files.rememberChatFiles
import app.mokun.companion.files.ChatFileViewer
import android.content.Context
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.widthIn
import androidx.compose.ui.Alignment
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.lifecycle.viewmodel.compose.viewModel
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.chat.composer.ComposerStores
import app.mokun.companion.projects.HostLine
import app.mokun.companion.seam.ChatHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.companion.shell.ChatTarget
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** Entry point of the chat's info: a sheet on a narrow window, a third column on a wide one; [onDismiss] closes it. */
@Composable
fun ChatInfoSheet(chat: ChatHandle, shell: ShellActions, onDismiss: () -> Unit, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    // Keyed by what the sheet describes: a draft moved to another project is another subject under one viewId.
    val subject = subjectOf(chat.target)
    val model = viewModel<ChatInfoViewModel>(key = "info/${chat.hostHandle.host.id}/$subject") {
        val connection = chat.connection
        ChatInfoViewModel(
            subject,
            connection.store.state,
            FilesSource.over(connection),
            HostConnectors(HostLine.over(connection.actions), ComposerEnabled(context, chat.hostHandle.host.id)),
        )
    }
    val ui by model.ui.collectAsState()
    val files = rememberChatFiles(chat.connection, (chat.target as? ChatTarget.Chat)?.session?.id.orEmpty(), chat.target.repo != null)
    var file by remember(chat) { mutableStateOf<String?>(null) }
    ChatInfoContent(ui, model, modifier) { file = it }
    ChatFileViewer(files, file, chat.hostHandle.host.kind, onClose = { file = null })
}

private fun subjectOf(target: ChatTarget): InfoSubject = when (target) {
    is ChatTarget.Chat -> target.session.let { InfoSubject(it.id, it.title, it.projectId ?: SessionSummary.GENERIC_PROJECT_ID, it.projectName, it.workspaceRoot) }
    is ChatTarget.Draft -> InfoSubject(null, null, target.project?.id ?: target.code?.projectId ?: SessionSummary.GENERIC_PROJECT_ID, target.project?.name ?: target.code?.name, target.project?.workspaceRoot)
}

/** The connectors this phone switched on per project: the composer's own store, so both agree. */
private class ComposerEnabled(context: Context, private val hostId: String) : EnabledConnectors {
    private val settings = ComposerStores.of(context).settings

    override suspend fun enabled(projectId: String): Set<String> = settings.enabledServers(hostId, projectId)

    override suspend fun set(projectId: String, name: String, on: Boolean) = settings.setServer(hostId, projectId, name, on)
}

/** The sheet over its state; the entry point above only wires the chat in. */
@Composable
internal fun ChatInfoContent(ui: InfoUi, model: ChatInfoViewModel, modifier: Modifier = Modifier, onOpenFile: (String) -> Unit = {}) {
    Column(modifier.fillMaxSize().testTag("ChatInfoSheet")) {
        Header(ui)
        InfoSlotRow(ui.slots, ui.selected, ui.running, model::select)
        Box(Modifier.fillMaxWidth().weight(1f, fill = true)) {
            when (ui.selected) {
                InfoSlot.Overview -> OverviewPage(ui, onShowFiles = { model.select(InfoSlot.Files) })
                InfoSlot.Files -> FilesPage(ui.files, ui.tools.projectName != null, model::loadFiles, onOpenFile)
                InfoSlot.Agents -> AgentsPage(ui.agents, ui.openAgent, model::openAgent)
                InfoSlot.Background -> BackgroundPage(ui.tasks)
                InfoSlot.Tools -> ToolsPage(ui.tools, model::setConnector, model::loadConnectors)
            }
        }
    }
}

@Composable
private fun Header(ui: InfoUi) {
    val colors = MokunTheme.colors
    Row(Modifier.fillMaxWidth().padding(start = Space.s20, end = Space.s20, top = Space.s12, bottom = Space.s8), horizontalArrangement = Arrangement.spacedBy(Space.s12), verticalAlignment = Alignment.Bottom) {
        ui.title?.let { Text(it, Modifier.weight(1f).semantics { heading() }, style = MokunText.chrome(TypeSize.heading, FontWeight.SemiBold), maxLines = 1, overflow = TextOverflow.Ellipsis) }
        ui.projectName?.let { Text(it, style = MokunText.chrome(TypeSize.label, color = colors.inkMuted), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = PROJECT_MAX_WIDTH)) }
    }
}

/** The project name gives way to the title past this width. @provenance design */
private val PROJECT_MAX_WIDTH = 140.dp
