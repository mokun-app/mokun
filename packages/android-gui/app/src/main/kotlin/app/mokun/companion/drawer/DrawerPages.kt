package app.mokun.companion.drawer

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.R
import app.mokun.companion.chats.ChatListLayout
import app.mokun.companion.chats.ChatProjectGroup
import app.mokun.companion.chats.CodeProject
import app.mokun.companion.chats.ListScope
import app.mokun.companion.projects.ProjectGlyph
import app.mokun.design.components.MokunRow
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** The drawer's projects page: every project (pinned first, then recent), New project, and a row to the archived ones. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DrawerProjectsList(
    ui: DrawerUi,
    refreshing: Boolean,
    onRefresh: () -> Unit,
    onOpen: (String) -> Unit,
    onNew: () -> Unit,
    onArchived: () -> Unit,
    modifier: Modifier = Modifier,
) {
    PullToRefreshBox(isRefreshing = refreshing, onRefresh = onRefresh, modifier = modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize()) {
            item(key = "new") { DrawerNavRow(stringResource(R.string.project_new), AppGlyphs.Plus, onNew, bottomGap = Space.s8) }
            items(ui.projects, key = { it.id }) { project -> ProjectRow(project, showsChevron = true, trailing = null) { onOpen(project.id) } }
            if (ui.archivedProjects.isNotEmpty()) {
                item(key = "archived") { DrawerFootRow(stringResource(R.string.drawer_archived_projects), onArchived) }
            }
        }
    }
}

/** The archived projects: each opens its page, and "Restore" at its end brings it back to the list when [onRestore] is given. */
@Composable
fun DrawerArchivedProjects(ui: DrawerUi, onOpen: (String) -> Unit, modifier: Modifier = Modifier, onRestore: ((ChatProjectGroup) -> Unit)? = null) {
    LazyColumn(modifier.fillMaxSize()) {
        items(ui.archivedProjects, key = { it.id }) { project ->
            ProjectRow(project, showsChevron = false, trailing = onRestore?.let { restore -> { restore(project) } }) { onOpen(project.id) }
        }
    }
}

@Composable
private fun ProjectRow(project: ChatProjectGroup, showsChevron: Boolean, trailing: (() -> Unit)?, onClick: () -> Unit) {
    val colors = MokunTheme.colors
    MokunRow(onClick = onClick, horizontalPadding = DrawerMetrics.inset, verticalPadding = Space.s16, spacing = DrawerMetrics.glyphSpacing) {
        Box(Modifier.size(DrawerMetrics.glyph), contentAlignment = Alignment.Center) { ProjectGlyph(project.icon, project.color, size = DrawerMetrics.glyph) }
        Text(project.name, Modifier.weight(1f), style = MokunText.chrome(DrawerMetrics.titleSize), maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (project.pinned) MokunIcon(AppGlyphs.Pin, stringResource(R.string.row_pinned), size = IconSize.caption, tint = colors.railInk)
        if (showsChevron) MokunIcon(AppGlyphs.CaretRight, null, size = IconSize.tiny, tint = colors.inkMuted)
        if (trailing != null) {
            Text(
                stringResource(R.string.action_restore),
                Modifier.heightIn(min = TouchTarget).clickable(role = Role.Button, onClick = trailing).wrapContentHeight(Alignment.CenterVertically),
                style = MokunText.chrome(TypeSize.label, FontWeight.Medium),
            )
        }
    }
}

/** The drawer's Code page: the repos the computer offers; a quiet dot marks one whose runtime is up, an activity dot a repo with a chat at work. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DrawerCodeList(
    ui: DrawerUi,
    hostNoun: String,
    refreshing: Boolean,
    onRefresh: () -> Unit,
    onOpen: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MokunTheme.colors
    PullToRefreshBox(isRefreshing = refreshing, onRefresh = onRefresh, modifier = modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize()) {
            items(ui.repos, key = { it.projectId }) { repo -> CodeRepoRow(repo, indicatorOf(repo, ui)) { onOpen(repo.projectId) } }
            item(key = "footer") {
                Text(
                    stringResource(R.string.drawer_code_footer, hostNoun),
                    Modifier.padding(horizontal = DrawerMetrics.inset, vertical = Space.s8),
                    style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted),
                )
            }
        }
    }
}

private fun indicatorOf(repo: CodeProject, ui: DrawerUi): ActivityIndicator? =
    mostUrgent(ui.sessions.filter { it.isCode && it.projectId == repo.projectId }.map { it.id }, ui.activity)

@Composable
private fun CodeRepoRow(repo: CodeProject, indicator: ActivityIndicator?, onClick: () -> Unit) {
    val colors = MokunTheme.colors
    MokunRow(onClick = onClick, horizontalPadding = DrawerMetrics.inset, verticalPadding = Space.s16, spacing = Space.s10) {
        MokunIcon(AppGlyphs.Code, null, size = IconSize.large, tint = colors.inkMuted)
        Text(repo.name, Modifier.weight(1f, fill = false), style = MokunText.chrome(DrawerMetrics.titleSize), maxLines = 1, overflow = TextOverflow.Ellipsis)
        when {
            indicator != null -> ActivityBadge(indicator)
            repo.live -> RunningDot()
        }
    }
}

@Composable
private fun RunningDot() {
    val label = stringResource(R.string.activity_running)
    Box(
        Modifier
            .size(DrawerMetrics.statusDot)
            .background(MokunTheme.colors.success, CircleShape)
            .semantics { contentDescription = label },
    )
}

/** One repo's page: a prominent New chat row, then its code chats. */
@Composable
fun DrawerRepoChats(
    ui: DrawerUi,
    repo: CodeProject?,
    currentId: String?,
    onNewChat: () -> Unit,
    rows: ChatRowCallbacks,
    modifier: Modifier = Modifier,
) {
    val layout = ChatListLayout.make(ui.sessions.filter(SessionSummary::isCode), ListScope.Project(repo?.projectId.orEmpty()))
    LazyColumn(modifier.fillMaxSize()) {
        if (repo != null) {
            item(key = "new") { DrawerNavRow(stringResource(R.string.drawer_new_chat_in, repo.name), AppGlyphs.Plus, onNewChat, isPrimary = true) }
        }
        items(layout.rows, key = { it.id }) { session -> ChatRowView(session, session.id == currentId, ui.activity[session.id], rows) }
    }
}
