package app.mokun.companion.chat.info

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.companion.R
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
import app.mokun.design.components.SectionHeader
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/**
 * The tools of this chat: the built-in groups, which are always on and show what they are, and the
 * connectors, which switch per project on this phone.
 */
@Composable
internal fun ToolsPage(tools: ToolsUi, onConnector: (String, Boolean) -> Unit, onRetry: () -> Unit) {
    val colors = MokunTheme.colors
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).testTag("InfoTools").padding(bottom = Space.s16)) {
        tools.catalog.forEach { entry ->
            Column(Modifier.fillMaxWidth().padding(horizontal = Space.s20, vertical = Space.s8), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
                Text(entry.label.ifEmpty { entry.id }, style = MokunText.chrome(TypeSize.body, FontWeight.Medium))
                entry.summary?.takeIf { it.isNotBlank() }?.let { Text(it, style = MokunText.chrome(TypeSize.caption, color = colors.inkSecondary), maxLines = 3, overflow = TextOverflow.Ellipsis) }
            }
        }
        if (tools.catalog.isNotEmpty()) Text(stringResource(R.string.info_tools_builtin_note), Modifier.padding(horizontal = Space.s20, vertical = Space.s4), style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted))
        SectionHeader(stringResource(R.string.info_connectors), horizontalPadding = Space.s20)
        ConnectorList(tools, onConnector, onRetry)
    }
}

@Composable
private fun ConnectorList(tools: ToolsUi, onConnector: (String, Boolean) -> Unit, onRetry: () -> Unit) {
    val colors = MokunTheme.colors
    val rows = tools.connectors
    when {
        !tools.connectorsLoaded -> Unit
        rows == null -> Column(Modifier.padding(horizontal = Space.s20), verticalArrangement = Arrangement.spacedBy(Space.s8)) {
            Text(stringResource(R.string.info_connectors_failed), style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary))
            MokunButton(stringResource(R.string.action_retry), onRetry, look = ButtonLook.Bordered)
        }
        rows.isEmpty() -> Text(stringResource(R.string.info_connectors_empty, stringResource(R.string.host_noun_computer)), Modifier.padding(horizontal = Space.s20), style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary))
        else -> {
            tools.projectName?.let { Text(stringResource(R.string.info_connectors_enabled_for, it), Modifier.padding(horizontal = Space.s20, vertical = Space.s4), style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted)) }
            rows.forEach { row ->
                Row(
                    Modifier.fillMaxWidth().toggleable(row.enabled, role = Role.Switch) { onConnector(row.name, it) }.padding(horizontal = Space.s20),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(Space.s12),
                ) {
                    Text(row.name, Modifier.weight(1f).padding(vertical = Space.s12), style = MokunText.chrome(TypeSize.body), maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Switch(row.enabled, null, colors = SwitchDefaults.colors(checkedTrackColor = colors.accent))
                }
            }
        }
    }
}
