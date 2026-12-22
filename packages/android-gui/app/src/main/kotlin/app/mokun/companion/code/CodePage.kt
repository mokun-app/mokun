package app.mokun.companion.code

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import app.mokun.client.connection.CompanionConnection
import app.mokun.client.connection.ConnectionState
import app.mokun.companion.R
import app.mokun.companion.hosts.hostNoun
import app.mokun.companion.projects.HostLine
import app.mokun.companion.projects.HostResult
import app.mokun.companion.seam.ChatHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.companion.shell.CodeRepo
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.EmptyState
import app.mokun.design.components.MokunButton
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.theme.MokunTheme
import app.mokun.kit.link.CodeSurfacePhase
import app.mokun.kit.link.WakeAnswer
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Entry of a repo's code chat: opens the code runtime (waking it when asleep) and, until it is live, covers
 * the transcript with what is going on. Once live it draws nothing, so the chat beneath is the page.
 */
@Composable
fun CodePage(chat: ChatHandle, repo: CodeRepo, shell: ShellActions, modifier: Modifier = Modifier) {
    val scope = rememberCoroutineScope()
    val surface = remember(chat.hostHandle, repo.projectId) {
        val connection = chat.hostHandle.codeSurface(repo.projectId)
        val wakeLine = HostLine.over(chat.hostHandle.connection.actions)
        CodeSurface(scope, ConnectionLink(connection), { wakeCodeProject(wakeLine, repo.projectId) })
    }
    // The chat on screen is told to the connection before it opens, and again when a draft becomes a chat.
    SideEffect { chat.hostHandle.codeSurface(repo.projectId).displayedChat = shell.currentSessionId }
    DisposableEffect(surface) {
        surface.open()
        onDispose { surface.close() }
    }
    val phase by surface.phase.collectAsState()
    CodePageContent(phase, repo.name, surface::tryAgain, modifier)
}

/** The page over its phase; the entry point above only wires the connection in. */
@Composable
internal fun CodePageContent(phase: CodeSurfacePhase, repoName: String, onTryAgain: () -> Unit, modifier: Modifier = Modifier) {
    if (phase == CodeSurfacePhase.Live) return
    val noun = hostNoun()
    Box(modifier.fillMaxSize().background(MokunTheme.colors.panelBackground).testTag("CodePage"), contentAlignment = Alignment.Center) {
        when (phase) {
            CodeSurfacePhase.Connecting -> Waiting(stringResource(R.string.code_starting, noun), null)
            CodeSurfacePhase.Starting -> Waiting(stringResource(R.string.code_starting, noun), stringResource(R.string.code_waking, repoName))
            CodeSurfacePhase.Disabled -> EmptyState(
                stringResource(R.string.code_disabled_title),
                AppGlyphs.Lock,
                message = stringResource(R.string.code_disabled_message, noun),
            )
            CodeSurfacePhase.CouldNotStart -> Failure(stringResource(R.string.code_could_not_start_title, noun), stringResource(R.string.code_could_not_start_message, repoName, noun), onTryAgain)
            CodeSurfacePhase.Unreachable -> Failure(stringResource(R.string.code_unreachable_title, repoName), stringResource(R.string.code_unreachable_message, noun), onTryAgain)
            CodeSurfacePhase.Live -> Unit
        }
    }
}

@Composable
private fun Waiting(title: String, message: String?) {
    EmptyState(title, AppGlyphs.Code, message = message, action = { CircularProgressIndicator(color = MokunTheme.colors.inkMuted) })
}

@Composable
private fun Failure(title: String, message: String, onTryAgain: () -> Unit) {
    EmptyState(title, AppGlyphs.Warning, message = message, action = { MokunButton(stringResource(R.string.action_retry), onTryAgain, look = ButtonLook.Bordered) })
}

private class ConnectionLink(private val connection: CompanionConnection) : CodeLink {
    override val state: StateFlow<ConnectionState> get() = connection.state

    override fun start() = connection.start()

    override fun retry() = connection.retryNow()

    override fun stop() = connection.stop()
}

/** Asks the computer to start one repo's code runtime. A computer without the method answers [WakeAnswer.Unsupported]. */
internal suspend fun wakeCodeProject(line: HostLine, projectId: String): WakeAnswer {
    val result = line.call("wakeCodeProject", buildJsonObject { put("projectId", projectId) })
    val body = (result as? HostResult.Done)?.value ?: return WakeAnswer.Unsupported
    return WakeAnswer.decode(JsonObject(mapOf("result" to body)).toString(), WAKE_OK)
}

private const val WAKE_OK = 200
