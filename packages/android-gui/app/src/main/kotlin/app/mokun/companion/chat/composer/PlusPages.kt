package app.mokun.companion.chat.composer

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.client.wire.ApprovalMode
import app.mokun.client.wire.HostKind
import app.mokun.companion.R
import app.mokun.design.components.MokunTextField
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Opacity
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import androidx.compose.ui.draw.alpha

/** One choice of a list page. */
internal class Choice(val id: String, val label: String, val glyph: Int?, val enabled: Boolean = true, val caption: String? = null, val section: String? = null)

/** A list page of the plus sheet: one choice marked, a tap picks it. */
@Composable
internal fun ChoiceList(choices: List<Choice>, selected: String?, footer: String?, onPick: (String) -> Unit) {
    val colors = MokunTheme.colors
    LazyColumn(Modifier.fillMaxWidth()) {
        var last: String? = null
        choices.forEach { choice ->
            if (choice.section != null && choice.section != last) {
                val title = choice.section
                item(key = "section-$title") { Text(title, style = MokunText.chrome(TypeSize.caption, FontWeight.SemiBold, colors.inkSecondary), modifier = Modifier.padding(horizontal = Space.s20, vertical = Space.s8)) }
            }
            last = choice.section
            item(key = choice.id) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = TouchTarget)
                        .alpha(if (choice.enabled) 1f else Opacity.dimmed)
                        .clickable(enabled = choice.enabled, role = Role.RadioButton) { onPick(choice.id) }
                        .semantics { this.selected = choice.id == selected }
                        .padding(horizontal = Space.s20, vertical = Space.s10),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(Space.s12),
                ) {
                    choice.glyph?.let { MokunIcon(it, null, size = IconSize.large, tint = colors.inkSecondary) }
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
                        Text(choice.label, style = MokunText.chrome(TypeSize.callout), maxLines = 2, overflow = TextOverflow.Ellipsis)
                        choice.caption?.let { Text(it, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted)) }
                    }
                    if (choice.id == selected) MokunIcon(AppGlyphs.Check, null, size = IconSize.large, tint = colors.ink)
                }
            }
        }
        footer?.let { item(key = "footer") { Text(it, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted), modifier = Modifier.padding(Space.s20)) } }
    }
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
    val colors = MokunTheme.colors
    val host = stringResource(if (kind == HostKind.Pc) R.string.composer_host_pc else R.string.composer_host_mac)
    LazyColumn(Modifier.fillMaxWidth()) {
        if (!plus.serversLoaded && plus.catalog.isEmpty()) {
            item { Text(stringResource(R.string.composer_loading), style = MokunText.chrome(TypeSize.label, color = colors.inkMuted), modifier = Modifier.padding(Space.s20)) }
            return@LazyColumn
        }
        if (plus.catalog.isNotEmpty()) {
            item { SectionLabel(stringResource(R.string.composer_built_in)) }
            items(plus.catalog, key = { "catalog-${it.id}" }) { group ->
                Column(Modifier.fillMaxWidth().padding(horizontal = Space.s20, vertical = Space.s8)) {
                    Text(group.label, style = MokunText.chrome(TypeSize.callout, FontWeight.Medium))
                    group.summary?.takeIf { it.isNotEmpty() }?.let { Text(it, style = MokunText.chrome(TypeSize.badge, color = colors.inkMuted)) }
                }
            }
            item { Text(stringResource(R.string.composer_built_in_note), style = MokunText.chrome(TypeSize.badge, color = colors.inkMuted), modifier = Modifier.padding(horizontal = Space.s20, vertical = Space.s8)) }
        }
        item { SectionLabel(plus.projectName?.let { stringResource(R.string.composer_enabled_for, it) } ?: stringResource(R.string.composer_enabled)) }
        if (plus.servers.isEmpty()) {
            item { Text(stringResource(R.string.composer_no_connectors, host), style = MokunText.chrome(TypeSize.label, color = colors.inkMuted), modifier = Modifier.padding(horizontal = Space.s20, vertical = Space.s8)) }
        }
        items(plus.servers, key = { "server-${it.name}" }) { server ->
            val on = server.name in plus.enabledServers
            Row(
                Modifier.fillMaxWidth().heightIn(min = TouchTarget).clickable(role = Role.Switch) { onToggle(server.name, !on) }.padding(horizontal = Space.s20, vertical = Space.s8),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Space.s12),
            ) {
                Column(Modifier.weight(1f)) {
                    Text(server.name, style = MokunText.chrome(TypeSize.callout, FontWeight.Medium))
                    val sub = listOfNotNull(server.transport?.takeIf { it.isNotEmpty() }, if (server.bundled) stringResource(R.string.composer_bundled) else server.scope).joinToString(" · ")
                    if (sub.isNotEmpty()) Text(sub, style = MokunText.chrome(TypeSize.badge, color = colors.inkMuted))
                }
                Switch(checked = on, onCheckedChange = null)
            }
        }
        item { Text(stringResource(R.string.composer_connectors_note, host, host), style = MokunText.chrome(TypeSize.badge, color = colors.inkMuted), modifier = Modifier.padding(Space.s20)) }
    }
}

@Composable
private fun SectionLabel(text: String) {
    Text(text, style = MokunText.chrome(TypeSize.caption, FontWeight.SemiBold, MokunTheme.colors.inkSecondary), modifier = Modifier.padding(horizontal = Space.s20, vertical = Space.s8))
}

/** The skills and commands, filtered as typed. */
@Composable
internal fun CommandsPage(plus: PlusUi, onPick: (CommandHint) -> Unit) {
    val colors = MokunTheme.colors
    var query by rememberSaveable { mutableStateOf("") }
    val shown = CommandFilter.filter(plus.commands, query)
    Column(Modifier.fillMaxWidth()) {
        MokunTextField(query, { query = it }, stringResource(R.string.composer_search), modifier = Modifier.fillMaxWidth().padding(horizontal = Space.s20, vertical = Space.s8), radius = Radius.control)
        if (plus.commandsLoaded && shown.isEmpty()) {
            Text(stringResource(R.string.composer_no_commands), style = MokunText.chrome(TypeSize.label, color = colors.inkMuted), modifier = Modifier.padding(Space.s20))
        }
        LazyColumn(Modifier.fillMaxWidth()) {
            val skills = shown.filter { it.isSkill }
            val builtins = shown.filterNot { it.isSkill }
            if (skills.isNotEmpty()) item { SectionLabel(stringResource(R.string.composer_skills)) }
            items(skills, key = { "skill-${it.id}" }) { CommandRow(it, onPick) }
            if (builtins.isNotEmpty()) item { SectionLabel(stringResource(R.string.composer_commands)) }
            items(builtins, key = { "command-${it.id}" }) { CommandRow(it, onPick) }
        }
    }
}

@Composable
private fun CommandRow(command: CommandHint, onPick: (CommandHint) -> Unit) {
    val colors = MokunTheme.colors
    Column(Modifier.fillMaxWidth().heightIn(min = TouchTarget).clickable { onPick(command) }.padding(horizontal = Space.s20, vertical = Space.s8)) {
        Text("/${command.id}", style = MokunText.mono(TypeSize.label, colors.ink))
        command.label?.takeIf { it.isNotEmpty() }?.let { Text(it, style = MokunText.chrome(TypeSize.label)) }
        command.detail?.takeIf { it.isNotEmpty() }?.let { Text(it, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted), maxLines = 2, overflow = TextOverflow.Ellipsis) }
    }
    HorizontalDivider(color = colors.borderSoft)
}
