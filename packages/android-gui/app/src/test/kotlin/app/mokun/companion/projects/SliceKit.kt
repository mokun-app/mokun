package app.mokun.companion.projects

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import app.mokun.design.theme.MokunTheme
import androidx.compose.runtime.collectAsState
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.navigation.ShellPage
import app.mokun.companion.seam.ShellActions
import app.mokun.companion.shell.CodeRepo
import app.mokun.companion.shell.DraftProject
import kotlinx.coroutines.flow.StateFlow

/** The shell as the pages of this slice see it: it only remembers what they asked for. */
internal class RecordingShell(override val currentSessionId: String? = null) : ShellActions {
    val opened = mutableListOf<String>()
    val drafts = mutableListOf<DraftProject?>()
    var computers = 0

    override fun openDrawer() = Unit

    override fun openChat(session: SessionSummary) {
        opened += session.id
    }

    override fun newChat(project: DraftProject?) {
        drafts += project
    }

    override fun newCodeChat(repo: CodeRepo) = Unit

    override fun adopt(session: SessionSummary) = Unit

    override fun present(page: ShellPage) = Unit

    override fun setDraftIncognito(on: Boolean) = Unit

    override fun leaveChat() = Unit

    override fun openComputers() {
        computers++
    }

    override fun addComputer() = Unit
}

/** The state of a model as a composition holds it, for the render tests. */
@Composable
internal fun <T> StateFlow<T>.collectAsStateForTest(): T = collectAsState().value

/** The app's theme at a look, on the window's own ground, as the shell would paint it. */
@Composable
internal fun SliceFrame(dark: Boolean = false, fontScale: Float = 1f, content: @Composable () -> Unit) {
    app.mokun.companion.support.ThemedForTest(dark, fontScale) {
        Box(
            Modifier.fillMaxSize().background(MokunTheme.colors.windowBackground),
        ) { content() }
    }
}
