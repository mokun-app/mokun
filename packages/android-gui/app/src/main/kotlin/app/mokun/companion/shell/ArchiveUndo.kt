package app.mokun.companion.shell

import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.R
import app.mokun.companion.drawer.DrawerViewModel
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.flow.map

/** What was archived and how to take it back: a chat archived from the header opens again, one from a row only returns. */
private data class Archived(val session: SessionSummary, val reopen: Boolean)

/** The one snackbar of the shell: a chat was archived, with Undo (quiet actions are undone, not confirmed). */
@Composable
fun ArchiveUndo(shell: ShellViewModel, drawer: DrawerViewModel, modifier: Modifier = Modifier) {
    val host = remember { SnackbarHostState() }
    val message = stringResource(R.string.archive_done)
    val undo = stringResource(R.string.action_undo)
    LaunchedEffect(shell, drawer) {
        merge(
            shell.notices.map { Archived((it as ShellNotice.Archived).session, reopen = true) },
            drawer.archived.map { Archived(it, reopen = false) },
        ).collect { archived ->
            host.currentSnackbarData?.dismiss()
            val result = host.showSnackbar(message, undo, duration = SnackbarDuration.Long)
            if (result == SnackbarResult.ActionPerformed) {
                if (archived.reopen) shell.undoArchive(archived.session) else drawer.undoArchive(archived.session)
            }
        }
    }
    SnackbarHost(host, modifier.navigationBarsPadding())
}
