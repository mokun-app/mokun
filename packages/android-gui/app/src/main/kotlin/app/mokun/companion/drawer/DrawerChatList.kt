package app.mokun.companion.drawer

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import app.mokun.companion.R
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.components.SectionHeader

/** What the drawer's first page opens: the pages and sheets behind its rows. */
interface DrawerNavigation {
    fun newChat()

    fun openProjects()

    fun openCode()

    fun present(page: app.mokun.companion.navigation.ShellPage)
}

/**
 * The drawer's first page: New chat, Automations, Projects, Code (when the computer offers code chats),
 * Library and Designs (when it has some) as rows to their pages, then the recent chats of every project as one
 * run and a quiet Archive row when any chat is archived.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DrawerChatList(
    ui: DrawerUi,
    refreshing: Boolean,
    onRefresh: () -> Unit,
    currentId: String?,
    navigation: DrawerNavigation,
    rows: ChatRowCallbacks,
    modifier: Modifier = Modifier,
) {
    PullToRefreshBox(isRefreshing = refreshing, onRefresh = onRefresh, modifier = modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize()) {
            item(key = "new") {
                DrawerNavRow(stringResource(R.string.drawer_new_chat), AppGlyphs.Plus, navigation::newChat, isPrimary = true, bottomGap = DrawerMetrics.primaryGap)
            }
            item(key = "automations") {
                DrawerNavRow(
                    stringResource(R.string.drawer_automations), AppGlyphs.Bolt,
                    { navigation.present(app.mokun.companion.navigation.ShellPage.Automations) }, needsYou = ui.waitingAutomations,
                )
            }
            item(key = "projects") { DrawerNavRow(stringResource(R.string.drawer_projects), AppGlyphs.Folder, navigation::openProjects) }
            if (ui.showsCode) item(key = "code") { DrawerNavRow(stringResource(R.string.drawer_code), AppGlyphs.Code, navigation::openCode) }
            item(key = "library") {
                DrawerNavRow(stringResource(R.string.drawer_library), AppGlyphs.Books, { navigation.present(app.mokun.companion.navigation.ShellPage.Library) })
            }
            if (ui.showsDesigns) {
                item(key = "designs") {
                    DrawerNavRow(stringResource(R.string.drawer_designs), AppGlyphs.Designs, { navigation.present(app.mokun.companion.navigation.ShellPage.Designs) })
                }
            }
            if (ui.rows.isNotEmpty()) {
                item(key = "chats-header") { SectionHeader(stringResource(R.string.drawer_chats), horizontalPadding = DrawerMetrics.inset) }
                items(ui.rows, key = { it.id }) { session ->
                    ChatRowView(
                        session = session, current = session.id == currentId, activity = ui.activity[session.id], callbacks = rows,
                        showsOrigin = true, reservesGlyph = ui.reservesGlyph,
                    )
                }
            }
            if (ui.showsArchiveRow) {
                item(key = "archive") {
                    DrawerFootRow(stringResource(R.string.drawer_archive), { navigation.present(app.mokun.companion.navigation.ShellPage.Archive) })
                }
            }
        }
    }
}
