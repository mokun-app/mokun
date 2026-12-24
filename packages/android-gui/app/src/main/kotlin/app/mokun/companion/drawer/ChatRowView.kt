package app.mokun.companion.drawer

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.client.wire.SessionActivity
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.R
import app.mokun.companion.chats.AgeUnits
import app.mokun.companion.chats.ChatAge
import app.mokun.companion.chats.ChatRowAction
import app.mokun.companion.chats.ChatRowOrigin
import app.mokun.companion.chats.ChatRowPolicy
import app.mokun.companion.chats.folderAwayText
import app.mokun.companion.chats.updatedMillis
import app.mokun.companion.projects.ProjectGlyph
import app.mokun.design.components.MokunRow
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.TypeSize
import java.time.ZoneId

/** What a chat row can do; the owner of the list decides how each reaches the computer. */
interface ChatRowCallbacks {
    fun open(session: SessionSummary)

    fun perform(action: ChatRowAction, session: SessionSummary)
}

/** The title a row shows: the chat's own title, or "New chat" for one that has none yet. */
@Composable
fun SessionSummary.displayTitle(): String = title?.trim()?.takeIf(String::isNotEmpty) ?: stringResource(R.string.chat_untitled)

/**
 * One chat in the drawer or the Archive page: one line of title, a quiet age, the activity dot. A tap opens
 * it; the long press (or a right click) opens the menu, which is also reachable as accessibility actions.
 */
@Composable
fun ChatRowView(
    session: SessionSummary,
    current: Boolean,
    activity: SessionActivity?,
    callbacks: ChatRowCallbacks,
    modifier: Modifier = Modifier,
    showsOrigin: Boolean = false,
    reservesGlyph: Boolean = false,
    nowMillis: Long = System.currentTimeMillis(),
) {
    val colors = MokunTheme.colors
    var menuOpen by remember { mutableStateOf(false) }
    val actions = ChatRowPolicy.menu(session)
    val title = session.displayTitle()
    val age = session.updatedAt?.let {
        ChatAge.text(session.updatedMillis, nowMillis, ZoneId.systemDefault(), LocalConfiguration.current.locales[0], ageUnits())
    }
    val labels = actions.associateWith { actionLabel(it) }
    val away = if (session.unavailable) folderAwayText() else null
    val summary = rowSentence(title, age, session.isPinned && !session.isArchived, activity?.indicator(), away)
    SwipeActions(session, callbacks, modifier) {
        MokunRow(
            onClick = { callbacks.open(session) },
            onLongClick = if (actions.isEmpty()) null else ({ menuOpen = true }),
            selected = current,
            horizontalPadding = DrawerMetrics.inset,
            verticalPadding = DrawerMetrics.rowPadding,
            fillInset = DrawerMetrics.fillInset,
            spacing = DrawerMetrics.glyphSpacing,
            modifier = Modifier.clearAndSetSemantics {
                contentDescription = summary
                customActions = actions.map { action ->
                    CustomAccessibilityAction(labels.getValue(action)) { callbacks.perform(action, session); true }
                }
            },
        ) {
            OriginSlot(session, showsOrigin, reservesGlyph)
            Column(Modifier.weight(1f, fill = true)) {
                Text(
                    title,
                    style = MokunText.chrome(DrawerMetrics.titleSize, if (current) FontWeight.SemiBold else FontWeight.Normal, if (current) colors.ink else colors.inkSecondary),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (away != null) Text(away, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted), maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            if (age != null) Text(age, style = MokunText.chrome(TypeSize.caption, color = colors.railInk), maxLines = 1)
            if (session.isPinned && !session.isArchived) MokunIcon(AppGlyphs.Pin, null, size = IconSize.caption, tint = colors.railInk)
            ActivityBadge(activity?.indicator())
        }
        ChatRowMenu(menuOpen, { menuOpen = false }, actions) { callbacks.perform(it, session) }
    }
}

@Composable
private fun OriginSlot(session: SessionSummary, showsOrigin: Boolean, reservesGlyph: Boolean) {
    val colors = MokunTheme.colors
    val origin = ChatRowOrigin.of(session)
    when {
        showsOrigin && origin is ChatRowOrigin.Code ->
            MokunIcon(AppGlyphs.Code, stringResource(R.string.origin_code), size = DrawerMetrics.glyph, tint = colors.inkMuted)
        showsOrigin && origin is ChatRowOrigin.Project ->
            ProjectGlyph(session.projectIcon, session.projectColor, size = DrawerMetrics.glyph)
        reservesGlyph -> Spacer(Modifier.size(DrawerMetrics.glyph))
    }
}

/** One sentence per row for a screen reader: the title, then what is quiet about it. */
@Composable
private fun rowSentence(title: String, age: String?, pinned: Boolean, indicator: ActivityIndicator?, away: String?): String {
    val parts = listOfNotNull(
        title,
        away,
        age,
        stringResource(R.string.row_pinned).takeIf { pinned },
        when (indicator) {
            ActivityIndicator.Waiting -> stringResource(R.string.activity_waiting)
            ActivityIndicator.Running -> stringResource(R.string.activity_running)
            ActivityIndicator.Failed -> stringResource(R.string.activity_failed)
            null -> null
        },
    )
    return parts.joinToString(", ")
}

/** The short units of [ChatAge] in the UI language. */
@Composable
private fun ageUnits() = AgeUnits(stringResource(R.string.age_minutes), stringResource(R.string.age_hours), stringResource(R.string.age_days))

@Composable
fun actionLabel(action: ChatRowAction): String = stringResource(
    when (action) {
        ChatRowAction.Pin -> R.string.action_pin
        ChatRowAction.Unpin -> R.string.action_unpin
        ChatRowAction.Archive -> R.string.action_archive
        ChatRowAction.Restore -> R.string.action_restore
        ChatRowAction.Rename -> R.string.action_rename
        ChatRowAction.Delete -> R.string.action_delete
    },
)
