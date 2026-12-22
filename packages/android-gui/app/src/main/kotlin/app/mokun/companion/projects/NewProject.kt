package app.mokun.companion.projects

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import app.mokun.companion.chats.ChatProjectGroup
import app.mokun.companion.seam.HostHandle
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/** The calls of one computer's chat runtime for projects, kept while the computer is on screen. */
@Composable
fun rememberProjectCalls(host: HostHandle): ProjectCalls = remember(host) { ProjectCalls(HostLine.over(host.connection.actions)) }

/**
 * The sheet that makes a project. The shell offers it from the project list when [ProjectActionPolicy.canCreate]
 * says the computer allows it; [onCreated] gets the new project's id and the list is read again.
 */
@Composable
fun NewProjectSheet(host: HostHandle, onDismiss: () -> Unit, onCreated: (String) -> Unit) {
    val calls = rememberProjectCalls(host)
    val scope = rememberCoroutineScope()
    val editor = remember(host) { ProjectEditor.create(scope, calls) }
    ProjectEditSheet(editor, onDismiss) { id ->
        scope.launchRefresh(host)
        onCreated(id)
    }
}

private fun CoroutineScope.launchRefresh(host: HostHandle) {
    launch { host.chats.refresh() }
}

/** Brings an archived project back to the list; null when the computer does not offer it. */
@Composable
fun rememberProjectRestore(host: HostHandle): ((ChatProjectGroup) -> Unit)? {
    val calls = rememberProjectCalls(host)
    val scope = rememberCoroutineScope()
    val runner = remember(host) { ProjectActionRunner(calls) { host.chats.refresh() } }
    return { project: ChatProjectGroup -> scope.launch { runner.run(ProjectAction.Restore, project) }; Unit }.takeIf { calls.allows("updateChatProject") }
}
