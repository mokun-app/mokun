package app.mokun.companion.chat.transcript

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import app.mokun.client.wire.ChatMessage
import app.mokun.companion.R
import app.mokun.design.components.MokunMenu
import app.mokun.design.components.MokunMenuItem
import app.mokun.design.icons.AppGlyphs

/** What a long press on a message may offer. */
internal enum class MenuAction { Copy, Share, Regenerate, Edit, Restore, Report }

/** The menu's rules: copy and share always, then what the runtime offers on the row while the chat is idle, and an answer can be reported. */
internal object MessageMenu {
    fun actions(message: ChatMessage, generating: Boolean): List<MenuAction> = buildList {
        add(MenuAction.Copy)
        add(MenuAction.Share)
        if (message.offers("regenerate", generating)) add(MenuAction.Regenerate)
        if (message.offers("edit", generating)) add(MenuAction.Edit)
        if (message.offers("rewind", generating) && !message.checkpointRunId.isNullOrEmpty()) add(MenuAction.Restore)
        if (message.role == "assistant") add(MenuAction.Report)
    }
}

/** The actions a row's menu and action line carry out. */
internal class RowActions(
    val copy: (ChatMessage) -> Unit,
    val share: (ChatMessage) -> Unit,
    val regenerate: (ChatMessage) -> Unit,
    val edit: (ChatMessage) -> Unit,
    val restore: (ChatMessage) -> Unit,
    val report: (ChatMessage) -> Unit,
    val speak: ((ChatMessage) -> Unit)?,
)

private class MenuEntry(val label: Int, val glyph: Int, val run: (ChatMessage) -> Unit)

private fun RowActions.entry(action: MenuAction): MenuEntry = when (action) {
    MenuAction.Copy -> MenuEntry(R.string.tr_copy, TranscriptGlyphs.copy, copy)
    MenuAction.Share -> MenuEntry(R.string.tr_share, TranscriptGlyphs.share, share)
    MenuAction.Regenerate -> MenuEntry(R.string.tr_regenerate, TranscriptGlyphs.regenerate, regenerate)
    MenuAction.Edit -> MenuEntry(R.string.tr_edit, TranscriptGlyphs.edit, edit)
    MenuAction.Restore -> MenuEntry(R.string.tr_restore_here, TranscriptGlyphs.restore, restore)
    MenuAction.Report -> MenuEntry(R.string.report_title, AppGlyphs.Flag, report)
}

/** The menu for a screen reader, which cannot long-press a paragraph: the same entries as named actions. */
@Composable
internal fun readingActions(message: ChatMessage, generating: Boolean, actions: RowActions): List<CustomAccessibilityAction> =
    MessageMenu.actions(message, generating).map { action ->
        val entry = actions.entry(action)
        CustomAccessibilityAction(stringResource(entry.label)) { entry.run(message); true }
    }

@Composable
internal fun MessageMenuView(message: ChatMessage, generating: Boolean, expanded: Boolean, onDismiss: () -> Unit, actions: RowActions) {
    val items = MessageMenu.actions(message, generating)
    MokunMenu(expanded, onDismiss, Modifier.testTag("MessageMenu")) {
        items.forEach { action ->
            val entry = actions.entry(action)
            MokunMenuItem(
                stringResource(entry.label), { onDismiss(); entry.run(message) }, Modifier.testTag("menu-${action.name}"),
                glyph = entry.glyph, destructive = action == MenuAction.Restore,
            )
        }
    }
}
