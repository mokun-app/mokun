package app.mokun.companion.drawer

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.R
import app.mokun.companion.chats.SearchHighlight
import app.mokun.companion.chats.SearchHit
import app.mokun.companion.chats.SearchScope
import app.mokun.design.components.EmptyState
import app.mokun.design.components.MokunRow
import app.mokun.design.components.MokunTextField
import app.mokun.design.components.SectionHeader
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** The rounded search field at the drawer's top. */
@Composable
fun DrawerSearchField(text: String, onChange: (String) -> Unit, onSubmit: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MokunTheme.colors
    MokunTextField(
        value = text,
        onValueChange = onChange,
        placeholder = stringResource(R.string.drawer_search_hint),
        modifier = modifier.fillMaxWidth().padding(start = Space.s16, end = Space.s16, top = Space.s8, bottom = Space.s4),
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search, autoCorrectEnabled = false),
        keyboardActions = KeyboardActions(onSearch = { onSubmit() }),
        leading = { MokunIcon(AppGlyphs.Search, null, size = IconSize.toolbar, tint = colors.inkMuted) },
        trailing = if (text.isEmpty()) {
            null
        } else {
            {
                MokunIcon(
                    AppGlyphs.ClearField, stringResource(R.string.action_clear), size = IconSize.title, tint = colors.inkMuted,
                    modifier = Modifier.size(TouchTarget).clickable(role = Role.Button) { onChange("") }.padding(Space.s14),
                )
            }
        },
    )
}

/** One query over chats, projects and files, searched as you type; the scope narrows it to all chats or the archive. */
@Composable
fun DrawerSearchResults(
    state: SearchUi,
    query: String,
    scope: SearchScope,
    onScope: (SearchScope) -> Unit,
    sessions: List<SessionSummary>,
    onOpenChat: (SessionSummary) -> Unit,
    onOpenProject: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    LazyColumn(modifier.fillMaxSize()) {
        item(key = "scope") { ScopeRow(scope, onScope) }
        when (state) {
            SearchUi.Idle, SearchUi.Loading -> Unit
            SearchUi.Unavailable -> item(key = "unavailable") {
                EmptyState(stringResource(R.string.search_unavailable), AppGlyphs.Plug, Modifier.fillMaxWidth())
            }
            is SearchUi.Done -> doneItems(state, query, sessions, onOpenChat, onOpenProject)
        }
    }
}

private fun androidx.compose.foundation.lazy.LazyListScope.doneItems(
    state: SearchUi.Done,
    query: String,
    sessions: List<SessionSummary>,
    onOpenChat: (SessionSummary) -> Unit,
    onOpenProject: (String) -> Unit,
) {
    fun chat(hit: SearchHit, id: String) = sessions.firstOrNull { it.id == id } ?: SessionSummary(id = id, title = hit.title.ifEmpty { hit.subtitle })
    if (state.fromCopy) item(key = "copy") { CopyNotice() }
    if (state.result.isEmpty) item(key = "none") { EmptyState(stringResource(R.string.search_no_results), AppGlyphs.Search, Modifier.fillMaxWidth()) }
    if (state.result.chats.isNotEmpty()) {
        item(key = "h-chats") { SectionHeader(stringResource(R.string.drawer_chats), horizontalPadding = DrawerMetrics.inset) }
        items(state.result.chats, key = { "c-" + it.id }) { hit -> HitRow(hit, query, badge = hit.archived) { onOpenChat(chat(hit, hit.id)) } }
    }
    if (state.result.projects.isNotEmpty()) {
        item(key = "h-projects") { SectionHeader(stringResource(R.string.drawer_projects), horizontalPadding = DrawerMetrics.inset) }
        items(state.result.projects, key = { "p-" + it.id }) { hit -> HitRow(hit, query, badge = false) { onOpenProject(hit.id) } }
    }
    if (state.result.artifacts.isNotEmpty()) {
        item(key = "h-files") { SectionHeader(stringResource(R.string.search_files), horizontalPadding = DrawerMetrics.inset) }
        items(state.result.artifacts, key = { "a-" + it.id }) { hit ->
            HitRow(hit, query, badge = false) { hit.chatId?.let { onOpenChat(chat(hit, it)) } }
        }
    }
}

@Composable
private fun ScopeRow(scope: SearchScope, onScope: (SearchScope) -> Unit) {
    SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = DrawerMetrics.inset, vertical = Space.s4)) {
        SearchScope.entries.forEachIndexed { index, entry ->
            SegmentedButton(
                selected = entry == scope,
                onClick = { onScope(entry) },
                shape = SegmentedButtonDefaults.itemShape(index, SearchScope.entries.size),
                label = { Text(stringResource(if (entry == SearchScope.All) R.string.search_scope_all else R.string.search_scope_archived)) },
            )
        }
    }
}

/** The one statement that these hits are the phone's own copy (A2). */
@Composable
private fun CopyNotice() {
    Text(
        stringResource(R.string.search_from_copy),
        Modifier.padding(horizontal = DrawerMetrics.inset, vertical = Space.s8),
        style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.inkMuted),
    )
}

@Composable
private fun HitRow(hit: SearchHit, query: String, badge: Boolean, onClick: () -> Unit) {
    val colors = MokunTheme.colors
    MokunRow(onClick = onClick, horizontalPadding = DrawerMetrics.inset, verticalPadding = Space.s12) {
        Text(
            highlighted(hit.title, query, colors.rowSelectedFill),
            Modifier.weight(1f),
            style = MokunText.chrome(DrawerMetrics.titleSize),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        if (badge) Text(stringResource(R.string.search_archived_badge), style = MokunText.chrome(TypeSize.badge, color = colors.inkMuted))
    }
}

/** [text] with the matches of [query] washed in [wash]; a query that matches nothing leaves it plain. */
fun highlighted(text: String, query: String, wash: androidx.compose.ui.graphics.Color): AnnotatedString = buildAnnotatedString {
    append(text)
    SearchHighlight.ranges(text, query).forEach { addStyle(SpanStyle(background = wash), it.first, it.last + 1) }
}
