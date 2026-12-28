package app.mokun.companion.chat.asks

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.mokun.client.wire.HostKind
import app.mokun.companion.R
import app.mokun.companion.chat.composer.ComposerGlyphs
import app.mokun.companion.hosts.hostNoun
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
import app.mokun.design.components.MokunMenu
import app.mokun.design.components.MokunMenuItem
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
 * The tool-permission ask, in the transcript where the work stopped. The change, the command or the arguments
 * are shown whole before the buttons (a long one scrolls inside the card); the agent's own reason sits under it,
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
    val card = ask.card
    val choices = ApprovalChoices.make(
        ask.safetyLevel, ask.isDryRun, ask.safetyWarning, card?.options.orEmpty().map { it.id },
        card?.canAllow, card?.refused, card?.flagged,
    )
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
private fun hostName(kind: HostKind): String = hostNoun(kind)

@Composable
private fun Header(ask: PermissionAsk) {
    val colors = MokunTheme.colors
    val glyph = when {
        ask.toolName.startsWith("mcp_") -> ComposerGlyphs.Puzzle
        ask.toolName == "browser" -> AppGlyphs.Globe
        ask.card?.options?.any { it.kind == RememberKind.Path } == true -> AppGlyphs.Folder
        else -> ComposerGlyphs.Terminal
    }
    Row(horizontalArrangement = Arrangement.spacedBy(Space.s10), verticalAlignment = Alignment.CenterVertically) {
        MokunIcon(glyph, null, size = IconSize.title, tint = if (ask.isFlagged) colors.danger else colors.inkSecondary)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
            Text(
                ask.card?.title?.takeIf { it.isNotEmpty() } ?: ask.toolName.ifEmpty { stringResource(R.string.asks_title_fallback) },
                style = MokunText.chrome(TypeSize.callout, FontWeight.SemiBold),
                // The run stands still until this is answered, so a screen reader says it when the card appears.
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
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
    val preview = if (ask.showsPreview) ask.previewLines else emptyList()
    when {
        ask.isDryRun -> Text(stringResource(R.string.asks_dry_run_hint), style = MokunText.chrome(TypeSize.label))
        card != null && card.fields.isNotEmpty() -> {
            card.sentence?.let { Text(it, style = MokunText.chrome(TypeSize.callout)) }
            preview.forEach { Text(it, style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary)) }
            FieldList(card.fields)
        }
        else -> CommandBox(preview)
    }
    ask.diffFiles.takeIf { it.isNotEmpty() }?.let { DiffBox(it) }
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
        MokunIcon(if (refused) ComposerGlyphs.HandPalm else AppGlyphs.Warning, null, size = IconSize.title, tint = colors.danger)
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

@Composable
private fun Actions(ask: PermissionAsk, choices: ApprovalChoices, allowed: Boolean, busy: Boolean, onDecide: (ApprovalDecision) -> Unit) {
    val refused = choices.kind == ApprovalChoices.Kind.REFUSED || !ask.canAllow
    val remembers = !refused && choices.remember.isNotEmpty() && ask.card?.options.orEmpty().isNotEmpty()
    AnswerRow {
        MokunButton(
            text = stringResource(
                when {
                    refused -> R.string.asks_close
                    choices.kind == ApprovalChoices.Kind.DRY_RUN -> R.string.asks_skip
                    else -> R.string.asks_deny
                },
            ),
            onClick = { if (!busy) onDecide(ApprovalDecision.Deny) },
            look = if (choices.denyIsDefault || refused) ButtonLook.Prominent else ButtonLook.Bordered,
        )
        if (remembers) RememberAnswer(ask, allowed, busy, onDecide)
        if (!refused) {
            MokunButton(
                text = stringResource(if (choices.kind == ApprovalChoices.Kind.DRY_RUN) R.string.asks_run_for_real else R.string.asks_allow),
                onClick = { if (!busy) onDecide(ApprovalDecision.AllowOnce) },
                look = if (choices.denyIsDefault) ButtonLook.Destructive else ButtonLook.Prominent,
                enabled = allowed,
            )
        }
    }
}

/** One remembered answer is a button; several are a menu. */
@Composable
private fun RememberAnswer(ask: PermissionAsk, allowed: Boolean, busy: Boolean, onDecide: (ApprovalDecision) -> Unit) {
    val options = ask.card?.options.orEmpty()
    val label = ask.card?.alwaysLabel.orEmpty()
    val only = options.singleOrNull()
    if (only == null) return RememberMenu(label, options, allowed && !busy, onDecide)
    MokunButton(label.ifEmpty { only.label }, { if (!busy) onDecide(ApprovalDecision.Allow(only)) }, look = ButtonLook.Bordered, enabled = allowed)
}

@Composable
private fun RememberMenu(label: String, options: List<RememberOption>, enabled: Boolean, onDecide: (ApprovalDecision) -> Unit) {
    val colors = MokunTheme.colors
    var open by remember { mutableStateOf(false) }
    val description = stringResource(R.string.asks_remember_menu)
    Box(contentAlignment = Alignment.Center) {
        Row(
            Modifier
                .heightIn(min = TouchTarget)
                .clickable(enabled = enabled, role = Role.Button) { open = true }
                .clearAndSetSemantics { contentDescription = description }
                .padding(horizontal = Space.s10),
            horizontalArrangement = Arrangement.spacedBy(Space.s4),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(label, style = MokunText.chrome(TypeSize.label, FontWeight.Medium))
            MokunIcon(AppGlyphs.CaretDown, null, size = IconSize.caption, tint = colors.ink)
        }
        MokunMenu(open, { open = false }) {
            options.forEach { option -> MokunMenuItem(option.label, { open = false; onDecide(ApprovalDecision.Allow(option)) }, glyph = ComposerGlyphs.Shield) }
        }
    }
}

/** A long command scrolls inside the card rather than pushing the buttons off a small screen. @provenance design */
private val COMMAND_MAX_HEIGHT = 180.dp

/** @provenance design */
private val FIELDS_MAX_HEIGHT = 240.dp
