package app.mokun.companion.shell

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.mokun.companion.R
import app.mokun.companion.chats.ChatProjectGroup
import app.mokun.companion.chats.CodeProject
import app.mokun.design.components.ChromeButton
import app.mokun.design.components.MokunMenu
import app.mokun.design.components.MokunMenuItem
import app.mokun.design.components.SectionHeader
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** What the header offers, wired by the shell. */
interface HeaderActions {
    fun openDrawer()

    fun newChat()

    fun showInfo()

    fun showBrowser()

    fun rename()

    fun archive()

    fun leaveIncognito()

    fun setDraftIncognito(on: Boolean)

    fun pickChatProject(project: ChatProjectGroup?)

    fun pickRepo(repo: CodeProject)
}

/** Where a draft can start: the chat projects, then the computer's repos. */
data class DraftChoices(val projects: List<ChatProjectGroup> = emptyList(), val repos: List<CodeProject> = emptyList())

/** The shell's header: the drawer button, a draft's place picker in the middle, the chat's controls at the end. */
@Composable
fun ChatHeader(target: ChatTarget, incognito: Boolean, choices: DraftChoices, actions: HeaderActions, showsMenuButton: Boolean, modifier: Modifier = Modifier) {
    Row(
        modifier.fillMaxWidth().heightIn(min = TouchTarget).padding(horizontal = Space.s14, vertical = Space.s6),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s8),
    ) {
        if (showsMenuButton) ChromeButton(AppGlyphs.Menu, stringResource(R.string.header_open_drawer), actions::openDrawer)
        Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
            if (target is ChatTarget.Draft) DraftPicker(target, choices, actions)
        }
        when (target) {
            is ChatTarget.Draft -> if (target.code == null) IncognitoToggle(target.incognito, actions)
            is ChatTarget.Chat -> ChatControls(incognito, actions)
        }
    }
}

@Composable
private fun IncognitoToggle(on: Boolean, actions: HeaderActions) {
    ChromeButton(AppGlyphs.Incognito, stringResource(R.string.header_new_incognito), { actions.setDraftIncognito(!on) }, selected = on)
}

@Composable
private fun ChatControls(incognito: Boolean, actions: HeaderActions) {
    var menu by remember { mutableStateOf(false) }
    ChromeButton(AppGlyphs.NewChat, stringResource(R.string.drawer_new_chat), actions::newChat)
    Box {
        ChromeButton(AppGlyphs.More, stringResource(R.string.header_more), { menu = true }, width = MORE_WIDTH)
        val pick = { act: () -> Unit -> { menu = false; act() } }
        MokunMenu(menu, { menu = false }) {
            MokunMenuItem(stringResource(R.string.header_info), pick(actions::showInfo), glyph = AppGlyphs.Info)
            MokunMenuItem(stringResource(R.string.header_browser), pick(actions::showBrowser), glyph = AppGlyphs.Globe)
            MokunMenuItem(stringResource(R.string.action_rename), pick(actions::rename), glyph = AppGlyphs.Pencil)
            MokunMenuItem(stringResource(R.string.action_archive), pick(actions::archive), glyph = AppGlyphs.Archive)
            if (incognito) MokunMenuItem(stringResource(R.string.header_leave_incognito), pick(actions::leaveIncognito), glyph = AppGlyphs.Incognito, destructive = true)
        }
    }
}

/** The draft's centre title: "Chats" or the repo, one menu of the places a new chat can start. An incognito draft lives in no project. */
@Composable
private fun DraftPicker(draft: ChatTarget.Draft, choices: DraftChoices, actions: HeaderActions) {
    val colors = MokunTheme.colors
    if (draft.incognito) {
        Text(stringResource(R.string.draft_incognito), style = MokunText.chrome(TypeSize.callout, FontWeight.SemiBold, colors.ink))
        return
    }
    var open by remember { mutableStateOf(false) }
    val label = draft.code?.name ?: draft.project?.name ?: stringResource(R.string.draft_chats)
    Row(
        Modifier.heightIn(min = TouchTarget).clip(CircleShape).clickable(role = Role.Button) { open = true }
            .semantics { contentDescription = label }.padding(horizontal = Space.s12),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s4),
    ) {
        if (draft.code != null) MokunIcon(AppGlyphs.Code, null, size = IconSize.toolbar)
        Text(label, Modifier.weight(1f, fill = false), style = MokunText.chrome(TypeSize.callout, FontWeight.SemiBold, colors.ink), maxLines = 1, overflow = TextOverflow.Ellipsis)
        MokunIcon(AppGlyphs.CaretDown, null, size = IconSize.control)
        MokunMenu(open, { open = false }) { DraftPlaces(draft, choices, actions) { open = false } }
    }
}

@Composable
private fun DraftPlaces(draft: ChatTarget.Draft, choices: DraftChoices, actions: HeaderActions, close: () -> Unit) {
    PickerEntry(stringResource(R.string.draft_chats), draft.code == null && draft.project == null) { close(); actions.pickChatProject(null) }
    choices.projects.forEach { project ->
        PickerEntry(project.name, draft.code == null && draft.project?.id == project.id) { close(); actions.pickChatProject(project) }
    }
    if (choices.repos.isNotEmpty()) SectionHeader(stringResource(R.string.drawer_code), horizontalPadding = Space.s20)
    choices.repos.forEach { repo ->
        PickerEntry(repo.name, draft.code?.projectId == repo.projectId) { close(); actions.pickRepo(repo) }
    }
}

@Composable
private fun PickerEntry(name: String, selected: Boolean, onClick: () -> Unit) {
    MokunMenuItem(name, onClick, glyph = AppGlyphs.Check.takeIf { selected }, selected = selected)
}

/** "More" is a pill, a little wider than the discs beside it. @provenance design */
private val MORE_WIDTH = 56.dp
