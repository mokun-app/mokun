package app.mokun.companion.chat.info

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import app.mokun.client.wire.ChatToolCatalogEntry
import app.mokun.companion.R
import app.mokun.companion.hosts.hostNoun
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.EmptyState
import app.mokun.design.components.GroupCard
import app.mokun.design.components.GroupDivider
import app.mokun.design.components.GroupFooter
import app.mokun.design.components.GroupHeader
import app.mokun.design.components.GroupRow
import app.mokun.design.components.GroupSwitchRow
import app.mokun.design.components.MokunButton
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space

/**
 * The tools of this chat: the built-in groups, which are always on and show what they are, and the
 * connectors, which switch per project on this phone.
 */
@Composable
internal fun ToolsPage(tools: ToolsUi, onConnector: (String, Boolean) -> Unit, onRetry: () -> Unit) {
    val rows = tools.connectors
    if (tools.connectorsLoaded && rows != null && rows.isEmpty() && tools.catalog.isEmpty()) {
        EmptyState(stringResource(R.string.info_connectors_none), AppGlyphs.Puzzle, Modifier.fillMaxSize(), stringResource(R.string.info_connectors_none_message, hostNoun()))
        return
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).testTag("InfoTools").padding(bottom = Space.s24)) {
        if (tools.catalog.isNotEmpty()) BuiltIn(tools.catalog)
        if (tools.connectorsLoaded) Connectors(rows, tools.projectName, onConnector, onRetry)
    }
}

@Composable
private fun BuiltIn(catalog: List<ChatToolCatalogEntry>) {
    GroupHeader(stringResource(R.string.info_tools_builtin), capitals = true)
    GroupCard {
        catalog.forEachIndexed { index, entry ->
            GroupRow(entry.label.ifEmpty { entry.id }, detail = entry.summary?.takeIf { it.isNotBlank() })
            if (index < catalog.lastIndex) GroupDivider(Space.s20)
        }
    }
    GroupFooter(stringResource(R.string.info_tools_builtin_note))
}

/** The computer's connectors; null [rows] when it did not answer. */
@Composable
private fun Connectors(rows: List<ConnectorRow>?, projectName: String?, onConnector: (String, Boolean) -> Unit, onRetry: () -> Unit) {
    val computer = hostNoun()
    GroupHeader(projectName?.let { stringResource(R.string.info_connectors_enabled_for, it) } ?: stringResource(R.string.info_connectors), capitals = true)
    if (rows == null) {
        GroupFooter(stringResource(R.string.info_connectors_failed))
        MokunButton(stringResource(R.string.action_retry), onRetry, Modifier.padding(horizontal = Space.s40, vertical = Space.s8), look = ButtonLook.Bordered)
        return
    }
    GroupCard {
        if (rows.isEmpty()) GroupRow(stringResource(R.string.info_connectors_empty, computer), titleColor = MokunTheme.colors.inkMuted)
        rows.forEachIndexed { index, row ->
            GroupSwitchRow(row.name, row.enabled, { onConnector(row.name, it) }, detail = facts(row))
            if (index < rows.lastIndex) GroupDivider(Space.s20)
        }
    }
    GroupFooter(stringResource(R.string.info_connectors_note, computer))
}

/** "stdio · global": how the computer reaches the connector, and whose it is. */
@Composable
private fun facts(row: ConnectorRow): String? = listOfNotNull(
    row.transport?.takeIf { it.isNotEmpty() },
    if (row.bundled) stringResource(R.string.info_connector_bundled) else row.scope,
).joinToString(" · ").ifEmpty { null }
