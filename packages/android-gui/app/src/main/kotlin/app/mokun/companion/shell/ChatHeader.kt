package app.mokun.companion.shell

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.companion.R
import app.mokun.companion.chats.ChatProjectGroup
import app.mokun.companion.chats.CodeProject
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
        modifier.fillMaxWidth().heightIn(min = TouchTarget).padding(horizontal = Space.s8),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s4),
    ) {
        if (showsMenuButton) HeaderButton(AppGlyphs.Menu, stringResource(R.string.header_open_drawer), actions::openDrawer)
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
private fun HeaderButton(glyph: Int, description: String, onClick: () -> Unit, selected: Boolean? = null) {
    Box(
        Modifier.size(TouchTarget).clickable(role = Role.Button, onClick = onClick).semantics {
            contentDescription = description
            if (selected != null) this.selected = selected
        },
        contentAlignment = Alignment.Center,
    ) { MokunIcon(glyph, null, size = IconSize.large, tint = if (selected == false) MokunTheme.colors.inkSecondary else MokunTheme.colors.ink) }
}

@Composable
private fun IncognitoToggle(on: Boolean, actions: HeaderActions) {
    HeaderButton(AppGlyphs.Incognito, stringResource(R.string.header_new_incognito), { actions.setDraftIncognito(!on) }, selected = on)
}

@Composable
private fun ChatControls(incognito: Boolean, actions: HeaderActions) {
    var menu by remember { mutableStateOf(false) }
    HeaderButton(AppGlyphs.NewChat, stringResource(R.string.drawer_new_chat), actions::newChat)
    Box {
        HeaderButton(AppGlyphs.More, stringResource(R.string.header_more), { menu = true })
        DropdownMenu(menu, { menu = false }, containerColor = MokunTheme.colors.panelBackground) {
            MenuEntry(R.string.header_info, AppGlyphs.Info) { menu = false; actions.showInfo() }
            MenuEntry(R.string.header_browser, AppGlyphs.Link) { menu = false; actions.showBrowser() }
            MenuEntry(R.string.action_rename, AppGlyphs.Rename) { menu = false; actions.rename() }
            MenuEntry(R.string.action_archive, AppGlyphs.Archive) { menu = false; actions.archive() }
            if (incognito) MenuEntry(R.string.header_leave_incognito, AppGlyphs.Incognito) { menu = false; actions.leaveIncognito() }
        }
    }
}

@Composable
private fun MenuEntry(label: Int, glyph: Int, onClick: () -> Unit) {
    DropdownMenuItem(
        text = { Text(stringResource(label), style = MokunText.chrome(TypeSize.body)) },
        leadingIcon = { MokunIcon(glyph, null, size = IconSize.large, tint = MokunTheme.colors.inkSecondary) },
        onClick = onClick,
    )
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
        Modifier.heightIn(min = TouchTarget).clickable(role = Role.Button) { open = true }.semantics { contentDescription = label },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s4),
    ) {
        if (draft.code != null) MokunIcon(AppGlyphs.Code, null, size = IconSize.caption)
        Text(label, style = MokunText.chrome(TypeSize.callout, FontWeight.SemiBold, colors.ink), maxLines = 1, overflow = TextOverflow.Ellipsis)
        MokunIcon(AppGlyphs.CaretDown, null, size = IconSize.tiny)
        DropdownMenu(open, { open = false }, containerColor = colors.panelBackground) {
            PickerEntry(stringResource(R.string.draft_chats), draft.code == null && draft.project == null) { open = false; actions.pickChatProject(null) }
            choices.projects.forEach { project ->
                PickerEntry(project.name, draft.code == null && draft.project?.id == project.id) { open = false; actions.pickChatProject(project) }
            }
            choices.repos.forEach { repo ->
                PickerEntry(repo.name, draft.code?.projectId == repo.projectId, glyph = AppGlyphs.Code) { open = false; actions.pickRepo(repo) }
            }
        }
    }
}

@Composable
private fun PickerEntry(name: String, selected: Boolean, glyph: Int? = null, onClick: () -> Unit) {
    DropdownMenuItem(
        text = { Text(name, style = MokunText.chrome(TypeSize.body), maxLines = 1, overflow = TextOverflow.Ellipsis) },
        leadingIcon = { if (selected) MokunIcon(AppGlyphs.Check, null, size = IconSize.large) else if (glyph != null) MokunIcon(glyph, null, size = IconSize.large, tint = MokunTheme.colors.inkMuted) },
        onClick = onClick,
        modifier = Modifier.semantics { this.selected = selected; role = Role.Button },
    )
}
