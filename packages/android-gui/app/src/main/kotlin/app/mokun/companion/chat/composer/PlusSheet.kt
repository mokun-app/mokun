package app.mokun.companion.chat.composer

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.mokun.client.wire.ApprovalMode
import app.mokun.client.wire.HostKind
import app.mokun.companion.R
import app.mokun.design.components.MokunDialog
import app.mokun.design.components.MokunSheet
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

internal enum class PlusPage { Home, Thinking, Approvals, Model, Connectors, Commands }

/** What the plus sheet may start; the pickers live in the pane. */
internal class PlusActions(
    val photo: () -> Unit,
    /** Null when this phone cannot take a picture. */
    val camera: (() -> Unit)?,
    val file: () -> Unit,
    val setThinking: (String) -> Unit,
    val setMode: (ApprovalMode) -> Unit,
    val setModel: (ModelRow) -> Unit,
    val toggleServer: (String, Boolean) -> Unit,
    val pickCommand: (CommandHint) -> Unit,
    val confirmFullAuto: () -> Unit,
    val dismissFullAuto: () -> Unit,
)

/** The sheet behind the plus: attach tiles, then this chat's settings as rows that open a page each. */
@Composable
internal fun PlusSheet(plus: PlusUi, canAttach: Boolean, onDismiss: () -> Unit, actions: PlusActions) {
    var page by rememberSaveable { mutableStateOf(PlusPage.Home) }
    val home = { page = PlusPage.Home }
    MokunSheet(onDismiss, onBack = home.takeIf { page != PlusPage.Home }) {
        if (page == PlusPage.Home) {
            Home(plus, canAttach, actions, onOpen = { page = it }, onDismiss)
        } else {
            PageHeader(pageTitle(page), home)
            Column(Modifier.heightIn(max = PAGE_MAX_HEIGHT)) { Page(page, plus, actions, onDismiss) }
        }
    }
    if (plus.confirmFullAuto) {
        MokunDialog(
            title = stringResource(R.string.composer_full_auto_title),
            confirmLabel = stringResource(R.string.composer_full_auto_confirm),
            dismissLabel = stringResource(R.string.composer_cancel),
            onConfirm = actions.confirmFullAuto,
            onDismiss = actions.dismissFullAuto,
            message = stringResource(R.string.composer_full_auto_message),
            destructive = true,
        )
    }
}

@Composable
private fun pageTitle(page: PlusPage): String = stringResource(
    when (page) {
        PlusPage.Thinking -> R.string.composer_thinking
        PlusPage.Approvals -> R.string.composer_approvals
        PlusPage.Model -> R.string.composer_model
        PlusPage.Connectors -> R.string.composer_connectors
        PlusPage.Commands -> R.string.composer_skills_and_commands
        PlusPage.Home -> R.string.composer_add
    },
)

@Composable
private fun Page(page: PlusPage, plus: PlusUi, actions: PlusActions, onDismiss: () -> Unit) {
    val host = plus.hostKind
    when (page) {
        PlusPage.Thinking -> ChoiceList(thinkingChoices(plus), plus.thinkingShown, null, actions.setThinking)
        PlusPage.Approvals -> ChoiceList(
            ApprovalMode.entries.map { Choice(it.wire, modeLabel(it), modeGlyph(it)) },
            plus.approvalMode.wire,
            null,
        ) { id -> ApprovalMode.entries.firstOrNull { it.wire == id }?.let(actions.setMode) }
        PlusPage.Model -> {
            val rows = plus.modelGroups.flatMap { it.rows }
            val hostName = stringResource(if (host == HostKind.Pc) R.string.composer_host_pc else R.string.composer_host_mac)
            ChoiceList(modelChoices(plus, host), rows.firstOrNull { it.active }?.id, stringResource(R.string.composer_model_footer, hostName)) { id ->
                rows.firstOrNull { it.id == id }?.let(actions.setModel)
            }
        }
        PlusPage.Connectors -> ConnectorsPage(plus, host, actions.toggleServer)
        PlusPage.Commands -> CommandsPage(plus) { actions.pickCommand(it); onDismiss() }
        PlusPage.Home -> Unit
    }
}

@Composable
private fun Home(plus: PlusUi, canAttach: Boolean, actions: PlusActions, onOpen: (PlusPage) -> Unit, onDismiss: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = Space.s20).padding(bottom = Space.s24), verticalArrangement = Arrangement.spacedBy(Space.s20)) {
        Row(horizontalArrangement = Arrangement.spacedBy(Space.s12)) {
            Tile(ComposerGlyphs.Image, stringResource(R.string.composer_photo), canAttach, Modifier.weight(1f)) { onDismiss(); actions.photo() }
            actions.camera?.let { camera -> Tile(AppGlyphs.Camera, stringResource(R.string.composer_camera), canAttach, Modifier.weight(1f)) { onDismiss(); camera() } }
            Tile(ComposerGlyphs.File, stringResource(R.string.composer_file), canAttach, Modifier.weight(1f)) { onDismiss(); actions.file() }
        }
        Column {
            val thinkingOn = plus.thinkingControllable
            RouteRow(stringResource(R.string.composer_thinking), plus.thinkingLabel ?: plus.thinkingShown.replaceFirstChar { it.uppercase() }, thinkingOn) { onOpen(PlusPage.Thinking) }
            RouteRow(stringResource(R.string.composer_approvals), modeLabel(plus.approvalMode), true) { onOpen(PlusPage.Approvals) }
            RouteRow(stringResource(R.string.composer_model), plus.modelLabel.orEmpty(), plus.modelGroups.isNotEmpty()) { onOpen(PlusPage.Model) }
            RouteRow(stringResource(R.string.composer_connectors), stringResource(R.string.composer_tools_on, plus.catalog.size + plus.enabledServers.size), true) { onOpen(PlusPage.Connectors) }
            RouteRow(stringResource(R.string.composer_commands), "/", true, divider = false) { onOpen(PlusPage.Commands) }
        }
    }
}

@Composable
private fun Tile(glyph: Int, label: String, enabled: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val colors = MokunTheme.colors
    Column(
        modifier
            .heightIn(min = TouchTarget)
            .alpha(if (enabled) 1f else Opacity.dimmed)
            .background(colors.chromeFill, RoundedCornerShape(Radius.card))
            .clickable(enabled = enabled, onClick = onClick)
            .padding(vertical = Space.s16),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Space.s6),
    ) {
        MokunIcon(glyph, null, size = IconSize.prominent)
        Text(label, style = MokunText.chrome(TypeSize.label))
    }
}

@Composable
private fun RouteRow(title: String, value: String, enabled: Boolean, divider: Boolean = true, onClick: () -> Unit) {
    val colors = MokunTheme.colors
    Column(Modifier.alpha(if (enabled) 1f else Opacity.dimmed)) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = TouchTarget).clickable(enabled = enabled, onClick = onClick).padding(vertical = Space.s12),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.s8),
        ) {
            Text(title, style = MokunText.chrome(TypeSize.callout), modifier = Modifier.weight(1f))
            Text(value, style = MokunText.chrome(TypeSize.callout, color = colors.inkMuted), maxLines = 1)
            MokunIcon(AppGlyphs.CaretRight, null, size = IconSize.control, tint = colors.inkMuted)
        }
        if (divider) HorizontalDivider(color = colors.borderSoft)
    }
}

@Composable
private fun PageHeader(title: String, onBack: () -> Unit) {
    val back = stringResource(R.string.composer_back)
    Row(Modifier.fillMaxWidth().padding(horizontal = Space.s8), verticalAlignment = Alignment.CenterVertically) {
        Row(
            Modifier.heightIn(min = TouchTarget).clickable(onClick = onBack).semantics { contentDescription = back }.padding(horizontal = Space.s12),
            verticalAlignment = Alignment.CenterVertically,
        ) { MokunIcon(AppGlyphs.CaretLeft, null, size = IconSize.large) }
        Text(title, style = MokunText.chrome(TypeSize.callout, FontWeight.SemiBold))
    }
}

/** A page of the sheet scrolls inside this height. @provenance design */
private val PAGE_MAX_HEIGHT = 520.dp
