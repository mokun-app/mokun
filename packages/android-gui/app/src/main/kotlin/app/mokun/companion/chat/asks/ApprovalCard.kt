package app.mokun.companion.chat.asks

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.mokun.client.wire.HostKind
import app.mokun.companion.R
import app.mokun.companion.chat.composer.ComposerGlyphs
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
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
import app.mokun.kit.asks.ApprovalChoices

/** A tap that passes through another window's overlay is dropped: nothing here is approved by accident. */
@Composable
internal fun RejectObscuredTouches() {
    val view = LocalView.current
    DisposableEffect(view) {
        val before = view.filterTouchesWhenObscured
        view.filterTouchesWhenObscured = true
        onDispose { view.filterTouchesWhenObscured = before }
    }
}

/**
 * The tool-permission ask, in the transcript where the work stopped. The command or the arguments are
 * shown whole before the buttons (a long one scrolls inside the card); the agent's own reason sits under it,
 * marked as the agent's. A flagged command makes Deny the emphasised answer. No button is the default, and a
 * call this build cannot read gets no way to allow it.
 */
@Composable
internal fun ApprovalCard(
    ask: PermissionAsk,
    busy: Boolean,
    connected: Boolean,
    hostKind: HostKind,
    onDecide: (ApprovalDecision) -> Unit,
    modifier: Modifier = Modifier,
) {
    RejectObscuredTouches()
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.card)
    val choices = ApprovalChoices.make(ask.safetyLevel, ask.isDryRun, ask.safetyWarning, ask.card?.options.orEmpty().map { it.id })
    val allowed = ask.canAllow && connected
    Column(
        modifier
            .fillMaxWidth()
            .background(colors.panelBackground, shape)
            .border(BorderStroke(1.dp, if (ask.isFlagged) colors.danger.copy(alpha = Opacity.strong) else colors.borderSoft), shape)
            .alpha(if (busy) Opacity.dimmed else 1f)
            .padding(Space.s14),
        verticalArrangement = Arrangement.spacedBy(Space.s12),
    ) {
        Header(ask)
        ask.safetyWarning?.takeIf { it.isNotEmpty() }?.let { SafetyBanner(it, refused = choices.kind == ApprovalChoices.Kind.REFUSED) }
        if (ask.kind == AskKind.Unknown) UnknownBanner(hostKind)
        Body(ask)
        ask.purpose?.let { PurposeRow(it) }
        if (!connected) Text(stringResource(R.string.asks_offline, hostName(hostKind)), style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted))
        Actions(ask, choices, allowed, busy, onDecide)
    }
}

@Composable
private fun hostName(kind: HostKind): String = stringResource(if (kind == HostKind.Pc) R.string.asks_host_pc else R.string.asks_host_mac)

@Composable
private fun Header(ask: PermissionAsk) {
    val colors = MokunTheme.colors
    val glyph = when {
        ask.toolName.startsWith("mcp_") -> ComposerGlyphs.Puzzle
        ask.toolName == "browser" -> AppGlyphs.Link
        ask.card?.options?.any { it.kind == RememberKind.Path } == true -> AppGlyphs.Folder
        else -> ComposerGlyphs.Terminal
    }
    Row(horizontalArrangement = Arrangement.spacedBy(Space.s10), verticalAlignment = Alignment.CenterVertically) {
        MokunIcon(glyph, null, size = IconSize.large, tint = if (ask.isFlagged) colors.danger else colors.inkSecondary)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
            Text(
                ask.card?.title?.takeIf { it.isNotEmpty() } ?: ask.toolName.ifEmpty { stringResource(R.string.asks_title_fallback) },
                style = MokunText.chrome(TypeSize.callout, FontWeight.SemiBold),
            )
            ask.card?.subtitle?.takeIf { it.isNotEmpty() }?.let {
                Text(it, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted), maxLines = 1, overflow = TextOverflow.MiddleEllipsis)
            }
        }
    }
}

@Composable
private fun Body(ask: PermissionAsk) {
    val colors = MokunTheme.colors
    val card = ask.card
    when {
        ask.isDryRun -> Text(stringResource(R.string.asks_dry_run_hint), style = MokunText.chrome(TypeSize.label))
        card != null && card.fields.isNotEmpty() -> {
            card.sentence?.let { Text(it, style = MokunText.chrome(TypeSize.callout)) }
            ask.previewLines.forEach { Text(it, style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary)) }
            FieldList(card.fields)
        }
        else -> CommandBox(ask.previewLines)
    }
}

@Composable
private fun CommandBox(lines: List<String>) {
    val colors = MokunTheme.colors
    if (lines.isEmpty()) return
    SelectionContainer {
        Column(
            Modifier
                .fillMaxWidth()
                .heightIn(max = COMMAND_MAX_HEIGHT)
                .background(colors.panelMuted, RoundedCornerShape(Radius.tile))
                .verticalScroll(rememberScrollState())
                .padding(Space.s10),
            verticalArrangement = Arrangement.spacedBy(Space.s6),
        ) {
            lines.forEachIndexed { index, line ->
                if (index > 0) HorizontalDivider(color = colors.borderSoft)
                Text(line, style = MokunText.mono(TypeSize.caption, colors.ink))
            }
        }
    }
}

@Composable
private fun FieldList(fields: List<PermissionField>) {
    val colors = MokunTheme.colors
    SelectionContainer {
        Column(
            Modifier
                .fillMaxWidth()
                .heightIn(max = FIELDS_MAX_HEIGHT)
                .background(colors.panelMuted, RoundedCornerShape(Radius.tile))
                .verticalScroll(rememberScrollState())
                .padding(Space.s10),
            verticalArrangement = Arrangement.spacedBy(Space.s8),
        ) {
            fields.forEach { field ->
                Column(Modifier.padding(start = Space.s12 * field.depth), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
                    Text(field.label, style = MokunText.chrome(TypeSize.caption, FontWeight.SemiBold, if (field.isGroup) colors.ink else colors.inkMuted))
                    if (!field.isGroup) {
                        Text(field.value, style = if (field.block) MokunText.mono(TypeSize.caption, colors.ink) else MokunText.chrome(TypeSize.label))
                    }
                }
            }
        }
    }
}

@Composable
private fun SafetyBanner(warning: String, refused: Boolean) {
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.tile)
    Row(
        Modifier
            .fillMaxWidth()
            .background(colors.danger.copy(alpha = Opacity.tint), shape)
            .border(1.dp, colors.danger.copy(alpha = Opacity.tintStrong), shape)
            .padding(Space.s10),
        horizontalArrangement = Arrangement.spacedBy(Space.s8),
    ) {
        MokunIcon(if (refused) ComposerGlyphs.HandPalm else AppGlyphs.Warning, null, size = IconSize.large, tint = colors.danger)
        Column(verticalArrangement = Arrangement.spacedBy(Space.s2)) {
            Text(warning, style = MokunText.chrome(TypeSize.label, FontWeight.SemiBold))
            Text(
                stringResource(if (refused) R.string.asks_refused_note else R.string.asks_not_remembered_note),
                style = MokunText.chrome(TypeSize.caption, color = colors.inkSecondary),
            )
        }
    }
}

@Composable
private fun UnknownBanner(hostKind: HostKind) {
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.tile)
    Column(
        Modifier.fillMaxWidth().background(colors.panelMuted, shape).padding(Space.s10),
        verticalArrangement = Arrangement.spacedBy(Space.s2),
    ) {
        Text(stringResource(R.string.asks_unknown_title), style = MokunText.chrome(TypeSize.label, FontWeight.SemiBold))
        Text(stringResource(R.string.asks_unknown_note, hostName(hostKind)), style = MokunText.chrome(TypeSize.caption, color = colors.inkSecondary))
    }
}

@Composable
private fun PurposeRow(text: String) {
    val colors = MokunTheme.colors
    Row(horizontalArrangement = Arrangement.spacedBy(Space.s6)) {
        MokunIcon(AppGlyphs.Info, null, size = IconSize.caption, tint = colors.inkMuted)
        SelectionContainer { Text(stringResource(R.string.asks_agent_purpose, text), style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted)) }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Actions(ask: PermissionAsk, choices: ApprovalChoices, allowed: Boolean, busy: Boolean, onDecide: (ApprovalDecision) -> Unit) {
    val options = ask.card?.options.orEmpty()
    val refused = choices.kind == ApprovalChoices.Kind.REFUSED || !ask.canAllow
    val denyLook = if (choices.denyIsDefault || refused) ButtonLook.Prominent else ButtonLook.Bordered
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalArrangement = Arrangement.spacedBy(Space.s8)) {
        MokunButton(
            text = stringResource(
                when {
                    refused -> R.string.asks_close
                    choices.kind == ApprovalChoices.Kind.DRY_RUN -> R.string.asks_skip
                    else -> R.string.asks_deny
                },
            ),
            onClick = { if (!busy) onDecide(ApprovalDecision.Deny) },
            look = denyLook,
        )
        if (!refused) {
            val only = options.singleOrNull()
            if (only != null && choices.remember.isNotEmpty()) {
                MokunButton(ask.card?.alwaysLabel?.takeIf { it.isNotEmpty() } ?: only.label, { if (!busy) onDecide(ApprovalDecision.Allow(only)) }, look = ButtonLook.Bordered, enabled = allowed)
            } else if (options.isNotEmpty() && choices.remember.isNotEmpty()) {
                RememberMenu(ask.card?.alwaysLabel.orEmpty(), options, allowed && !busy, onDecide)
            }
            MokunButton(
                text = stringResource(if (choices.kind == ApprovalChoices.Kind.DRY_RUN) R.string.asks_run_for_real else R.string.asks_allow),
                onClick = { if (!busy) onDecide(ApprovalDecision.AllowOnce) },
                look = if (choices.denyIsDefault) ButtonLook.Destructive else ButtonLook.Prominent,
                enabled = allowed,
            )
        }
    }
}

@Composable
private fun RememberMenu(label: String, options: List<RememberOption>, enabled: Boolean, onDecide: (ApprovalDecision) -> Unit) {
    val colors = MokunTheme.colors
    var open by remember { mutableStateOf(false) }
    val description = stringResource(R.string.asks_remember_menu)
    Box {
        Row(
            Modifier
                .heightIn(min = TouchTarget)
                .clickable(enabled = enabled) { open = true }
                .semantics { contentDescription = description }
                .padding(horizontal = Space.s10),
            horizontalArrangement = Arrangement.spacedBy(Space.s4),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(label, style = MokunText.chrome(TypeSize.label, FontWeight.Medium))
            MokunIcon(AppGlyphs.CaretDown, null, size = IconSize.caption, tint = colors.ink)
        }
        DropdownMenu(open, { open = false }) {
            options.forEach { option ->
                DropdownMenuItem(
                    text = { Text(option.label, style = MokunText.chrome(TypeSize.label)) },
                    leadingIcon = { MokunIcon(ComposerGlyphs.Shield, null, size = IconSize.control) },
                    onClick = {
                        open = false
                        onDecide(ApprovalDecision.Allow(option))
                    },
                )
            }
        }
    }
}

/** A long command scrolls inside the card rather than pushing the buttons off a small screen. @provenance design */
private val COMMAND_MAX_HEIGHT = 180.dp

/** @provenance design */
private val FIELDS_MAX_HEIGHT = 240.dp
