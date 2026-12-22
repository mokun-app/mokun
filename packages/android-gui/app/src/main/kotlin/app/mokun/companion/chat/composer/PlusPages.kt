package app.mokun.companion.chat.composer

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.client.wire.ApprovalMode
import app.mokun.client.wire.HostKind
import app.mokun.companion.R
import app.mokun.design.components.GroupFooter
import app.mokun.design.components.GroupHeader
import app.mokun.design.components.GroupPart
import app.mokun.design.components.GroupRow
import app.mokun.design.components.GroupSwitchRow
import app.mokun.design.components.GroupTextInset
import app.mokun.design.components.MokunTextField
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Opacity
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** One choice of a list page. */
internal class Choice(val id: String, val label: String, val glyph: Int?, val enabled: Boolean = true, val caption: String? = null, val section: String? = null)

/** A list page of the plus sheet: one card per section, the current choice ticked, a tap picks another. */
@Composable
internal fun ChoiceList(choices: List<Choice>, selected: String?, footer: String?, onPick: (String) -> Unit) {
    LazyColumn(Modifier.fillMaxWidth(), contentPadding = PaddingValues(bottom = Space.s24)) {
        choices.forEachIndexed { i, choice ->
            val first = i == 0 || choices[i - 1].section != choice.section
            val last = i == choices.lastIndex || choices[i + 1].section != choice.section
            if (first && choice.section != null) item(key = "section-${choice.section}") { GroupHeader(choice.section) }
            item(key = choice.id) {
                GroupPart(first, last, dividerStart = if (choice.glyph == null) Space.s20 else GroupTextInset) { ChoiceRow(choice, choice.id == selected) { onPick(choice.id) } }
            }
        }
        footer?.let { item(key = "footer") { GroupFooter(it) } }
    }
}

@Composable
private fun ChoiceRow(choice: Choice, selected: Boolean, onPick: () -> Unit) {
    val open = Modifier.semantics { this.selected = selected }
    GroupRow(
        choice.label, if (choice.enabled) open else open.alpha(Opacity.dimmed),
        glyph = choice.glyph, detail = choice.caption, onClick = onPick.takeIf { choice.enabled },
        trailing = if (selected) ({ MokunIcon(AppGlyphs.Check, null, size = IconSize.large) }) else null,
    )
}

@Composable
internal fun thinkingChoices(plus: PlusUi): List<Choice> = plus.thinking.map { choice ->
    Choice(
        id = choice.id,
        label = choice.label ?: stringResource(
            when (choice.id) {
                "fast" -> R.string.composer_thinking_fast
                "deep" -> R.string.composer_thinking_deep
                else -> R.string.composer_thinking_auto
            },
        ),
        glyph = when (choice.glyph) {
            ThinkingGlyph.Quick -> ComposerGlyphs.Lightning
            ThinkingGlyph.Deep, ThinkingGlyph.On -> ComposerGlyphs.Brain
            ThinkingGlyph.Other -> ComposerGlyphs.Sparkle
        },
        enabled = choice.enabled,
    )
}

@Composable
internal fun modeLabel(mode: ApprovalMode): String = stringResource(
    when (mode) {
        ApprovalMode.Ask -> R.string.composer_mode_ask
        ApprovalMode.AcceptEdits -> R.string.composer_mode_accept
        ApprovalMode.FullAuto -> R.string.composer_mode_full
        ApprovalMode.Plan -> R.string.composer_mode_plan
    },
)

internal fun modeGlyph(mode: ApprovalMode): Int = when (mode) {
    ApprovalMode.Ask -> ComposerGlyphs.HandPalm
    ApprovalMode.AcceptEdits -> AppGlyphs.Rename
    ApprovalMode.FullAuto -> ComposerGlyphs.Lightning
    ApprovalMode.Plan -> ComposerGlyphs.ListChecks
}

@Composable
internal fun modelChoices(plus: PlusUi, kind: HostKind): List<Choice> {
    val host = stringResource(if (kind == HostKind.Pc) R.string.composer_host_pc else R.string.composer_host_mac)
    return plus.modelGroups.flatMap { group ->
        group.rows.map { row ->
            Choice(
                id = row.id,
                label = row.model,
                glyph = null,
                enabled = row.pause == null,
                caption = when (row.pause) {
                    ModelPause.NeedsKey -> stringResource(R.string.composer_model_needs_key, host)
                    ModelPause.SignInExpired -> stringResource(R.string.composer_model_sign_in, host)
                    null -> null
                },
                section = group.label.takeIf { it.isNotEmpty() },
            )
        }
    }
}

/** The connectors page: the always-on groups, then the computer's servers with a switch each. */
@Composable
internal fun ConnectorsPage(plus: PlusUi, kind: HostKind, onToggle: (String, Boolean) -> Unit) {
    val host = stringResource(if (kind == HostKind.Pc) R.string.composer_host_pc else R.string.composer_host_mac)
    LazyColumn(Modifier.fillMaxWidth(), contentPadding = PaddingValues(bottom = Space.s24)) {
        if (!plus.serversLoaded && plus.catalog.isEmpty()) {
            item { GroupFooter(stringResource(R.string.composer_loading)) }
            return@LazyColumn
        }
        if (plus.catalog.isNotEmpty()) {
            item { GroupHeader(stringResource(R.string.composer_built_in)) }
            itemsIndexed(plus.catalog, key = { _, it -> "catalog-${it.id}" }) { i, group ->
                GroupPart(i == 0, i == plus.catalog.lastIndex, dividerStart = Space.s20) { GroupRow(group.label, detail = group.summary?.takeIf(String::isNotEmpty)) }
            }
            item { GroupFooter(stringResource(R.string.composer_built_in_note)) }
        }
        item { GroupHeader(plus.projectName?.let { stringResource(R.string.composer_enabled_for, it) } ?: stringResource(R.string.composer_enabled)) }
        if (plus.servers.isEmpty()) item { GroupFooter(stringResource(R.string.composer_no_connectors, host)) }
        itemsIndexed(plus.servers, key = { _, it -> "server-${it.name}" }) { i, server ->
            val about = listOfNotNull(server.transport?.takeIf(String::isNotEmpty), if (server.bundled) stringResource(R.string.composer_bundled) else server.scope)
            GroupPart(i == 0, i == plus.servers.lastIndex, dividerStart = Space.s20) {
                GroupSwitchRow(server.name, server.name in plus.enabledServers, { onToggle(server.name, it) }, detail = about.joinToString(" · ").takeIf(String::isNotEmpty))
            }
        }
        item { GroupFooter(stringResource(R.string.composer_connectors_note, host, host)) }
    }
}

/** The skills and commands, filtered as typed. */
@Composable
internal fun CommandsPage(plus: PlusUi, onPick: (CommandHint) -> Unit) {
    var query by rememberSaveable { mutableStateOf("") }
    val shown = CommandFilter.filter(plus.commands, query)
    Column(Modifier.fillMaxWidth()) {
        MokunTextField(query, { query = it }, stringResource(R.string.composer_search), modifier = Modifier.fillMaxWidth().padding(horizontal = Space.s20, vertical = Space.s8))
        if (plus.commandsLoaded && shown.isEmpty()) GroupFooter(stringResource(R.string.composer_no_commands))
        val (skills, builtins) = shown.partition { it.isSkill }
        LazyColumn(Modifier.fillMaxWidth(), contentPadding = PaddingValues(bottom = Space.s24)) {
            commandGroup(R.string.composer_skills, "skill", skills, onPick)
            commandGroup(R.string.composer_commands, "command", builtins, onPick)
        }
    }
}

private fun LazyListScope.commandGroup(title: Int, key: String, commands: List<CommandHint>, onPick: (CommandHint) -> Unit) {
    if (commands.isEmpty()) return
    item { GroupHeader(stringResource(title)) }
    itemsIndexed(commands, key = { _, it -> "$key-${it.id}" }) { i, command ->
        GroupPart(i == 0, i == commands.lastIndex, dividerStart = Space.s20) { CommandRow(command, onPick) }
    }
}

@Composable
private fun CommandRow(command: CommandHint, onPick: (CommandHint) -> Unit) {
    val colors = MokunTheme.colors
    Column(Modifier.fillMaxWidth().heightIn(min = TouchTarget).clickable { onPick(command) }.padding(horizontal = Space.s20, vertical = Space.s10)) {
        Text("/${command.id}", style = MokunText.mono(TypeSize.label, colors.ink))
        command.label?.takeIf { it.isNotEmpty() }?.let { Text(it, style = MokunText.chrome(TypeSize.label)) }
        command.detail?.takeIf { it.isNotEmpty() }?.let { Text(it, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted), maxLines = 2, overflow = TextOverflow.Ellipsis) }
    }
}
