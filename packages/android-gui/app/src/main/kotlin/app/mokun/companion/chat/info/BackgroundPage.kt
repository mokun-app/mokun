package app.mokun.companion.chat.info

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.companion.R
import app.mokun.companion.automations.RunAge
import app.mokun.design.components.groupItems
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** Commands this chat left running in the background: the program, how it stands, and since when. */
@Composable
internal fun BackgroundPage(tasks: List<BackgroundTask>) {
    LazyColumn(Modifier.fillMaxSize().testTag("InfoBackground"), contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = Space.s8)) {
        groupItems(tasks, key = { it.id }) { TaskRow(it) }
    }
}

@Composable
private fun TaskRow(task: BackgroundTask) {
    val colors = MokunTheme.colors
    val status = stringResource(
        when (task.state) {
            TaskState.Running -> R.string.info_running
            TaskState.Done -> R.string.info_done
            TaskState.Stopped -> R.string.info_stopped
            TaskState.Failed -> R.string.info_failed
        },
    )
    val tint = when (task.state) {
        TaskState.Running -> colors.accent
        TaskState.Done -> colors.success
        TaskState.Stopped -> colors.inkMuted
        TaskState.Failed -> colors.danger
    }
    val started = task.startedAtMs?.let { RunAge.ago(it, System.currentTimeMillis(), LocalConfiguration.current.locales[0], abbreviated = true) }
    val line = listOfNotNull(status, started).joinToString(" · ")
    Row(
        Modifier.fillMaxWidth().padding(horizontal = Space.s20, vertical = Space.s10).clearAndSetSemantics { contentDescription = "${task.title}, $line" },
        horizontalArrangement = Arrangement.spacedBy(Space.s12),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        MokunIcon(if (task.state == TaskState.Failed) AppGlyphs.Warning else if (task.state == TaskState.Done) AppGlyphs.Check else AppGlyphs.Clock, null, size = IconSize.large, tint = tint)
        androidx.compose.foundation.layout.Column(Modifier.weight(1f)) {
            Text(task.title.ifEmpty { status }, style = MokunText.chrome(TypeSize.body).copy(fontFamily = FontFamily.Monospace), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(line, style = MokunText.chrome(TypeSize.caption, color = tint))
        }
    }
}
