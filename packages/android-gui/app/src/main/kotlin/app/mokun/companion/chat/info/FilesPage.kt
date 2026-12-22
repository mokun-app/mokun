package app.mokun.companion.chat.info

import android.text.format.Formatter
import androidx.compose.foundation.background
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.companion.R
import app.mokun.companion.automations.RunAge
import app.mokun.companion.library.LibraryGlyphs
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.EmptyState
import app.mokun.design.components.GroupRowHeight
import app.mokun.design.components.MokunButton
import app.mokun.design.components.groupItems
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** The files of this chat; a row opens its file full screen. */
@Composable
internal fun FilesPage(files: FilesUi, inProject: Boolean, onRetry: () -> Unit, onOpen: (String) -> Unit) {
    when {
        files.loading && files.files.isEmpty() -> Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.Center, horizontalAlignment = androidx.compose.ui.Alignment.CenterHorizontally) { CircularProgressIndicator(color = MokunTheme.colors.inkMuted) }
        files.failed && files.files.isEmpty() -> EmptyState(
            stringResource(R.string.info_files_failed),
            AppGlyphs.Warning,
            Modifier.fillMaxSize(),
            action = { MokunButton(stringResource(R.string.action_retry), onRetry, look = ButtonLook.Bordered) },
        )
        files.files.isEmpty() -> EmptyState(stringResource(R.string.info_files_empty), AppGlyphs.Folder, Modifier.fillMaxSize(), stringResource(R.string.info_files_empty_message))
        else -> LazyColumn(Modifier.fillMaxSize().testTag("InfoFiles"), contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = Space.s8)) {
            groupItems(files.files, key = { it.path }) { FileRow(it, inProject) { onOpen(it.path) } }
        }
    }
}

@Composable
private fun FileRow(file: ChatFile, inProject: Boolean, onOpen: () -> Unit) {
    val colors = MokunTheme.colors
    val context = LocalContext.current
    val line = listOfNotNull(
        file.kind?.let { stringResource(if (it == FileKind.SkillOutput) R.string.info_file_skill_output else R.string.info_file_upload) },
        originText(file.origin),
        file.size?.let { Formatter.formatShortFileSize(context, it) },
        file.modifiedAtMs?.let { RunAge.ago(it, System.currentTimeMillis(), LocalConfiguration.current.locales[0], abbreviated = true) },
    ).joinToString(" · ")
    val marks = listOfNotNull(
        if (file.isKept) stringResource(if (inProject) R.string.info_file_in_project else R.string.info_file_in_library) else null,
        if (file.inContext) stringResource(R.string.info_file_in_context) else null,
    )
    Row(
        Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onOpen).defaultMinSize(minHeight = GroupRowHeight).padding(horizontal = Space.s20, vertical = Space.s10).clearAndSetSemantics {
            contentDescription = (listOf(file.name, line) + marks).filter(String::isNotEmpty).joinToString(", ")
            role = Role.Button
            onClick { onOpen(); true }
        },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s12),
    ) {
        Box(Modifier.size(IconSize.display), Alignment.Center) { MokunIcon(LibraryGlyphs.forPath(file.path), null, size = IconSize.prominent, tint = colors.inkSecondary) }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
            Text(file.name, style = MokunText.chrome(TypeSize.callout), maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (line.isNotEmpty()) Text(line, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        marks.forEach { mark ->
            Text(mark, Modifier.background(colors.borderSoft, CircleShape).padding(horizontal = Space.s6, vertical = Space.s2), style = MokunText.chrome(TypeSize.caption, FontWeight.Medium, colors.inkSecondary), maxLines = 1)
        }
    }
}

@Composable
private fun originText(origin: FileOrigin): String? = when (origin) {
    is FileOrigin.Design -> stringResource(R.string.info_file_from_design, origin.name)
    is FileOrigin.Automation -> stringResource(R.string.info_file_from_automation, origin.name)
    FileOrigin.User -> stringResource(R.string.info_file_by_you)
    is FileOrigin.Chat, FileOrigin.Unknown -> null
}
